#!/bin/sh
# AC-1878: build the render image (the second target of the Dockerfile), then, inside it, with no
# network, a read-only file system and only /tmp writable:
#   1. it holds no LibreOffice, no Google library and no web framework; its server is root and the
#      Chromium it starts is the image's unprivileged user (uid 10001);
#   2. a page with a script is printed through the door (app/door.py) to an A4 PDF, while the page's
#      reach for another loopback address is refused at the door;
#   3. with the real rule, a loopback address is refused before Chromium starts;
#   4. the service answers one job and its process ends.
# Needs docker only.   Usage: services/worker/smoke-render.sh [image-tag]     (extra build flags: DOCKER_BUILD_ARGS)
set -eu

here=$(cd "$(dirname "$0")" && pwd)
image=${1:-instapdf-render:smoke}
out=$(mktemp)
trap 'rm -f "$out"' EXIT

# shellcheck disable=SC2086
docker build ${DOCKER_BUILD_ARGS:-} --target render -f "${DOCKERFILE:-$here/Dockerfile}" -t "$image" "${BUILD_CONTEXT:-$here}"

# The server is root and Chromium is not (app/proc.py, `job_user`): only root can start a program as
# somebody else, and a page that takes Chromium over must not be the user the server is.
uid=$(docker run --rm --network none "$image" id -u)
[ "$uid" = 0 ] || { echo "smoke-render: the server would run as uid $uid, and could not start Chromium as another user" >&2; exit 1; }
job_uid=$(docker run --rm --network none "$image" python -c 'from app import proc; import pwd; print(pwd.getpwnam("render").pw_uid if proc.job_user() == (pwd.getpwnam("render").pw_uid, pwd.getpwnam("render").pw_gid) else "")')
[ "$job_uid" = 10001 ] || { echo "smoke-render: Chromium would not run as the image's unprivileged user" >&2; exit 1; }

# 1. What the image must not hold.
docker run --rm --network none "$image" sh -c '
  ! command -v soffice >/dev/null || { echo "LibreOffice is in the render image"; exit 1; }
  [ -z "$(find / -xdev -type f -perm /6000)" ] || { echo "a set-user-ID or set-group-ID file is in the render image:"; find / -xdev -type f -perm /6000; exit 1; }
  ! dpkg-query -W -f="\${Package} \${Status}\n" "libreoffice*" 2>/dev/null | grep -q " installed" || { echo "a LibreOffice package is installed"; exit 1; }
  for module in google.auth google.cloud.storage google.cloud.firestore fastapi uvicorn requests; do
    ! python -c "import $module" 2>/dev/null || { echo "$module can be imported in the render image"; exit 1; }
  done
  [ -z "${JOBS_BUCKET:-}${GCP_PROJECT_ID:-}${GOOGLE_APPLICATION_CREDENTIALS:-}" ] || { echo "a bucket, project or credentials setting is in the image"; exit 1; }
' >&2 || { echo "smoke-render: the image holds something it must not" >&2; exit 1; }

# 2 and 3. A page on a loopback site of the test's own, named by a made-up host: the door is told
# that 127.0.0.2 is public and looks the name up in the test's table. Nothing leaves the container.
docker run --rm --network none --read-only --tmpfs /tmp "$image" python -c '
import sys, tempfile, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from app.render import AddressToPdf

heard = []
PAGE = b"<!doctype html><title>smoke</title><h1>Smoke page</h1><script>document.body.append(\"written by script\")</script><img src=\"http://canary.test/x.png\">"

class Site(BaseHTTPRequestHandler):
    def do_GET(self):
        heard.append((self.server.server_address[0], self.path))
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.send_header("Content-Length", str(len(PAGE)))
        self.end_headers()
        self.wfile.write(PAGE)
    def log_message(self, *args):
        pass

canary = ThreadingHTTPServer(("127.0.0.1", 0), Site)
site = ThreadingHTTPServer(("127.0.0.2", canary.server_address[1]), Site)
for server in (site, canary):
    threading.Thread(target=server.serve_forever, daemon=True).start()
port = site.server_address[1]
names = {"site.test.": ["127.0.0.2"], "canary.test.": ["127.0.0.1"]}

with tempfile.TemporaryDirectory() as tmp:
    done = AddressToPdf(resolve=lambda name: names.get(name, []), allowed=lambda ip: str(ip) == "127.0.0.2", ports={80: port}).render("http://site.test/", {}, Path(tmp), lambda: None)
    assert done.code is None, done.code
    assert done.stats["refusals"] == 1, done.stats  # the picture on the other loopback address
    assert [where for where, _ in heard] == ["127.0.0.2"], heard
    pdf = done.pdf.read_bytes()
with tempfile.TemporaryDirectory() as tmp:
    refused = AddressToPdf().render("http://127.0.0.1:%d/" % port, {}, Path(tmp), lambda: None)
    assert refused.code == "blocked", refused.code
    refused = AddressToPdf().render("http://127.0.0.1/", {}, Path(tmp), lambda: None)
    assert refused.code == "blocked" and refused.stats["connections"] == 0, (refused.code, refused.stats)
    assert AddressToPdf().render("file:///etc/passwd", {}, Path(tmp), lambda: None).code == "blocked"
assert len(heard) == 1, heard
sys.stdout.buffer.write(pdf)
' > "$out"
[ "$(head -c 5 "$out")" = "%PDF-" ] || { echo "smoke-render: no PDF came out" >&2; exit 1; }
[ "$(wc -c < "$out")" -gt 1000 ] || { echo "smoke-render: the PDF is too small" >&2; exit 1; }
grep -aqE '/MediaBox ?\[0 0 59[4-6](\.[0-9]+)? 84[12](\.[0-9]+)?\]' "$out" || { echo "smoke-render: the PDF is not A4" >&2; exit 1; }

# 4. The service itself: healthy after its warm-up, one job answered (a refusal: the real rule and
# no network), and then the process is gone with exit code 0.
name="render-smoke-$$"
docker run -d --name "$name" --network none --read-only --tmpfs /tmp "$image" >/dev/null
trap 'rm -f "$out"; docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
# The container ends the moment its one job is answered, and takes this `docker exec` with it: what
# counts is the line the check prints once it has read the answer, not how the exec itself ended.
answered=$(docker exec "$name" python -c '
import json, sys, time, urllib.request, urllib.error
for _ in range(120):
    try:
        if urllib.request.urlopen("http://127.0.0.1:8080/health", timeout=2).status == 200:
            break
    except (urllib.error.URLError, OSError):
        pass
    time.sleep(0.5)
else:
    raise SystemExit("the service never became healthy")
request = urllib.request.Request("http://127.0.0.1:8080/render", data=json.dumps({"address": "http://169.254.169.254/", "options": {}}).encode(), headers={"Content-Type": "application/json"})
try:
    urllib.request.urlopen(request, timeout=30)
    raise SystemExit("the metadata address was not refused")
except urllib.error.HTTPError as error:
    said = (error.code, json.loads(error.read()))
    assert said == (422, {"code": "blocked"}), said
    # Said before the connection is closed: the service waits for that close before it ends.
    print("answered-as-it-should", flush=True)
' 2>&1) || true
case "$answered" in
  *answered-as-it-should*) ;;
  *) echo "smoke-render: the service did not answer its job as it should: $answered" >&2; docker logs "$name" >&2 || true; exit 1 ;;
esac
code=$(timeout 30 docker wait "$name") || { echo "smoke-render: the process did not end after its one job" >&2; exit 1; }
[ "$code" = 0 ] || { echo "smoke-render: the process ended with code $code" >&2; exit 1; }
# Its log: one line for the job, numbers and codes only.
docker logs "$name" 2>&1 | grep -q '"message": "render"' || { echo "smoke-render: no log line for the job" >&2; exit 1; }
! docker logs "$name" 2>&1 | grep -q '169\.254' || { echo "smoke-render: the address is in the log" >&2; exit 1; }

echo "smoke-render: ok ($(wc -c < "$out") bytes of PDF, server uid $uid, Chromium uid $job_uid, image $(docker image inspect -f '{{.Size}}' "$image") bytes)"
