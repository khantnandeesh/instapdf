"""The job's life in the store and the bucket (AC-1810 to AC-1815) and the HTTP surface."""

import json
import threading
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app import jobs
from app.converters.html import HtmlToPdf
from app.converters.word import WordToPdf
from app.errors import MESSAGES, ConversionError
from app.jobs import run_job
from app.main import create_app

from .conftest import ENV, JOB_ID, PAGE_TEXTS, needs_soffice
from .test_word import FIXTURES, pdf_pages

IN, OUT = f"jobs/{JOB_ID}/in", f"jobs/{JOB_ID}/out"
SPEC_WORDS = {
    "unreadable": "This file couldn't be read as a document. Check that it opens in Word, then try again.",
    "password": "This document is password-protected. Remove the password in Word, then try again.",
    "timeout": "This document took too long to convert. Try a smaller file.",
    "internal": "The conversion failed on our side and your file was deleted. Please try again.",
}


class StubConverter:
    """Stands in for LibreOffice where the test is about the job, not the document."""

    extensions = frozenset({"docx"})
    output_extension = "pdf"
    content_type = "application/pdf"

    def __init__(self, action=lambda check: None) -> None:
        self.action = action
        self.calls = 0

    def convert(self, src, workdir, check, options):
        self.options = options
        self.calls += 1
        self.action(check)
        out = workdir / "out.pdf"
        out.write_bytes(b"%PDF-1.7 stub")
        return out


def run(store, blobs, converter, attempt=0):
    return run_job(store, blobs, ENV, JOB_ID, attempt, {"word-to-pdf": converter})


def raise_fault(check):
    raise OSError("disk full")


def test_error_words_are_the_specs():
    assert MESSAGES == SPEC_WORDS


# --- AC-1810: a real conversion through the whole job ---


@needs_soffice
@pytest.mark.parametrize("extension", ["docx", "doc", "odt", "rtf"])
def test_job_converts_each_format(store, blobs, queue_job, documents, extension):
    queue_job(documents[extension], f"Annual report v1.2.{extension.upper()}")
    assert run_job(store, blobs, ENV, JOB_ID) == "done"

    job = store.data()
    assert job["state"] == "done"
    assert job["output"] == {"object": OUT, "name": "Annual report v1.2.pdf", "size": len(blobs.objects[OUT])}
    assert isinstance(job["startedAt"], datetime) and isinstance(job["finishedAt"], datetime)
    assert "error" not in job
    pages = pdf_pages(blobs.objects[OUT])
    assert len(pages) == len(PAGE_TEXTS)
    assert all(text in page for page, text in zip(pages, PAGE_TEXTS, strict=True))
    assert IN not in blobs.objects  # AC-1815


# --- AC-1811: only a queued job runs ---


@pytest.mark.parametrize("state", ["uploading", "working", "done", "failed", "cancelled"])
def test_job_not_queued_is_skipped(store, blobs, queue_job, state):
    queue_job(b"upload", "a.docx", state=state)
    before = dict(store.data())
    converter = StubConverter()
    assert run(store, blobs, converter) == "skipped"
    assert converter.calls == 0
    assert store.data() == before
    assert blobs.objects == {IN: b"upload"}


def test_missing_job_is_skipped(store, blobs):
    assert run(store, blobs, StubConverter()) == "skipped"


# --- AC-1812: two deliveries, one conversion ---


def test_two_deliveries_run_one_conversion(store, blobs, queue_job):
    queue_job(b"upload", "a.docx")
    both_have_read = threading.Barrier(2, timeout=10)
    first_reads = iter([True, True])

    def wait_for_the_other():
        if next(first_reads, False):
            both_have_read.wait()

    store.before_get = wait_for_the_other
    converter = StubConverter()
    outcomes = []
    threads = [threading.Thread(target=lambda: outcomes.append(run(store, blobs, converter))) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=20)
    assert sorted(outcomes) == ["done", "skipped"]
    assert converter.calls == 1
    assert store.data()["state"] == "done"
    # A file's job keeps its name on the record: only a name made from a web address goes with the job's end.
    assert store.data()["input"]["name"] == "a.docx"


# --- AC-1813: a cancelled job stops and leaves no objects ---


def cancel_on_read(store, number, delete_document=False):
    """Cancel the job, as the web app would, just before the worker's `number`th read."""
    reads = iter(range(1, number + 1))

    def hook():
        if next(reads, None) == number:
            if delete_document:
                store.docs.clear()
            else:
                store.put({**store.data(), "state": "cancelled"})

    store.before_get = hook


@needs_soffice
@pytest.mark.parametrize("delete_document", [False, True])
def test_cancel_while_converting_stops_and_leaves_no_objects(store, blobs, queue_job, docx_bytes, delete_document):
    queue_job(docx_bytes, "a.docx")
    cancel_on_read(store, 2, delete_document)  # read 1 claims the job, read 2 is the first poll
    outcome = run(store, blobs, WordToPdf(poll=0.05))
    assert outcome == "cancelled"
    assert blobs.objects == {}
    if not delete_document:
        assert store.data()["state"] == "cancelled"
        assert "output" not in store.data()


def test_cancel_after_converting_leaves_no_objects(store, blobs, queue_job):
    queue_job(b"upload", "a.docx")
    cancel_on_read(store, 3)  # read 2 is the check before the upload, read 3 guards the final write
    assert run(store, blobs, StubConverter()) == "cancelled"
    assert blobs.objects == {}
    assert store.data()["state"] == "cancelled"


# --- AC-1814 and AC-1815: failures use our words, answer 200 and delete the upload ---


@pytest.fixture
def client(store, blobs, monkeypatch):
    monkeypatch.setenv("APP_ENV", ENV)
    return TestClient(create_app(store, blobs), raise_server_exceptions=False)


def post_run(client, retry=None, env=ENV, job_id=JOB_ID):
    headers = {} if retry is None else {"X-CloudTasks-TaskRetryCount": str(retry)}
    return client.post("/run", json={"env": env, "id": job_id}, headers=headers)


def assert_failed(store, blobs, code):
    job = store.data()
    assert job["state"] == "failed"
    assert job["error"] == {"code": code, "message": SPEC_WORDS[code]}
    assert "output" not in job
    assert blobs.objects == {}


@pytest.mark.parametrize(
    ("content", "name", "code"),
    [
        (b"%PDF-1.7 not a word document", "a.docx", "unreadable"),
        (b"MZ\x90\x00", "a.doc", "unreadable"),
        (b"{\\rtf1 fine}", "a.exe", "unreadable"),
        (b"{\\rtf1 fine}", "no-extension", "unreadable"),
        ((FIXTURES / "locked.docx").read_bytes(), "a.docx", "password"),
        ((FIXTURES / "locked.doc").read_bytes(), "a.doc", "password"),
        ((FIXTURES / "locked.odt").read_bytes(), "a.odt", "password"),
    ],
)
def test_unconvertible_upload_fails_with_our_words(client, store, blobs, queue_job, content, name, code):
    queue_job(content, name)
    response = post_run(client)
    assert response.status_code == 200
    assert response.json() == {"outcome": "failed"}
    assert_failed(store, blobs, code)


@needs_soffice
def test_over_the_time_limit_fails_with_our_words(store, blobs, queue_job, docx_bytes):
    queue_job(docx_bytes, "a.docx")
    assert run(store, blobs, WordToPdf(time_limit=0.3, poll=0.1)) == "failed"
    assert_failed(store, blobs, "timeout")


def test_oversize_upload_is_not_downloaded(store, blobs, queue_job, monkeypatch):
    monkeypatch.setattr(jobs, "MAX_INPUT_BYTES", 5)
    queue_job(b"123456", "a.docx")
    converter = StubConverter()
    assert run(store, blobs, converter) == "failed"
    assert converter.calls == 0
    assert_failed(store, blobs, "internal")


# --- Our own faults: 500 and a retry, failed on the third try ---


def test_fault_answers_500_then_fails_on_the_third_try(client, store, blobs, queue_job, monkeypatch):
    queue_job(b"upload", "a.docx")
    monkeypatch.setitem(jobs.CONVERTERS, "word-to-pdf", StubConverter(raise_fault))

    for retry in (None, 1):  # Cloud Tasks sends no count we rely on for the first try
        response = post_run(client, retry)
        assert response.status_code == 500
        assert "disk full" not in response.text
        assert store.data()["state"] == "working"
        assert blobs.objects == {IN: b"upload"}  # kept for the retry

    response = post_run(client, 2)
    assert response.status_code == 200
    assert_failed(store, blobs, "internal")


def test_retry_takes_over_a_job_left_working(client, store, blobs, queue_job, monkeypatch):
    queue_job(b"upload", "a.docx", state="working", attempt=0)  # the first try died mid-job
    monkeypatch.setitem(jobs.CONVERTERS, "word-to-pdf", StubConverter())
    assert post_run(client, 0).json() == {"outcome": "skipped"}  # a duplicate of the first delivery may not
    assert post_run(client, 1).json() == {"outcome": "done"}
    assert store.data()["state"] == "done"
    assert blobs.objects == {OUT: b"%PDF-1.7 stub"}


def test_attempt_that_was_taken_over_writes_and_deletes_nothing(store, blobs, queue_job):
    queue_job(b"upload", "a.docx")

    def taken_over(check):
        store.put({**store.data(), "attempt": 1})
        check()

    assert run(store, blobs, StubConverter(taken_over)) == "superseded"
    assert store.data()["state"] == "working"
    assert blobs.objects == {IN: b"upload"}


def test_unknown_tool_is_our_fault(store, blobs, queue_job):
    queue_job(b"upload", "a.docx", tool="pdf-to-word")
    with pytest.raises(KeyError):
        run_job(store, blobs, ENV, JOB_ID)
    assert run_job(store, blobs, ENV, JOB_ID, attempt=2) == "failed"
    assert_failed(store, blobs, "internal")


# --- HTTP surface ---


def test_health(client):
    assert client.get("/health").json() == {"ok": True}


def test_other_environment_is_refused(client, store, blobs, queue_job):
    queue_job(b"upload", "a.docx")
    assert post_run(client, env="prod").status_code == 403
    assert store.data()["state"] == "queued"


@pytest.mark.parametrize("job_id", ["", "short", "../../etc/passwd", "a/b" * 8, "x" * 65])
def test_malformed_id_is_refused(client, job_id):
    assert post_run(client, job_id=job_id).status_code == 422


def test_logs_carry_no_name_and_no_id(store, blobs, queue_job, caplog):
    queue_job(b"not a document", "Secret merger plan.docx")
    with caplog.at_level("INFO"):
        run_job(store, blobs, ENV, JOB_ID)
    assert caplog.text
    assert "Secret" not in caplog.text and JOB_ID not in caplog.text



# --- A job made from a web address (docs/specs/f14-html-to-pdf.md §3, AC-1877) ---

ADDRESS = "https://example.com/secret-path?token=secret"


class Untouched:
    """The bucket of an address job before its result: there is no upload to read."""

    def __init__(self, blobs) -> None:
        self.blobs = blobs

    def download(self, name, path, limit):
        raise AssertionError("an address job downloaded something")

    def upload(self, path, name, content_type):
        self.blobs.upload(path, name, content_type)

    def delete(self, name):
        self.blobs.delete(name)


class AddressConverter:
    """Stands in for the call to the renderer: marks the job as begun, then does `action`."""

    extensions = frozenset({"html", "htm"})
    output_extension = "pdf"
    content_type = "application/pdf"
    address_messages = HtmlToPdf.address_messages
    messages = HtmlToPdf.messages

    def __init__(self, action=lambda check: None, before=lambda: None) -> None:
        self.action, self.before, self.seen = action, before, []

    def convert(self, src, workdir, check, options):
        raise AssertionError("an address job was converted as a file")

    def convert_address(self, address, workdir, check, options, begun):
        self.seen.append((address, dict(options)))
        self.before()
        begun()
        self.action(check)
        out = workdir / "out.pdf"
        out.write_bytes(b"%PDF-1.7 from an address")
        return out


@pytest.fixture
def queue_address(store):
    def queue(state: str = "queued", **extra) -> None:
        store.put({"tool": "html-to-pdf", "state": state, "input": {"address": ADDRESS, "name": "example.com-secret-path.url"}, "options": {"pageSize": "letter"}, **extra})

    return queue


def run_address(store, blobs, converter, attempt=0):
    return run_job(store, Untouched(blobs), ENV, JOB_ID, attempt, {"html-to-pdf": converter})


def raise_code(code):
    def action(check):
        raise ConversionError(code)

    return action


def test_an_address_job_has_no_upload_and_ends_without_its_address(store, blobs, queue_address):
    queue_address()
    seen_while_running = []
    converter = AddressConverter(lambda check: seen_while_running.append(dict(store.data())))
    assert run_address(store, blobs, converter) == "done"
    assert converter.seen == [(ADDRESS, {"pageSize": "letter"})]
    # While the call is out the job is marked: no other attempt will run it.
    assert seen_while_running[0]["rendering"] is True and seen_while_running[0]["input"]["address"] == ADDRESS
    job = store.data()
    assert job["state"] == "done"
    assert job["output"] == {"object": OUT, "name": "example.com-secret-path.pdf", "size": len(b"%PDF-1.7 from an address")}
    # The address is gone with the job's end, and so are the mark (AC-1877) and the name made from the address; the result keeps its own while it exists.
    assert job["input"] == {} and "rendering" not in job
    assert blobs.objects == {OUT: b"%PDF-1.7 from an address"}


@pytest.mark.parametrize("code", ["blocked", "unreachable", "timeout", "too-large", "internal"])
def test_a_failed_address_job_has_this_tools_words_and_no_address(store, blobs, queue_address, code):
    queue_address()
    assert run_address(store, blobs, AddressConverter(raise_code(code))) == "failed"
    job = store.data()
    assert job["state"] == "failed" and job["error"] == {"code": code, "message": HtmlToPdf.address_messages[code]}
    assert job["error"]["message"] != HtmlToPdf.messages.get(code)  # an address's words, not a file's
    assert job["input"] == {} and "rendering" not in job and "output" not in job
    assert blobs.objects == {}
    # What stays is the download's name (§3.1: the host and the last part of the path), never the address or its query.
    assert "https://" not in json.dumps(job, default=str) and "token=secret" not in json.dumps(job, default=str)


def test_the_words_for_an_address_are_the_specs():
    assert HtmlToPdf.address_messages == {
        "blocked": "Only public web pages can be converted, not private networks or this site.",
        "unreachable": "We couldn't load a web page from that address. Check that it opens in your browser without signing in, or change the address.",
        "timeout": "This page took too long to load and convert. Try again in a moment.",
        "too-large": "This page is too large to convert: it loads more than 60 MB or makes a PDF over 50 MB.",
        "internal": "The conversion failed on our side and the address was deleted. Try again.",  # §4.4
    }
    # No words for an address speak of a file: there is none (run 3 of the key checks read "your file was deleted").
    assert not [words for words in HtmlToPdf.address_messages.values() if "file" in words]


def test_the_mark_that_a_job_was_an_address_job_outlives_the_address_and_holds_nothing_of_it(store, blobs):
    """§4.4: the web app writes `input.kind` when it makes the job; the worker's final write removes the address, the
    name and its own mark, and leaves that one, so the job API can still pick an address's words."""
    made = {"address": ADDRESS, "name": "example.com-secret-path.url", "kind": "address"}
    for converter, state in ((AddressConverter(), "done"), (AddressConverter(raise_code("unreachable")), "failed")):
        store.put({"tool": "html-to-pdf", "state": "queued", "input": dict(made), "options": {}})
        assert run_address(store, blobs, converter) == state
        assert store.data()["input"] == {"kind": "address"} and "rendering" not in store.data()
    assert jobs.is_from_address({"input": made}) and jobs.is_from_address({"input": {"kind": "address"}}) and jobs.is_from_address({"input": {"address": ADDRESS}})
    for other in ({}, {"input": {}}, {"input": {"object": "jobs/x/in", "name": "a.html"}}, {"input": {"kind": "file"}}, {"input": {"address": 7}}, {"input": None}):
        assert not jobs.is_from_address(other)
    # A file's job is not touched by any of this.
    assert jobs.ended_without({"input": {"object": "jobs/x/in", "name": "a.html"}}) == () and "input.kind" not in jobs.ENDED_WITHOUT


def test_a_fault_of_ours_on_a_job_that_has_only_its_mark_left_is_still_said_in_an_addresss_words(store, blobs):
    """Should the address be gone already when the worker fails the job (it never should), the mark still picks the words."""
    store.put({"tool": "html-to-pdf", "state": "queued", "input": {"kind": "address", "name": "x.url"}, "options": {}})
    converter = AddressConverter()
    assert run_address(store, blobs, converter) == "failed"
    assert store.data()["error"] == {"code": "internal", "message": HtmlToPdf.address_messages["internal"]}
    assert store.data()["input"] == {"kind": "address"} and converter.seen == []


def test_a_fault_of_ours_on_the_last_try_of_an_address_job_is_said_in_an_addresss_words(store, blobs, queue_address):
    def no_token():
        raise OSError("no token")

    queue_address()
    assert run_address(store, blobs, AddressConverter(before=no_token), attempt=jobs.FINAL_ATTEMPT) == "failed"
    assert store.data()["error"] == {"code": "internal", "message": HtmlToPdf.address_messages["internal"]}
    assert store.data()["input"] == {}


def test_a_fault_after_the_call_began_ends_the_job_and_is_not_tried_again(store, blobs, queue_address):
    """A page never costs three runs: once the job is marked, whatever goes wrong is the job's."""
    queue_address()
    converter = AddressConverter(raise_fault)
    assert run_address(store, blobs, converter) == "failed"  # on the first try: no raise, so no retry by Cloud Tasks
    assert store.data()["error"]["code"] == "unreachable"
    assert store.data()["input"] == {}
    assert run_address(store, blobs, converter, attempt=1) == "skipped"
    assert len(converter.seen) == 1


class FailingBucket(Untouched):
    """The bucket of an address job, whose first `failures` uploads fail."""

    def __init__(self, blobs, failures: int) -> None:
        super().__init__(blobs)
        self.failures, self.tries = failures, 0

    def upload(self, path, name, content_type):
        self.tries += 1
        if self.tries <= self.failures:
            raise OSError("the bucket did not answer")
        super().upload(path, name, content_type)


def test_a_printed_page_whose_upload_fails_is_uploaded_again_and_not_called_too_slow(store, blobs, queue_address, monkeypatch):
    """The task's retry cannot help: the job is marked, so the retry would end it as "too slow" with the PDF thrown away."""
    monkeypatch.setattr(jobs, "UPLOAD_PAUSE_SECONDS", 0.0)
    queue_address()
    converter, bucket = AddressConverter(), FailingBucket(blobs, failures=jobs.UPLOAD_TRIES - 1)
    assert run_job(store, bucket, ENV, JOB_ID, 0, {"html-to-pdf": converter}) == "done"
    assert bucket.tries == jobs.UPLOAD_TRIES == 3 and len(converter.seen) == 1
    assert blobs.objects == {OUT: b"%PDF-1.7 from an address"} and store.data()["state"] == "done"


def test_a_bucket_that_keeps_failing_is_our_fault_in_our_words_and_the_page_is_not_printed_again(store, blobs, queue_address, monkeypatch):
    monkeypatch.setattr(jobs, "UPLOAD_PAUSE_SECONDS", 0.0)
    queue_address()
    converter, bucket = AddressConverter(), FailingBucket(blobs, failures=99)
    assert run_job(store, bucket, ENV, JOB_ID, 0, {"html-to-pdf": converter}) == "failed"  # no raise: nothing for the task to retry
    job = store.data()
    assert job["error"] == {"code": "internal", "message": HtmlToPdf.address_messages["internal"]} and bucket.tries == 3
    assert "file" not in job["error"]["message"] and MESSAGES["internal"] != job["error"]["message"]  # a file's words are the Word spec's
    assert job["input"] == {} and "rendering" not in job and blobs.objects == {}
    assert run_address(store, blobs, converter, attempt=1) == "skipped" and len(converter.seen) == 1


def test_control_a_fault_before_the_call_is_ours_and_is_tried_again(store, blobs, queue_address):
    queue_address()

    def no_token():
        raise OSError("no token")

    failing = AddressConverter(before=no_token)
    with pytest.raises(OSError):
        run_address(store, blobs, failing)
    job = store.data()
    assert job["state"] == "working" and job["input"]["address"] == ADDRESS and "rendering" not in job  # kept for the retry
    assert run_address(store, blobs, AddressConverter(), attempt=1) == "done"


def test_a_retry_never_runs_a_job_whose_call_had_begun(store, blobs, queue_address):
    """The first attempt died (the worker's container went) with the call out: the retry ends the job, it does not print the page again."""
    queue_address(state="working", attempt=0, rendering=True)
    converter = AddressConverter()
    assert run_address(store, blobs, converter, attempt=1) == "failed"
    assert converter.seen == []
    job = store.data()
    assert job["error"] == {"code": "timeout", "message": HtmlToPdf.address_messages["timeout"]}
    assert job["input"] == {} and "rendering" not in job


def test_two_deliveries_of_an_address_job_make_one_call(store, blobs, queue_address):
    queue_address()
    converter = AddressConverter()
    assert run_address(store, blobs, converter) == "done"
    assert run_address(store, blobs, converter) == "skipped"
    assert run_address(store, blobs, converter, attempt=1) == "skipped"
    assert len(converter.seen) == 1


@pytest.mark.parametrize("delete_document", [False, True])
def test_cancel_during_the_call_stops_it_and_writes_nothing(store, blobs, queue_address, delete_document):
    queue_address()

    def cancelled_meanwhile(check):
        if delete_document:
            store.docs.clear()
        else:
            store.put({"tool": "html-to-pdf", "state": "cancelled", "input": {}})  # as the web app leaves it
        check()

    assert run_address(store, blobs, AddressConverter(cancelled_meanwhile)) == "cancelled"
    assert blobs.objects == {}
    if not delete_document:
        assert store.data() == {"tool": "html-to-pdf", "state": "cancelled", "input": {}}


def test_cancel_before_the_call_sends_nothing(store, blobs, queue_address):
    queue_address()
    sent = []
    converter = AddressConverter(lambda check: sent.append(1), before=lambda: store.put({**store.data(), "state": "cancelled"}))
    assert run_address(store, blobs, converter) == "cancelled"
    assert sent == [] and "rendering" not in store.data()


def test_an_address_for_a_tool_that_takes_none_is_not_run(store, blobs, queue_address):
    queue_address()
    assert run_job(store, Untouched(blobs), ENV, JOB_ID, 0, {"html-to-pdf": StubConverter()}) == "failed"
    assert store.data()["error"]["code"] == "internal" and store.data()["input"] == {}


def test_the_log_of_an_address_job_carries_numbers_only(store, blobs, queue_address, caplog):
    for action in (lambda check: None, raise_code("blocked"), raise_fault):
        queue_address()
        with caplog.at_level("INFO"):
            run_address(store, blobs, AddressConverter(action))
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "worker"]
    assert [line["outcome"] for line in lines] == ["done", "failed", "failed"]
    assert all(set(line) == {"message", "job", "outcome", "code", "attempt", "ms"} for line in lines)
    for secret in ("example.com", "secret", "disk full", JOB_ID):
        assert secret not in caplog.text


# --- The real converter's call, against a renderer on loopback ---


def test_the_html_converter_has_the_renderer_print_the_address(store, blobs, queue_address, monkeypatch):
    from functools import partial

    from app import remote

    from .test_remote import PDF, Renderer, said

    with Renderer(said(503, "busy"), (200, "application/pdf", PDF)) as renderer:
        monkeypatch.setattr(remote, "render_url", lambda: renderer.url)
        monkeypatch.setattr(remote, "fetch_pdf", partial(remote.fetch_pdf, token=lambda audience: "signed", pause=0.01))
        queue_address()
        assert run_address(store, blobs, HtmlToPdf(poll=0.05)) == "done"
        assert blobs.objects == {OUT: PDF}
        assert [json.loads(body) for _path, _headers, body in renderer.heard] == [{"address": ADDRESS, "options": {"pageSize": "letter"}}] * 2
        assert store.data()["output"]["name"] == "example.com-secret-path.pdf"

    with Renderer(said(422, "blocked")) as renderer:
        monkeypatch.setattr(remote, "render_url", lambda: renderer.url)
        queue_address()
        assert run_address(store, blobs, HtmlToPdf(poll=0.05)) == "failed"
        assert store.data()["error"] == {"code": "blocked", "message": HtmlToPdf.address_messages["blocked"]}
        assert len(renderer.heard) == 1


def test_a_worker_with_no_renderer_marks_nothing(store, blobs, queue_address, monkeypatch):
    monkeypatch.delenv("RENDER_URL", raising=False)
    queue_address()
    with pytest.raises(RuntimeError):
        run_address(store, blobs, HtmlToPdf())
    assert "rendering" not in store.data() and store.data()["input"]["address"] == ADDRESS
