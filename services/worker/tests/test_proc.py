"""proc.run: a program past its time is killed with everything it started, and gone on return."""

import os
import signal
import subprocess
import threading
import time
from pathlib import Path

import pytest

from app import proc
from app.errors import ConversionError


def group_alive(pgid: int) -> bool:
    return proc._group_running(pgid)


def test_timeout_kills_the_program_and_what_it_started(tmp_path, monkeypatch):
    """A launcher that starts the real work and waits, as `soffice` does with `soffice.bin`."""
    started = {}
    popen = proc.subprocess.Popen

    def recording(*args, **kwargs):
        started["proc"] = popen(*args, **kwargs)
        return started["proc"]

    monkeypatch.setattr(proc.subprocess, "Popen", recording)
    began = time.monotonic()
    with pytest.raises(ConversionError) as caught:
        proc.run(
            ["sh", "-c", "sleep 30 & sleep 30 & wait"],
            cwd=tmp_path,
            env={"PATH": os.environ["PATH"]},
            timeout=0.2,
            check=lambda: None,
            poll=0.05,
        )
    assert caught.value.code == "timeout"
    assert time.monotonic() - began < 1.5
    # Not "killed and on its way out": gone, the children too, by the time run() has returned.
    assert not group_alive(started["proc"].pid)


def test_a_stop_from_check_kills_the_group_too(tmp_path, monkeypatch):
    class Stop(Exception):
        pass

    started = {}
    popen = proc.subprocess.Popen

    def recording(*args, **kwargs):
        started["proc"] = popen(*args, **kwargs)
        return started["proc"]

    def check():
        raise Stop

    monkeypatch.setattr(proc.subprocess, "Popen", recording)
    with pytest.raises(Stop):
        proc.run(
            ["sh", "-c", "sleep 30 & wait"],
            cwd=tmp_path,
            env={"PATH": os.environ["PATH"]},
            timeout=30,
            check=check,
            poll=0.05,
        )
    assert not group_alive(started["proc"].pid)


# --- The wait itself, directly: these fail if it is dropped or stops telling a zombie from a running process ---


def sleeper() -> subprocess.Popen:
    return subprocess.Popen(["sleep", "30"], start_new_session=True)  # noqa: S603, S607


def test_group_running_is_true_while_alive_and_false_once_killed_even_before_it_is_collected():
    child = sleeper()
    try:
        assert proc._group_running(child.pid)
        os.killpg(child.pid, signal.SIGKILL)
        # Killed but not waited for: it shows as a zombie, which holds no file and does not count.
        deadline = time.monotonic() + 2
        while proc._group_running(child.pid) and time.monotonic() < deadline:
            time.sleep(0.01)
        assert not proc._group_running(child.pid)
        assert Path(f"/proc/{child.pid}").exists()
    finally:
        child.kill()
        child.wait()
    assert not proc._group_running(child.pid)


def test_wait_for_group_is_bounded_and_returns_as_soon_as_the_group_ends():
    child = sleeper()
    try:
        began = time.monotonic()
        proc._wait_for_group(child.pid, 0.3)
        assert 0.3 <= time.monotonic() - began < 1
        assert proc._group_running(child.pid)

        threading.Timer(0.1, os.killpg, (child.pid, signal.SIGKILL)).start()
        began = time.monotonic()
        proc._wait_for_group(child.pid, 5)
        assert 0.05 < time.monotonic() - began < 1
    finally:
        child.kill()
        child.wait()


def test_run_waits_for_the_group_of_the_program_it_started(tmp_path, monkeypatch):
    waited = []
    started = {}
    popen = proc.subprocess.Popen

    def recording(*args, **kwargs):
        started["proc"] = popen(*args, **kwargs)
        return started["proc"]

    monkeypatch.setattr(proc.subprocess, "Popen", recording)
    monkeypatch.setattr(proc, "_wait_for_group", waited.append)
    assert proc.run(["true"], cwd=tmp_path, env={"PATH": os.environ["PATH"]}, timeout=5, check=lambda: None) == 0
    assert waited == [started["proc"].pid]


def test_a_process_list_that_cannot_be_read_never_changes_how_a_run_ends(tmp_path, monkeypatch):
    real = Path.iterdir

    def no_listing(self):
        if str(self) == "/proc":
            raise OSError("no /proc here")
        return real(self)

    monkeypatch.setattr(Path, "iterdir", no_listing)
    assert proc._group_running(os.getpgid(0)) is False
    assert proc.run(["true"], cwd=tmp_path, env={"PATH": os.environ["PATH"]}, timeout=5, check=lambda: None) == 0
