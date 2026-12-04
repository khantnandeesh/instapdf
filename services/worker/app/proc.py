"""Run an external program in its own process group, under a time limit."""

import os
import signal
import subprocess
import time
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path

from .errors import ConversionError

POLL_SECONDS = 2.0


def run(
    args: Sequence[str],
    *,
    cwd: Path,
    env: Mapping[str, str],
    timeout: float,
    check: Callable[[], None],
    poll: float = POLL_SECONDS,
) -> int:
    """Return the exit code. Raises ConversionError("timeout") past `timeout`.

    `check` is called every `poll` seconds and may raise to stop the run. However
    the run ends, the whole process group is killed, and gone, before returning. Output is
    discarded: it can quote the document.
    """
    proc = subprocess.Popen(  # noqa: S603 - argument list, never a shell
        list(args),
        cwd=cwd,
        env=dict(env),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    deadline = time.monotonic() + timeout
    try:
        while True:
            left = deadline - time.monotonic()
            if left <= 0:
                raise ConversionError("timeout")
            try:
                return proc.wait(min(poll, left))
            except subprocess.TimeoutExpired:
                check()
    finally:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        proc.wait()
        _wait_for_group(proc.pid)


GONE_SECONDS = 2.0


def _group_running(pgid: int) -> bool:
    """True while a process of the group is still running.

    A process that has ended and only waits to be collected (a zombie) holds no
    file and runs no code, so it does not count.
    """
    try:
        entries = list(Path("/proc").iterdir())
    except OSError:
        # No process list to read: the wait is best effort and never decides how a job ends.
        return False
    for entry in entries:
        if not entry.name.isdigit():
            continue
        try:
            # "pid (name) state ppid pgrp ...": the name may hold spaces and brackets.
            state, _ppid, pgrp = (entry / "stat").read_bytes().rsplit(b")", 1)[1].split()[:3]
        except (OSError, ValueError, IndexError):
            continue
        if int(pgrp) == pgid and state != b"Z":
            return True
    return False


def _wait_for_group(pgid: int, limit: float = GONE_SECONDS) -> None:
    """Wait until every process of the killed group has ended.

    The kill is sent to the whole group, but only the first process is ours to
    wait for: the programs it started (LibreOffice starts `soffice.bin` from a
    launcher) end a moment later and are collected by the container's init
    (tini, see the Dockerfile). Returning before that would let the next step
    delete the job's directory while one still has it open. Bounded, so nothing
    can hold a job up.
    """
    until = time.monotonic() + limit
    while _group_running(pgid) and time.monotonic() < until:
        time.sleep(0.01)
