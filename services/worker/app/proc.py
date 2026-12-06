"""Run an external program in its own process group, under a time limit."""

import fcntl
import os
import select
import signal
import subprocess
import sys
import time
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import contextmanager
from pathlib import Path

from .errors import ConversionError

POLL_SECONDS = 2.0


class Late(Exception):
    """A wait on a `Pipe` passed the nearer limit its caller gave it (`until`); the run's own limit still stands."""


@contextmanager
def _started(args: Sequence[str], cwd: Path, env: Mapping[str, str], pass_fds: tuple[int, ...] = ()) -> Iterator[subprocess.Popen]:
    """The program, started. However the block ends, its whole process group is killed, and gone, on the way out."""
    proc = subprocess.Popen(  # noqa: S603 - argument list, never a shell
        list(args),
        cwd=cwd,
        env=dict(env),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
        pass_fds=pass_fds,
    )
    try:
        yield proc
    finally:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        proc.wait()
        _wait_for_group(proc.pid)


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
    deadline = time.monotonic() + timeout
    with _started(args, cwd, env) as proc:
        while True:
            left = deadline - time.monotonic()
            if left <= 0:
                raise ConversionError("timeout")
            try:
                return proc.wait(min(poll, left))
            except subprocess.TimeoutExpired:
                check()


class Pipe:
    """Our ends of the two pipes to a program started by `converse`.

    Every wait is under the run's time limit and calls `check` every `poll` seconds, so a
    program that stops answering, or one that was killed, never holds a read up.
    """

    def __init__(self, reads: int, writes: int, deadline: float, check: Callable[[], None], poll: float) -> None:
        self._reads, self._writes = reads, writes
        self._deadline, self._check, self._poll = deadline, check, poll
        self._next_check = time.monotonic() + poll

    def _wait(self, fd: int, to_write: bool, until: float | None = None) -> None:
        """Until `fd` is ready. Raises ConversionError("timeout") at the limit, Late at `until`, or whatever `check` raises."""
        while True:
            now = time.monotonic()
            if now >= self._deadline:
                raise ConversionError("timeout")
            if until is not None and now >= until:
                if select.select([] if to_write else [fd], [fd] if to_write else [], [], 0)[to_write]:
                    return
                raise Late
            if now >= self._next_check:  # also while the program keeps talking
                self._next_check = now + self._poll
                self._check()
            wait = max(0.0, min(self._next_check, self._deadline, until if until is not None else self._deadline) - now)
            ready = select.select([] if to_write else [fd], [fd] if to_write else [], [], wait)
            if ready[0] or ready[1]:
                return

    def read(self, until: float | None = None) -> bytes:
        """What the program wrote next. Raises EOFError once it has closed its end (it ended, or was killed).

        `until` (a `time.monotonic()` value) is a nearer limit for this one wait: Late is raised when it passes with nothing to read.
        """
        self._wait(self._reads, to_write=False, until=until)
        data = os.read(self._reads, 1 << 16)
        if not data:
            raise EOFError
        return data

    def write(self, data: bytes) -> None:
        """Hand `data` to the program. Raises EOFError if it no longer reads."""
        view = memoryview(data)
        while view:
            self._wait(self._writes, to_write=True)
            try:
                view = view[os.write(self._writes, view) :]
            except BlockingIOError:
                continue
            except BrokenPipeError:
                raise EOFError from None


# Starts the program with the two pipe ends where it looks for them: descriptors 3 and 4. Popen can
# only place 0 to 2, and its `preexec_fn` is not safe in a process with threads, so a few lines of
# Python (isolated: no site, no environment, no user paths) move them and become the program.
_PLACE = (
    "import os, sys\n"
    "reads, writes = int(sys.argv[1]), int(sys.argv[2])\n"
    "os.dup2(reads, 3)\nos.dup2(writes, 4)\nos.close(reads)\nos.close(writes)\n"
    "os.execvp(sys.argv[3], sys.argv[3:])\n"
)


def _pipe(held: list[int]) -> tuple[int, int]:
    ends = os.pipe()
    held.extend(ends)
    return ends


def _clear_of_3_and_4(fd: int, held: list[int]) -> int:
    """The same open file on a descriptor above 4, so moving one end to 3 or 4 cannot land on the other.

    `held` lists what is open, and stays true if a call here fails: a number is never closed twice.
    """
    if fd > 4:
        return fd
    moved = fcntl.fcntl(fd, fcntl.F_DUPFD_CLOEXEC, 5)
    held.append(moved)
    held.remove(fd)
    os.close(fd)
    return moved


def converse[T](
    args: Sequence[str],
    *,
    cwd: Path,
    env: Mapping[str, str],
    timeout: float,
    check: Callable[[], None],
    talk: Callable[[Pipe], T],
    poll: float = POLL_SECONDS,
) -> T:
    """Run a program that is driven over a pair of pipes, and return what `talk` returns.

    The program reads what we write on its descriptor 3 and writes to us on its descriptor 4
    (Chromium's `--remote-debugging-pipe`). `talk` gets a `Pipe`; its waits raise
    ConversionError("timeout") past `timeout`, whatever `check` raises (called every `poll`
    seconds), and EOFError when the program is gone. As with `run`, the whole process group
    is killed, and gone, before returning, however `talk` ends: the program is not asked to
    leave. Only this process holds our ends of the pipes, and they are closed here.
    """
    deadline = time.monotonic() + timeout
    held: list[int] = []  # every descriptor of ours that is open right now, and nothing else
    try:
        to_program, from_us = _pipe(held)  # not inherited by anything else we start
        from_program, to_us = _pipe(held)
        theirs = [_clear_of_3_and_4(fd, held) for fd in (to_program, to_us)]
        os.set_blocking(from_us, False)
        launcher = [sys.executable, "-I", "-S", "-c", _PLACE, str(theirs[0]), str(theirs[1]), *args]
        with _started(launcher, cwd, env, pass_fds=tuple(theirs)):
            # Ours are now the only copies outside the program: when it dies, a read ends at once.
            for fd in theirs:
                held.remove(fd)
                os.close(fd)
            return talk(Pipe(from_program, from_us, deadline, check, poll))
    finally:
        while held:
            os.close(held.pop())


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
