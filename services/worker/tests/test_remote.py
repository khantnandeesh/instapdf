"""The worker's one call to the renderer (app/remote.py; docs/specs/f14-html-to-pdf.md §3.2, AC-1877), against a fake renderer on loopback."""

import http.client
import json
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from app import remote
from app.errors import ConversionError
from app.remote import fetch_pdf, identity_token, render_url

PDF = b"%PDF-1.7 printed by the fake renderer"
LATE = remote.NOT_BEGUN_SECONDS + 0.1  # an answer after this long is no longer "at once"
ADDRESS = "https://example.com/secret-path?token=secret"


def said(status: int, code: str):
    return (status, "application/json", json.dumps({"code": code}).encode())


class Renderer(ThreadingHTTPServer):
    """Answers each `POST /render` with the next of `answers`: `(status, type, body)`, or a callable given the handler."""

    daemon_threads = True

    def __init__(self, *answers) -> None:
        self.answers, self.heard = list(answers), []
        super().__init__(("127.0.0.1", 0), _Handler)
        threading.Thread(target=self.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True).start()

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server_address[1]}"

    def __enter__(self):
        return self

    def __exit__(self, *_exc) -> None:
        self.shutdown()
        self.server_close()


class _Handler(BaseHTTPRequestHandler):
    server: Renderer

    def log_message(self, *_args) -> None:
        pass

    def do_POST(self) -> None:  # noqa: N802
        body = self.rfile.read(int(self.headers["Content-Length"]))
        index = len(self.server.heard)
        self.server.heard.append((self.path, dict(self.headers), body))
        answer = self.server.answers[min(index, len(self.server.answers) - 1)]
        if callable(answer):
            answer(self)
            return
        status, kind, data = answer
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def fetch(renderer_url: str, out, check=lambda: None, begun=lambda: None, **kw):
    kw.setdefault("pause", 0.01)
    kw.setdefault("poll", 0.05)
    return fetch_pdf(renderer_url, ADDRESS, {"pageSize": "a4"}, out, check, begun, token=kw.pop("token", lambda audience: f"token-for-{audience}"), **kw)


def code_of(renderer_url: str, out, **kw) -> str:
    with pytest.raises(ConversionError) as raised:
        fetch(renderer_url, out, **kw)
    assert not out.exists()  # never a partial or a wrong file
    return raised.value.code


def hang_up(handler) -> None:
    """The container died: the connection is dropped with no answer."""
    handler.connection.shutdown(socket.SHUT_RDWR)
    handler.close_connection = True


def after(seconds: float, then):
    def answer(handler) -> None:
        time.sleep(seconds)
        if callable(then):
            then(handler)
        else:
            status, kind, data = then
            handler.send_response(status)
            handler.send_header("Content-Type", kind)
            handler.send_header("Content-Length", str(len(data)))
            handler.end_headers()
            handler.wfile.write(data)

    return answer


# --- the address of the renderer ---


@pytest.mark.parametrize(
    ("setting", "url"),
    [
        ("https://render-staging-abc123-el.a.run.app", "https://render-staging-abc123-el.a.run.app"),
        ("https://render-prod-1234567890.asia-south1.run.app/", "https://render-prod-1234567890.asia-south1.run.app"),
        ("", None),
        ("http://render-staging-abc.a.run.app", None),
        ("https://render-staging-abc.a.run.app/render", None),
        ("https://render-staging-abc.a.run.app.evil.example", None),
        ("https://evil.example/?x=.run.app", None),
        ("https://user@render-staging-abc.a.run.app", None),
        ("https://render-staging-abc.a.run.app:8443", None),
        ("https://169.254.169.254", None),
    ],
)
def test_the_renderers_address_is_taken_only_if_it_is_a_cloud_run_one(setting, url):
    assert render_url({"RENDER_URL": setting}) == url
    assert render_url({}) is None


def test_the_identity_token_is_asked_of_the_metadata_server_for_that_audience(monkeypatch):
    asked = []

    class Answer:
        def __enter__(self):
            return self

        def __exit__(self, *_exc) -> None:
            pass

        def read(self) -> bytes:
            return b"signed.token.value\n"

    def urlopen(request, timeout):
        asked.append((request.full_url, dict(request.header_items()), timeout))
        return Answer()

    monkeypatch.setattr(remote.urllib.request, "urlopen", urlopen)
    assert identity_token("https://render-staging-abc.a.run.app") == "signed.token.value"
    ((url, headers, timeout),) = asked
    assert url == "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=https%3A%2F%2Frender-staging-abc.a.run.app"
    assert headers == {"Metadata-flavor": "Google"} and timeout == 5


# --- one signed call ---


def test_the_call_is_signed_and_carries_the_address_in_its_body_only(tmp_path):
    out, order = tmp_path / "out.pdf", []
    with Renderer((200, "application/pdf", PDF)) as renderer:
        fetch(renderer.url, out, begun=lambda: order.append(("begun", len(renderer.heard))), token=lambda audience: order.append(("token", audience)) or "signed")
        assert out.read_bytes() == PDF
        ((path, headers, body),) = renderer.heard
        assert path == "/render"  # the address is in no URL
        assert headers["Authorization"] == "Bearer signed" and headers["Content-Type"] == "application/json"
        assert json.loads(body) == {"address": ADDRESS, "options": {"pageSize": "a4"}}
        assert not [value for name, value in headers.items() if "example.com" in value or "secret" in value]
        # The token is for the renderer's own address, and the job is marked before anything is sent.
        assert order == [("token", renderer.url), ("begun", 0)]


@pytest.mark.parametrize(
    ("answer", "code"),
    [
        (said(422, "blocked"), "blocked"),
        (said(422, "unreachable"), "unreachable"),
        (said(422, "timeout"), "timeout"),
        (said(422, "too-large"), "too-large"),
        (said(500, "internal"), "internal"),
        (said(422, "something-new"), "internal"),
        (said(422, "busy"), "internal"),
        (said(503, "overloaded"), "internal"),
        ((422, "application/json", b"[1, 2]"), "internal"),
        ((422, "application/json", b"not json"), "internal"),
        ((200, "text/html", b"<h1>Sign in</h1>"), "internal"),
        ((200, "application/pdf", b"<html>not a PDF</html>"), "internal"),
        ((200, "application/pdf", b""), "internal"),
        ((403, "text/html", b"Forbidden"), "internal"),
        ((404, "application/json", b'{"code": "blocked"}'), "internal"),
    ],
)
def test_each_answer_becomes_one_of_this_tools_codes_and_is_never_asked_for_twice(tmp_path, answer, code):
    with Renderer(answer) as renderer:
        assert code_of(renderer.url, tmp_path / "out.pdf") == code
        assert len(renderer.heard) == 1


def test_a_pdf_over_the_limit_is_too_large_and_is_not_kept(tmp_path, monkeypatch):
    monkeypatch.setattr(remote, "MAX_PDF_BYTES", 1000)
    with Renderer((200, "application/pdf", b"%PDF-" + b"x" * 200_000)) as renderer:
        assert code_of(renderer.url, tmp_path / "out.pdf") == "too-large"
        assert len(renderer.heard) == 1


# --- asked again only when nothing was begun ---


@pytest.mark.parametrize("nobody", [said(503, "busy"), (429, "text/html", b"Rate exceeded."), (429, "application/json", b'{"code": "blocked"}')])
def test_a_renderer_with_no_room_is_asked_again_and_the_page_is_printed_once(tmp_path, nobody):
    out, marked = tmp_path / "out.pdf", []
    with Renderer(nobody, nobody, (200, "application/pdf", PDF)) as renderer:
        fetch(renderer.url, out, begun=lambda: marked.append(1))
        assert out.read_bytes() == PDF and len(renderer.heard) == 3
        assert marked == [1]  # the job is marked once, whatever the number of sends
    with Renderer(nobody) as renderer:
        # Still no room when the wait is over: "try again in a moment". Until then it keeps asking (there is no
        # count of sends: on staging a burst met four instances in a row that had just ended), a little later each time.
        began = time.monotonic()
        assert code_of(renderer.url, out, wait=0.5) == "timeout"
        assert 0.4 < time.monotonic() - began < 3 and remote.TRIES < len(renderer.heard) <= 0.5 / 0.01


@pytest.mark.parametrize(
    ("died", "code"),
    [
        (hang_up, "unreachable"), (after(0.5, hang_up), "unreachable"),
        ((502, "text/html", b"Bad gateway"), "internal"), (after(LATE, (503, "text/html", b"Service Unavailable")), "internal"),
        ((500, "text/plain", b""), "internal"), ((200, "text/html", b"what"), "internal"),
        (after(LATE, (503, "application/json", b'{"error": "unavailable"}')), "internal"),
    ],
    ids=["hung-up-at-once", "hung-up-later", "502", "503-not-ours", "500-not-ours", "200-not-ours", "503-json-not-ours"],
)  # fmt: skip
def test_a_call_that_was_written_is_never_sent_again_however_soon_it_failed(tmp_path, died, code):
    """S1 of the review: a renderer that took the request may have begun on the page before it died, at once or later.
    (A failure within 3 s of the send used to be sent again: a page that kills its renderer quickly was run three times.)
    The words differ: no answer at all is "couldn't load"; an answer that is not our renderer's (Cloud Run's front end
    says 503 for a container that died with a request in hand) is a fault of ours, "try again", and never "check the
    address", which was good. The one such answer that is sent again is the next test's: the front end's 503 that
    came back before any renderer could have begun."""
    with Renderer(died, (200, "application/pdf", PDF)) as renderer:
        assert code_of(renderer.url, tmp_path / "out.pdf") == code
        assert len(renderer.heard) == 1


# --- the front end's 503 for an instance that has gone (staging, 7 Dec 2026: 4 of 10 jobs started together) ---

GONE = (503, "text/html", b"Service Unavailable")  # the front end's own page; the renderer's answers are JSON with a code


def test_a_503_that_is_not_the_renderers_and_came_at_once_is_asked_again_and_the_page_is_printed_once(tmp_path, caplog):
    """Cloud Run still routes to an instance for a moment after its container has ended, and answers 503 itself
    within milliseconds. No renderer can have given a page to Chromium that soon (it holds the address back for
    `ADDRESS_HOLD_SECONDS`, twice the time allowed here), so the call is sent again; the job is not failed."""
    out, marked = tmp_path / "out.pdf", []
    with Renderer(GONE, GONE, GONE, GONE, (200, "application/pdf", PDF)) as renderer, caplog.at_level("INFO", logger="worker"):
        fetch(renderer.url, out, begun=lambda: marked.append(1))
        assert out.read_bytes() == PDF and len(renderer.heard) == 5 and marked == [1]
    (line,) = [json.loads(record.getMessage()) for record in caplog.records]
    assert isinstance(line.pop("gone_ms"), int)  # how long the run of them lasted
    assert {key: line[key] for key in ("message", "ended", "sends", "gone", "busy", "no-room", "no-connection")} == {
        "message": "render-call", "ended": "done", "sends": 5, "gone": 4, "busy": 0, "no-room": 0, "no-connection": 0,
    }  # fmt: skip
    assert set(line) == {"message", "ended", "sends", "gone", "busy", "no-room", "no-connection", "ms"} and isinstance(line["ms"], int)  # and `gone_ms`, above
    assert "example.com" not in caplog.text and "secret" not in caplog.text  # numbers and our own words only


def test_instances_that_keep_being_gone_end_as_too_slow_when_the_wait_is_over_never_as_our_fault(tmp_path):
    with Renderer(GONE) as renderer:
        assert code_of(renderer.url, tmp_path / "out.pdf", wait=0.4) == "timeout"
        assert len(renderer.heard) > remote.TRIES


def test_ended_instances_and_nothing_else_for_a_while_is_an_outage_said_soon_and_as_our_fault(tmp_path, caplog):
    """A renderer that is down answers like this for ever. The job must not hold a worker for the whole 75 s and then
    say "this page took too long": after `GONE_SECONDS` of nothing else it ends as a fault of ours."""
    with Renderer(GONE) as renderer, caplog.at_level("INFO", logger="worker"):
        began = time.monotonic()
        assert code_of(renderer.url, tmp_path / "out.pdf", wait=30.0, gone=0.3) == "internal"
        assert 0.3 <= time.monotonic() - began < 3 and len(renderer.heard) > remote.TRIES
    (line,) = [json.loads(record.getMessage()) for record in caplog.records]
    assert line["ended"] == "internal" and line["gone_ms"] >= 300 and line["gone"] == line["sends"] == len(renderer.heard)
    assert remote.GONE_SECONDS == 15.0 < remote.WAIT_SECONDS


@pytest.mark.parametrize("between", [said(503, "busy"), (429, "text/html", b"Rate exceeded.")])
def test_busy_or_no_room_between_them_means_work_is_ahead_and_the_whole_wait_stands(tmp_path, between, caplog):
    """A burst: ended instances, and containers that are taken or not there yet. That run is broken each time, so
    it lasts far longer than the outage limit and still ends with the page printed."""
    answers = [GONE, GONE, between] * 12
    with Renderer(*answers, (200, "application/pdf", PDF)) as renderer, caplog.at_level("INFO", logger="worker"):
        began = time.monotonic()
        fetch(renderer.url, tmp_path / "out.pdf", gone=0.15)
        assert time.monotonic() - began > 0.6 and len(renderer.heard) == len(answers) + 1
    (line,) = [json.loads(record.getMessage()) for record in caplog.records]
    assert line["ended"] == "done" and line["gone"] == 24 and line["gone_ms"] < 150


def test_no_send_is_written_when_the_wait_would_be_over_before_it(tmp_path, monkeypatch):
    """The pause that does not fit in what is left of the wait ends the call there: a send written then would be
    dropped at once, and a renderer might take it."""
    sends, real = [], remote._send

    def send(*args):
        sends.append(time.monotonic())
        return real(*args)

    monkeypatch.setattr(remote, "_send", send)
    with Renderer(said(503, "busy")) as renderer:
        began = time.monotonic()
        assert code_of(renderer.url, tmp_path / "out.pdf", wait=0.5, pause=0.2) == "timeout"
        # Sends at 0 and after 0.2 s; the next pause (0.4 s) does not fit, so there is no third and no waiting it out.
        assert len(sends) == len(renderer.heard) == 2 and time.monotonic() - began < 0.45


@pytest.mark.parametrize("late", [LATE, 1.0])
def test_the_same_503_later_than_any_renderer_holds_the_address_back_is_never_sent_again(tmp_path, late):
    """From then on a renderer may have begun on the page and died: one run, whatever the answer."""
    with Renderer(after(late, GONE), (200, "application/pdf", PDF)) as renderer:
        assert code_of(renderer.url, tmp_path / "out.pdf") == "internal"
        assert len(renderer.heard) == 1


@pytest.mark.parametrize("clock", ["monotonic", "time"])
def test_the_time_of_an_answer_is_the_longer_of_two_clocks(tmp_path, monkeypatch, clock):
    """A machine held still stops one clock, and the other can be set back: an answer is "at once" only by both."""
    real, calls = getattr(time, clock), []

    def jumping() -> float:
        # The first reading is the one taken as the request is written; every later one is 10 s on.
        calls.append(1)
        return real() + (0.0 if len(calls) == 1 else 10.0)

    with Renderer(GONE, (200, "application/pdf", PDF)) as renderer:
        signed = "token"
        connection = http.client.HTTPConnection("127.0.0.1", renderer.server_address[1], timeout=5)
        monkeypatch.setattr(remote.time, clock, jumping)
        try:
            assert remote._send(connection, b"{}", signed, tmp_path / "out.pdf") == "internal"
        finally:
            monkeypatch.undo()
            connection.close()
        assert len(renderer.heard) == 1


def test_a_cancel_during_the_pause_between_two_sends_is_seen_within_a_poll(tmp_path):
    class Cancelled(Exception):
        pass

    checks = []

    def check() -> None:
        checks.append(time.monotonic())
        if len(checks) >= 3:
            raise Cancelled

    with Renderer(GONE) as renderer:
        began = time.monotonic()
        with pytest.raises(Cancelled):
            fetch(renderer.url, tmp_path / "out.pdf", check=check, pause=30.0, poll=0.05)
        assert time.monotonic() - began < 2 and len(renderer.heard) == 1


def test_the_pause_grows_and_stops_growing(tmp_path, monkeypatch):
    slept, real = [], time.sleep

    def sleep(seconds: float) -> None:
        if seconds >= 0.005:  # not the sliver left when a sleep wakes a moment early
            slept.append(seconds)
        real(seconds)

    monkeypatch.setattr(remote.time, "sleep", sleep)
    with Renderer(*[GONE] * 6, (200, "application/pdf", PDF)) as renderer:
        fetch(renderer.url, tmp_path / "out.pdf", pause=0.01, poll=5.0)
        assert len(renderer.heard) == 7
    assert [round(value, 2) for value in slept] == [0.01, 0.02, 0.04, 0.08, 0.08, 0.08]
    assert (remote.PAUSE_SECONDS, remote.PAUSE_GROWTH) == (0.25, 8)  # 0.25 s, then 0.5, 1 and 2 s between sends


def test_nothing_listening_is_tried_three_times_and_could_not_be_loaded(tmp_path, monkeypatch):
    """The one failure that is sent again: the connection was never opened, so the request was never written."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    connects, real = [], http.client.HTTPConnection.connect

    def connect(self):
        connects.append(self.port)
        real(self)

    monkeypatch.setattr(http.client.HTTPConnection, "connect", connect)
    began = time.monotonic()
    assert code_of(f"http://127.0.0.1:{port}", tmp_path / "out.pdf", pause=0.05) == "unreachable"
    assert time.monotonic() - began < 3 and connects == [port] * remote.TRIES


def test_a_renderer_that_comes_up_between_two_tries_is_given_the_job_once(tmp_path, monkeypatch):
    with Renderer((200, "application/pdf", PDF)) as renderer:
        real, tries = http.client.HTTPConnection.connect, []

        def connect(self):
            tries.append(1)
            if len(tries) < 3:
                raise ConnectionRefusedError
            real(self)

        monkeypatch.setattr(http.client.HTTPConnection, "connect", connect)
        fetch(renderer.url, tmp_path / "out.pdf")
        assert (tmp_path / "out.pdf").read_bytes() == PDF and len(renderer.heard) == 1 and len(tries) == 3


def test_the_limits_and_the_codes_have_one_source_each():
    from app import render
    from app.converters import html

    assert remote.MAX_PDF_BYTES == html.MAX_PDF_BYTES == html.Visit(quiet_for=lambda: 0.0, shut=lambda: None).pdf_bytes == 50 * 1024 * 1024
    assert render.TIME_LIMIT_SECONDS is html.TIME_LIMIT_SECONDS and remote.WAIT_SECONDS == html.TIME_LIMIT_SECONDS + 15 == 75.0
    assert render.CODES == html.ADDRESS_CODES == frozenset(html.HtmlToPdf.address_messages) - {"internal"} == {"blocked", "unreachable", "timeout", "too-large"}
    assert remote.CODES == render.CODES | {"internal"} == frozenset(html.HtmlToPdf.address_messages)  # every code has its words for an address
    assert not hasattr(remote, "QUICK_SECONDS")
    # The one rule by the clock: what the worker reads as "no page was begun" is half of what the renderer holds the
    # address back for, and both are the one number.
    assert render.HOLD_SECONDS is html.ADDRESS_HOLD_SECONDS and remote.NOT_BEGUN_SECONDS == render.HOLD_SECONDS / 2 == 0.2


@pytest.mark.parametrize("answer", [said(422, "timeout"), said(500, "internal"), after(0.3, said(503, "busy"))])
def test_the_renderers_own_failure_is_never_sent_again(tmp_path, answer):
    """Its `busy` is the one exception, and that one is safe however late it comes: the renderer says it began nothing."""
    with Renderer(answer, (200, "application/pdf", PDF)) as renderer:
        if callable(answer):
            fetch(renderer.url, tmp_path / "out.pdf")
            assert len(renderer.heard) == 2
        else:
            code_of(renderer.url, tmp_path / "out.pdf")
            assert len(renderer.heard) == 1


def test_every_send_shares_one_wait(tmp_path):
    """No room, again and again: the tries end with the wait, they do not each get one."""
    with Renderer(after(0.4, said(503, "busy"))) as renderer:
        began = time.monotonic()
        assert code_of(renderer.url, tmp_path / "out.pdf", wait=0.6) == "timeout"
        assert time.monotonic() - began < 2 and len(renderer.heard) == 2


def test_a_renderer_that_takes_too_long_is_too_slow_and_is_hung_up_on(tmp_path):
    gone = threading.Event()

    def never(handler) -> None:
        handler.connection.settimeout(10)
        if handler.connection.recv(1) == b"":
            gone.set()

    with Renderer(never) as renderer:
        assert code_of(renderer.url, tmp_path / "out.pdf", wait=0.4) == "timeout"
        assert gone.wait(5)  # hanging up is what stops the renderer
        assert len(renderer.heard) == 1


# --- Cancel ---


def test_cancel_drops_the_call_and_the_renderer_sees_it_go(tmp_path):
    class Cancelled(Exception):
        pass

    gone, checks = threading.Event(), []

    def never(handler) -> None:
        handler.connection.settimeout(10)
        if handler.connection.recv(1) == b"":
            gone.set()

    def check() -> None:
        checks.append(1)
        if len(checks) == 3:
            raise Cancelled

    out = tmp_path / "out.pdf"
    with Renderer(never, (200, "application/pdf", PDF)) as renderer:
        began = time.monotonic()
        with pytest.raises(Cancelled):
            fetch(renderer.url, out, check=check)
        assert time.monotonic() - began < 2
        assert gone.wait(5)
        assert len(renderer.heard) == 1 and not out.exists()


def test_cancel_between_two_sends_sends_nothing_more(tmp_path):
    class Cancelled(Exception):
        pass

    def check() -> None:
        raise Cancelled

    with Renderer(said(503, "busy"), (200, "application/pdf", PDF)) as renderer:
        with pytest.raises(Cancelled):
            fetch(renderer.url, tmp_path / "out.pdf", check=check, poll=5.0)
        assert len(renderer.heard) == 1


# --- before the call: a fault of ours ---


def test_no_token_is_our_fault_and_the_job_is_not_marked(tmp_path):
    marked = []

    def no_token(_audience):
        raise OSError("metadata server unreachable")

    with Renderer((200, "application/pdf", PDF)) as renderer:
        with pytest.raises(OSError, match="metadata"):
            fetch(renderer.url, tmp_path / "out.pdf", begun=lambda: marked.append(1), token=no_token)
        assert marked == [] and renderer.heard == []


def test_a_job_that_cannot_be_marked_sends_nothing(tmp_path):
    class Stopped(Exception):
        pass

    def begun() -> None:
        raise Stopped

    with Renderer((200, "application/pdf", PDF)) as renderer:
        with pytest.raises(Stopped):
            fetch(renderer.url, tmp_path / "out.pdf", begun=begun)
        assert renderer.heard == []


def test_the_module_needs_no_google_library():
    import subprocess
    import sys
    from pathlib import Path

    listed = subprocess.run(  # noqa: S603
        [sys.executable, "-c", "import sys, app.remote; print('\\n'.join(sorted(sys.modules)))"],
        cwd=Path(__file__).resolve().parents[1], capture_output=True, timeout=30, check=True,
    ).stdout.decode().split()  # fmt: skip
    assert "app.remote" in listed and not [name for name in listed if name.split(".")[0] in ("google", "grpc", "requests")]
