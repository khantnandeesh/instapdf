"""The job's life in the store and the bucket (AC-1810 to AC-1815) and the HTTP surface."""

import threading
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app import jobs
from app.converters.word import WordToPdf
from app.errors import MESSAGES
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

