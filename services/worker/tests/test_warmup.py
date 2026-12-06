"""The warm-up at container start (AC-1860, AC-1861): docs/specs/f14-word-to-pdf.md §4."""

import json
import threading
import time

from fastapi.testclient import TestClient

from app import proc
from app.converters import CONVERTERS
from app.main import create_app
from app.warmup import Warmup

from .conftest import needs_chromium, needs_soffice
from .test_word import pdf_pages


class Recording:
    """A converter that records what the warm-up hands it."""

    sample = b"our own sample"

    def __init__(self, action=lambda check: None) -> None:
        self.action = action
        self.seen = []

    def convert(self, src, workdir, check, options):
        self.seen.append((src.name, src.read_bytes(), sorted(p.name for p in workdir.iterdir()), dict(options)))
        self.action(check)
        return src


class Untouchable:
    """Stands in for the job store and the bucket: any use of either fails the test."""

    def __getattr__(self, name):
        raise AssertionError(f"the warm-up used the job store or the bucket ({name})")


def test_every_converter_converts_its_own_sample_once_through_the_jobs_own_call(job_tmp):
    word, html, imported = Recording(), Recording(), []
    warmup = Warmup({"word-to-pdf": word, "html-to-pdf": html}, extra={"clients": lambda: imported.append(1)})
    warmup.start()
    warmup.start()  # a second start does nothing
    assert warmup.wait(10)
    # As a job hands it over: the file is `input` in a directory holding nothing else, with no options.
    assert word.seen == html.seen == [("input", b"our own sample", ["input"], {})]
    assert imported == [1]
    assert warmup.ready()
    assert list(job_tmp.iterdir()) == []  # nothing left behind


def test_every_real_converter_has_a_sample():
    assert set(CONVERTERS) == {"word-to-pdf", "html-to-pdf"}
    assert all(isinstance(c.sample, bytes) and c.sample for c in CONVERTERS.values())


def test_health_is_not_ready_until_the_warm_up_is_over_and_no_job_is_touched(monkeypatch):
    monkeypatch.setenv("APP_ENV", "test")
    release = threading.Event()
    warmup = Warmup({"word-to-pdf": Recording(lambda check: release.wait(10))}, extra={})
    client = TestClient(create_app(Untouchable(), Untouchable(), warmup))
    assert client.get("/health").json() == {"ok": True}  # not started: nothing to wait for
    warmup.start()
    answer = client.get("/health")
    assert (answer.status_code, answer.json()) == (503, {"ok": False})
    release.set()
    assert warmup.wait(10)
    answer = client.get("/health")
    assert (answer.status_code, answer.json()) == (200, {"ok": True})


def test_health_without_a_warm_up_is_ready():
    assert TestClient(create_app(Untouchable(), Untouchable())).get("/health").status_code == 200


def test_a_part_past_its_time_is_stopped_at_its_next_check():
    def until_stopped(check):
        while True:
            check()
            time.sleep(0.01)

    warmup = Warmup({"word-to-pdf": Recording(until_stopped)}, extra={}, limit=0.1)
    began = time.monotonic()
    warmup.start()
    assert warmup.wait(5)
    assert time.monotonic() - began < 2


def test_health_stops_waiting_at_the_gate_whatever_a_part_is_doing():
    release = threading.Event()
    warmup = Warmup({"word-to-pdf": Recording(lambda check: release.wait(10))}, extra={}, gate=0.2)
    warmup.start()
    assert not warmup.ready()
    time.sleep(0.3)
    assert warmup.ready()
    release.set()
    assert warmup.wait(10)


def test_a_part_that_fails_changes_nothing_and_logs_no_text_of_the_fault(caplog):
    def fail(check):
        raise OSError("/tmp/warm-secret is full")

    with caplog.at_level("INFO"):
        warmup = Warmup({"word-to-pdf": Recording(fail)}, extra={})
        warmup.start()
        assert warmup.wait(10)
    assert warmup.ready()
    lines = [json.loads(r.message) for r in caplog.records if '"warm"' in r.message]
    assert [(line["part"], line["ok"], line["fault"]) for line in lines] == [("word-to-pdf", False, "OSError")]
    assert [(r.levelname, line["severity"]) for r, line in zip([r for r in caplog.records if '"warm"' in r.message], lines)] == [("WARNING", "WARNING")]
    assert "secret" not in caplog.text


def test_a_program_stopped_by_the_warm_up_is_gone_with_what_it_started(tmp_path, monkeypatch):
    """The limit reaches a real program through the runner the converters use: its whole group is killed."""
    started = {}
    popen = proc.subprocess.Popen

    def recording(*args, **kwargs):
        started["proc"] = popen(*args, **kwargs)
        return started["proc"]

    monkeypatch.setattr(proc.subprocess, "Popen", recording)

    def hang(check):
        proc.run(["sh", "-c", "sleep 30 & sleep 30 & wait"], cwd=tmp_path, env={"PATH": "/usr/bin:/bin"}, timeout=30, check=check, poll=0.05)

    warmup = Warmup({"word-to-pdf": Recording(hang)}, extra={}, limit=0.2)
    warmup.start()
    assert warmup.wait(5)
    assert not proc._group_running(started["proc"].pid)


# --- AC-1861: the real toolchains ---


def _converted_sample(name, tmp_path):
    src = tmp_path / "input"
    src.write_bytes(CONVERTERS[name].sample)
    return CONVERTERS[name].convert(src, tmp_path, lambda: None, {}).read_bytes()


@needs_soffice
def test_the_word_sample_is_a_document_libreoffice_converts(tmp_path):
    pages = pdf_pages(_converted_sample("word-to-pdf", tmp_path))
    assert len(pages) == 1 and "Warm-up page" in pages[0]


@needs_chromium
def test_the_html_sample_is_a_page_chromium_prints(tmp_path):
    pages = pdf_pages(_converted_sample("html-to-pdf", tmp_path))
    assert len(pages) == 1 and "Warm-up page" in pages[0]


@needs_soffice
@needs_chromium
def test_the_real_warm_up_ends_ready_with_nothing_left(job_tmp, caplog):
    with caplog.at_level("INFO"):
        warmup = Warmup(extra={})  # the Google clients are not installed where the tests run
        warmup.start()
        assert warmup.wait(60)
    lines = {line["part"]: line for line in (json.loads(r.message) for r in caplog.records if '"warm"' in r.message)}
    assert {part: line["ok"] for part, line in lines.items()} == {"word-to-pdf": True, "html-to-pdf": True}
    assert warmup.ready()
    assert list(job_tmp.iterdir()) == []


def test_the_gate_leaves_room_for_the_limit_the_last_check_and_the_kill():
    from app import proc, warmup

    assert warmup.GATE_SECONDS >= warmup.LIMIT_SECONDS + proc.POLL_SECONDS + proc.GONE_SECONDS
