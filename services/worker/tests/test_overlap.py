"""Address jobs that overlap (docs/specs/f14-html-to-pdf.md §3.3 and §3.8; docs/evals/f14-html-to-pdf.md, run 3, M7).

What staging showed on 7 Dec 2026: of five jobs started in the same second, two ended "failed on our side",
twice. Each had been handed, by Cloud Run's front end, to an instance whose container had ended 0.4 to 0.7 s
before (one job per container life), and the front end answered 503 itself within 2 ms. Here the same thing is
built on loopback and the whole job is run through it:

- the renderer is the real service (`app.render.serve`: one job, `busy` for a second, the port let go of
  before the answer), with a stand-in where Chromium would be;
- `FrontEnd` answers as Cloud Run does: one request an instance, a new instance when none is free (the
  request waits for it), at most `pool` of them, 429 when a request has waited too long for room, and its
  own 503 page, at once, for a request it hands to an instance that has ended and that it has not yet
  noticed is gone;
- the worker is the real `run_job` with the real HTML converter and the real call (`app.remote`), two at
  a time and in order, as the queue hands jobs out.
"""

import http.client
import json
import queue
import threading
import time
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from app import remote
from app import render as render_module
from app.converters.html import HtmlToPdf
from app.jobs import run_job
from app.render import AddressToPdf, serve

from .conftest import ENV

# Cloud Run's own words for it, as its request log has them (the body the caller gets is a page of its own).
GONE_PAGE = b"<html><title>503 Service Unavailable</title>The request failed because either the HTTP response was malformed or connection to the instance had an error.</html>"


class Prints(AddressToPdf):
    """Where Chromium would be: `begin()` as the real renderer calls it, then the page is "printed" and counted."""

    def __init__(self, printed: list[str], seconds: float) -> None:
        super().__init__()
        self.printed, self.seconds = printed, seconds

    def render(self, address, options, workdir, check, begin=lambda: None):
        begin()
        self.printed.append(address)  # from here the page has been run: never a second time
        time.sleep(self.seconds)
        pdf = workdir / "out.pdf"
        pdf.write_bytes(b"%PDF-1.7 " + address.encode())
        return render_module.Rendering(pdf=pdf)


class _Instance:
    def __init__(self, printed: list[str], job_seconds: float, start_seconds: float) -> None:
        self.ready_at = time.monotonic() + start_seconds  # a container start
        self.service = serve(0, Prints(printed, job_seconds), None, host="127.0.0.1")
        self.port = self.service.server_address[1]
        self.carrying = False  # the front end's own count: one request an instance
        self.ended_at: float | None = None


class FrontEnd(ThreadingHTTPServer):
    """Cloud Run's front end before a pool of renderers, as far as a caller can tell."""

    daemon_threads = True

    def __init__(self, *, pool: int = 2, job_seconds: float = 0.05, start_seconds: float = 0.2, stale_seconds: float = 0.5, pending_seconds: float = 3.0) -> None:
        self.pool, self.job_seconds, self.start_seconds = pool, job_seconds, start_seconds
        self.stale_seconds, self.pending_seconds = stale_seconds, pending_seconds
        self.printed: list[str] = []
        self.instances: list[_Instance] = []
        self.said: list[int] = []  # the status of every answer, in order
        self.gone = self.no_room = self.started = 0
        self.routing = threading.Lock()
        super().__init__(("127.0.0.1", 0), _Route)
        threading.Thread(target=self.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True).start()

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server_address[1]}"

    def choose(self) -> _Instance | None:
        """An instance for one request, or None when there is no room yet. Called with `routing` held."""
        now = time.monotonic()
        for instance in self.instances:
            if instance.ended_at is None and instance.service.served.is_set():
                instance.ended_at = now  # its one job is answered: the container exits
        # An ended instance is still believed in for a moment: this is the whole fault.
        self.instances = [i for i in self.instances if i.ended_at is None or now - i.ended_at < self.stale_seconds]
        for instance in self.instances:
            if not instance.carrying and now >= instance.ready_at:
                instance.carrying = True
                return instance
        if len(self.instances) < self.pool:
            self.instances.append(_Instance(self.printed, self.job_seconds, self.start_seconds))
            self.started += 1
        return None

    def __enter__(self):
        return self

    def __exit__(self, *_exc) -> None:
        self.shutdown()
        self.server_close()
        for instance in self.instances:
            instance.service.retire()


class _Route(BaseHTTPRequestHandler):
    server: FrontEnd
    protocol_version = "HTTP/1.1"

    def log_message(self, *_args) -> None:
        pass

    def _say(self, status: int, kind: str, body: bytes) -> None:
        self.server.said.append(status)
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(body)
        self.close_connection = True

    def do_POST(self) -> None:  # noqa: N802
        front = self.server
        body = self.rfile.read(int(self.headers["Content-Length"]))
        waited_from = time.monotonic()
        while True:
            with front.routing:
                instance = front.choose()
            if instance:
                break
            if time.monotonic() - waited_from > front.pending_seconds:
                front.no_room += 1
                self._say(429, "text/html", b"Rate exceeded.")  # "no available instance": the request was given to none
                return
            time.sleep(0.01)
        try:
            to = http.client.HTTPConnection("127.0.0.1", instance.port, timeout=30)
            try:
                to.request("POST", self.path, body=body, headers={"Content-Type": "application/json"})
                answer = to.getresponse()
                status, kind, data = answer.status, answer.headers.get("Content-Type", ""), answer.read()
            finally:
                to.close()
        except (OSError, http.client.HTTPException):
            # The container has ended and nothing listens: "connection to the instance had an error", at once.
            front.gone += 1
            self._say(503, "text/html", GONE_PAGE)
            return
        finally:
            instance.carrying = False
        self._say(status, kind, data)


def address(number: int) -> str:
    return f"https://example.com/page-{number}?token=secret-{number}"


def run_all(front: FrontEnd, store, blobs, monkeypatch, count: int, workers: int = 2) -> list[tuple[int, str]]:
    """Start `count` address jobs together and run them `workers` at a time, in order. How each ended, in the order they ended."""
    monkeypatch.setattr(remote, "render_url", lambda: front.url)
    monkeypatch.setattr(remote, "fetch_pdf", partial(remote.fetch_pdf, token=lambda audience: "signed"))
    line: queue.Queue[int] = queue.Queue()
    for number in range(count):
        store.put({"tool": "html-to-pdf", "state": "queued", "input": {"address": address(number), "name": f"page-{number}.url"}, "options": {}}, f"job-{number:02d}-0123456789abcdef")
        line.put(number)
    ended: list[tuple[int, str]] = []

    def worker() -> None:
        while True:
            try:
                number = line.get_nowait()
            except queue.Empty:
                return
            ended.append((number, run_job(store, blobs, ENV, f"job-{number:02d}-0123456789abcdef", 0, {"html-to-pdf": HtmlToPdf(poll=0.05)})))

    threads = [threading.Thread(target=worker, daemon=True) for _ in range(workers)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(60)
    assert not any(thread.is_alive() for thread in threads)
    return ended


def assert_all_done_and_printed_once(front: FrontEnd, store, blobs, ended, count: int) -> None:
    assert sorted(ended) == [(number, "done") for number in range(count)]
    assert sorted(front.printed) == sorted(address(number) for number in range(count))  # each page once, none twice
    for number in range(count):
        job = store.data(f"job-{number:02d}-0123456789abcdef")
        assert job["state"] == "done" and "error" not in job and "address" not in job["input"]
        assert blobs.objects[f"jobs/job-{number:02d}-0123456789abcdef/out"] == b"%PDF-1.7 " + address(number).encode()


@pytest.mark.parametrize("round_", [1, 2])
def test_five_address_jobs_started_together_all_finish_and_each_page_is_printed_once(store, blobs, monkeypatch, round_, caplog):
    """The evaluator's test, 5 together, twice: 10 of 10 done."""
    with FrontEnd() as front, caplog.at_level("INFO", logger="worker"):
        ended = run_all(front, store, blobs, monkeypatch, 5)
        assert_all_done_and_printed_once(front, store, blobs, ended, 5)
        # The fault was met, or this test shows nothing: the front end answered for an instance that had ended.
        assert front.gone >= 1 and 503 in front.said
    calls = [json.loads(record.getMessage()) for record in caplog.records if '"render-call"' in record.getMessage()]
    assert len(calls) == 5 and all(call["ended"] == "done" for call in calls) and sum(call["gone"] for call in calls) == front.gone
    assert "secret-" not in caplog.text


def test_control_the_same_burst_fails_as_staging_did_when_the_503_is_not_read_as_nothing_begun(store, blobs, monkeypatch):
    """What ran on staging (8f2e7e3): the front end's 503 ended the job as a fault of ours. With the rule off, this
    burst loses jobs the same way, so the test above is a test of the rule."""
    monkeypatch.setattr(remote, "NOT_BEGUN_SECONDS", 0.0)
    with FrontEnd() as front:
        ended = run_all(front, store, blobs, monkeypatch, 5)
        failed = [number for number, outcome in ended if outcome == "failed"]
        assert failed and front.gone == len(failed)
        for number in failed:
            error = store.data(f"job-{number:02d}-0123456789abcdef")["error"]
            assert error["code"] == "internal"
            # And the words, when it is a fault of ours on an address: there is no file to speak of.
            assert error["message"] == HtmlToPdf.address_messages["internal"] and "file" not in error["message"]
        assert len(front.printed) == 5 - len(failed) == len(set(front.printed))


def test_one_worker_takes_them_in_order_and_each_waits_for_a_fresh_container(store, blobs, monkeypatch):
    with FrontEnd(pool=1) as front:
        ended = run_all(front, store, blobs, monkeypatch, 4, workers=1)
        assert ended == [(number, "done") for number in range(4)]  # in the order they were started
        assert_all_done_and_printed_once(front, store, blobs, ended, 4)
        assert front.printed == [address(number) for number in range(4)] and front.started == 4  # one container a job
        assert front.gone >= 3  # every job after the first met the container that had just ended


def test_no_room_for_a_while_is_waited_out_not_failed(store, blobs, monkeypatch):
    """Three callers and a pool of one whose front end gives up on a waiting request quickly (429, "no available
    instance"): each call is sent again until there is room. Nothing fails because others are running."""
    with FrontEnd(pool=1, pending_seconds=0.3, job_seconds=0.3) as front:
        ended = run_all(front, store, blobs, monkeypatch, 3, workers=3)
        assert_all_done_and_printed_once(front, store, blobs, ended, 3)
        assert front.no_room >= 1 and 429 in front.said


@pytest.mark.filterwarnings("ignore::pytest.PytestUnhandledThreadExceptionWarning")  # the stand-in's way of dying
def test_a_renderer_that_dies_with_the_page_in_hand_is_still_one_run_and_one_failed_job(store, blobs, monkeypatch):
    """The other side of the rule: once a page was begun, the front end's same 503 ends the job. A page that kills
    its renderer cannot buy a second run by being quick: it does not have the address until the hold is over."""

    class Dies(Prints):
        def render(self, address, options, workdir, check, begin=lambda: None):
            begin()
            self.printed.append(address)
            raise SystemExit  # the handler's thread ends with no answer written: the front end sees the connection drop

    with FrontEnd() as front:
        monkeypatch.setattr("tests.test_overlap.Prints", Dies)
        ended = run_all(front, store, blobs, monkeypatch, 1, workers=1)
        assert ended == [(0, "failed")] and front.printed == [address(0)] and front.said == [503]
        assert store.data("job-00-0123456789abcdef")["error"]["code"] == "internal"
