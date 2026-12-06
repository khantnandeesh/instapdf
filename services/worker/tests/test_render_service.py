"""The renderer as a service (docs/specs/f14-html-to-pdf.md §3.2, AC-1877): one job, then the process ends.

In-process tests hand the service a renderer whose rule lets the test's site through (tests/sites.py); the
tests of `python -m app.render` run the real rule, which refuses every address a test could serve, so they
show the life of the process (ready, one answer, gone) and not a page.
"""

import http.client
import json
import os
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

from app import render as render_module
from app.render import AddressToPdf, serve

from .conftest import needs_chromium
from .sites import Pair, closed_rule
from .test_html import chromium_processes
from .test_render import page, text

WORKER = Path(__file__).resolve().parents[1]
SECRET_TITLE = "Quarterly-secret-title"


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def post(port: int, body: object, path: str = "/render", timeout: float = 90.0) -> tuple[int, str, bytes]:
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        connection.request("POST", path, body=data, headers={"Content-Type": "application/json"})
        answer = connection.getresponse()
        return answer.status, answer.headers.get("Content-Type", ""), answer.read()
    finally:
        connection.close()


def get(port: int, path: str = "/health") -> tuple[int, bytes]:
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    try:
        connection.request("GET", path)
        answer = connection.getresponse()
        return answer.status, answer.read()
    finally:
        connection.close()


def refused(port: int) -> bool:
    try:
        socket.create_connection(("127.0.0.1", port), timeout=2).close()
    except ConnectionRefusedError:
        return True
    return False


def started(pair: Pair, warmup=None, **kw):
    return serve(0, AddressToPdf(rule=closed_rule, ports=pair.ports, **kw), warmup, host="127.0.0.1")


def slow(seconds: float):
    def handler(request) -> None:
        time.sleep(seconds)
        body = page("<p>Slow page</p>")
        request.send_response(200)
        request.send_header("Content-Type", "text/html")
        request.send_header("Content-Length", str(len(body)))
        request.end_headers()
        request.wfile.write(body)

    return handler


# --- one job, then nothing ---


@needs_chromium
def test_the_service_answers_one_job_with_the_pdf_and_stops_listening(caplog):
    body = f"<title>{SECRET_TITLE}</title><h1>Hello</h1><script>alert('dialog-words'); document.body.append('SCRIPT RAN')</script>"
    with Pair({"/secret-path": page(body)}) as pair, caplog.at_level("INFO", logger="render"):
        service = started(pair)
        port = service.server_address[1]
        assert get(port) == (200, b'{"ok": true}')
        status, kind, pdf = post(port, {"address": "http://site.test/secret-path?token=secret-query", "options": {"pageSize": "letter"}})
        assert (status, kind) == (200, "application/pdf")
        assert "Hello" in text(pdf) and "SCRIPT RAN" in text(pdf)
        assert service.served.wait(10)
        # The listener is closed, not merely idle: the next request is refused by the kernel, never handed over.
        assert refused(port)
    (line,) = [record.getMessage() for record in caplog.records if record.name == "render"]
    said = json.loads(line)
    assert said["outcome"] == "done" and said["code"] is None and said["connections"] >= 1 and said["fetched"] > 0
    # Numbers and our own words only (AC-1877): nothing of the address, the page or its dialog.
    assert set(said) == {"message", "severity", "outcome", "code", "ms", "connections", "refusals", "fetched", "sent"}
    assert all(isinstance(said[key], int) for key in ("ms", "connections", "refusals", "fetched", "sent"))
    for secret in ("site.test", "secret-path", "secret-query", SECRET_TITLE, "dialog-words", "Hello"):
        assert secret not in caplog.text


@needs_chromium
def test_a_second_job_is_told_busy_and_the_first_is_still_answered():
    with Pair({"/": slow(1.5)}) as pair:
        service = started(pair)
        port = service.server_address[1]
        first: list = []
        thread = threading.Thread(target=lambda: first.append(post(port, {"address": "http://site.test/"})))
        thread.start()
        deadline = time.monotonic() + 10
        while not pair.site.heard and time.monotonic() < deadline:
            time.sleep(0.05)
        status, kind, said = post(port, {"address": "http://site.test/"})
        assert (status, kind, json.loads(said)) == (503, "application/json", {"code": "busy"})
        thread.join(60)
        assert first[0][0] == 200 and "Slow page" in text(first[0][2])
        assert len(pair.site.paths()) == 1  # the page was fetched for the first job only
        assert service.served.wait(10)


def test_a_refused_address_is_the_one_job_too(monkeypatch):
    """No Chromium for it, and still the container's one job: the answer is 422 and the listener is gone."""
    monkeypatch.setattr(render_module, "find_chromium", lambda: pytest.fail("Chromium was asked for"))
    service = serve(0, AddressToPdf(), None, host="127.0.0.1")
    port = service.server_address[1]
    status, kind, said = post(port, {"address": "http://169.254.169.254/computeMetadata/v1/"})
    assert (status, kind, json.loads(said)) == (422, "application/json", {"code": "blocked"})
    assert service.served.wait(10) and refused(port)


@pytest.mark.parametrize(
    ("path", "body", "status"),
    [
        ("/render", b"not json", 400),
        ("/render", b"[]", 400),
        ("/render", b'{"address": 7}', 400),
        ("/render", b'{"options": {}}', 400),
        ("/render", b'{"address": "' + b"a" * 9000 + b'"}', 400),
        ("/run", b'{"address": "https://example.com/"}', 404),
        ("/", b'{"address": "https://example.com/"}', 404),
    ],
)
def test_what_is_not_a_job_is_refused_and_takes_nothing(path, body, status):
    service = serve(0, AddressToPdf(), None, host="127.0.0.1")
    try:
        port = service.server_address[1]
        assert post(port, body, path)[0] == status
        assert get(port, "/elsewhere")[0] == 404
        assert not service.served.is_set() and service.take()  # the one job is still there to be had
    finally:
        service.retire()


def test_health_says_not_ready_until_the_warm_up_is_over():
    class Warm:
        over = False

        def ready(self) -> bool:
            return self.over

    warm = Warm()
    service = serve(0, AddressToPdf(), warm, host="127.0.0.1")
    try:
        port = service.server_address[1]
        assert get(port) == (503, b'{"ok": false}')
        warm.over = True
        assert get(port) == (200, b'{"ok": true}')
    finally:
        service.retire()


# --- Cancel: the caller hangs up ---


@needs_chromium
def test_a_caller_that_hangs_up_stops_the_job_and_leaves_no_process(job_tmp, caplog):
    with Pair({"/": page("<p>Printed</p><script>setInterval(() => fetch('/tick'), 100)</script>")}) as pair, caplog.at_level("INFO", logger="render"):
        service = started(pair, visit={"quiet_seconds": 30.0, "settle_seconds": 30.0})
        port = service.server_address[1]
        caller = socket.create_connection(("127.0.0.1", port), timeout=10)
        body = json.dumps({"address": "http://site.test/"}).encode()
        caller.sendall(b"POST /render HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n" % len(body) + body)
        deadline = time.monotonic() + 20
        while "/tick" not in pair.site.paths() and time.monotonic() < deadline:
            time.sleep(0.05)
        assert chromium_processes(job_tmp)  # the page is up and running
        hung_up = time.monotonic()
        caller.close()
        assert service.served.wait(10)
        assert time.monotonic() - hung_up < 5  # noticed at the next look (every half second), not at the time limit
        assert chromium_processes(job_tmp) == []
        assert list(job_tmp.iterdir()) == []
        heard = len(pair.site.heard)
        time.sleep(0.5)
        assert len(pair.site.heard) == heard  # and nothing is fetched any more
    (line,) = [record.getMessage() for record in caplog.records if record.name == "render"]
    assert json.loads(line)["outcome"] == "stopped"


# --- the process: `python -m app.render` ---


def launch(port: int, **env: str) -> subprocess.Popen:
    # Only what a container would have: no project, no bucket, no database, no key.
    clean = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "PORT": str(port), "PYTHONDONTWRITEBYTECODE": "1", **env}
    return subprocess.Popen([sys.executable, "-m", "app.render"], cwd=WORKER, env=clean, stdout=subprocess.PIPE, stderr=subprocess.PIPE)  # noqa: S603


def wait_ready(port: int, process: subprocess.Popen, seconds: float) -> list[int]:
    """Poll `/health` until it answers 200; returns every status seen on the way."""
    seen, deadline = [], time.monotonic() + seconds
    while time.monotonic() < deadline and process.poll() is None:
        try:
            seen.append(get(port)[0])
        except OSError:
            time.sleep(0.05)
            continue
        if seen[-1] == 200:
            return seen
        time.sleep(0.05)
    pytest.fail(f"the renderer did not become ready: {seen[-3:]}")


def test_the_process_ends_after_its_one_job():
    port = free_port()
    process = launch(port, WARMUP="off", SITE_HOSTS="www.berrypdf.com")
    try:
        wait_ready(port, process, 20)
        status, _kind, said = post(port, {"address": "https://www.berrypdf.com/secret-own-page"})
        assert (status, json.loads(said)) == (422, {"code": "blocked"})  # our own site, by `SITE_HOSTS`
        assert process.wait(10) == 0
        assert refused(port)
        out, err = process.communicate(timeout=5)
        (line,) = (out + err).decode().splitlines()
        assert json.loads(line)["outcome"] == "failed" and json.loads(line)["code"] == "blocked"
        assert "berrypdf" not in line and "secret-own-page" not in line
    finally:
        process.kill()
        process.wait(5)


@needs_chromium
def test_the_process_is_not_ready_before_chromium_has_started_once():
    port = free_port()
    process = launch(port, CHROMIUM_BIN=os.environ.get("CHROMIUM_BIN", ""), HOME=os.environ.get("HOME", "/tmp"))  # noqa: S108
    try:
        seen = wait_ready(port, process, 40)
        assert 503 in seen and seen[-1] == 200  # the startup probe waits for the warm-up
        assert post(port, {"address": "http://127.0.0.1/"})[0] == 422
        assert process.wait(10) == 0
        lines = [json.loads(line) for line in b"".join(process.communicate(timeout=5)).decode().splitlines()]
        warmed = {line["part"]: line["ok"] for line in lines if line["message"] == "warm"}
        assert warmed == {"chromium": True, "version": True}
    finally:
        process.kill()
        process.wait(5)


# --- nothing worth taking: no Google library, no setting but its own ---


def test_the_renderer_loads_no_google_library_and_no_package_at_all():
    """`-S`: no site-packages on the path at all, as in its image, which installs no Python package."""
    listed = subprocess.run(  # noqa: S603
        [sys.executable, "-I", "-S", "-c", "import sys; sys.path.insert(0, '.'); import app.render; print('\\n'.join(sorted(sys.modules)))"],
        cwd=WORKER, capture_output=True, timeout=30, check=True,
    ).stdout.decode().split()  # fmt: skip
    assert "app.render" in listed and "app.door" in listed and "app.converters.html" in listed
    assert not [name for name in listed if name.split(".")[0] in ("google", "grpc", "fastapi", "pydantic", "uvicorn", "starlette", "requests", "urllib3", "pikepdf", "pypdfium2")]
    assert "app.gcp" not in listed and "app.main" not in listed and "app.jobs" not in listed and "app.remote" not in listed


def test_the_renderer_reads_no_setting_but_its_own():
    """Every environment variable the renderer's modules name: the port, the warm-up switch, our host names, and where Chromium and LibreOffice are."""
    import re

    read = set()
    for module in ("render.py", "door.py", "devtools.py", "proc.py", "warmup.py", "errors.py", "converters/__init__.py", "converters/base.py", "converters/html.py", "converters/word.py"):
        source = (WORKER / "app" / module).read_text()
        read |= set(re.findall(r"""environ(?:\.get\(|\[)\s*["']([A-Z0-9_]+)["']""", source)) | set(re.findall(r"""getenv\(\s*["']([A-Z0-9_]+)["']""", source))
        assert not re.search(r"environ(?!\.get\(\s*[\"']|\[\s*[\"']|ment)", source), module  # no read under a name this test cannot see
    assert read == {"PORT", "WARMUP", "SITE_HOSTS", "CHROMIUM_BIN", "SOFFICE_BIN"}
    assert not {name for name in read if any(word in name for word in ("BUCKET", "PROJECT", "GCP", "FIRESTORE", "DATABASE", "KEY", "CREDENTIALS"))}
