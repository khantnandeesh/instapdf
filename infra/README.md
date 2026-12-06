# InstaPDF infrastructure

Two Terraform roots:

| Root | State | Creates |
|---|---|---|
| `infra/bootstrap/` | local (`terraform.tfstate`, git-ignored) | GCS state bucket `<project>-tfstate` (versioned, uniform access) and the required APIs |
| `infra/` | GCS bucket from bootstrap, prefix `instapdf/main` | Artifact Registry, Cloud Run `web-staging` / `web-prod`, per-env jobs bucket + runtime SA, per-env deployer SA, Workload Identity Federation, budget, the hard stop (Pub/Sub topic + push subscriptions, Firestore), server tools (worker services, job queues, sweep) |

Everything scales to zero. No VMs, no Cloud SQL, `min_instance_count = 0`.

## One-time bootstrap

1. **Project owner, in the Cloud Console** (APIs & Services > Library), enable:
   Service Usage API, Cloud Resource Manager API, Cloud Billing API.
   Terraform cannot enable APIs until Service Usage itself is on.
2. Authenticate as an identity with Owner (or Editor + Project IAM Admin + Service Usage Admin)
   on the project. Never commit the key file:
   ```sh
   unset CLOUDSDK_AUTH_ACCESS_TOKEN   # cloud sessions preset a placeholder
   KEY=$(mktemp) && printf '%s' "$GCP_SA_KEY_JSON_B64" | base64 -d > "$KEY"
   gcloud auth activate-service-account --key-file="$KEY"
   export GOOGLE_APPLICATION_CREDENTIALS="$KEY"
   ```
3. Bootstrap (state bucket + APIs):
   ```sh
   cd infra/bootstrap
   terraform init
   terraform apply -var="project_id=$GCP_PROJECT_ID"
   ```
4. Main root:
   ```sh
   cd infra
   terraform init -backend-config="bucket=${GCP_PROJECT_ID}-tfstate"
   terraform apply -var="project_id=$GCP_PROJECT_ID" \
                   -var="billing_account_id=XXXXXX-XXXXXX-XXXXXX"   # optional, see Budget
   ```
5. Set four GitHub **repository variables** (Settings > Secrets and variables > Actions > Variables).
   None are secret; no keys live in GitHub. Until `GCP_WIF_PROVIDER` and the
   env's deployer variable exist, the deploy jobs are skipped.
   ```sh
   gh variable set GCP_PROJECT_ID          --body "$GCP_PROJECT_ID"
   gh variable set GCP_WIF_PROVIDER        --body "$(terraform output -raw wif_provider)"
   gh variable set GCP_DEPLOYER_SA_STAGING --body "$(terraform output -json deployer_sa_emails | jq -r .staging)"
   gh variable set GCP_DEPLOYER_SA_PROD    --body "$(terraform output -json deployer_sa_emails | jq -r .prod)"
   ```
6. After the first staging and prod deploys, run `terraform plan` and confirm it
   shows no changes to the Cloud Run services (the fields gcloud writes are in
   `ignore_changes`; anything else that shows up should be added there or fixed).

If an org policy (`iam.allowedPolicyMemberDomains`) blocks `allUsers`, the
`run.invoker` binding fails; the services then need that policy relaxed for the project.

## Identity and access

| Identity | Can do | How it is scoped |
|---|---|---|
| WIF provider `github-oidc` | issue tokens at all | `repository_id == 1468806745`, `repository_owner_id == 148197396`, and either ref `refs/heads/main` (not in environment `production`) or ref `refs/tags/v*` in environment `production` |
| `gh-deploy-staging` | deploy + shift traffic on `web-staging`, push images | impersonable only by `attribute.ref = refs/heads/main` |
| `gh-deploy-prod` | deploy + shift traffic on `web-prod`, tag images | impersonable only by `attribute.environment = production` (which the condition allows only on `v*` tags) |
| `web-runtime-<env>` | objectAdmin on `<project>-jobs-<env>`, sign URLs as itself, read and write Firestore (`roles/datastore.user`), call its own env's worker (`run.invoker`, for the wake: `docs/specs/f14-word-to-pdf.md` §4) | Firestore access is project-wide (it has no per-document IAM); the code keeps each env to `env/<env>/` |
| `worker-runtime-<env>` | objectUser on `<project>-jobs-<env>`, read and write the Firestore database `jobs-<env>` only (an IAM condition on the database) | nothing else, so a document that tricked LibreOffice into reading the instance's token would reach only its env's job files and job documents, not the budget reading or the limit counters in the default database |
| `render-runtime-<env>` | **nothing**: no role on the project, a bucket, a database, a queue or another account | the renderer runs strangers' scripts (`docs/specs/f14-html-to-pdf.md` §3.2), so its token opens nothing of ours. Never add it as a `member`; `infra/check_render.py` (CI) fails if it is |
| `jobs-invoker` | call `worker-staging` and `worker-prod` (`run.invoker`); sign the sweep calls | used only by Cloud Tasks and Cloud Scheduler; the web runtimes may attach it to tasks (`serviceAccountUser`) |
| `budget-push` | nothing: it only signs budget deliveries | tokens minted by Pub/Sub's service agent; the web service accepts them only for its own env's audience |
| `gh-fonts-publish` | objectAdmin on `<project>-fonts` | impersonable only by `attribute.ref = refs/heads/main` |

Both deployers have `run.developer` on their own web and worker service only, `run.viewer` on the
project (read-only, for gcloud polling), `artifactregistry.writer` on the `instapdf`
repo only, and `iam.serviceAccountUser` on their env's two runtime SAs only.

### One-time GitHub settings (repo owner)

Prod gating must not rely on the workflow file in the tagged commit, so GitHub
itself has to enforce it:

1. **Environment `production`** (Settings > Environments > New environment):
   Deployment branches and tags > "Selected branches and tags" > add tag rule `v*`.
   Optionally add yourself as a required reviewer.
2. **Tag ruleset** (Settings > Rules > Rulesets > New tag ruleset): target `v*`,
   enable "Restrict creations", "Restrict updates" and "Restrict deletions",
   bypass list = the repo owner only.

Apply both before the first `v*` tag. GitHub auto-creates an unprotected
`production` environment the first time a workflow references it, so (1) on its
own does not block a release. WIF already limits the prod identity to `v*` tag
refs running in `production`; (2) is the control that stops users with write
access from tagging an unreviewed commit and cutting a release.

### Before F6 adds sensitive config

Both deployers hold project-level `run.viewer`, which can read every Cloud Run
service's configuration, including plain env vars. Before the worker adds any
sensitive setting, either pass it as a Secret Manager reference (never a plain
env var), or replace `run.viewer` with a minimal custom role.

## Server tools: worker, queue and the 2-hour rule

Spec: `docs/specs/f14-word-to-pdf.md`. Per environment:

| Piece | What it is |
|---|---|
| `worker-<env>` | Private Cloud Run service (LibreOffice). No `allUsers`: only `jobs-invoker` (jobs) and its own env's `web-runtime-<env>` (the wake, spec §4) may call it. One job per instance, at most `worker_pool` (2) instances, scale to zero, 1 vCPU / 2 GiB, 300 s |
| `render-<env>` | Private Cloud Run service (Chromium only, the second image from `services/worker`): loads a web page for HTML to PDF. No `allUsers`: only its env's `worker-runtime-<env>` (the job's one call) and `web-runtime-<env>` (the wake) may call it. Runs as `render-runtime-<env>`, no VPC access, one request an instance, at most `worker_pool` instances, scale to zero, 1 vCPU / 2 GiB, 90 s, second-generation environment. Its process ends after every job, so each job gets a new container |
| `jobs-<env>` | Cloud Tasks queue: at most `worker_pool` jobs dispatched at once (the pool), 3 attempts |
| `jobs-sweep-<env>` | Cloud Scheduler job, every 15 minutes: `POST /api/internal/jobs/sweep` on the web service, signed as `jobs-invoker` for the audience `instapdf-jobs-<env>` |
| Firestore | a database per env, `jobs-<env>`, holding `env/<env>/jobs/<id>` documents, a TTL on `expireAt`, and the index `(state, queuedAt)` behind the place in line. Apart from the default database so the worker's account can be held to it |

**The 2-hour rule (charter rule 5), three layers:** the worker deletes the upload when the conversion
ends; Cancel deletes everything at once; the sweep deletes the files of every job older than 1 h 45 min,
so with a run every 15 minutes nothing lives past 2 hours. The buckets' 1-day lifecycle rule stays as
the last backstop (GCS lifecycle works in whole days, so it cannot be the rule itself). If the sweep
stops running (see its runs in Cloud Scheduler), uploads would live up to a day: treat a failing
`jobs-sweep-*` job as an incident, and stop server tools (`manualPause`, above) until it runs again.

**How the web service finds the worker.** The deploy workflows deploy the worker first, read its
address from Cloud Run and set `WORKER_URL` on the web service (`.github/scripts/deploy-worker.sh`).
No address, no server tools: the job API answers "paused". So the order after this lands is:
`terraform apply` (creates the worker services with a placeholder image), then the next deploy fills
them in. Until then web deploys go on as before and server tools stay off.

**The renderer** is found the same way: `.github/scripts/deploy-render.sh` runs before the worker's
deploy and sets `RENDER_URL` on the worker and the web service, and `SITE_HOSTS` on the renderer.
Until `terraform apply` has created `render-<env>`, it says so, `RENDER_URL` stays empty, and a web
address as the source answers "paused" while files convert as before. After the first deploy
(AC-1884): `curl -s -o /dev/null -w '%{http_code}\n' https://<render-staging>/health` answers 403, and
`gcloud projects get-iam-policy <project> --flatten='bindings[].members' --filter='bindings.members:render-runtime-'`
lists nothing (the same for the jobs bucket and the Firestore databases).

**Changing the pool.** `worker_pool` sets both the queue's width and the worker's instances. Change
`POOL` in `apps/web/src/lib/server-tools/jobs.ts` with it: it is only the estimate shown in the queue.

**Check on staging after the first deploy (AC-1826):**
```sh
curl -s -o /dev/null -w '%{http_code}\n' https://<worker-staging>/health          # 403: the worker is private
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<staging>/api/internal/jobs/sweep   # 403: unsigned
gcloud scheduler jobs run jobs-sweep-staging --location us-central1             # then: last run succeeded
gcloud storage ls gs://<project>-jobs-staging/jobs/                             # empty when no job is under 2 hours old
```
Then convert a real `.docx` on `https://<staging>/word-to-pdf`.

## Fonts bucket

`<project>-fonts` holds the font library (F24): open-licence fonts, their matching index and
licence texts. It is public and read-only (objects can be read by name, not listed), has no
lifecycle delete, and is shared by staging and prod because every file is content-addressed.
Nothing a user uploads ever goes there.

- **Who writes:** only the `Publish font library` workflow (`publish-fonts.yml`), as
  `gh-fonts-publish`, which has `storage.objectAdmin` on this bucket alone and can be
  impersonated only from `refs/heads/main`. Run it by hand from main (Actions > Publish font
  library > Run workflow). A full run takes about 75 minutes: it reads the catalogues, applies
  the licence gate, downloads each family's package from the npm registry (checked against the
  registry's sha512, one request a second), builds the index and uploads. Families no
  catalogue carries (Selawik) come from their maker's release, pinned by version and sha256 in
  `apps/web/scripts/font-library/extras.mjs`. With `limit` set it
  builds only the first N families as a trial and uploads nothing.
- **Who reads:** the web app. Once Terraform has created the bucket, set the repository variable
  `FONTS_BUCKET` to its name (`terraform output -raw fonts_bucket`). `deploy-staging.yml` then
  looks for `manifest.json` in that bucket: when it is there, the image is built with
  `FONTS_ORIGIN=https://storage.googleapis.com/<bucket>` and the library's own paths under
  `/fonts/lib/` are passed through to the bucket (each path is spelled out in
  `apps/web/scripts/font-library/origin.mjs`; nothing else in the bucket, or in any other
  bucket, is reachable through our address). Browsers still only talk to our own address, so
  the CSP stays `'self'`. Without the variable, or before the first publish, the image carries
  the small in-app copy. Prod reuses the staging image.
- **A publish is live at once**, on staging and prod alike, within five minutes (the cache time
  of `manifest.json`): both read the same bucket. Font and index files are content-addressed
  and never deleted, so an older manifest keeps working. The notices page of a running image
  lists the families of the library as it was when the image was built; deploy again after a
  publish to refresh it.
- **To go back:** every published manifest is also kept as `manifests/<UTC time>.json`. Copy the
  one you want onto `manifest.json`:
  `gcloud storage cp --cache-control="public, max-age=300" gs://<bucket>/manifests/<time>.json gs://<bucket>/manifest.json`.
  To go back to the in-app copy, remove the `FONTS_BUCKET` variable and deploy again.
- **Cost:** about 3 GB of Standard storage (a few rupees a month). Bucket to Cloud Run is the
  same region (free); Cloud Run to the browser is ordinary egress, and font files are cached for
  a year by the browser. Reading the bucket directly from outside is billed as egress too
  (roughly ₹10 a GB), and only the budget alerts watch it: the hard stop switches off server tools, not this bucket. If
  the alerts fire because of it, remove the `allUsers` binding (the site then falls back to
  errors on `/fonts/lib/`, so also remove `FONTS_BUCKET` and deploy).

## Budget

`google_billing_budget` is created only when `billing_account_id` is set. It alerts
billing admins at 50%, 80% and 100% of INR 1000 actual spend, plus 100% forecast.

- The identity running `terraform apply` needs **Billing Account Costs Manager**
  (`roles/billing.costsManager`) on the billing account. Otherwise leave
  `billing_account_id` empty and have the owner create the budget in
  Billing > Budgets & alerts with the same thresholds.
- The budget currency must match the billing account's currency (INR).

### Hard stop (backlog Q3, spec `docs/specs/q3-hard-stop.md`)

The alerts above only tell someone. The hard stop acts by itself:

```
budget ── spend, several times a day ──> Pub/Sub topic `budget`
   └─ push subscription `budget-web-<env>` (signed as `budget-push`) ──> web-<env> /api/internal/budget
        └─ Firestore env/<env>/ops/budget ──> read by the gate before every server job
```

- From 90% of the budget every server job is refused until the next month's reading. No reading at
  all, or none for 48 hours, also means paused: **server tools stay off until the budget exists and
  is attached to the topic**, so `billing_account_id` must be set for any server tool to work.
- The same gate counts jobs: 6 an hour and 20 a day for one browser, 30 an hour and 60 a day for
  everyone on one address together, 150 a day for the site
  (documents under `env/<env>/limits/`, deleted by a TTL on `expireAt`).
- **Stop everything now, without a deploy:** in the Firestore console open `env/<env>/ops/budget` and
  add the boolean field `manualPause = true`. To resume, remove the field (or set it to the boolean
  `false`): any other value, of any type, pauses. Both take effect within 30 seconds.
- Settings on the web service (all optional): `SERVER_TOOLS=off`, `SERVER_TOOLS_STOP_AT` (default
  `0.9`), `SERVER_JOBS_PER_DAY`, `SERVER_JOBS_PER_VISITOR_DAY`, `SERVER_JOBS_PER_VISITOR_HOUR`,
  `SERVER_JOBS_PER_NETWORK_DAY`, `SERVER_JOBS_PER_NETWORK_HOUR` (none above 500) and
  `TRUSTED_PROXY_HOPS`.
  - Set them with `gcloud run services update <svc> --update-env-vars KEY=VALUE`. **Never
    `--set-env-vars`**: it replaces the whole set and removes `APP_ENV`. The service then no longer
    knows its environment and refuses every server job until `APP_ENV` is put back (it fails closed).
  - `TRUSTED_PROXY_HOPS=1` is for when a load balancer sits in front of Cloud Run (otherwise every
    visitor is counted as the balancer). Set it **only after** the service's ingress is restricted to
    the load balancer: while the `run.app` URL is still open (`INGRESS_TRAFFIC_ALL`), a caller there
    would choose the address that gets trusted and have as many identities as they like.
- First apply: `pubsub.googleapis.com` is new in `infra/bootstrap`, so apply the bootstrap root first.
  If the project already has a `(default)` Firestore database, import it instead of creating it:
  `terraform import google_firestore_database.default "projects/$GCP_PROJECT_ID/databases/(default)"`.
  If `budget_push_token` fails because Pub/Sub's service agent does not exist yet, apply again.
- **Try it on staging** (AC-1716). The status starts as paused until the first real reading arrives
  (it can take a few hours after the budget is attached):
  ```sh
  curl -s https://<staging>/api/server-tools                      # {"available":false,"reason":"paused"} at first
  curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<staging>/api/internal/budget   # 403: unsigned
  reading() { printf '{"budgetDisplayName":"test","costAmount":%s,"costIntervalStart":"%s","budgetAmount":1000,"budgetAmountType":"SPECIFIED_AMOUNT","currencyCode":"INR"}' "$1" "$(date -u +%Y-%m-01T00:00:00Z)"; }
  gcloud pubsub topics publish budget --message "$(reading 950)"   # within a minute: {"available":false,"reason":"budget",...}
  gcloud pubsub topics publish budget --message "$(reading 100)"   # back to {"available":true}
  ```
  A test reading reaches staging **and prod** (one topic) and counts like a real one until the next
  real reading replaces it, a few hours later. So the `reading 100` line opens prod's server tools too,
  even if the real spend is over 90%. Before server tools are live this does not matter; once they are,
  run this check only early in a month, or end it with a reading at the real spend.

## Deploys

| Workflow | Trigger | What it does |
|---|---|---|
| `deploy-staging.yml` | CI succeeded for a push to `main`; every Monday; manual (main only) | build `apps/web/Dockerfile` at the tested sha, push `web:<sha>`; build the worker image if `services/worker` changed or it is a new week (else re-tag the existing one; the weekly rebuild takes in Debian's security updates for LibreOffice) and the render image by the same rule (`.github/scripts/build-image.sh`); deploy `render-staging` (a failed renderer deploy does not stop the run: web addresses are switched off, the worker and the web service still go out, and the run fails at its last step) and `worker-staging` (a failed worker deploy stops here, before the web service); deploy `web-staging` with `APP_VERSION=<sha>` and `WORKER_URL`, smoke test `/api/health` (200 and matching version) |
| `deploy-prod.yml` | tag `v*` | require the tagged commit to be on `main` and `web:<sha>`, `worker:<sha>` and `render:<sha>` to exist (prod never builds), deploy `render-prod` (a failure switches web addresses off and fails the run at its last step, after everything else) and `worker-prod`, record the live revision, deploy `web-prod` with **0% traffic** tagged `candidate`, smoke test it, tag the image `web:<vX.Y.Z>`, shift 100% traffic, smoke test the live URL. If anything fails after the shift, traffic goes back to the recorded revision automatically. |

Terraform ignores the image, env vars, revision name, template labels/annotations
and the traffic split, so CI deploys and rollbacks are not reverted by the next
`terraform apply`. Because env is ignored, changing `APP_ENV` / `JOBS_BUCKET` later
means `gcloud run services update <svc> --update-env-vars ...` (or temporarily
removing `env` from `ignore_changes`).

## Rollback (one command)

```sh
gcloud run revisions list --service web-prod --region us-central1     # find the last good REV
gcloud run services update-traffic web-prod --region us-central1 --to-revisions=REV=100
```

A failed prod smoke test never receives traffic, so rollback is only needed for
problems found after the deploy job has finished (a failure during the job rolls back on its own).

## Cost estimate (monthly, idle to light traffic)

Prices for us-central1 (Tier 1), USD 1 ≈ INR 85.

| Item | Free tier | Expected use | Cost |
|---|---|---|---|
| Cloud Run (web, worker and renderer per env, request-based billing, min 0) | 180k vCPU-s, 360k GiB-s, 2M requests | idle: 0; light testing well inside free tier | ₹0 |
| Artifact Registry storage | 0.5 GB | three images: `web`, `worker` and `render`. Each keeps its last 10 versions (the web image its `v*` releases too). The worker and render images are rebuilt when `services/worker` changes and once a week, and a rebuild shares almost no layer with the one before (every build upgrades the Debian packages). Measured compressed, 6 Dec 2026: worker about 0.5 GB, render about 0.37 GB. So a few GB while the images are young, and once ten weekly rebuilds of each are kept about 5 GB for the worker and 3.7 GB for the renderer, at about ₹8.5 a GB-month | ₹0–25 at first; about ₹75 at ten kept versions of each (the renderer's share about ₹30). Keeping fewer versions of these two images is the way down |
| GCS jobs buckets (2) | 5 GB-month (US regions) | files live minutes to 2 hours, no soft delete | ₹0 |
| Worker (Cloud Run, 1 vCPU / 2 GiB, min 0) | shares Cloud Run's free tier | about 20 s a job, about ₹0.05; at the daily cap of 150 jobs about ₹8 a day before the free tier | ₹0–240, bounded by the daily cap and the hard stop |
| Renderer (Cloud Run, 1 vCPU / 2 GiB, min 0) | shares Cloud Run's free tier | a container start and a few seconds a job, about ₹0.05 with the worker's wait; a hostile page at most 60 s, about ₹0.30. Counted inside the same 150 jobs a day, not on top | ₹0 fixed; inside the worker's line above |
| Cloud Tasks, Cloud Scheduler | 1M task operations; 3 scheduler jobs | 2 queues, 2 scheduler jobs, 96 sweeps a day each | ₹0 |
| GCS state bucket | same | a few KB × ≤10 versions | ₹0 |
| Logging | 50 GiB ingest | far below | ₹0 |
| WIF, IAM, budgets, service accounts | free | | ₹0 |
| Pub/Sub (budget readings) | 10 GB | a few KB a day | ₹0 |
| Firestore, job documents (`jobs-<env>`) | none: a named database has no free tier | per job about 6 writes and one read per poll (every 1.5 s while it runs, about 15); at 150 jobs a day about 3k reads and 1k writes. Ids that are not jobs are capped at 10 reads a minute per visitor and instance (`job-api.ts`), so a script cannot run this up | under ₹1 |
| Firestore (reading + job counters) | 50k reads, 20k writes, 20k deletes a day | per admitted job up to 3 writes; per instance 1 read every 30 s and 1 a day for the day's key; a visitor past a limit is answered from memory (at most one write per instance, per visitor, per hour) | ₹0 |
| Egress | 1 GB/month free (North America) | light | ₹0–10 |
| **Total** | | | **~₹0–40 idle at first, up to about ₹90 idle once ten versions of the worker and render images are kept; with server tools at their daily cap every day up to about ₹300; the hard stop is at ₹900** |

Worst-case ceiling: max instances are capped (3 staging, 5 prod), the budget
alerts at ₹500 / ₹800 / ₹1000, and server tools stop by themselves at ₹900 (hard stop, above).
