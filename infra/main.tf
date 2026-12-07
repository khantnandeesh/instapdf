data "google_project" "this" {
  project_id = var.project_id
}

locals {
  environments = toset(["staging", "prod"])

  # Names are computed here (not read from resources) so the Cloud Run env var
  # and the bucket's CORS (which needs the service URL) don't form a cycle.
  jobs_bucket = { for env in local.environments : env => "${var.project_id}-jobs-${env}" }

  pool_path = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}"

  # Who may impersonate each deployer: staging = pushes to main,
  # prod = jobs in the GitHub "production" environment. The provider
  # condition only lets that environment through on v* tag refs, and the
  # environment's deployment rule (GitHub settings, see README) only admits
  # v* tags, so a workflow file edited on another ref can't reach prod.
  deployer_principal = {
    staging = "${local.pool_path}/attribute.ref/refs/heads/main"
    prod    = "${local.pool_path}/attribute.environment/production"
  }
}

# ---------------------------------------------------------------------------
# Artifact Registry
# ---------------------------------------------------------------------------
resource "google_artifact_registry_repository" "containers" {
  location      = var.region
  repository_id = "instapdf"
  format        = "DOCKER"
  description   = "InstaPDF container images (tagged with git sha; releases also with v*)."

  cleanup_policy_dry_run = false

  # Storage is the only idle cost here. KEEP wins over DELETE:
  # keep every release (tag v*), keep the 10 most recent versions,
  # delete anything else older than 7 days.
  cleanup_policies {
    id     = "keep-releases"
    action = "KEEP"
    condition {
      tag_state    = "TAGGED"
      tag_prefixes = ["v"]
    }
  }

  cleanup_policies {
    id     = "keep-recent-10"
    action = "KEEP"
    most_recent_versions {
      keep_count = 10
    }
  }

  cleanup_policies {
    id     = "delete-older-than-7d"
    action = "DELETE"
    condition {
      tag_state  = "ANY"
      older_than = "604800s"
    }
  }
}

# ---------------------------------------------------------------------------
# Jobs buckets (temporary user files for server-side tools), one per env
# ---------------------------------------------------------------------------
resource "google_storage_bucket" "jobs" {
  for_each = local.environments

  name     = local.jobs_bucket[each.key]
  location = var.region

  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = true

  # User files must not linger: no 7-day soft-delete copy.
  soft_delete_policy {
    retention_duration_seconds = 0
  }

  # BACKSTOP ONLY. GCS lifecycle ages are whole days (minimum 1), so this
  # deletes objects after >= 1 day, not 2 hours. Nothing writes here yet.
  # The <= 2 h guarantee must come from a scale-to-zero cleaner (Cloud
  # Scheduler every 15 min -> authenticated cleanup endpoint on the worker,
  # or a per-upload Cloud Tasks delete) that MUST ship with F6 (server
  # worker) before any upload code goes live.
  lifecycle_rule {
    condition {
      age = 1
    }
    action {
      type = "Delete"
    }
  }

  lifecycle_rule {
    condition {
      age = 1
    }
    action {
      type = "AbortIncompleteMultipartUpload"
    }
  }

  # Browser uploads/downloads via signed URLs, from this env's web origin only.
  cors {
    origin          = concat([google_cloud_run_v2_service.web[each.key].uri], var.extra_cors_origins[each.key])
    method          = ["GET", "PUT", "HEAD"]
    response_header = ["Content-Type", "Content-Length", "Content-Disposition"]
    max_age_seconds = 3600
  }
}

# ---------------------------------------------------------------------------
# Runtime identity, one per env
# ---------------------------------------------------------------------------
resource "google_service_account" "web_runtime" {
  for_each = local.environments

  account_id   = "web-runtime-${each.key}"
  display_name = "InstaPDF web ${each.key} (Cloud Run runtime)"
}

# Least privilege: object access on this env's jobs bucket only.
resource "google_storage_bucket_iam_member" "web_runtime_jobs" {
  for_each = local.environments

  bucket = google_storage_bucket.jobs[each.key].name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${google_service_account.web_runtime[each.key].email}"
}

# V4 signed URLs from Cloud Run have no private key: the SA signs via
# iamcredentials signBlob on itself.
resource "google_service_account_iam_member" "web_runtime_self_sign" {
  for_each = local.environments

  service_account_id = google_service_account.web_runtime[each.key].name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = "serviceAccount:${google_service_account.web_runtime[each.key].email}"
}

# ---------------------------------------------------------------------------
# Cloud Run: web-staging, web-prod
# ---------------------------------------------------------------------------
resource "google_cloud_run_v2_service" "web" {
  for_each = local.environments

  name                = "web-${each.key}"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = each.key == "prod"

  # Service-level scaling. The API always returns this block (min 0, manual 0)
  # even when unset, so declaring it keeps `terraform plan` free of a
  # perpetual diff. Min stays 0: scale to zero, no idle cost.
  scaling {
    min_instance_count = 0
  }

  template {
    service_account                  = google_service_account.web_runtime[each.key].email
    max_instance_request_concurrency = 80
    timeout                          = "60s"

    scaling {
      min_instance_count = 0 # scale to zero: no idle cost
      max_instance_count = var.web_max_instances[each.key]
    }

    containers {
      # Placeholder; CI deploys own the real image (see ignore_changes).
      image = "us-docker.pkg.dev/cloudrun/container/hello"

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
        cpu_idle          = true # CPU only during requests (request-based billing)
        startup_cpu_boost = false
      }

      # Set at creation. CI adds APP_VERSION with --update-env-vars, so env is
      # ignored below; see infra/README.md for changing these later.
      env {
        name  = "APP_ENV"
        value = each.key
      }
      env {
        name  = "JOBS_BUCKET"
        value = local.jobs_bucket[each.key]
      }

      startup_probe {
        http_get {
          path = "/api/health"
        }
        initial_delay_seconds = 0
        period_seconds        = 3
        timeout_seconds       = 2
        failure_threshold     = 10
      }
    }
  }

  lifecycle {
    # CI deploys own the image, revision name and APP_VERSION; rollbacks own
    # traffic. Terraform never sets revision/labels/annotations, so ignoring
    # them only suppresses drift from gcloud.
    ignore_changes = [
      template[0].containers[0].image,
      template[0].containers[0].env,
      template[0].revision,
      template[0].labels,
      template[0].annotations,
      traffic,
      client,
      client_version,
    ]
  }
}

resource "google_cloud_run_v2_service_iam_member" "web_public" {
  for_each = google_cloud_run_v2_service.web

  name     = each.value.name
  location = each.value.location
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# ---------------------------------------------------------------------------
# GitHub Actions -> GCP via Workload Identity Federation (no keys)
# ---------------------------------------------------------------------------
resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = "github"
  display_name              = "GitHub Actions"
}

resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "github-oidc"
  display_name                       = "GitHub OIDC"

  attribute_mapping = {
    "google.subject"                = "assertion.sub"
    "attribute.repository"          = "assertion.repository"
    "attribute.repository_id"       = "assertion.repository_id"
    "attribute.repository_owner_id" = "assertion.repository_owner_id"
    "attribute.ref"                 = "assertion.ref"
    # The claim only exists for jobs that declare an environment.
    "attribute.environment" = "has(assertion.environment) ? assertion.environment : \"\""
  }

  # Numeric ids survive repo renames/transfers and can't be squatted.
  # Only main (never as "production") and v* tags in the "production"
  # environment can get a token at all.
  attribute_condition = join(" && ", [
    "assertion.repository_id == \"${var.github_repository_id}\"",
    "assertion.repository_owner_id == \"${var.github_owner_id}\"",
    # Parenthesised so the || can't escape the id checks above.
    "(${join(" || ", [
      "(assertion.ref == \"refs/heads/main\" && (!has(assertion.environment) || assertion.environment != \"production\"))",
      "(assertion.ref.startsWith(\"refs/tags/v\") && has(assertion.environment) && assertion.environment == \"production\")",
    ])})",
  ])

  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_service_account" "deployer" {
  for_each = local.environments

  account_id   = "gh-deploy-${each.key}"
  display_name = "GitHub Actions deployer (${each.key})"
}

resource "google_service_account_iam_member" "deployer_wif" {
  for_each = local.environments

  service_account_id = google_service_account.deployer[each.key].name
  role               = "roles/iam.workloadIdentityUser"
  member             = local.deployer_principal[each.key]
}

# Deploy revisions and shift traffic on this env's service only.
resource "google_cloud_run_v2_service_iam_member" "deployer_run" {
  for_each = local.environments

  name     = google_cloud_run_v2_service.web[each.key].name
  location = google_cloud_run_v2_service.web[each.key].location
  role     = "roles/run.developer"
  member   = "serviceAccount:${google_service_account.deployer[each.key].email}"
}

# Read-only project view so gcloud can poll operations and list revisions.
resource "google_project_iam_member" "deployer_run_viewer" {
  for_each = local.environments

  project = var.project_id
  role    = "roles/run.viewer"
  member  = "serviceAccount:${google_service_account.deployer[each.key].email}"
}

# Staging pushes images; prod adds release tags. Scoped to the one repository.
resource "google_artifact_registry_repository_iam_member" "deployer_push" {
  for_each = local.environments

  location   = google_artifact_registry_repository.containers.location
  repository = google_artifact_registry_repository.containers.name
  role       = "roles/artifactregistry.writer"
  member     = "serviceAccount:${google_service_account.deployer[each.key].email}"
}

# Deploying a revision that runs as the env's runtime SA requires actAs on it only.
resource "google_service_account_iam_member" "deployer_acts_as_runtime" {
  for_each = local.environments

  service_account_id = google_service_account.web_runtime[each.key].name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.deployer[each.key].email}"
}

# ---------------------------------------------------------------------------
# Budget: INR 1000/month, alerts at 50/80/100%, and the hard stop's signal
# ---------------------------------------------------------------------------
resource "google_billing_budget" "monthly" {
  count = var.billing_account_id == "" ? 0 : 1

  billing_account = var.billing_account_id
  display_name    = "instapdf-monthly-inr-${var.budget_inr}"

  budget_filter {
    projects = ["projects/${data.google_project.this.number}"]
  }

  amount {
    specified_amount {
      currency_code = "INR"
      units         = tostring(var.budget_inr)
    }
  }

  threshold_rules {
    threshold_percent = 0.5
  }
  threshold_rules {
    threshold_percent = 0.8
  }
  threshold_rules {
    threshold_percent = 1.0
  }
  # Early warning before the money is actually spent.
  threshold_rules {
    threshold_percent = 1.0
    spend_basis       = "FORECASTED_SPEND"
  }

  # The hard stop's signal: the month's spend, published several times a day
  # whether a threshold was crossed or not. Billing admins keep their emails.
  all_updates_rule {
    pubsub_topic   = google_pubsub_topic.budget.id
    schema_version = "1.0"
  }

  depends_on = [google_pubsub_topic_iam_member.budget_publisher]
}

# ---------------------------------------------------------------------------
# Budget hard stop (backlog Q3): budget -> Pub/Sub -> each web service
# ---------------------------------------------------------------------------
# Cloud Billing publishes the spend to the topic. A push subscription per env
# delivers it to that env's web service (/api/internal/budget), which stores it
# in Firestore; the server tools' gate reads it before every job and refuses
# jobs from 90% of the budget. No reading for 48 hours also means "paused", so
# removing any piece below switches server tools off, never on.
# Cost: a few deliveries a day to a scale-to-zero service; inside every free tier.
resource "google_pubsub_topic" "budget" {
  name = "budget"

  message_retention_duration = "86400s"
}

# Cloud Billing's own publisher. Granted here so the budget can be attached by
# an identity that is not a Pub/Sub admin.
resource "google_pubsub_topic_iam_member" "budget_publisher" {
  topic  = google_pubsub_topic.budget.id
  role   = "roles/pubsub.publisher"
  member = "serviceAccount:billing-budget-alert@system.gserviceaccount.com"
}

# Signs the deliveries and has no role anywhere: the web service checks that a
# delivery was signed as this account, for its own env's audience
# (apps/web/src/lib/server-tools/push-auth.ts). The name is fixed there.
resource "google_service_account" "budget_push" {
  account_id   = "budget-push"
  display_name = "Signs budget deliveries from Pub/Sub to the web services"
}

# Pub/Sub's service agent mints the tokens. If this fails on a first apply
# because the agent does not exist yet, apply again: enabling the Pub/Sub API
# creates it shortly after.
resource "google_service_account_iam_member" "budget_push_token" {
  service_account_id = google_service_account.budget_push.name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = "serviceAccount:service-${data.google_project.this.number}@gcp-sa-pubsub.iam.gserviceaccount.com"
}

resource "google_pubsub_subscription" "budget_web" {
  for_each = local.environments

  # The web service checks this name too.
  name  = "budget-web-${each.key}"
  topic = google_pubsub_topic.budget.id

  ack_deadline_seconds       = 20
  message_retention_duration = "86400s" # a newer reading replaces an older one

  # Never expires for lack of activity.
  expiration_policy {
    ttl = ""
  }

  retry_policy {
    minimum_backoff = "10s"
    maximum_backoff = "600s"
  }

  push_config {
    push_endpoint = "${google_cloud_run_v2_service.web[each.key].uri}/api/internal/budget"

    oidc_token {
      service_account_email = google_service_account.budget_push.email
      audience              = "instapdf-budget-${each.key}"
    }
  }

  depends_on = [google_service_account_iam_member.budget_push_token]
}

# ---------------------------------------------------------------------------
# Firestore: the budget reading and the daily job counters (free tier)
# ---------------------------------------------------------------------------
# One database for both envs (only the default database has a free tier);
# each env keeps to its own documents under env/<env>/.
resource "google_firestore_database" "default" {
  name        = "(default)"
  location_id = var.region
  type        = "FIRESTORE_NATIVE"

  # Counters only; nothing here is worth a paid backup.
  point_in_time_recovery_enablement = "POINT_IN_TIME_RECOVERY_DISABLED"
  delete_protection_state           = "DELETE_PROTECTION_ENABLED"
  deletion_policy                   = "ABANDON"
}

# Counters and each day's address-hashing salt delete themselves: `expireAt` is
# one day after their day ends (apps/web/src/lib/server-tools/limits.ts). Not
# indexed: nothing queries it, and an index on a timestamp only adds write cost.
resource "google_firestore_field" "limits_ttl" {
  database   = google_firestore_database.default.name
  collection = "limits"
  field      = "expireAt"

  ttl_config {}
  index_config {}
}

# Project-wide by necessity: Firestore has no per-document IAM. The service
# only ever touches env/<its env>/ (firestore-store.ts).
resource "google_project_iam_member" "web_runtime_firestore" {
  for_each = local.environments

  project = var.project_id
  role    = "roles/datastore.user"
  member  = "serviceAccount:${google_service_account.web_runtime[each.key].email}"
}

# ---------------------------------------------------------------------------
# Fonts bucket: the open-licence font library (F24), public and read-only
# ---------------------------------------------------------------------------
# One bucket for staging and prod: the files are content-addressed and the same
# for both. The site passes /fonts/lib/* through to it (apps/web/next.config.ts),
# so browsers only ever talk to our own address. Same region as Cloud Run, so the
# bucket -> Cloud Run hop is free; storage is about 3 GB (a few rupees a month).
# Nothing a user uploads ever goes here: the only writer is the publish workflow.
resource "google_storage_bucket" "fonts" {
  name     = "${var.project_id}-fonts"
  location = var.region

  uniform_bucket_level_access = true
  # Public on purpose (see the allUsers binding below).
  public_access_prevention = "inherited"
  force_destroy            = false

  # Every object can be rebuilt from the catalogues; no paid 7-day copies.
  soft_delete_policy {
    retention_duration_seconds = 0
  }

  lifecycle_rule {
    condition {
      age = 1
    }
    action {
      type = "AbortIncompleteMultipartUpload"
    }
  }
}

# Read objects by name; no listing (objectViewer on allUsers would allow it).
resource "google_storage_bucket_iam_member" "fonts_public_read" {
  bucket = google_storage_bucket.fonts.name
  role   = "roles/storage.legacyObjectReader"
  member = "allUsers"
}

# The publish workflow's identity: writes to this bucket and nothing else.
resource "google_service_account" "fonts_publisher" {
  account_id   = "gh-fonts-publish"
  display_name = "GitHub Actions font library publisher"
}

resource "google_storage_bucket_iam_member" "fonts_publisher_write" {
  bucket = google_storage_bucket.fonts.name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${google_service_account.fonts_publisher.email}"
}

# Only workflows on main can act as the publisher (same rule as the staging deployer).
resource "google_service_account_iam_member" "fonts_publisher_wif" {
  service_account_id = google_service_account.fonts_publisher.name
  role               = "roles/iam.workloadIdentityUser"
  member             = local.deployer_principal["staging"]
}

# ---------------------------------------------------------------------------
# Server tools (F14): worker, job queue, sweep. Spec: docs/specs/f14-word-to-pdf.md
# ---------------------------------------------------------------------------
# web-<env>  -> Cloud Tasks queue jobs-<env> (at most var.worker_pool at a time)
#            -> worker-<env> (private, one job per instance, scale to zero)
# Cloud Scheduler -> web-<env> /api/internal/jobs/sweep every 15 minutes.
# Everything here costs nothing while idle.

# Job documents live in a database of their own per env, so the worker, the one
# process that opens strangers' files, can be given that database and nothing
# else: not the budget reading, the limit counters or the other env's jobs.
# A named database has no free tier; at the site's daily job limit this is a
# few thousand operations a day, well under ₹1 a month.
resource "google_firestore_database" "jobs" {
  for_each = local.environments

  name        = "jobs-${each.key}"
  location_id = var.region
  type        = "FIRESTORE_NATIVE"

  point_in_time_recovery_enablement = "POINT_IN_TIME_RECOVERY_DISABLED"
  delete_protection_state           = "DELETE_PROTECTION_DISABLED"
}

resource "google_firestore_field" "jobs_ttl" {
  for_each = local.environments

  database   = google_firestore_database.jobs[each.key].name
  collection = "jobs"
  field      = "expireAt"

  # Job documents delete themselves a day after they were made.
  ttl_config {}
  index_config {}
}

# The place in line: how many jobs are queued before this one.
resource "google_firestore_index" "jobs_queue" {
  for_each = local.environments

  database   = google_firestore_database.jobs[each.key].name
  collection = "jobs"

  fields {
    field_path = "state"
    order      = "ASCENDING"
  }
  fields {
    field_path = "queuedAt"
    order      = "ASCENDING"
  }
}

resource "google_service_account" "worker_runtime" {
  for_each = local.environments

  account_id   = "worker-runtime-${each.key}"
  display_name = "InstaPDF worker ${each.key} (Cloud Run runtime)"
}

# The worker reads uploads and writes results in its env's jobs bucket only.
resource "google_storage_bucket_iam_member" "worker_runtime_jobs" {
  for_each = local.environments

  bucket = google_storage_bucket.jobs[each.key].name
  role   = "roles/storage.objectUser"
  member = "serviceAccount:${google_service_account.worker_runtime[each.key].email}"
}

# Job documents: its own env's jobs database only (the condition), never the
# default database with the budget reading and the limit counters.
resource "google_project_iam_member" "worker_runtime_firestore" {
  for_each = local.environments

  project = var.project_id
  role    = "roles/datastore.user"
  member  = "serviceAccount:${google_service_account.worker_runtime[each.key].email}"

  condition {
    title       = "jobs-${each.key}-database-only"
    description = "The worker reads and writes job documents in its env's database and nothing else."
    expression  = "resource.name == \"projects/${var.project_id}/databases/${google_firestore_database.jobs[each.key].name}\""
  }
}

resource "google_cloud_run_v2_service" "worker" {
  for_each = local.environments

  name     = "worker-${each.key}"
  location = var.region
  # Reachable only with an identity token of an allowed caller (the binding
  # below): there is no allUsers here, so the public internet gets 403.
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = each.key == "prod"

  scaling {
    min_instance_count = 0
  }

  template {
    service_account = google_service_account.worker_runtime[each.key].email
    # One conversion per instance: LibreOffice gets the whole CPU and one
    # stranger's file never shares a process with another's.
    max_instance_request_concurrency = 1
    # The conversion's own limit is 120 s; the rest is download, upload and start-up.
    timeout = "300s"

    scaling {
      min_instance_count = 0
      max_instance_count = var.worker_pool
    }

    containers {
      # Placeholder; CI deploys own the real image (see ignore_changes).
      image = "us-docker.pkg.dev/cloudrun/container/hello"

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "2Gi"
        }
        cpu_idle          = true # CPU only during requests
        startup_cpu_boost = true # LibreOffice's first start is the slow part
      }

      env {
        name  = "APP_ENV"
        value = each.key
      }
      env {
        name  = "JOBS_BUCKET"
        value = local.jobs_bucket[each.key]
      }

      startup_probe {
        http_get {
          path = "/health"
        }
        initial_delay_seconds = 0
        period_seconds        = 3
        timeout_seconds       = 2
        failure_threshold     = 20
      }
    }
  }

  lifecycle {
    ignore_changes = [
      template[0].containers[0].image,
      template[0].containers[0].env,
      template[0].containers[0].startup_probe,
      template[0].revision,
      template[0].labels,
      template[0].annotations,
      traffic,
      client,
      client_version,
    ]
  }
}

# The one identity allowed to call the worker and the sweep: Cloud Tasks and
# Cloud Scheduler sign their calls as it. It has no other role. The name is
# fixed in apps/web/src/lib/server-tools/job-queue.ts.
resource "google_service_account" "jobs_invoker" {
  account_id   = "jobs-invoker"
  display_name = "Signs job deliveries to the workers and the sweep calls"
}

resource "google_cloud_run_v2_service_iam_member" "worker_invoker" {
  for_each = google_cloud_run_v2_service.worker

  name     = each.value.name
  location = each.value.location
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.jobs_invoker.email}"
}

# The wake (docs/specs/f14-word-to-pdf.md §4): the web service calls its own env's
# worker, as itself, when a visitor is about to send a file, so the container is
# up before the job. The worker stays private: still no allUsers. This also lets
# the web service reach /run, which gives it nothing new: /run only acts on a
# queued job in the env's store, and the web service is what creates those.
resource "google_cloud_run_v2_service_iam_member" "worker_invoker_web" {
  for_each = google_cloud_run_v2_service.worker

  name     = each.value.name
  location = each.value.location
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.web_runtime[each.key].email}"
}

resource "google_cloud_tasks_queue" "jobs" {
  for_each = local.environments

  name     = "jobs-${each.key}"
  location = var.region

  rate_limits {
    # The pool: never more jobs at once than the worker has instances.
    max_concurrent_dispatches = var.worker_pool
    max_dispatches_per_second = 5
  }

  retry_config {
    # The worker answers 200 for a document it cannot convert. Only our own
    # faults are retried, and on the third try the worker fails the job.
    max_attempts  = 3
    min_backoff   = "5s"
    max_backoff   = "30s"
    max_doublings = 2
  }
}

# The web service adds tasks to its env's queue and takes them out on Cancel.
resource "google_cloud_tasks_queue_iam_member" "web_enqueue" {
  for_each = local.environments

  name     = google_cloud_tasks_queue.jobs[each.key].name
  location = var.region
  role     = "roles/cloudtasks.enqueuer"
  member   = "serviceAccount:${google_service_account.web_runtime[each.key].email}"
}

resource "google_cloud_tasks_queue_iam_member" "web_dequeue" {
  for_each = local.environments

  name     = google_cloud_tasks_queue.jobs[each.key].name
  location = var.region
  role     = "roles/cloudtasks.taskDeleter"
  member   = "serviceAccount:${google_service_account.web_runtime[each.key].email}"
}

# A task that carries the invoker's identity may only be created by someone
# allowed to act as the invoker.
resource "google_service_account_iam_member" "web_acts_as_invoker" {
  for_each = local.environments

  service_account_id = google_service_account.jobs_invoker.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.web_runtime[each.key].email}"
}

# Charter rule 5: nothing a visitor uploaded lives past 2 hours. Every 15
# minutes the web service deletes the files of jobs older than 1 h 45 min.
resource "google_cloud_scheduler_job" "jobs_sweep" {
  for_each = local.environments

  name             = "jobs-sweep-${each.key}"
  region           = var.region
  schedule         = "*/15 * * * *"
  time_zone        = "Etc/UTC"
  attempt_deadline = "60s"

  retry_config {
    retry_count = 1
  }

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.web[each.key].uri}/api/internal/jobs/sweep"

    oidc_token {
      service_account_email = google_service_account.jobs_invoker.email
      # Checked by the web service (apps/web/src/app/api/internal/jobs/sweep/route.ts).
      audience = "instapdf-jobs-${each.key}"
    }
  }
}

# CI deploys the worker like it deploys the web service.
resource "google_cloud_run_v2_service_iam_member" "deployer_run_worker" {
  for_each = local.environments

  name     = google_cloud_run_v2_service.worker[each.key].name
  location = google_cloud_run_v2_service.worker[each.key].location
  role     = "roles/run.developer"
  member   = "serviceAccount:${google_service_account.deployer[each.key].email}"
}

resource "google_service_account_iam_member" "deployer_acts_as_worker" {
  for_each = local.environments

  service_account_id = google_service_account.worker_runtime[each.key].name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.deployer[each.key].email}"
}

# ---------------------------------------------------------------------------
# The renderer (F14 HTML to PDF, a web address as the source).
# Spec: docs/specs/f14-html-to-pdf.md §3.2
# ---------------------------------------------------------------------------
# worker-<env> -> render-<env> (private, one job per container life, scale to zero)
#
# The one place where a stranger's scripts run, in a Chromium without a sandbox.
# So it is given nothing: its account is in NO role binding (not on the project,
# not on the bucket, not on a database), the service has no VPC access (there is
# no private network behind it), and its environment holds no bucket and no
# database name. Its identity token opens nothing of ours.
# No NAT, no VPC connector and no fixed address: each would cost money every
# month and adds nothing once the account has no role.
# Cost: nothing while idle; a job is a few seconds of 1 vCPU and 2 GiB.

# Never add this account as a `member` anywhere. infra/check_render.py (CI) fails if it is.
resource "google_service_account" "render_runtime" {
  for_each = local.environments

  account_id   = "render-runtime-${each.key}"
  display_name = "InstaPDF renderer ${each.key} (Cloud Run runtime, no roles)"
}

resource "google_cloud_run_v2_service" "render" {
  for_each = local.environments

  name     = "render-${each.key}"
  location = var.region
  # Reachable only with an identity token of an allowed caller (the bindings
  # below): there is no allUsers here, so the public internet gets 403.
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = each.key == "prod"

  scaling {
    min_instance_count = 0
  }

  template {
    service_account = google_service_account.render_runtime[each.key].email
    # One page per container: the process ends after its one job
    # (services/worker/app/render.py), and Cloud Run starts a fresh one.
    max_instance_request_concurrency = 1
    # The job's own limit is 60 s and the worker waits 75 s.
    timeout = "90s"
    # Second generation: a full Linux kernel. Whether Chromium's own sandbox can
    # start there is tried on staging (spec AC-1885).
    execution_environment = "EXECUTION_ENVIRONMENT_GEN2"

    scaling {
      min_instance_count = 0
      max_instance_count = var.worker_pool
    }

    containers {
      # Placeholder; CI deploys own the real image (see ignore_changes).
      image = "us-docker.pkg.dev/cloudrun/container/hello"

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "2Gi"
        }
        cpu_idle          = true # CPU only during requests
        startup_cpu_boost = true # every job is a cold start: Chromium's first run is the slow part
      }

      # The whole environment at creation. The deploy adds APP_VERSION and
      # SITE_HOSTS (our own public host names): no bucket, no database, no key.
      env {
        name  = "APP_ENV"
        value = each.key
      }

      startup_probe {
        http_get {
          path = "/health"
        }
        initial_delay_seconds = 0
        # Asked every second (as the deploy sets it): a container is ready the
        # moment its warm-up is over, and every job waits for one.
        period_seconds    = 1
        timeout_seconds   = 1
        failure_threshold = 60
      }
    }
  }

  lifecycle {
    ignore_changes = [
      template[0].containers[0].image,
      template[0].containers[0].env,
      template[0].containers[0].startup_probe,
      template[0].revision,
      template[0].labels,
      template[0].annotations,
      traffic,
      client,
      client_version,
    ]
  }
}

# The worker makes the one call a job needs (POST /render), as itself.
resource "google_cloud_run_v2_service_iam_member" "render_invoker_worker" {
  for_each = google_cloud_run_v2_service.render

  name     = each.value.name
  location = each.value.location
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.worker_runtime[each.key].email}"
}

# The wake: the web service starts its env's renderer when the address dialog
# opens (GET /health, nothing of the visitor's). This also lets the web service
# reach /render, which gives it nothing: what comes back is a public page.
resource "google_cloud_run_v2_service_iam_member" "render_invoker_web" {
  for_each = google_cloud_run_v2_service.render

  name     = each.value.name
  location = each.value.location
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.web_runtime[each.key].email}"
}

# CI deploys the renderer like it deploys the worker: revisions on this
# service only, and leave to run them as the renderer's (role-less) account.
resource "google_cloud_run_v2_service_iam_member" "deployer_run_render" {
  for_each = local.environments

  name     = google_cloud_run_v2_service.render[each.key].name
  location = google_cloud_run_v2_service.render[each.key].location
  role     = "roles/run.developer"
  member   = "serviceAccount:${google_service_account.deployer[each.key].email}"
}

resource "google_service_account_iam_member" "deployer_acts_as_render" {
  for_each = local.environments

  service_account_id = google_service_account.render_runtime[each.key].name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.deployer[each.key].email}"
}
