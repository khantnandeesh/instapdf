"""proc.run: a program past its time is killed with everything it started, and gone on return."""

import os
import time

import pytest

from app import proc
from app.errors import ConversionError


def group_alive(pgid: int) -> bool:
    try:
        os.killpg(pgid, 0)
    except ProcessLookupError:
        return False
    return True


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
    assert time.monotonic() - began < 5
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
