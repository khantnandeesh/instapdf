"""Run an external program in its own process group, under a time limit."""

import fcntl
import os
import select
import signal
import subprocess
import sys
import time
import warnings
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import contextmanager
from pathlib import Path

from .errors import ConversionError

POLL_SECONDS = 2.0


# The unprivileged user of both images (`useradd --uid 10001` in the Dockerfile).
JOB_UID = JOB_GID = 10001


def job_user() -> tuple[int, int] | None:
    """Who a program that meets a stranger's page runs as: `(uid, gid)`, or None for "as ourselves".

    The renderer's server runs as root in its container, which holds nothing and whose account can do
    nothing, for one reason: to start Chromium as somebody else. A page that takes Chromium over is
    then another user than the server and the door. It cannot signal them (stopped, the server would
    never end after its one job, and the container would meet the next visitor), trace them or read
    their memory. Anywhere we are not root (the worker's image, a developer's machine, CI's runner) a
    process cannot change who it is, and the program runs as we do.
    """
    return (JOB_UID, JOB_GID) if os.geteuid() == 0 else None


class Late(Exception):
    """A wait on a `Pipe` passed the nearer limit its caller gave it (`until`); the run's own limit still stands."""


@contextmanager
def _started(
    args: Sequence[str], cwd: Path, env: Mapping[str, str], pass_fds: tuple[int, ...] = (), user: tuple[int, int] | None = None
) -> Iterator[subprocess.Popen]:
    """The program, started. However the block ends, its whole process group is killed, and gone, on the way out.

    With `user` (a uid and a gid; we must be root) it runs as that user, in that group and no other.
    """
    as_user = {} if user is None else {"user": user[0], "group": user[1], "extra_groups": []}
    proc = subprocess.Popen(  # noqa: S603 - argument list, never a shell
        list(args),
        cwd=cwd,
        env=dict(env),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
        pass_fds=pass_fds,
        **as_user,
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
    with _started([sys.executable, "-I", "-S", "-c", _CONFINED, *args], cwd, env) as proc:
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
# Before it becomes the program it gives up, for itself and everything it will ever start, any gain from a
# set-user-ID file (Linux `PR_SET_NO_NEW_PRIVS`, 38): the program can never be more than the user it starts as.
_NO_NEW_PRIVS = (
    "import ctypes, os, sys\n"
    "if ctypes.CDLL(None, use_errno=True).prctl(38, 1, 0, 0, 0) != 0:\n"
    "    raise OSError(ctypes.get_errno(), 'prctl(PR_SET_NO_NEW_PRIVS) failed')\n"
)
# The same for a program that needs no pipes (LibreOffice, `run`): a few lines of Python that become the program.
_CONFINED = _NO_NEW_PRIVS + "os.execvp(sys.argv[1], sys.argv[1:])\n"
_PLACE = (
    _NO_NEW_PRIVS + "reads, writes = int(sys.argv[1]), int(sys.argv[2])\n"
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
    user: tuple[int, int] | None = None,
) -> T:
    """Run a program that is driven over a pair of pipes, and return what `talk` returns.

    `user`: who it runs as (`job_user()`), or None for ourselves.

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
        with _started(launcher, cwd, env, pass_fds=tuple(theirs), user=user):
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


def _named_by(marks: Sequence[bytes]) -> list[int]:
    """The running processes, other than this one, whose command line names one of `marks`."""
    found = []
    try:
        entries = list(Path("/proc").iterdir())
    except OSError:
        return found
    for entry in entries:
        if not entry.name.isdigit() or int(entry.name) == os.getpid():
            continue
        try:
            command = (entry / "cmdline").read_bytes()  # empty for a process that has ended and waits to be collected
        except OSError:
            continue
        if any(mark in command for mark in marks):
            found.append(int(entry.name))
    return found


def end_strays(directories: Sequence[Path], limit: float = GONE_SECONDS) -> None:
    """Kill every process whose command line names one of a job's own directories, and wait until none is left.

    For what leaves the process group, which the group's kill does not reach: a full Chrome keeps two crash
    handlers in sessions of their own, whatever switches it is given (158: `chrome_crashpad_handler`, with the
    job's home as `--database`); they end by themselves once the browser is gone, a moment after the job has
    returned. The headless shell of both images has none, so there this finds nothing. The directories are a
    job's fresh ones (a path nobody else has), so no other job and no program of ours can be named by them.
    Bounded like the wait for the group, and for the same reason.
    """
    marks = [os.fsencode(directory) for directory in directories]
    until = time.monotonic() + limit
    while True:
        strays = _named_by(marks)
        if not strays or time.monotonic() >= until:
            return
        for pid in strays:
            try:
                os.kill(pid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError):
                pass
        time.sleep(0.01)


def _running_as(uid: int) -> list[int]:
    """The processes that are, in any of their four user ids, `uid`, and have not ended.

    Read from each process's `status`, which says who it is whatever it says about itself: the owner of its
    /proc entry is root's once a process has marked itself not to be read, and its command line is its own to write.
    """
    found = []
    for entry in Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        try:
            # Bytes: a process names itself, and the name need not be text.
            status = (entry / "status").read_bytes()
            fields = dict(line.split(b":", 1) for line in status.splitlines() if b":" in line)
            if str(uid).encode() not in fields.get(b"Uid", b"").split():
                continue
            # Ended, and only waiting to be collected, is gone. But a process whose first thread has ended reads
            # as ended too while its other threads run on: then there is more than the one entry under `task`.
            if fields.get(b"State", b"").strip().startswith(b"Z") and len(os.listdir(entry / "task")) <= 1:
                continue
        except OSError:
            continue  # it ended between the listing and the read
        found.append(int(entry.name))
    return found


SENDER_SECONDS = 0.25  # how long one sender is given before root ends it and the processes are killed by number


def _send_kill(uid: int, gid: int) -> int | None:
    """Start the child that sends `kill(-1, SIGKILL)` as the job's user (see `end_all_of`); None if none could be started."""
    nobody = uid + 1  # no process and no file of the image is this user's
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", DeprecationWarning)  # "fork in a process with threads": the child makes four system calls and ends
            sender = os.fork()
    except OSError:
        return None  # no room for one more process: the kill by number, as root, needs none
    if sender == 0:
        try:
            os.setgroups([])
            os.setresgid(gid, gid, gid)
            os.setresuid(nobody, uid, nobody)
            os.kill(-1, signal.SIGKILL)
        finally:
            os._exit(0)
    return sender


def _collected(pid: int, until: float) -> bool:
    """Wait for our child until `until` and no longer. True once it has ended and been collected."""
    while True:
        try:
            if os.waitpid(pid, os.WNOHANG)[0] == pid:
                return True
        except ChildProcessError:
            return True
        if time.monotonic() >= until:
            return False
        time.sleep(0.002)


def end_all_of(user: tuple[int, int] | None, limit: float = GONE_SECONDS) -> bool:
    """Kill every process of the job's user, wherever it went, and say whether none is left. True at once for None.

    The group's kill reaches what stayed in the group and `end_strays` what names the job's directory. A
    Chromium that a page has taken over can do neither: start a process in a session of its own, under any
    name. Left alive, it would be there when the server stops listening and could listen on the server's
    port itself, for the next visitor's address. Only root starts anything as this user, and nothing of ours
    runs as it outside a job, so every process of that user is the job's, and all of them go.

    One `kill(-1, SIGKILL)` sent by a process that may signal that user and nobody else reaches them all in
    one pass of the kernel's list, so a process that keeps starting others cannot stay ahead of it. The sender
    is a child of ours whose effective user is the job's and whose real and saved users are a third one,
    which nobody is: it may signal the job's processes, and none of them may signal, stop or trace it (that
    is decided by the target's real and saved users). It is sent again until the list shows none, or `limit`
    is over: then False, and the caller must not go on as if the container were clean.

    The sender cannot be made safe from everything: with the job's user as its effective user, a process of
    that user may change how it is scheduled (idle priority, one busy processor) and so hold it up. So nothing
    here waits on it without an end: it is given `SENDER_SECONDS`, then killed by root, and every pass also kills
    by number, as root, whatever the list still shows (which needs no sender, and is all there is when no
    process can be started). The sender itself is on that list until it is gone.
    """
    if user is None:
        return True
    uid, gid = user
    until = time.monotonic() + limit
    while True:
        sender = _send_kill(uid, gid)
        if sender is not None and not _collected(sender, min(until, time.monotonic() + SENDER_SECONDS)):
            try:
                os.kill(sender, signal.SIGKILL)
            except ProcessLookupError:
                pass
            _collected(sender, min(until, time.monotonic() + SENDER_SECONDS))  # collected if it dies in time; on the list below if not
        left = _running_as(uid)
        if not left:
            return True
        for pid in left:  # by number, as root: one that is stopped, held up or slow to die is killed all the same
            try:
                os.kill(pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        if time.monotonic() >= until:
            return not _running_as(uid)
        time.sleep(0.01)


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
