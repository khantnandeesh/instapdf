# F14: Word to PDF (the first server tool)

Reference page: `docs/discovery/pages/word-to-pdf.md`. Route: `/word-to-pdf`. This is the first tool that runs on our servers, so it also brings the worker, the job API and the free queue that every later server tool reuses (HTML to PDF next). A browser cannot lay out a Word document faithfully; LibreOffice on the server can (CLAUDE.md rule 4 names Office conversion as server work).

Screens: the shared tool layout (F25), files view, no options. Nothing new to draw: the picker card, one file tile, the action pill with its upload, queue and work phases (F25 §6) and the shared result card with the PDF in the viewer.

## 1. What the tool does

- Takes one document per task: `.docx`, `.doc`, `.odt` or `.rtf`, up to **100 MB**.
- **No options, so nothing to press** (key checks run 1, M5): the conversion starts as soon as one accepted file is added. Two actions in all: choose the file, download the PDF. This is a property of the tool's config, not of this page (`autoStart` in its registry entry, read by the shared server tool, `ServerConvertTool` and `lib/jobs/auto-start.ts`): a server tool with no options sets it and starts on the file, and one with options (HTML to PDF) keeps its button. What it never does: start on a refused file (wrong type, over the size limit: nothing is sent); start while server tools are paused (the button waits with the reason, as before); start the same file twice. Only a new file starts a run, so after Cancel, a failure, "Back to editing" or "Start over" nothing starts by itself: the file is there with **Convert to PDF** to press, and a visitor's 6 an hour are spent only on files they chose. Cancel works from the first frame, as for a pressed run.
- The file is uploaded, converted with LibreOffice and comes back as `<name>.pdf`. The result card previews it and offers the download.
- Fonts: the worker carries metric-compatible open fonts for the usual Office faces (Carlito for Calibri, Caladea for Cambria, Liberation for Arial, Times New Roman and Courier New) and Noto for other scripts, so line and page breaks stay where Word put them.
- **Privacy, said plainly on the page:** this tool uploads the file. The upload is deleted as soon as it is converted, the PDF within 2 hours, or at once on Cancel. Links and pictures a document points to on the internet are not fetched, and macros never run.
- Limits (Q3 gate): 6 conversions an hour and 20 a day per visitor, and the site-wide daily cap. When server tools are paused or a limit is reached, the page says so with the gate's own words, before the upload where it can (`GET /api/server-tools`).
- After a failure the status line says what happened (the same words as the notice), never the last progress words. Where the same file would fail the same way again (password-protected, not a document, over the time limit, or refused by the job API as the wrong type or too large), the main button is **Replace file**, which opens the file chooser (the toolbar's Replace file picker) and puts the chosen file in the failed one's place; "Try again" stays for failures a second try can fix (ours, the connection, a limit).
- Errors, in our words: not a Word document ("This file couldn't be read as a document. Check that it opens in Word, then try again."), password-protected ("This document is password-protected. Remove the password in Word, then try again."), too slow, over 120 s ("This document took too long to convert. Try a smaller file."), our fault ("The conversion failed on our side and your file was deleted. Please try again.").

Where we differ from the reference: its free tier takes 50 MB and 3 tasks an hour, then asks for payment. Ours takes 100 MB and 6 an hour, never asks for payment, shows a live place in line instead of "too many attempts", and says when the upload is deleted.

Not in this version: several files in one task, `.xlsx`/`.pptx`, a page limit (the 120 s limit bounds the work), and PDF to Word (no good permissive engine).

## 2. The queue (owner's model, docs/process/mission.md)

- A fixed pool: **2 conversions at a time** per environment (Cloud Tasks queue `jobs-<env>`, at most 2 dispatches at once; worker service `worker-<env>`, at most 2 instances, one job each, scale to zero).
- When the pool is busy the job waits and the pill shows the live position, "#3 in line", with the estimate the job API gives (`etaSeconds`: the position and 20 s a job), in honest words: seconds under a minute ("About 20 sec"), whole minutes from there ("About 2 min"). Cancel leaves the queue and deletes the upload at once.

## 3. How a job runs

```
browser ── POST /api/jobs/wake ────────> web: limits (§4) → GET worker /health as itself: the container starts and warms
browser ── POST /api/jobs ─────────────> web: gate (Q3) → job document → upload session
browser ── PUT bytes ──────────────────> Cloud Storage (straight to the bucket, one object, exact size)
browser ── POST /api/jobs/{id}/start ──> web: checks the object → state queued → Cloud Task
Cloud Tasks ── POST /run {env,id} ─────> worker (private): working → LibreOffice → PDF to the bucket → done, upload deleted
browser ── GET /api/jobs/{id} (poll) ──> web: queued (position, estimate) | working | done | failed (message, code)
browser ── GET /api/jobs/{id}/result ──> web streams the PDF from the bucket
```

**Job API** (same origin; the job id is 128 random bits and is the only key to the job):

| Call | Answer |
|---|---|
| `POST /api/jobs` `{ tool, options, files: [{ name, size, type }] }` | `201 { id, uploads: [{ url }] }`, one per file in order. Refusals: the gate's `429`/`503` `{ code, message, retryAt? }`; `400 { code: "invalid", message }`; `413 { code: "too-large", message }`; `415 { code: "type", message }` |
| `PUT {uploads[i].url}` (to `storage.googleapis.com`) | the file's bytes, with upload progress |
| `POST /api/jobs/{id}/start` | `204`; `409 { code: "upload", message }` when the bytes are not there |
| `GET /api/jobs/{id}` | `{ state: "queued", position, etaSeconds }`, `{ state: "working" }`, `{ state: "done", url: "/api/jobs/{id}/result", name }`, `{ state: "failed", message, code? }` (`code` is the job's error code, below); `404` once cancelled or deleted |
| `GET /api/jobs/{id}/result` | the PDF, `Content-Disposition: attachment` with the name |
| `DELETE /api/jobs/{id}` | `204`: out of the queue, conversion stopped, every object deleted |

**Job document** `env/<env>/jobs/<id>` in the Firestore database `jobs-<env>`, shared by web and worker:

| Field | Set by | Meaning |
|---|---|---|
| `tool` | web | `word-to-pdf` |
| `state` | both | `uploading` → `queued` → `working` → `done` \| `failed`; `cancelled` from any |
| `createdAt`, `queuedAt`, `startedAt`, `finishedAt` | both | timestamps |
| `input` `{ object, name, size }` | web | `object` is `jobs/<id>/in` in the jobs bucket |
| `output` `{ object, name, size }` | worker | `object` is `jobs/<id>/out` |
| `error` `{ code, message }` | worker | `message` is shown as it is; `code` is `unreadable`, `password`, `timeout` or `internal` |
| `attempt` | worker | which delivery of the task holds the job, so a retry can take over from a crashed try |
| `deleteAt` | web | created + 1 h 45 min: the sweep deletes the job's objects after this |
| `expireAt` | web | created + 1 day: Firestore's TTL deletes the document |

**How often the page asks** (key checks run 1, G-4: a 2.5 s conversion was seen up to 1.5 s late). Behind others in line: every 1.5 s, as before. First in line, or being converted, the end may be moments away: every 375 ms at first, then after an eighth of the time spent in that step so far, back to every 1.5 s from 12 s on. So the end of a conversion is seen within 375 ms, or within an eighth of the time it took, and a job costs at most about 22 more status calls in all (11 for each of the two steps) than before, however long it waits. "Done" then shows for the 250 ms the motion rules ask (motion.md T11) and the result takes 120 ms to come in (T12); nothing else is held.

**Worker** (`services/worker`, Python 3.12 + FastAPI, private Cloud Run service; only the queue's service account and, for the wake of §4, its own environment's web service may call it): `POST /run { env, id }`. It converts only a job in state `queued`, moves it to `working` in one guarded write (two deliveries of one task cannot both run it), checks for `cancelled` while converting and stops, writes the PDF, sets `done` and deletes the upload. A document it cannot convert is `failed` with the words above and answers 200; only our own faults answer 500, which Cloud Tasks retries (3 tries, then `failed`). `GET /health` for the startup probe. One converter per tool, behind one interface, so HTML to PDF adds a converter and nothing else.

**One document per policy.** The upload goes from the browser straight to the bucket, so a server tool's page carries a wider `connect-src` than every other page. A Content Security Policy is fixed when a document loads, and in-site transitions keep the document. So links to a server tool are plain links (`ToolLink`), the page loads itself again if it was reached by a transition, every in-site link on it is a full load, Back and Forward load the page they land on, and the "Leave this tool?" dialog leaves by a full load, a page taken down by the router from code loads the next address whole, and the result card offers no "continue with" (that hand-over is in memory and would open a browser tool under this page's policy). Known limit: to carry a converted PDF on to another tool, download it and add it there.

**Deletion (charter rule 5: within 2 hours).** Three layers: the upload is deleted when the conversion ends; Cancel deletes everything at once; a sweep every 15 minutes (Cloud Scheduler → `POST /api/internal/jobs/sweep`) deletes the objects of every job past `deleteAt`, so nothing lives past 2 hours. The bucket's 1-day lifecycle rule stays as the last backstop.

**Safety.** LibreOffice runs headless with macros off, link updates off and untrusted links blocked, as an unprivileged user, in a fresh profile and directory per job, with a 120 s limit and one job per instance. The file's kind is read from its content, not its name, and LibreOffice is held to that one import filter. Known limits, accepted for this version: the worker image is rebuilt with Debian's security updates at least weekly on staging, but prod runs the image of its last release, so a release is cut (with the owner's go) whenever LibreOffice gets a security update that matters and at least monthly; the worker has ordinary internet access (the settings stop LibreOffice fetching, no firewall rule backs them up), and a document built to exhaust memory takes its instance down and fails after three tries. Job documents live in a Firestore database of their own per environment (`jobs-<env>`), and the worker's account can touch only that database and its own bucket: not the budget reading, the limit counters or the other environment. Uploads are named by us (`jobs/<id>/in`), never by the visitor.

**Cost.** One conversion is about 20 s of 1 vCPU and 2 GiB, about ₹0.05. The Q3 gate caps the day at 150 jobs and stops everything at 90% of the budget. The stop also empties the pool: a paused gate admits no job, so nothing reaches the queue or the worker.

## 4. Waking the worker (key checks run 2, G-3)

The worker scales to zero and stays that way (charter rule 5). Measured on staging: the first conversion after an idle hour took 16.65 s, of which 7.4 s was waiting for a container and 6.3 s converting (LibreOffice's first start in a new container), against 4.6 s on a running worker. Two parts close the gap; neither adds an always-on instance.

**The container warms itself** (`services/worker/app/warmup.py`). When it starts, and side by side, each converter converts a one-line sample of ours through the same call a job uses (the same fresh profile, arguments and environment), and the Google clients are imported. `/health` answers 503 until that is over, at most 25 s (the parts took up to 9.7 s on staging), and Cloud Run sends a container nothing before its startup probe passes: no job runs beside the warm-up, and none meets a toolchain that has not started once. The probe asks every second (it was every 3 s), so readiness is seen within 1 s. The warm-up has no job store and no bucket, counts as no job, and leaves no process and no file; if a part fails, the first job starts cold, as before. Why at the start and not on the wake call: the worker has CPU only while it starts or answers a request, and takes one request at a time, so a warm-up tied to a held request would either block the job behind it or send it to a second, cold container. The price: a container started by a job with no wake before it is ready later by the warm-up's length. A Word job would have paid that first start itself; an HTML job waits a few seconds for LibreOffice that it does not need.

**The page says a file is coming** (`POST /api/jobs/wake`, one function for every server tool: `lib/jobs/wake.ts`, reached through `ServerConvertTool`). It is sent at the first real sign of a file: the file chooser opening, a drag coming in, or a file being accepted (pasted code, a cloud pick). So the container starts while the visitor picks the file and the upload runs. Not on page load and not on a click elsewhere; not while server tools are paused; at most once a minute for a page. The call has no body and no header of ours: no file, no file name, no options, no browser key. Its answer is not read, and a wake that fails, is refused or never arrives changes nothing the visitor sees. The code is in the job client's lazy part, so no page's first load grows and browser tools' pages never hold it; it goes to our own origin, so every policy stays as it is.

**What the web service does with it** (`lib/server-tools/wake.ts`): one `GET` to the worker's `/health`, signed with the web service's own identity token for that worker (the worker stays private; the web service's account gets `run.invoker` on its own environment's worker, which gives it nothing new: `/run` only acts on a queued job in the store, and the web service creates those). It waits 1 s for the answer and answers the page whatever happens; the call itself stays open up to 30 s, long enough for a container to start.

**Limits, none of which a caller can move** (the browser's key plays no part; the address is the one Google's front end saw):

| Check, in this order | Result |
|---|---|
| Not from our own origin | 403 |
| More than 6 a minute from one address, on one instance | 429, from memory: no read, no write |
| Server tools paused (the budget stop, a switch, no reading, a store that cannot be read) | 503, nothing called |
| This instance knows a job from this address would be refused (the network's hour or day, the site's day) | 429, nothing called |
| The worker was called in the last 20 s by this instance, for anyone | 204, nothing called: it is awake |
| One address has caused 6 calls to the worker this hour (per instance, from memory). This slows one source down; it does not stop a patient one from using much of the site's day, and what that costs other visitors is the head start, never money | 429, nothing called |
| The site's 150 wakes for the day are used (one atomic count in the store, like the job counters; a count that cannot be written means no call) | 429, nothing called, and nothing more is written that day |
| Otherwise | the worker is called once; 204 |

The worker's pool (`var.worker_pool`, 2) bounds containers as before: a wake can start one, never a third.

**What a flood can cost, at worst.** A wake that reaches a running container costs one request of under 100 ms of 1 vCPU and 2 GiB: about ₹0.0003. A wake that starts a container costs its start and warm-up, at most about 30 s with the start-up CPU boost (2 vCPU, 2 GiB; about 5 s to start and the 25 s the warm-up may take): about ₹0.14, typically half that (15 s measured on staging: about ₹0.07). So the ceiling is **150 wakes a day (one for each of the site's 150 jobs), each a cold start run to its limit: about ₹20 a day, about ₹600 a month** (with every one of the site's 150 jobs a day beside it, about ₹825 of the ₹1000 budget, with the stop at 90% behind it), whatever is sent and from however many addresses. That ceiling cannot be reached in practice: a container that has answered stays for about 15 minutes, and a flood keeps them awake, which is the cheap case (150 warm calls: about ₹0.05). The same ₹20 is what 150 real visitors each arriving to a sleeping worker would cost. Behind it stand the budget stop (a paused gate wakes nothing) and Cloud Run's free tier, which covers this use in an ordinary month. The web service's own cost is that of any request to the site: past 6 a minute an address is answered from memory.

Not done here, and why: the browser's key is still worked out when the job starts (AC-1722), not ahead of it; the three job calls (create, upload, start) stay three, because each needs the one before it.

## Acceptance criteria

- AC-1800…1806 (unit, web): a job is created only past the gate, for a server tool, with one file of an accepted type and size; the upload session is for one object of the exact size; start refuses when the bytes are missing and queues exactly one task; status maps each state, with position and estimate in the queue, and a job stuck `working` for 5 minutes reads as failed; result streams with the right name and only when done; DELETE leaves the queue and deletes the objects; an unknown id is 404 everywhere.
- AC-1807 (unit, web): the sweep deletes the objects of jobs past `deleteAt` and nothing younger, stops a job still in flight before deleting its files, and answers only a call signed for this environment (an unsigned call, another audience or another account gets 403 and nothing is swept).
- AC-1808 (unit and e2e, web): server tool pages may connect to the bucket host, and every other page keeps `connect-src 'self'`. A policy arrives with a document, so a server tool's page is always its own document: reached from the home page by its card the upload goes out; reached by an in-site transition it loads itself again first; left by a link or by Back, the next page is loaded whole under the strict policy; its result offers no in-memory hand-over to a browser tool.
- AC-1809 (unit, web): a job must be started within 30 minutes of being made; a job `queued` for 15 minutes or `working` for 5 has lost its task or its worker, fails with its files deleted at once, and holds nobody's place in line; an id that is not a job costs one document read a minute, and a visitor who asks about 10 such ids in a minute is refused without a read for the rest of it; one visitor gets 240 calls a minute to the job routes on an instance; the request body is read with a 4 kB cap. The page asks again when a status call fails, up to four times, and deletes the job when it gives up.
- AC-1810…1815 (pytest, worker): a `.docx`, `.doc`, `.odt` and `.rtf` each become a PDF with the same text and page count; a job not `queued` is skipped; two deliveries run one conversion; a cancelled job stops and leaves no objects; a file that is not a document, a password-protected one and one over the time limit fail with our words; the upload is deleted after every outcome.
- AC-1816 (CI): the worker image builds and converts the fixture inside the container, with no network.
- AC-1820…1825 (e2e, job API mocked): pick a `.docx` and, with no Convert press, the pill runs upload → queue (#3, #1) → work → done, the result card shows the PDF and downloads `<name>.pdf`; Cancel in the queue sends one DELETE, says the upload was deleted and leaves the file with Convert to PDF; a paused gate shows its message with no upload and starts nothing; a wrong type and an oversize file are refused before upload and start nothing; the privacy line says the file is uploaded and deleted; no serious axe finding; phone and desktop fit (F25 guards).
- AC-1827 (unit and e2e): a server tool with no options starts one run for each accepted file, once the file is ready: not for a refused file, not during a pause, never twice for one file. Cancel, a refusal by the gate, "Back to editing" and "Start over" start nothing by themselves (one `POST /api/jobs` per file chosen); Convert to PDF converts the same file again; a tool with options (HTML to PDF) makes no job call and uploads nothing until Convert (the wake of §4 is not a job call).
- AC-1828 (unit and e2e): the queue line shows the job API's estimate, in seconds under a minute and whole minutes from there, and nothing when there is none. The page asks about a job every 1.5 s behind others, and every 375 ms backing off to 1.5 s when first in line or converting (11 more calls than before for a 2 minute conversion).
- AC-1829 (unit and e2e): the status answer carries the job's error code. After a failure the notice says the failure's words, once, and the live status is emptied: no progress words are left in it. For `password`, `unreadable`, `timeout`, `type` and `too-large` the main button is Replace file: it opens the file chooser, the file chosen takes the failed one's place, and the same file is not sent again; any other failure keeps Try again.
- AC-1830 (unit; e2e on the cloud build): on a server tool the cloud sources menu and the provider window say the file is uploaded and deleted, in the page's own privacy line (one string, `copy.privacyIntroServer`), and never that it stays on the device; browser tools keep their words.
- AC-1860 (pytest, worker): at container start each converter converts its own sample once, through the call a job uses (the file named `input`, alone in its directory, no options), and the clients are imported. `/health` is 503 while that runs and 200 once it is over, or 25 s after the start whatever a part is doing; without a warm-up it is 200. A part past 20 s is stopped at its next check and its process group is gone; a part that fails changes nothing and logs only the kind of fault. The warm-up never touches the job store or the bucket and leaves no file.
- AC-1861 (pytest, worker): the Word sample is a document LibreOffice converts to one page, the HTML sample a page Chromium prints to one page; the real warm-up ends ready with nothing left behind.
- AC-1862 (unit, web): the wake route refuses another origin; the checks of §4 hold in their order: 6 a minute per address answered from memory, nothing called or written while paused, for a network past its job limit (whatever browser keys were sent) or once the site's day is spent; one call per 20 s per instance however many ask, two arriving together make one; 6 calls an hour caused by one address, others unaffected; 150 a day counted in the store, then nothing called and nothing more written that day; a count that cannot be written means no call; a worker that fails or is slow holds the page's call for 1 s at most. A server with no worker wakes nothing.
- AC-1863 (unit, web): the call to the worker is one `GET /health` at the worker's own address, signed with the web service's identity token for that audience, with no body and no other header; the token is asked for once and used until it is about to run out.
- AC-1864 (unit, web): the page's wake is a `POST` to our own origin with no body and no header of ours, sent at most once a minute for a page; it returns at once and throws nothing when the network is down, the server refuses or `fetch` itself fails.
- AC-1865 (e2e, job API mocked): on Word to PDF, opening the page or clicking elsewhere sends no wake; opening the file chooser sends one before any file is chosen, with no body and no browser key, and the file chosen moments later sends no second; a file added without the chooser sends one before the job is made. A wake answered 503, 429 or 500, or whose connection fails, changes nothing: the same pill phases, the same result, no notice. A refused file and a paused gate send none. On HTML to PDF a chosen file and pasted code each send one, typing in the box sends none, and no job call is made before Convert.
- AC-1866 (staging, key checks): after 30 minutes idle, choose a `.docx` about 5 s after opening the file chooser: file chosen → Download ready is within 2 s of a running worker's time; the worker's log shows one `warm` line per part for the new container, each with `ok: true` and its `ms` well inside the 20 s limit, and **one** container started (if the pending wake call makes Cloud Run start a second one beside the job, shorten the call or re-cost it before this passes); `curl` to the worker's `/health` without a token is still 403; with server tools paused (`manualPause`) the wake answers 503 and no container starts.
- AC-1826 (staging, key checks): a real `.docx` converts end to end; the bucket is empty of that job within 2 hours and at once after Cancel.
