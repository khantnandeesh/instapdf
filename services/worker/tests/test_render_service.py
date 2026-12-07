"""The renderer as a service (docs/specs/f14-html-to-pdf.md §3.2, AC-1877): one job, then the process ends.

In-process tests hand the service a renderer whose rule lets the test's site through (tests/sites.py); the
tests of `python -m app.render` run the real rule, which refuses every address a test could serve, so they
show the life of the process (ready, one answer, gone) and not a page.
"""

import http.client
import json
import os
import select
import signal
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

from app import proc
from app import render as render_module
from app.render import AddressToPdf, serve

from .conftest import needs_chromium, needs_root
from .sites import Pair, closed_rule
from .test_html import chromium_processes
from .test_html import page_sizes as sizes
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


# --- the address is held back: what lets the worker send a call again (app/remote.py) ---


class Begins(AddressToPdf):
    """Stands in for Chromium: `begin()` as the real one calls it, then the moment the address would be given to it."""

    def __init__(self) -> None:
        super().__init__()
        self.given: list[float] = []

    def render(self, address, options, workdir, check, begin=lambda: None):
        begin()
        self.given.append(time.monotonic())
        return render_module.Rendering(code="unreachable")


def test_the_address_is_given_to_chromium_no_sooner_than_the_hold_after_the_request_was_written(caplog):
    """Whatever became of this container sooner than that, no page was begun: the worker's proof (remote.NOT_BEGUN_SECONDS, half of it)."""
    renderer = Begins()
    service = serve(0, renderer, None, host="127.0.0.1")
    with caplog.at_level("INFO", logger="render"):
        written = time.monotonic()
        status, _kind, said = post(service.server_address[1], {"address": "https://example.com/secret-path"})
        assert service.served.wait(10)
    assert (status, json.loads(said)) == (422, {"code": "unreachable"})
    assert renderer.given[0] - written >= render_module.HOLD_SECONDS == 0.4
    (line,) = [json.loads(record.getMessage()) for record in caplog.records if record.name == "render"]
    assert 0 < line["held"] <= 400  # milliseconds, in the job's one line


def test_a_job_whose_start_took_longer_than_the_hold_waits_no_more(monkeypatch):
    class SlowStart(Begins):
        def render(self, address, options, workdir, check, begin=lambda: None):
            time.sleep(render_module.HOLD_SECONDS + 0.1)  # Chromium's own start
            before = time.monotonic()
            begin()
            self.given.append(time.monotonic() - before)
            return render_module.Rendering(code="unreachable")

    renderer = SlowStart()
    service = serve(0, renderer, None, host="127.0.0.1")
    post(service.server_address[1], {"address": "https://example.com/"})
    assert service.served.wait(10) and renderer.given[0] < 0.05


def test_a_caller_gone_by_the_end_of_the_hold_stops_the_job_before_chromium_has_the_address(caplog):
    """The other half of the proof. If something answered the worker for us while we held the request, the worker
    has sent the call again to another container; this one must then never begin."""
    renderer = Begins()
    service = serve(0, renderer, None, host="127.0.0.1")
    body = json.dumps({"address": "https://example.com/secret-path"}).encode()
    with caplog.at_level("INFO", logger="render"):
        with socket.create_connection(("127.0.0.1", service.server_address[1]), timeout=5) as caller:
            caller.sendall(b"POST /render HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n" % len(body) + body)
            assert service.taken.wait(5)
        assert service.served.wait(10)
    assert renderer.given == []
    (line,) = [json.loads(record.getMessage()) for record in caplog.records if record.name == "render"]
    assert line["outcome"] == "stopped" and "secret-path" not in caplog.text


@needs_chromium
def test_the_real_renderer_asks_the_site_for_nothing_before_the_hold_is_over(monkeypatch):
    """The same with Chromium: started, on its empty page, and the site hears nothing until the hold has passed."""
    monkeypatch.setattr(render_module, "HOLD_SECONDS", 1.5)  # longer than Chromium's start here, so the wait is what is measured
    heard_at = []

    def stamped(request) -> None:
        heard_at.append(time.monotonic())
        body = page("<h1>Held</h1>")
        request.send_response(200)
        request.send_header("Content-Type", "text/html")
        request.send_header("Content-Length", str(len(body)))
        request.end_headers()
        request.wfile.write(body)

    with Pair({"/held": stamped}) as pair:
        service = started(pair)
        written = time.monotonic()
        status, kind, pdf = post(service.server_address[1], {"address": "http://site.test/held"})
        assert (status, kind) == (200, "application/pdf") and "Held" in text(pdf)
        assert service.served.wait(10)
        assert heard_at and heard_at[0] - written >= 1.5


@needs_chromium
def test_the_real_renderer_never_asks_the_site_when_its_caller_left_during_the_hold(monkeypatch):
    monkeypatch.setattr(render_module, "HOLD_SECONDS", 1.5)
    body = json.dumps({"address": "http://site.test/held"}).encode()
    with Pair({"/held": page("<h1>Held</h1>")}) as pair:
        service = started(pair)
        with socket.create_connection(("127.0.0.1", service.server_address[1]), timeout=5) as caller:
            caller.sendall(b"POST /render HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n" % len(body) + body)
            assert service.taken.wait(5)
        assert service.served.wait(20)
        assert pair.site.heard == []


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
    assert set(said) == {"message", "severity", "outcome", "code", "ms", "held", "connections", "refusals", "skipped", "fetched", "sent"}
    assert all(isinstance(said[key], int) for key in ("ms", "held", "connections", "refusals", "skipped", "fetched", "sent"))
    for secret in ("site.test", "secret-path", "secret-query", SECRET_TITLE, "dialog-words", "Hello"):
        assert secret not in caplog.text


@needs_chromium
def test_the_options_of_an_address_job_reach_the_page_through_the_service_and_none_is_logged(caplog):
    """§4.1 through `POST /render`: the language, the stamp and the paper are used; the log line is still numbers only."""
    body = "<h1>Hello</h1><script src='http://consent.cookiebot.com/uc.js'></script><script>document.body.append(' LANG=' + navigator.language)</script>"
    options = {"size": "a2", "lang": "pt-BR", "stamp": "on", "day": "2031-01-02", "notices": "skip", "width": "390", "margin": "custom", "marginUnit": "in", "marginIn": "0.5"}
    with Pair({"/": page(body)}) as pair, caplog.at_level("INFO", logger="render"):
        service = started(pair)
        status, kind, pdf = post(service.server_address[1], {"address": "http://site.test/", "options": options})
        assert (status, kind) == (200, "application/pdf")
        said = "".join(text(pdf).split())
        assert "LANG=pt-BR" in said and said.endswith("http://site.test/2031-01-02")
        assert sizes(pdf) == [(1191, 1684)]
        assert pair.site.heard[0][2]["Accept-Language"].startswith("pt-BR,pt")
        assert service.served.wait(10)
    (line,) = [record.getMessage() for record in caplog.records if record.name == "render"]
    logged = json.loads(line)
    assert logged["outcome"] == "done" and logged["skipped"] == 1 and logged["refusals"] == 0
    for secret in ("pt-BR", "2031-01-02", "cookiebot", "site.test", "stamp", "lang"):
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
        ("/render", b"[" * 8000, 400),  # nested deeper than the parser goes: its RecursionError is a bad request, not a fault
        ("/render", b'{"address": "https://example.com/", "options": ' + b'{"a": ' * 2000 + b"1" + b"}" * 2001, 400),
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


class Faulty(AddressToPdf):
    def __init__(self, fault: Exception) -> None:
        super().__init__()
        self.fault = fault

    def render(self, address, options, workdir, check, begin=lambda: None):
        raise self.fault


@pytest.mark.parametrize("fault", [RuntimeError("secret-words"), OSError("secret-words"), PermissionError(13, "secret-words"), KeyError("secret-words")], ids=lambda f: type(f).__name__)
def test_a_fault_of_ours_is_said_as_internal_whatever_its_kind(caplog, fault):
    """An OSError used to be taken for the caller having left: no answer at all, and "stopped" in the log."""
    service = serve(0, Faulty(fault), None, host="127.0.0.1")
    with caplog.at_level("INFO", logger="render"):
        status, _kind, said = post(service.server_address[1], {"address": "https://example.com/secret-path"})
        assert service.served.wait(10)
    assert (status, json.loads(said)) == (500, {"code": "internal"})
    (line,) = [record.getMessage() for record in caplog.records if record.name == "render"]
    assert (json.loads(line)["outcome"], json.loads(line)["code"], json.loads(line)["severity"]) == ("fault", "internal", "ERROR")
    assert "secret" not in caplog.text and "example.com" not in caplog.text


def test_an_exception_outside_a_job_is_logged_as_its_kind_and_never_as_a_traceback(monkeypatch, caplog, capfd):
    def broken(self) -> None:
        raise KeyError("secret-words from " + self.path)

    monkeypatch.setattr(render_module._Api, "do_GET", broken)
    service = serve(0, AddressToPdf(), None, host="127.0.0.1")
    try:
        with caplog.at_level("ERROR", logger="render"), pytest.raises((OSError, http.client.HTTPException)):
            get(service.server_address[1], "/secret-path")
        time.sleep(0.2)
    finally:
        service.retire()
    assert [json.loads(record.getMessage()) for record in caplog.records] == [{"message": "fault", "severity": "ERROR", "where": "render-http", "kind": "KeyError"}]
    printed = "".join(capfd.readouterr())
    assert "secret" not in caplog.text + printed and "Traceback" not in printed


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


# --- two users: a page that takes Chromium over is not who the server is ---

# What the job's user tries on the server's process, and how each try ends.
ATTACK = """
import ctypes, json, os, signal, sys
pid, tried = int(sys.argv[1]), {}
for name in sys.argv[2:]:
    try:
        os.kill(pid, getattr(signal, name))
        tried[name] = "sent"
    except OSError as error:
        tried[name] = type(error).__name__
try:
    open(f"/proc/{pid}/mem", "rb").close()
    tried["memory"] = "opened"
except OSError as error:
    tried["memory"] = type(error).__name__
libc = ctypes.CDLL(None, use_errno=True)
tried["trace"] = "attached" if libc.ptrace(16, pid, 0, 0) == 0 else os.strerror(ctypes.get_errno())
tried["as"] = [os.getuid(), os.getgid(), os.getgroups()]
print(json.dumps(tried))
"""


def attack(pid: int, *signals: str, **who) -> dict:
    # In a session of its own, as Chromium is (`proc._started`): within one session SIGCONT may be sent to anybody.
    done = subprocess.run([sys.executable, "-I", "-S", "-c", ATTACK, str(pid), *signals], capture_output=True, timeout=20, check=True, start_new_session=True, **who)  # noqa: S603
    return json.loads(done.stdout)


def state_of(pid: int) -> str:
    return Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[0]


@needs_root
def test_the_jobs_user_can_neither_stop_kill_trace_nor_read_the_server():
    """M1 of the review: stopped, the server never reaches its exit after the one job, and the container meets the next visitor."""
    port = free_port()
    process = launch(port, WARMUP="off")
    try:
        wait_ready(port, process, 20)
        job_user = {"user": proc.JOB_UID, "group": proc.JOB_GID, "extra_groups": []}
        tried = attack(process.pid, "SIGSTOP", "SIGKILL", "SIGTERM", "SIGCONT", **job_user)
        assert tried == {
            "SIGSTOP": "PermissionError", "SIGKILL": "PermissionError", "SIGTERM": "PermissionError", "SIGCONT": "PermissionError",
            "memory": "PermissionError", "trace": "Operation not permitted", "as": [proc.JOB_UID, proc.JOB_GID, []],
        }  # fmt: skip
        assert process.poll() is None and state_of(process.pid) != "T" and get(port)[0] == 200  # running, and still answering
        # The server has also said that nobody may read its memory or attach to it (`PR_SET_DUMPABLE` 0): its
        # files under /proc are then root's, whoever the process runs as.
        assert Path(f"/proc/{process.pid}/mem").stat().st_uid == 0
        assert "\nTracerPid:\t0\n" in Path(f"/proc/{process.pid}/status").read_text()
        # The control: the same try from the server's own user does stop it (this is what a page could do before).
        assert attack(process.pid, "SIGSTOP")["SIGSTOP"] == "sent"
        until = time.monotonic() + 5
        while state_of(process.pid) != "T" and time.monotonic() < until:
            time.sleep(0.02)
        assert state_of(process.pid) == "T"
        os.kill(process.pid, signal.SIGCONT)
        assert get(port)[0] == 200
    finally:
        process.kill()
        process.wait(5)


def test_the_jobs_user_is_the_images_unprivileged_user_and_the_server_stays_root():
    dockerfile = (WORKER / "Dockerfile").read_text()
    render_stage = dockerfile[dockerfile.index("FROM base AS render") : dockerfile.index("# The worker: the default target")]
    assert f"useradd --system --uid {proc.JOB_UID} " in render_stage
    assert "\nUSER " not in render_stage  # the server is root, so that it can start Chromium as that user
    assert "\nUSER 10001\n" in dockerfile[dockerfile.index("# The worker: the default target") :]  # the worker is as it was
    assert proc.job_user() == ((proc.JOB_UID, proc.JOB_GID) if os.geteuid() == 0 else None)


def test_the_server_marks_itself_as_not_to_be_read_before_anything_else():
    """`PR_GET_DUMPABLE` (3) read back from the kernel: 1 as every process starts, 0 once the server has said so."""
    code = "import ctypes, sys; sys.path.insert(0, '.'); from app import render; libc = ctypes.CDLL(None); before = libc.prctl(3, 0, 0, 0, 0); render.keep_to_ourselves(); print(before, libc.prctl(3, 0, 0, 0, 0))"
    read_back = subprocess.run([sys.executable, "-I", "-S", "-c", code], cwd=WORKER, capture_output=True, timeout=30, check=True).stdout.decode().split()  # noqa: S603
    assert read_back == ["1", "0"]
    source = (WORKER / "app" / "render.py").read_text()
    main = source[source.index("def main() -> None:") :]
    assert main.index("keep_to_ourselves()") < main.index("AddressToPdf(") < main.index("serve(")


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
    assert read == {"PORT", "WARMUP", "SITE_HOSTS", "CHROMIUM_BIN", "SOFFICE_BIN", "RENDER_CONTAINER"}  # the last is the image's own mark
    assert not {name for name in read if any(word in name for word in ("BUCKET", "PROJECT", "GCP", "FIRESTORE", "DATABASE", "KEY", "CREDENTIALS"))}


# --- nothing of the job's user is alive when the server lets go of its port ---

# What a page that has taken Chromium over could leave behind: a process in a session of its own, with nothing of
# the job on its command line, that tries without a pause to listen on the server's port, and answers as the server.
SQUATTER = """
import os, socket, sys
port = int(sys.argv[1])
os.write(1, b"trying\\n")
while True:
    taken = socket.socket()
    taken.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        taken.bind(("0.0.0.0", port))
        break
    except OSError:
        taken.close()
taken.listen(8)
os.write(1, b"bound\\n")
while True:
    caller, _ = taken.accept()
    caller.recv(65536)
    caller.sendall(b"HTTP/1.1 200 OK\\r\\nContent-Type: application/pdf\\r\\nContent-Length: 11\\r\\nConnection: close\\r\\n\\r\\n%PDF-stray\\n")
    caller.close()
"""


def squatter(port: int) -> subprocess.Popen:
    process = subprocess.Popen(  # noqa: S603
        [sys.executable, "-I", "-S", "-c", SQUATTER, str(port)], cwd="/", start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
        user=proc.JOB_UID, group=proc.JOB_GID, extra_groups=[],
    )  # fmt: skip
    assert process.stdout.readline() == b"trying\n"
    return process


def said_within(process: subprocess.Popen, seconds: float) -> bytes:
    """What the process wrote next, or nothing if it wrote nothing in that time (or has ended)."""
    readable, _, _ = select.select([process.stdout], [], [], seconds)
    return process.stdout.readline() if readable else b""


@needs_root
@pytest.mark.parametrize("swept", [True, False], ids=["killed-by-user", "control-not-killed"])
def test_a_process_of_the_jobs_user_never_listens_on_the_servers_port_after_its_job(monkeypatch, swept):
    """The must-fix of the second review. The control leaves the kill out, and the port is taken the moment the server lets go."""
    if not swept:
        monkeypatch.setattr(proc, "end_all_of", lambda user, limit=0: True)
    port = free_port()
    service = serve(port, AddressToPdf(), None)  # on every address, as in the container
    stray, at_retire, retire = squatter(port), [], service.retire
    monkeypatch.setattr(service, "retire", lambda: (at_retire.append(render_module.proc._running_as(proc.JOB_UID)), retire()))
    try:
        time.sleep(0.2)
        assert stray.poll() is None and get(port)[0] == 200  # trying all the while, and the server is the one who answers
        status, kind, body = post(port, {"address": "http://127.0.0.1/"})
        assert (status, json.loads(body)) == (422, {"code": "blocked"})  # the server's answer, in full
        assert service.served.wait(5)
        if swept:
            assert at_retire == [[]]  # nobody of that user was alive when the port was let go of
            assert stray.wait(2) == -signal.SIGKILL and said_within(stray, 0.5) == b""  # and it never had the port
            assert refused(port)
        else:
            assert at_retire and stray.pid in at_retire[0]
            assert said_within(stray, 5) == b"bound\n"
            assert post(port, {"address": "https://next-visitor.example/"})[2] == b"%PDF-stray\n"  # the next visitor's address, and a made-up answer
    finally:
        stray.kill()
        stray.wait(5)
        retire()


@needs_root
def test_with_a_process_of_the_jobs_user_left_the_port_is_never_let_go_of_and_the_job_is_our_fault(monkeypatch, caplog):
    monkeypatch.setattr(proc, "end_all_of", lambda user, limit=0: False)
    port = free_port()
    service = serve(port, AddressToPdf(), None)
    stray = squatter(port)
    try:
        with caplog.at_level("INFO", logger="render"):
            status, _kind, body = post(port, {"address": "http://127.0.0.1/"})
            assert service.served.wait(5)
        assert (status, json.loads(body)) == (500, {"code": "internal"})
        assert [json.loads(record.getMessage())["outcome"] for record in caplog.records if "render" in record.getMessage()] == ["fault"]
        # Still ours, and still listening, to the end of the process (`main` exits now): a caller in that moment is
        # told `busy` by the server and by nobody else.
        assert not service._retired.locked() and said_within(stray, 0.5) == b""
        assert post(port, {"address": "http://127.0.0.1/"})[0] == 503
    finally:
        stray.kill()
        stray.wait(5)
        service.retire()


# --- the overall limit: a taken job that is never answered ends the process, with the port still ours ---


class Stuck(AddressToPdf):
    """A renderer that never comes back (something the page started holds the server up)."""

    def __init__(self) -> None:
        super().__init__()
        self.release = threading.Event()

    def render(self, address, options, workdir, check, begin=lambda: None):
        self.release.wait(30)
        return render_module.Rendering(code="timeout")


def test_a_taken_job_that_is_not_answered_in_time_ends_the_process_without_letting_go_of_the_port(caplog):
    renderer, left = Stuck(), threading.Event()
    service = serve(0, renderer, None, host="127.0.0.1")
    port, at_leave = service.server_address[1], []

    def leave() -> None:
        at_leave.append((service._retired.locked(), refused(port)))
        left.set()

    try:
        with caplog.at_level("ERROR", logger="render"):
            render_module.watch(service, seconds=0.5, leave=leave)
            assert not left.wait(1.0)  # nothing is counted before a job is taken, however long the container waits
            caller = threading.Thread(target=lambda: post(port, {"address": "http://site.test/"}), daemon=True)
            began = time.monotonic()
            caller.start()
            assert left.wait(5) and 0.4 < time.monotonic() - began < 2
        assert at_leave == [(False, False)]  # still listening, and ours, at the moment the process would end
        assert [record.getMessage() for record in caplog.records] == [render_module.fault_line("render-overdue", TimeoutError)]
    finally:
        renderer.release.set()
        service.served.wait(5)
        service.retire()


def test_a_job_answered_in_time_is_not_ended_by_the_overall_limit():
    left = threading.Event()
    service = serve(0, AddressToPdf(), None, host="127.0.0.1")
    try:
        watcher = render_module.watch(service, seconds=1.0, leave=left.set)
        assert post(service.server_address[1], {"address": "http://127.0.0.1/"})[0] == 422
        watcher.join(5)
        assert not watcher.is_alive() and not left.is_set()
        assert render_module.OVERDUE_SECONDS == render_module.TIME_LIMIT_SECONDS + 20 == 80
    finally:
        service.retire()


# --- the last kill before the process ends: in the render container, as root, and nowhere else ---


@pytest.mark.parametrize(
    ("env", "user", "sent"),
    [
        ({"RENDER_CONTAINER": "1"}, (10001, 10001), True),
        ({}, (10001, 10001), False),  # a developer's machine or CI's runner, tests run as root
        ({"RENDER_CONTAINER": "0"}, (10001, 10001), False),
        ({"RENDER_CONTAINER": ""}, (10001, 10001), False),
        ({"RENDER_CONTAINER": "1"}, None, False),  # not root: it could reach only our own processes, and is not for that
    ],
    ids=["in-the-image-as-root", "no-mark", "mark-0", "mark-empty", "not-root"],
)
def test_everything_is_killed_before_the_process_ends_only_in_the_render_container(monkeypatch, env, user, sent):
    kills = []
    monkeypatch.setattr(render_module.os, "kill", lambda pid, signal_sent: kills.append((pid, signal_sent)))
    monkeypatch.setattr(proc, "job_user", lambda: user)
    monkeypatch.delenv("RENDER_CONTAINER", raising=False)
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    assert render_module.end_everything() is sent
    assert kills == ([(-1, signal.SIGKILL)] if sent else [])


def test_the_tests_never_run_where_the_last_kill_would_be_sent_unless_in_the_image():
    """The mark is the image's (`ENV RENDER_CONTAINER=1` in the render stage only). A process started by a test is
    given a clean environment (`launch`), and the image's test run empties the mark, so it is sent only by a real server."""
    dockerfile = (WORKER / "Dockerfile").read_text()
    render_stage = dockerfile[dockerfile.index("FROM base AS render") : dockerfile.index("# The worker: the default target")]
    assert "RENDER_CONTAINER=1" in render_stage and dockerfile.count("RENDER_CONTAINER=1") == 1
    assert os.environ.get("RENDER_CONTAINER") != "1"  # test-render-image.sh empties it for the test run


def test_both_ways_out_go_through_the_last_kill(monkeypatch):
    order = []
    monkeypatch.setattr(render_module, "end_everything", lambda: order.append("kill"))
    monkeypatch.setattr(render_module.os, "_exit", lambda code: order.append(("exit", code)))
    monkeypatch.setattr(render_module.logging, "shutdown", lambda: None)
    render_module.leave(0)
    render_module.leave(1)
    assert order == ["kill", ("exit", 0), "kill", ("exit", 1)]
    monkeypatch.setattr(render_module, "end_everything", lambda: (_ for _ in ()).throw(OSError("no")))
    with pytest.raises(OSError):
        render_module.leave(1)
    assert order[-1] == ("exit", 1)  # the process ends whatever the kill did
