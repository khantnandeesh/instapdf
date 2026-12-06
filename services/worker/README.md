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

`attempt` is the one field the worker adds to the spec's job document.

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
- **What is sent, in order.** Find the page Chromium opened (`Target.getTargets`; `Target.createTarget` if it opened none) and attach to it; `Page.enable` and lifecycle events; for Screen styles or one long page a window (`Emulation.setDeviceMetricsOverride`) and the media (`Emulation.setEmulatedMedia`); `Page.navigate` to the one address and wait for that load; for one long page `Page.getLayoutMetrics`; `Page.printToPDF`, read back in pieces with `IO.read`. That list is `METHODS`, and the client refuses to send anything outside it: no method that runs script in the page is ever sent.
- **How it ends.** Chromium is not asked to leave. When the PDF is written, at the time limit, on Cancel or on any failure, the runner kills the whole process group and waits until it is gone, then closes its pipe ends. Every wait on the pipe is under the time limit and looks for a Cancel every 2 s, so a Chromium that has stopped answering, or has been killed, never holds a read up.

Who decides what on the page (one owner each; `Layout` holds the numbers for both sides):

| | Paged (default) | One long page |
|---|---|---|
| Page size | The `@page` rule in the `<style>` we put first in the file. A file's own `@page`, coming later, wins for what it sets; the print command asks for the CSS size (`preferCSSPageSize`) and carries the same size only as a fallback. | The print command: the chosen width, and the measured height of the content up to 5080 mm. Our style says `size: auto`. |
| Margin | The same `@page` rule; a file's own wins, one side at a time. | Our style, `!important` in the first cascade layer, and the print command, with the same number. |
| Page breaks | The file's. | None: `break-*` and `page` are reset, `!important` in the first cascade layer. |
| Backgrounds | The print command (`printBackground`). | The same. |
| Print or screen styles | DevTools emulation; print is Chromium's own print layout. | The same; print styles are also switched on for the measuring. |

Screen styles are laid out in a window 1280 px wide for a page 210 mm wide (in proportion for other sizes), and printed at the scale that fits that window between the margins. Known limits of one long page: an inline `style="break-before: page !important"` still splits it, and a block sized in viewport heights (`100vh`) grows with the page and pushes what follows onto a second one. If a file's own `@page` changes the size or margin of a paged PDF, Screen styles keep the scale of the chosen page.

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

Credentials come from the runtime service account (or `GOOGLE_APPLICATION_CREDENTIALS` locally). Nothing secret is read from files in the repository.

## Adding a tool

Write one class with the `Converter` interface (`app/converters/base.py`, including its `sample` for the warm-up) and add it to `CONVERTERS` in `app/converters/__init__.py`. Nothing else changes.

## Tests

```sh
cd services/worker
python3.12 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m pytest          # real conversions run when `soffice` and Chromium are installed, and skip when they are not
./smoke.sh                          # AC-1816, AC-1845, AC-1847: builds the image and converts sample.docx, an HTML page and one long page with no network
```

Firestore and the bucket are replaced by in-memory fakes (`tests/conftest.py`); no emulator and no network.

The HTML tests use the first of `chromium-headless-shell`, `chromium` and `google-chrome` on the PATH, or the browser named in `CHROMIUM_BIN`. With `CHROMIUM_BIN` set they never skip (CI sets it). The headless shell and full Chrome are both driven the same way and must both pass.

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
