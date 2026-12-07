# InstaPDF worker

Runs server jobs for the tools a browser cannot do. Today: `word-to-pdf` (LibreOffice headless, spec `docs/specs/f14-word-to-pdf.md` §3) and `html-to-pdf` (headless Chromium, spec `docs/specs/f14-html-to-pdf.md`).

## Contract

1. `POST /run {"env", "id"}` from Cloud Tasks; `GET /health` for the startup probe. `env` must equal `APP_ENV`, or the answer is 403.
   `/health` answers 503 until the warm-up is over (below), and is also what the web app calls to wake the worker ahead of a job.
2. The job document is `env/{env}/jobs/{id}` in Firestore; the upload is `jobs/{id}/in` and the result `jobs/{id}/out` in `JOBS_BUCKET`.
3. Only a `queued` job runs. It moves to `working` (`startedAt`, `attempt`) in a write guarded by the document's update time, so two deliveries cannot both run it.
4. While converting, the document is read every 2 s. `cancelled` (or a deleted document) kills the conversion and deletes both objects.
5. Success: the PDF is uploaded, then `state: done`, `output {object, name, size}`, `finishedAt`; the upload is deleted. `name` is the input name with `.pdf` for its extension.
6. A file that cannot be converted: `state: failed`, `error {code, message}`, upload deleted, HTTP 200. Codes: `unreadable`, `password`, `timeout`, `internal`; the words are in `app/errors.py`, and a converter may give its own for a code (`messages`).
7. A fault of ours: HTTP 500, the job stays `working`, the upload stays, Cloud Tasks retries. A retry (`X-CloudTasks-TaskRetryCount` above the stored `attempt`) takes the job over.
8. A fault on the third try (retry count 2): `failed` with the `internal` words, upload deleted, HTTP 200.
9. Limits: 100 MB upload (measured in the bucket before download), 120 s of LibreOffice or 60 s of Chromium (an HTML file over 10 MB is not read) (the whole process group is killed). The job's `options` reach its converter, which takes the values it knows and its default for the rest.
10. Logs carry an outcome, a code, a duration and a digest of the id. Never a file name, the id itself or file contents.

`attempt` is the one field the worker adds to the spec's job document; an address job (below) gets one more, `rendering`.

### The options of `html-to-pdf`

Spec `docs/specs/f14-html-to-pdf.md` §2, §4.1, §4.2. All text. A value that is absent or not listed here is that option's default (the first one): nothing is refused, and no text of a visitor's reaches the CSS, the print command or Chromium's command line. `Layout` (`app/converters/html.py`) is the one place they become numbers.

| Name | Values, default first | Read for |
|---|---|---|
| `size` | `a4`, `letter`, `a3`, `a2`, `legal` | every job |
| `orientation` | `portrait`, `landscape`, `auto` | every job |
| `margin` | `small` (10 mm), `none`, `large` (25 mm), `custom` | every job |
| `marginUnit` | `mm`, `in` | with `margin: custom` |
| `marginMm` | `"0"` to `"50"` in steps of 0.1, default 10 | with `custom` and `mm` |
| `marginIn` | `"0"` to `"2"` in steps of 0.01, default 10 mm | with `custom` and `in` |
| `styles` | `print`, `screen` | every job |
| `pages` | `paged`, `long` | every job |
| `width` | `auto`, `390`, `768`, `1280`, `1920`, `custom` | every job |
| `widthPx` | `"320"` to `"3840"`, whole, default 1280 | with `width: custom` |
| `lang` | `en-US`, then the 61 other tags of `LANGUAGES` in `app/render.py` | an address job |
| `notices` | `skip`, `show` | an address job |
| `stamp` | `off`, `on` | an address job |
| `day` | a calendar day as `2026-12-07`; else the renderer's own UTC day | an address job with `stamp: on` |

A length is taken in one spelling only: a dot, no leading zero but the one before the dot, no closing zeros (`"2.5"`, `"0.25"`, never `"2.50"`, `".5"` or `"2,5"`). A set remembered from before §4 (a whole `marginMm`, none of the new names) gives what it gave. The last four names are read by the renderer alone; the converter never reads them for a file.

### A job made from a web address

Spec `docs/specs/f14-html-to-pdf.md` §3. Such a job has `input.address` and no upload. The worker does not load the page: its HTML converter makes one call to the renderer (next section) and stores the PDF that comes back, exactly as for a file.

1. Just before the call is sent the job is marked `rendering: true`, in a guarded write. A job with that mark is never run again: a retry that takes it over ends it as `timeout`, and any fault after the mark ends it as `unreachable`. A page costs one run, never three. A fault before the mark (no identity token) is ours and is retried as usual.
2. The call (`app/remote.py`, standard library only): `POST <RENDER_URL>/render {"address", "options"}` with the worker's identity token for the renderer. The address is in the body only. The worker waits 75 s and looks for a Cancel every 2 s; on Cancel it hangs up, which is how the renderer learns of it.
3. The call is sent again, with a growing pause (0.25 s, then 0.5, 1 and 2 s) and inside the same 75 s, for as long as each answer proves that no page was begun: the renderer answered `503 {"code": "busy"}` (that container had had its job); Google's front end answered 429 (no instance free, the request given to none); the front end answered a 503 of its own less than 0.2 s after the request was written (Cloud Run hands requests to an instance for a moment after its container has ended; the renderer gives Chromium the address no sooner than 0.4 s after taking a request, so nothing answered that soon had begun a page; it also stops if it sees its caller gone by then, a second safeguard whose working through Cloud Run is still to be measured on staging); or the connection could not be opened (three tries of that one). There is no count of sends otherwise: still no room when the 75 s are over is `timeout`, and a pause that would outlast the wait ends the call without another send. Fifteen seconds of nothing but those 503s (no `busy`, no 429 between them) is a renderer that is down: the job ends `internal` there. Once the request has been written every other failure ends the job there, however soon it came: a dropped connection, a 502 or a 500 at any time, or a 503 that is not our renderer's and came 0.2 s or more after the request was written (so also for a call that waited that long at the front end before being handed to an ended instance), may be a renderer that had begun on the page, so the job ends and is never run a second time: `unreachable` when the connection was dropped with no answer, `internal` (our fault, try again, in an address's words: no "your file") when something that is not our renderer answered. The worker logs one line a call, `render-call`: how it ended, the sends, and how many of each proof came back (`busy`, `no-room`, `gone`, `no-connection`), and `gone_ms`, the longest unbroken run of `gone`.
4. Codes: `blocked`, `unreachable`, `timeout`, `too-large`, and `internal` (a fault of ours: "The conversion failed on our side and the address was deleted. Try again."). The words are `HtmlToPdf.address_messages`, spec §3.5 and §4.4.
5. When the job ends, `input.address`, `rendering` and `input.name` (made from the address by the web app) are removed from the document in the same write as the final state; the result's name stays on `output`. The web app's mark `input.kind: "address"` (§4.4) is left alone: it holds nothing of the address and says which words a fault of ours gets. The worker never writes it; a job that has the mark and no address is ended `internal` and is never treated as a file.
6. There is no call ahead of the job's own to see whether the renderer is up: on Cloud Run a request waiting on a starting container makes the next request start a second one.

## The renderer (`render-<env>`, the second image)

The same code base, built with `--target render`: `python -m app.render`. It is the only place where a stranger's scripts run, so it is given nothing: its service account has no role, it holds no bucket, no database and no Google library, and **its process ends after one job**. Standard library only; the image installs no Python package.

- **Two users.** The image has no `USER` line: the server and the door run as root, and Chromium is started as the image's unprivileged user (uid and gid 10001, no other group; `app/proc.py`, `job_user`), with its profile, home and scratch folders handed to that user. A page that takes Chromium over is then not the user the server is: it cannot stop, kill or trace the server or read its memory, and the server switches `PR_SET_DUMPABLE` off first thing. Root opens nothing here (no role, the image's own file system, one job and the container ends). Where the process is not root (the worker image, a developer's machine) Chromium runs as the process does.
- **After the job, before the port is let go of**, every process of Chromium's user is killed by user (`proc.end_all_of`: one `kill(-1)` from a child that only that user's processes can be signalled by, given a quarter of a second and then killed by root, with a kill by number as root in every pass, repeated until none is left or 2 s are over), so nothing a page started can listen on the server's port once the server has stopped. One left alive is a fault (`internal`) and the server keeps its socket to the end. It answers that all are gone only when a sender's `kill(-1)` got through and the list is then empty; the kill by number is a help, never evidence. A watchdog ends the process, port still held, if a taken job is not answered within 80 s (`render.watch`). On every way out, the last thing before the process ends is root's `kill(-1)` over the whole container (`render.end_everything`), sent only where `RENDER_CONTAINER=1` (set by the render image alone) and only as root. Neither image has a set-user-ID or set-group-ID file (`image/packages.sh` takes the bits off; each build and smoke test fails if one is left), and Chromium and LibreOffice are both started with `no_new_privs`.

- **Surface.** `POST /render {"address", "options"}` answers 200 with the PDF, 422 `{"code"}` (`blocked`, `unreachable`, `timeout`, `too-large`), 500 `{"code": "internal"}`, or 503 `{"code": "busy"}` for a second job. `GET /health` is the startup probe and the wake; it answers 503 until Chromium has started once on a page of ours (`app/warmup.py`), because every job gets a new container and an idle one has no CPU to warm up with.
- **One job.** The listening socket is closed before the answer is written, the answer is sent in full and the caller's close is waited for (2 s at most), then the process ends with code 0 and Cloud Run starts a fresh container.
- **The door** (`app/door.py`): a forward proxy on a loopback port, started for the job, and Chromium's only route. For every connection it takes the host, refuses private names before any lookup, looks the name up once (IPv4, as a full name with a closing dot), refuses unless every answer is public by two tables (`ipaddress.is_global` and our own list), and connects to the checked answer by number. Ports 80 (plain, one request per connection) and 443 (`CONNECT`) only. With `notices: skip` (the default) a host of `app/consent_hosts.py` is turned away the same way before any lookup, and counted as `skipped`, not as a refusal (next section). A refused `CONNECT` is answered 403; a refused plain request is hung up on with no answer (an empty 403 would be printed as a blank page and called a success). Limits: 60 MB fetched, 2 MB sent, 500 connections (32 at once), 5 s to connect, 10 s of silence, a 16 kB request head.
- **Chromium** is started as for a file (`app/proc.py`, the DevTools pipe) with the door as `--proxy-server`, `--proxy-bypass-list=<-loopback>`, `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1` (without the exclusion the rule hides the door itself), `--disable-quic`, `--block-new-web-contents`, the two WebRTC flags, a 512 MB V8 heap, our user agent (`... BerryPDF/1 (+https://<site>/html-to-pdf)`; a site can still tell the browser is automated, spec §3.3) and `--accept-lang=<list>`, the list being the one `LANGUAGES` gives for the job's `lang` (`pt-BR,pt,en`; `en-US,en` for everyone who chose nothing). That one switch sets both the `Accept-Language` header and `navigator.language(s)`; `--lang` was measured to change neither and is not sent. The page is loaded from its real address and its scripts run. Two DevTools methods are added to the file path's list: `Browser.setDownloadBehavior` (deny) and `Page.handleJavaScriptDialog` (dismiss).
- **When it prints.** After `load` (30 s at most), once the door has carried nothing for 0.5 s and Chromium reports the network idle, or after 5 s. The door stays open while the PDF is written, because Chromium fetches `loading="lazy"` pictures only then; it is shut the moment the PDF is read. 60 s for the whole job.
- **Cancel.** Every 0.5 s the job looks at its caller's connection; a caller that has hung up ends it, Chromium's process group is killed and the door shut.
- **Address and date** (`stamp: on`). Two parameters of `Page.printToPDF`, a method already sent: `displayHeaderFooter` and a `footerTemplate` of ours (with an empty header, or Chromium prints its own). The address is Chromium's own `url` field, written as text; the day is the job's `day` after `Layout` has checked it, digits and dashes only. The bottom margin is at least 10 mm while it is on.
- **Log.** One line a job: outcome, code, milliseconds, `held` (how long Chromium, started, was kept from the address; None when the job ended before that), connections, refusals, `skipped`, bytes each way. Never the address, the host, the title or anything Chromium said, and none of the job's options: not the language, and not which host was skipped.

### Skip common cookie notices (`app/consent_hosts.py`)

Spec §4.1. Most cookie notices are drawn by a consent service's script. With `notices: skip` the door refuses connections to the hosts in `consent_hosts.HOSTS` (a host matches an entry when it is that name or under it), so the script never arrives. Nothing of ours enters the page and no DevTools method is added. An entry that the named address's own host is, or is under, is left out for that job, so a consent service's own site converts. A first load that fails with only such refusals behind it is `unreachable`, never `blocked`.

**The list is our own work, under our licence.** Each name was written down by hand on 7 Dec 2026 from the service's own public documentation: the host its install snippet loads its script from, or the hosts its Content-Security-Policy page tells site owners to allow. No filter list was read into it or copied from: EasyList Cookie (GPL-3.0 or CC BY-SA) and "I don't care about cookies" (GPL-3.0) are out under charter rule 3, and so is anything else that is not ours. A name is added the same way, with its source beside it in the file, or not at all.

| Service | Hosts | Source |
|---|---|---|
| Cookiebot | `consent.cookiebot.com`, `consentcdn.cookiebot.com`, `consent.cookiebot.eu`, `consentcdn.cookiebot.eu` | https://support.cookiebot.com/hc/en-us/articles/10714664673564-Manually-implementing-Cookiebot-CMP and https://support.cookiebot.com/hc/en-us/articles/360018907220 |
| OneTrust, CookiePro | `cdn.cookielaw.org`, `cookie-cdn.cookiepro.com` | https://developer.onetrust.com/onetrust/docs/content-security-policy-cdn |
| Usercentrics | `web.cmp.usercentrics.eu`, `app.usercentrics.eu` | https://usercentrics.com/docs/web/implementation/ui/ and https://usercentrics.com/beta-docs/migrate-to-the-latest-version |
| TrustArc | `trustarc.com` | https://trustarchelp.zendesk.com/hc/en-us/articles/34719133513747-Deploying-Script |
| Sourcepoint | `cdn.privacy-mgmt.com` | https://docs.sourcepoint.com/hc/en-us/articles/4416092045587-GDPR-TCF-implementation-guide-web |
| Didomi | `sdk.privacy-center.org`, `api.privacy-center.org` | https://developers.didomi.io/cmp/web-sdk/getting-started |
| iubenda | `iubenda.com` | https://www.iubenda.com/en/help/12260 |
| Osano | `cmp.osano.com` | https://developers.osano.com/cmp/javascript-api/developer-documentation-consent-javascript-api |
| Termly | `app.termly.io` | https://support.termly.io/en/articles/7904630-auto-blocker-implementation-guide |
| CookieYes | `cdn-cookieyes.com`, `cdn.cookieyes.com` | https://www.cookieyes.com/documentation/content-security-policy/ |
| consentmanager | `consentmanager.net` | https://www.consentmanager.net/en/help/developer-reference/content-security-policy-csp/ |
| Civic Cookie Control | `cc.cdn.civiccomputing.com` | https://cookiecontrol.com/docs/v9/getting-started |
| CookieHub | `cookiehub.net`, `cdn.cookiehub.eu` | https://docs.cookiehub.com/advanced/csp |
| Cookie Information | `policy.app.cookieinformation.com`, `consent.app.cookieinformation.com` | https://support.cookieinformation.com/en/articles/8282189-csp-implementation |

Not listed, because no page of the service's documentation could be found that names the host: CookieFirst, and Quantcast Choice (now InMobi). What it cannot catch at all: a notice a site serves from its own address.

| Variable | Meaning |
|---|---|
| `PORT` | Optional. Defaults to 8080. |
| `SITE_HOSTS` | Our own public host names, comma-separated, the site's first: the link in the user agent, and names the door refuses. Set by the deploy. |
| `WARMUP` | Optional. `off` skips the warm-up at start. |
| `CHROMIUM_BIN` | Optional, as for the worker. |
| `RENDER_CONTAINER` | Set to `1` by the render image itself, never by a deploy or by hand: it allows the kill of everything in the container as the server ends. |

Nothing else is read (a test checks the list). `APP_ENV` and `APP_VERSION` are set on the service for the console's sake and are not read.

The worker's own `RENDER_URL` is the renderer's address (an https `run.app` address, or address jobs are not run).

## Warm-up at container start

Spec `docs/specs/f14-word-to-pdf.md` §4, code `app/warmup.py`. A new container's first LibreOffice or Chromium run is slow (about 5 s more on staging), so the container pays for it before it takes a job:

- When the process starts, and side by side: each converter converts its own `sample` (a one-line document of ours) through the same `convert` a job uses, so the profile set-up, the arguments and the environment are the job's; and the Google clients are imported.
- `/health` answers 503 until every part has ended, and at the latest 25 s after the start. Cloud Run sends an instance no request before its startup probe passes, so a job never runs beside the warm-up. A part still going after 20 s is stopped at its next check, its process group killed like a job's.
- It has no job store and no bucket, counts as no job, and leaves no process and no file. A part that fails changes nothing: the first job starts cold, as before. Each part logs one line (`"message": "warm"`, the part, `ok`, the time taken, and the kind of fault only).
- `WARMUP=off` skips it (local runs). A new converter is warmed by giving it a `sample`.

The cost of the choice: a container started by a job itself (no wake came first) is ready later by the length of the warm-up. A Word job would have paid the same first start itself. An HTML job waits for LibreOffice's warm-up too, which it does not need: a few seconds, on the rare cold start with no wake.

## How Chromium is run (`html-to-pdf`)

The file is a stranger's page. Chromium may draw it and do nothing else (`app/converters/html.py`):

- **What it is given.** One file, served from a loopback port at an address with a random part, under a Content-Security-Policy that switches scripts off and allows no load but embedded `data:`. Every other address goes to a closed proxy, no name resolves, and WebRTC may send no UDP outside the proxy.
- **How it is started.** Through the shared process runner (`app/proc.py`): its own process group, a clean environment, a fresh profile and home under the job's directory, a short `TMPDIR` under `/tmp`, no crash reporter, 60 s at most. `proc.converse` is `proc.run` (LibreOffice's, unchanged) plus two pipes.
- **How it is driven.** Over the DevTools pipe (`--remote-debugging-pipe`): JSON messages ended by a zero byte, written to Chromium's descriptor 3 and read from its descriptor 4. No debugging port is opened; only the worker holds the other ends. The client is `app/devtools.py`, standard library only. A few lines of Python between the runner and Chromium put the pipe ends on 3 and 4 and then become Chromium (`Popen` can only place 0 to 2, and `preexec_fn` is not safe with threads).
- **What is sent, in order.** Find the blank page Chromium was started on (`Target.getTargets`; `Target.createTarget` if there is none: a full browser may show a first page of its own, which is never printed on) and attach to it; `Page.enable` and lifecycle events; for Screen styles or one long page a window (`Emulation.setDeviceMetricsOverride`) and the media (`Emulation.setEmulatedMedia`); `Page.navigate` to the one address and wait for that load; for one long page `Page.getLayoutMetrics`; `Page.printToPDF`, read back in pieces with `IO.read`. That list is `METHODS`, and the client refuses to send anything outside it: no method that runs script in the page is ever sent.
- **How it ends.** Chromium is not asked to leave. When the PDF is written, at the time limit, on Cancel or on any failure, the runner kills the whole process group and waits until it is gone, then closes its pipe ends. Then any process whose command line names the job's profile or home is killed too (`proc.end_strays`): a full Chrome keeps crash handlers outside the group whatever switches it is given; the headless shell has none. Every wait on the pipe is under the time limit and looks for a Cancel every 2 s, so a Chromium that has stopped answering, or has been killed, never holds a read up.

Who decides what on the page (one owner each; `Layout` holds the numbers for both sides):

| | Paged (default) | One long page |
|---|---|---|
| Page size | The `@page` rule in the `<style>` we put first in the file (for a web address there is no style of ours: the print command alone). A file's own `@page`, coming later, wins for what it sets; the print command asks for the CSS size (`preferCSSPageSize`) and carries the same size only as a fallback. | The print command: the chosen width, and the measured height of the content up to 5080 mm. Our style says `size: auto`. |
| Margin | The same `@page` rule; a file's own wins, one side at a time. | Our style, `!important` in the first cascade layer, and the print command, with the same number. |
| Page breaks | The file's. | None: `break-*` and `page` are reset, `!important` in the first cascade layer. |
| Backgrounds | The print command (`printBackground`). | The same. |
| Print or screen styles | DevTools emulation; print is Chromium's own print layout. | The same; print styles are also switched on for the measuring. |

Screen styles are laid out in a window 1280 px wide for a page 210 mm wide (in proportion for other sizes), and printed at the scale that fits that window between the margins. A chosen `width` is laid out at that many pixels with either style, by the same two means (the window, and the print scale). Chromium prints at 0.1 to 2 times and refuses the command outside that; a width that would need more than 2 is printed at 2 (or a hair under) between equal, wider side margins of whole points, which the `@page` rule and the print command both carry. `orientation: auto` is decided in `Layout.of` from the options alone: landscape when the layout is wider than 1.4 times the portrait page's width between its margins. Known limits of one long page: an inline `style="break-before: page !important"` still splits it, and a block sized in viewport heights (`100vh`) grows with the page and pushes what follows onto a second one. If a file's own `@page` changes the size or margin of a paged PDF, Screen styles keep the scale of the chosen page.

## Environment

| Variable | Meaning |
|---|---|
| `APP_ENV` | Required. The environment this worker serves (`staging`, `prod`). |
| `JOBS_BUCKET` | Required. The jobs bucket's name. |
| `GCP_PROJECT_ID` | Optional. Defaults to the project of the service account. |
| `PORT` | Optional. Defaults to 8080. |
| `SOFFICE_BIN` | Optional. Defaults to `soffice` on `PATH`. |
| `CHROMIUM_BIN` | Optional. Defaults to the first of `chromium-headless-shell`, `chromium` and `google-chrome` on `PATH`. |
| `WARMUP` | Optional. `off` skips the warm-up at start. |
| `RENDER_URL` | Optional. The renderer's address, for jobs made from a web address. Set by the deploy. |

Credentials come from the runtime service account (or `GOOGLE_APPLICATION_CREDENTIALS` locally). Nothing secret is read from files in the repository.

## Adding a tool

Write one class with the `Converter` interface (`app/converters/base.py`, including its `sample` for the warm-up) and add it to `CONVERTERS` in `app/converters/__init__.py`. Nothing else changes.

## Tests

```sh
cd services/worker
python3.12 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m pytest          # real conversions run when `soffice` and Chromium are installed, and skip when they are not
./smoke.sh                          # AC-1816, AC-1845, AC-1847: builds the image and converts sample.docx, an HTML page and one long page with no network
./smoke-render.sh                   # AC-1878: builds the render image, prints a page through the door with no network, and sees the one job end the process
```

The renderer's tests reach nothing outside the machine: the "public" site listens on `127.0.0.2` and the private canary on `127.0.0.1` at the same port (`tests/sites.py`), names come from a table, and the rule is handed in. Every test that shows something refused has a control beside it in which the same request, with the rule open or the flag or DevTools step taken out, arrives. `tests/test_door.py` is the door alone (and the list of consent hosts), `tests/test_render.py` Chromium behind it (the language, the notices and the footer among it), `tests/test_render_service.py` the service and its process, `tests/test_remote.py` the worker's call against a fake renderer. The https tests make a certificate with the `openssl` program.

Firestore and the bucket are replaced by in-memory fakes (`tests/conftest.py`); no emulator and no network.

The HTML tests use the first of `chromium-headless-shell`, `chromium` and `google-chrome` on the PATH, or the browser named in `CHROMIUM_BIN`. With `CHROMIUM_BIN` set they never skip (CI sets it, to the runner's open-source `chromium`). The headless shell and a full Chromium are both driven the same way and must both pass. Google Chrome is not a browser these tests are run on: it is a proprietary build, and at every start it asks `accounts.google.com` who is signed in, through the door, with nothing to switch that off. What a full Chromium fetches for itself is switched off by name for every job (`QUIET_FEATURES` in `app/converters/html.py`: the network time query, the Safe Browsing key fetch, the search engine's start-up request and preconnects), and the tests hold that the door is asked for the page's own requests and nothing else. A full browser also opens spare connections to a site it is loading, so on one the tests count requests and hosts, and exact socket counts only on the headless shell.

Some tests need root (that Chromium is another user than the server, and cannot touch it) or the headless shell; they skip elsewhere and run, never skipped, inside the render image: `./test-render-image.sh` fails if any test skips.

`tests/fixtures/sample.docx` is two pages ("Quarterly report alpha", page break, "Second page omega") made with python-docx. `locked.docx`, `locked.doc` and `locked.odt` are the same document saved by LibreOffice with a password.

## Image

`docker build -t instapdf-worker services/worker` (the build context is this directory). Debian trixie, Python 3.12, LibreOffice Writer without GUI or Java, Chromium's headless shell, the fonts the spec names, user 10001, one Python process under tini (which collects ended child processes). It needs a writable `/tmp` and nothing else.

## Licences in the image

Checked on 5 Dec 2026 against charter rule 3, by listing the packages whose libraries LibreOffice, Chromium and Python load (`ldd` over their binaries) and reading each one's `/usr/share/doc/<package>/copyright`.

- Fonts: Carlito, Caladea, Liberation 2, Noto and Noto CJK are SIL OFL 1.1; DejaVu is under the Bitstream Vera licence.
- What our converters load is permissive, LGPL, MPL or offered under a choice that includes one of those (LibreOffice MPL-2.0, Chromium BSD-3-Clause, the import filters MPL/LGPL, GnuTLS LGPL, nettle, GMP, libidn2 and libunistring LGPL-3+ or GPL-2+), with the exceptions listed below.
- `libstdc++6` and `libgcc-s1` are GPL-3+ with the GCC runtime library exception, which lets any program use them. `libltdl7` reads "GPL-2+" at the top of its copyright file, but the library is LGPL with the libtool exception.
- **Berkeley DB 5.3** (`libdb5.3t64`) is under the Sleepycat licence, a copyleft licence that is not on rule 3's list. It is in Debian's base image already; `librdf` (which LibreOffice loads), `pam_userdb` and the SASL database module link it, so it cannot be taken out without breaking LibreOffice. No code of ours uses it, and Python's module for it is removed. Kept under the worker image exception in rule 3 (owner, 5 Dec 2026).
- `libxnvctrl0`, which Chromium needs, reads "GPL-2" at the top of its copyright file, but that is the NVIDIA settings program; the library's own files (`src/libXNVCtrl/*`) are Expat (MIT).
- Taken out because they are GPL: Poppler, GnuPG, JBIG-KIT (replaced by `stubs/jbig.c`, our own stand-in, so libtiff still loads; a JBIG-compressed TIFF picture in a document is not drawn), GNU readline and gdbm with the two Python modules that load them. The Dockerfile fails the build if any of them comes back.
- Still GPL, allowed by the same exception: Debian's base system (bash, coreutils, dpkg, apt, tar, sed, grep and the like), present in every Debian image, and three helper programs that LibreOffice's packages bring in: `ucf` (GPL-2), `sensible-utils` (GPL-2+) and `procps` (GPL-2+ programs, LGPL library). All are separate programs; nothing of ours links to them, and the image is run, not handed out. The throwaway build stage also holds GNU binutils, which Debian's clang depends on; it is not run and does not reach the image.

Run the check again when a package is added to the Dockerfile.

Our own code in both images is under our licence, and that includes `app/consent_hosts.py`: a list of host names written down by us from each consent service's documentation ("Skip common cookie notices" above). It is not a filter list and holds nothing taken from one; no filter list is in either image, and a test fails if a file in filter-list syntax appears in the package.

What both images install and take out again is one script, `image/packages.sh`, run by both stages of the Dockerfile.

**The render image** (`--target render`), checked on 6 Dec 2026: every Debian package in it is also in the worker image (compared by `dpkg-query` over both: 196 packages against 297, none only in the renderer), so the list above covers it with less to cover. The owner extended charter rule 3's exception to this image on 7 Dec 2026 (decision card: "Yes, same exception"). It has Chromium's headless shell, fontconfig, the same fonts and tini; no LibreOffice, so no `ucf`, `sensible-utils` or `procps`, and no libtiff, so no JBIG-KIT and no stand-in for it. Berkeley DB is still there as part of Debian's base system (PAM and SASL link it); nothing Chromium or our code loads uses it, and Python's module for it is removed as in the worker. Poppler, GnuPG, GNU readline and gdbm are taken out as in the worker and the build fails if one comes back. No Python package is installed (`pip` itself, MIT, is the base image's); the build fails if `google.auth`, `google.cloud` or `fastapi` can be imported.
