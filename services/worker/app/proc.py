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
    the run ends, the whole process group is killed before returning. Output is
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
