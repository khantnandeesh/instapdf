"""proc.run: a program past its time is killed with everything it started, and gone on return."""

import json
import os
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

from app import proc
from app.errors import ConversionError

from .conftest import needs_root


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


# --- proc.converse: a program driven over two pipes (its descriptors 3 and 4) ---

ENVIRONMENT = {"PATH": os.environ["PATH"]}
# Answers each line it is sent, in capitals, and says first which descriptors it was started with.
ECHO = (
    "import os\n"
    "os.write(4, (','.join(sorted(os.listdir('/proc/self/fd'), key=int)[:-1]) + '\\n').encode())\n"
    "while (data := os.read(3, 100)):\n"
    "    os.write(4, data.upper())\n"
)


def python(script: str) -> list[str]:
    return [sys.executable, "-c", script]


def read_line(pipe: proc.Pipe) -> bytes:
    data = b""
    while not data.endswith(b"\n"):
        data += pipe.read()
    return data


def started_by(monkeypatch) -> dict:
    started = {}
    popen = proc.subprocess.Popen

    def recording(*args, **kwargs):
        started["proc"] = popen(*args, **kwargs)
        return started["proc"]

    monkeypatch.setattr(proc.subprocess, "Popen", recording)
    return started


def open_descriptors() -> list[str]:
    return sorted(os.listdir("/proc/self/fd"))


def test_converse_talks_to_the_program_on_its_descriptors_3_and_4(tmp_path, monkeypatch):
    started = started_by(monkeypatch)
    before = open_descriptors()

    def talk(pipe):
        descriptors = read_line(pipe)
        pipe.write(b"hello\n")
        return descriptors, read_line(pipe)

    descriptors, answer = proc.converse(python(ECHO), cwd=tmp_path, env=ENVIRONMENT, timeout=10, check=lambda: None, talk=talk)
    # The program has the two pipe ends and nothing else of ours: no other descriptor came along.
    assert descriptors == b"0,1,2,3,4\n"
    assert answer == b"HELLO\n"
    # It was not asked to leave, and it is gone: killed with its group, like everything `run` starts.
    assert not group_alive(started["proc"].pid)
    assert open_descriptors() == before


@pytest.mark.parametrize("taken", [0, 1, 2, 3])
def test_converse_places_the_pipes_whatever_descriptors_they_were_given(tmp_path, taken):
    """The pipe ends may be created on 3 and 4 themselves, in either order, when those are free in the worker."""
    low = [os.dup(0) for _ in range(8)]
    for fd in low[taken:]:
        os.close(fd)
    try:
        assert proc.converse(python(ECHO), cwd=tmp_path, env=ENVIRONMENT, timeout=10, check=lambda: None, talk=read_line) == b"0,1,2,3,4\n"
    finally:
        for fd in low[:taken]:
            os.close(fd)


@pytest.mark.parametrize(
    "script",
    [
        "import time; time.sleep(30)",  # never answers
        "import os, time; os.close(3); time.sleep(30)",  # stopped listening, still running
        # It started something that holds the pipes open too, and waits for it: as Chromium's helper processes do.
        "import subprocess, sys; subprocess.run([sys.executable, '-c', 'import time; time.sleep(30)'], close_fds=False)",
    ],
    ids=["silent", "deaf", "with-a-child"],
)
def test_converse_time_limit_ends_a_read_and_kills_the_program_and_what_it_started(tmp_path, monkeypatch, script):
    started = started_by(monkeypatch)
    before = open_descriptors()
    began = time.monotonic()
    with pytest.raises(ConversionError) as caught:
        proc.converse(python(script), cwd=tmp_path, env=ENVIRONMENT, timeout=0.5, check=lambda: None, talk=lambda pipe: pipe.read(), poll=0.05)
    assert caught.value.code == "timeout"
    assert time.monotonic() - began < 3
    assert not group_alive(started["proc"].pid)
    assert open_descriptors() == before


def test_converse_a_stop_from_check_ends_a_read_and_kills_the_group(tmp_path, monkeypatch):
    class Stop(Exception):
        pass

    def check():
        raise Stop

    started = started_by(monkeypatch)
    began = time.monotonic()
    with pytest.raises(Stop):
        proc.converse(python("import time; time.sleep(30)"), cwd=tmp_path, env=ENVIRONMENT, timeout=30, check=check, talk=lambda pipe: pipe.read(), poll=0.05)
    assert time.monotonic() - began < 3
    assert not group_alive(started["proc"].pid)


def test_converse_check_is_called_while_the_program_keeps_talking(tmp_path):
    """A program that always has something to say must not keep a stop request from being seen."""

    class Stop(Exception):
        pass

    calls = []

    def check():
        calls.append(time.monotonic())
        if len(calls) == 3:
            raise Stop

    def talk(pipe):
        while True:
            pipe.read()

    chatter = "import os\nwhile True:\n    os.write(4, b'x' * 1000)\n"
    began = time.monotonic()
    with pytest.raises(Stop):
        proc.converse(python(chatter), cwd=tmp_path, env=ENVIRONMENT, timeout=30, check=check, talk=talk, poll=0.05)
    assert 0.1 < time.monotonic() - began < 3


@pytest.mark.parametrize("script", ["pass", "import os, time; os.close(4); time.sleep(30)"], ids=["ended", "closed-its-end"])
def test_converse_a_program_that_is_gone_ends_the_read_at_once(tmp_path, monkeypatch, script):
    started = started_by(monkeypatch)
    began = time.monotonic()
    with pytest.raises(EOFError):
        proc.converse(python(script), cwd=tmp_path, env=ENVIRONMENT, timeout=30, check=lambda: None, talk=lambda pipe: pipe.read())
    assert time.monotonic() - began < 3
    assert not group_alive(started["proc"].pid)


def test_converse_writing_to_a_program_that_is_gone_does_not_wait_or_kill_the_worker(tmp_path):
    def talk(pipe):
        with pytest.raises(EOFError):
            pipe.read()  # it has ended
        pipe.write(b"x" * 1_000_000)  # more than a pipe holds

    began = time.monotonic()
    with pytest.raises(EOFError):
        proc.converse(python("pass"), cwd=tmp_path, env=ENVIRONMENT, timeout=30, check=lambda: None, talk=talk)
    assert time.monotonic() - began < 3


def test_converse_writing_more_than_a_pipe_holds_is_under_the_time_limit_too(tmp_path, monkeypatch):
    started = started_by(monkeypatch)
    began = time.monotonic()
    with pytest.raises(ConversionError) as caught:
        proc.converse(
            python("import time; time.sleep(30)"), cwd=tmp_path, env=ENVIRONMENT, timeout=0.5, check=lambda: None, talk=lambda pipe: pipe.write(b"x" * 1_000_000), poll=0.05
        )
    assert caught.value.code == "timeout"
    assert time.monotonic() - began < 3
    assert not group_alive(started["proc"].pid)


def test_converse_kills_the_program_when_the_talk_fails(tmp_path, monkeypatch):
    started = started_by(monkeypatch)
    before = open_descriptors()

    def talk(pipe):
        raise KeyError("ours")

    with pytest.raises(KeyError):
        proc.converse(python("import time; time.sleep(30)"), cwd=tmp_path, env=ENVIRONMENT, timeout=30, check=lambda: None, talk=talk)
    assert not group_alive(started["proc"].pid)
    assert open_descriptors() == before


def test_converse_a_program_that_cannot_be_started_is_gone_and_leaves_nothing_open(tmp_path):
    before = open_descriptors()
    with pytest.raises(EOFError):
        proc.converse(["/no/such/program"], cwd=tmp_path, env=ENVIRONMENT, timeout=10, check=lambda: None, talk=lambda pipe: pipe.read())
    assert open_descriptors() == before


def test_run_still_gives_the_program_no_descriptor_of_ours(tmp_path):
    """`run` (LibreOffice's) is as it was: nothing but the three standard descriptors, all on /dev/null."""
    out = tmp_path / "fds"
    script = f"import os; open({str(out)!r}, 'w').write(','.join(sorted(os.listdir('/proc/self/fd'), key=int)[:-2]))"
    assert proc.run(python(script), cwd=tmp_path, env=ENVIRONMENT, timeout=10, check=lambda: None) == 0
    assert out.read_text() == "0,1,2"


def test_a_failed_pipe_leaves_no_descriptor_open_and_closes_none_twice(tmp_path, monkeypatch):
    # At the descriptor limit the second pipe fails: the first pair is closed, once.
    made, closed = [], []
    real_pipe, real_close = os.pipe, os.close

    def pipe():
        if made:
            raise OSError(24, "Too many open files")
        made.extend(real_pipe())
        return made[0], made[1]

    def close(fd):
        closed.append(fd)
        real_close(fd)

    monkeypatch.setattr(proc.os, "pipe", pipe)
    monkeypatch.setattr(proc.os, "close", close)
    with pytest.raises(OSError):
        proc.converse(["true"], cwd=tmp_path, env={}, timeout=5, check=lambda: None, talk=lambda pipe: None)
    assert sorted(closed) == sorted(made)


# --- who the program runs as (docs/specs/f14-html-to-pdf.md §3.2, "two users") ---

WHO = "import json, os; os.write(4, json.dumps([os.getuid(), os.geteuid(), os.getgid(), os.getegid(), os.getgroups()]).encode() + b'\\n')"


def test_a_program_runs_as_we_do_unless_a_user_is_named(tmp_path):
    said = proc.converse(python(WHO), cwd=tmp_path, env=ENVIRONMENT, timeout=10, check=lambda: None, talk=read_line)
    assert json.loads(said)[:4] == [os.getuid(), os.geteuid(), os.getgid(), os.getegid()]


def test_only_root_starts_a_job_as_somebody_else(monkeypatch):
    monkeypatch.setattr(proc.os, "geteuid", lambda: 0)
    assert proc.job_user() == (proc.JOB_UID, proc.JOB_GID) == (10001, 10001)
    monkeypatch.setattr(proc.os, "geteuid", lambda: 10001)
    assert proc.job_user() is None  # the worker's image, CI's runner: nobody to become


@needs_root
def test_as_root_a_program_is_started_as_the_named_user_in_that_group_and_no_other(tmp_path):
    tmp_path.chmod(0o711)
    said = proc.converse(python(WHO), cwd=tmp_path, env=ENVIRONMENT, timeout=10, check=lambda: None, talk=read_line, user=proc.job_user())
    assert json.loads(said) == [proc.JOB_UID, proc.JOB_UID, proc.JOB_GID, proc.JOB_GID, []]


@needs_root
def test_a_program_started_as_the_job_user_is_still_killed_with_everything_it_started(tmp_path, monkeypatch):
    tmp_path.chmod(0o711)
    started = started_by(monkeypatch)
    script = "import os, subprocess, sys, time; subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)']); os.write(4, b'up\\n'); time.sleep(60)"
    with pytest.raises(ConversionError):
        proc.converse(python(script), cwd=tmp_path, env=ENVIRONMENT, timeout=1.0, check=lambda: None, talk=lambda pipe: (read_line(pipe), pipe.read()), user=proc.job_user())
    assert not group_alive(started["proc"].pid)


def test_a_process_that_left_the_group_is_ended_by_the_name_of_the_jobs_directory(tmp_path):
    """A full Chrome's crash handler is such a process: a session of its own, and the job's home on its command line.
    The control beside it names no directory of the job's and is left alone."""
    home, other = tmp_path / "home", tmp_path / "other"
    sleeper = [sys.executable, "-I", "-S", "-c", "import time; time.sleep(60)"]
    stray = subprocess.Popen([*sleeper, f"--database={home}/Crash Reports"], start_new_session=True)  # noqa: S603
    control = subprocess.Popen([*sleeper, f"--database={other}"], start_new_session=True)  # noqa: S603
    try:
        started = time.monotonic()
        proc.end_strays([home, tmp_path / "profile"])
        assert stray.wait(5) == -signal.SIGKILL and time.monotonic() - started < proc.GONE_SECONDS
        assert control.poll() is None
        proc.end_strays([home])  # and with nothing left to end it returns at once
    finally:
        for process in (stray, control):
            process.kill()
            process.wait()


def test_a_program_we_start_can_never_gain_from_a_set_user_id_file(tmp_path):
    """`PR_SET_NO_NEW_PRIVS`, set before the program is started and kept by everything it starts."""
    script = (
        "import os, subprocess\n"
        "mine = [line for line in open('/proc/self/status') if line.startswith('NoNewPrivs')][0].split()[1]\n"
        "child = subprocess.run(['grep', 'NoNewPrivs', '/proc/self/status'], capture_output=True).stdout.split()[1].decode()\n"
        "os.write(4, (mine + child + '\\n').encode())\n"
    )
    assert proc.converse(python(script), cwd=tmp_path, env=ENVIRONMENT, timeout=10, check=lambda: None, talk=read_line).strip() == b"11"


# --- everything of the job's user is killed, wherever it went ---

AS_JOB = {"user": proc.JOB_UID, "group": proc.JOB_GID, "extra_groups": []}
SLEEPS = "import time; time.sleep(60)"
# Marks itself not to be read (its /proc entry is then root's, and it shows no owner there) and sleeps.
HIDES = "import ctypes, time; ctypes.CDLL(None).prctl(4, 0, 0, 0, 0); time.sleep(60)"
# Keeps starting processes, each in a session of its own.
BREEDS = "import os, time\nfor _ in range(400):\n    if os.fork() == 0:\n        os.setsid(); time.sleep(60); os._exit(0)\n    time.sleep(0.002)\ntime.sleep(60)"
# Stops, then kills, everything it may signal, for as long as it lives: our sender would be among them if it could be.
FIGHTS = "import os, signal\nwhile True:\n    for sent in (signal.SIGSTOP, signal.SIGKILL):\n        try:\n            os.kill(-1, sent)\n        except OSError:\n            pass"


def stray(script: str, **who) -> subprocess.Popen:
    """In a session of its own and with nothing of a job on its command line: neither the group's kill nor `end_strays` finds it."""
    return subprocess.Popen([sys.executable, "-I", "-S", "-c", script], cwd="/", start_new_session=True, stdin=subprocess.DEVNULL, **who)  # noqa: S603


@needs_root
@pytest.mark.parametrize("scripts", [[SLEEPS], [SLEEPS, HIDES], [BREEDS, SLEEPS], [FIGHTS, SLEEPS, HIDES]], ids=["one", "hidden", "breeding", "fighting-back"])
def test_every_process_of_the_jobs_user_is_killed_wherever_it_went_and_nobody_else(scripts):
    strays = [stray(script, **AS_JOB) for script in scripts]
    control = stray(SLEEPS)  # ours: the same program, as the user we are
    try:
        time.sleep(0.3)  # they are up, and the breeder has bred
        assert proc._running_as(proc.JOB_UID)
        began = time.monotonic()
        assert proc.end_all_of(proc.job_user()) is True
        assert time.monotonic() - began < proc.GONE_SECONDS
        assert proc._running_as(proc.JOB_UID) == []
        assert [process.wait(5) for process in strays] == [-signal.SIGKILL] * len(strays)
        assert control.poll() is None
    finally:
        for process in (*strays, control):
            process.kill()
            process.wait()
        proc.end_all_of(proc.job_user())


@needs_root
def test_a_process_of_the_jobs_user_that_cannot_be_killed_is_said_to_be_left(monkeypatch):
    """It cannot happen to a process (SIGKILL is not refused); the answer for when the list still shows one is tested with a list that does."""
    monkeypatch.setattr(proc, "_running_as", lambda uid: [1])
    monkeypatch.setattr(proc.os, "kill", lambda pid, sent: None)
    began = time.monotonic()
    assert proc.end_all_of(proc.job_user(), limit=0.3) is False
    assert 0.3 <= time.monotonic() - began < 2


def test_without_a_job_user_nothing_is_killed_and_nothing_is_left(monkeypatch):
    monkeypatch.setattr(proc.os, "fork", lambda: pytest.fail("a process was started"))
    assert proc.end_all_of(None) is True


def test_a_program_run_without_pipes_cannot_gain_from_a_set_user_id_file_either(tmp_path):
    """LibreOffice's way in (`proc.run`)."""
    out = tmp_path / "said"
    script = f"open({str(out)!r}, 'w').write([line for line in open('/proc/self/status') if line.startswith('NoNewPrivs')][0].split()[1])"
    assert proc.run([sys.executable, "-c", script], cwd=tmp_path, env=ENVIRONMENT, timeout=10, check=lambda: None) == 0
    assert out.read_text() == "1"


# --- the third review: the kill by user ends in time whatever the job's processes do, and sees them all ---

# Names itself with bytes that are no text, and sleeps.
UNREADABLE = "import ctypes, time; ctypes.CDLL(None).prctl(15, b'\\xff\\xfe', 0, 0, 0); time.sleep(60)"
# Its first thread ends (the `exit` system call, not the process's) and another runs on: it then reads as ended.
HEADLESS = (
    "import ctypes, platform, threading, time\n"
    "threading.Thread(target=time.sleep, args=(60,)).start()\n"
    "ctypes.CDLL(None).syscall({'x86_64': 60, 'aarch64': 93}[platform.machine()], 0)\n"
)


def state(pid: int) -> bytes:
    return Path(f"/proc/{pid}/stat").read_bytes().rsplit(b")", 1)[1].split()[0]


@pytest.mark.parametrize("script", [UNREADABLE, HEADLESS], ids=["a-name-that-is-no-text", "first-thread-ended"])
def test_a_process_is_seen_as_its_users_whatever_it_calls_itself_and_whichever_thread_is_left(script):
    process = stray(script)  # as the user we are: who it is is all this asks
    try:
        time.sleep(0.5)
        if script is HEADLESS:
            assert state(process.pid) == b"Z" and len(os.listdir(f"/proc/{process.pid}/task")) == 2
        else:
            assert b"\xff\xfe" in Path(f"/proc/{process.pid}/status").read_bytes()
        assert process.pid in proc._running_as(os.getuid())
        os.kill(process.pid, signal.SIGKILL)
        process.wait(5)
    finally:
        process.kill()
        process.wait()
    assert process.pid not in proc._running_as(os.getuid())  # and one that has really ended is not counted


NO_ROOM = BlockingIOError(11, "Resource temporarily unavailable")
# One process that forks and ends, over and over: at each moment it is either not yet or no longer under the number
# the process list is being read at. It counts its hops in a file, so "alive" is never read from that list.
CHAIN = (
    "import mmap, os, struct, sys\n"
    "beat = mmap.mmap(os.open(sys.argv[1], os.O_RDWR), 8)\n"
    "while True:\n"
    "    beat[:8] = struct.pack('Q', struct.unpack('Q', beat[:8])[0] + 1)\n"
    "    if os.fork():\n"
    "        os._exit(0)\n"
)


class Chain:
    def __init__(self, folder: Path) -> None:
        folder.chmod(0o755)
        self.file = folder / "beat"
        self.file.write_bytes(bytes(8))
        self.file.chmod(0o666)
        subprocess.Popen([sys.executable, "-I", "-S", "-c", CHAIN, str(self.file)], cwd="/", start_new_session=True, stdin=subprocess.DEVNULL, **AS_JOB).wait()  # noqa: S603
        assert self.moving(), "the chain did not start"

    def hops(self) -> int:
        return int.from_bytes(self.file.read_bytes(), "little")

    def moving(self, seconds: float = 0.3) -> bool:
        before = self.hops()
        time.sleep(seconds)
        return self.hops() != before


def held_up(uid: int, gid: int) -> int:
    """A sender that is as good as never scheduled, and sends nothing: stopped before it does anything."""
    return stray("import os, signal, time; os.kill(os.getpid(), signal.SIGSTOP); time.sleep(60)", **AS_JOB).pid


@needs_root
def test_a_sender_held_up_once_is_ended_by_root_and_the_next_one_gets_through(monkeypatch):
    """A process of the job's user may hold the sender up: how it is scheduled is theirs to change."""
    senders, real = [], proc._send_kill

    def first_held(uid: int, gid: int) -> int:
        senders.append(held_up(uid, gid) if not senders else real(uid, gid))
        return senders[-1]

    strays = [stray(SLEEPS, **AS_JOB), stray(HIDES, **AS_JOB)]
    time.sleep(0.3)
    monkeypatch.setattr(proc, "_send_kill", first_held)
    try:
        began = time.monotonic()
        assert proc.end_all_of(proc.job_user()) is True
        assert proc.SENDER_SECONDS <= time.monotonic() - began < proc.GONE_SECONDS and len(senders) >= 2
        assert [process.wait(5) for process in strays] == [-signal.SIGKILL] * 2 and proc._running_as(proc.JOB_UID) == []
    finally:
        monkeypatch.undo()
        for process in strays:
            process.kill()
            process.wait()
        proc.end_all_of(proc.job_user())


@needs_root
@pytest.mark.parametrize("sender", ["always-held-up", "cannot-be-started"])
def test_without_a_sender_that_got_through_the_answer_is_never_that_all_are_gone(monkeypatch, tmp_path, sender):
    """The must-fix of the fourth review. With no `kill(-1)` delivered, the list is all there is, and the list does not
    show a chain of forks: the processes it does show are killed by number, it then reads empty, and the chain may run on.
    So the answer is False, in time, whatever the list says."""
    chain, sleeper = Chain(tmp_path), stray(SLEEPS, **AS_JOB)
    if sender == "always-held-up":
        monkeypatch.setattr(proc, "_send_kill", held_up)
    else:
        monkeypatch.setattr(proc.os, "fork", lambda: (_ for _ in ()).throw(NO_ROOM))
    try:
        began = time.monotonic()
        assert proc.end_all_of(proc.job_user(), limit=1.0) is False
        assert 1.0 <= time.monotonic() - began < 2.5
        assert sleeper.wait(5) == -signal.SIGKILL  # what the list showed was killed by number, as a help
        # (The chain is why the list proves nothing: it usually runs on here, as it did in 15 of the reviewer's 15 runs.
        # Not asserted: the kill by number catches it now and then, and nothing may rest on that either way.)
        monkeypatch.undo()
        # The control: with its sender, the same call ends the chain and says so.
        assert proc.end_all_of(proc.job_user()) is True
        assert not chain.moving()
    finally:
        monkeypatch.undo()
        sleeper.kill()
        sleeper.wait()
        proc.end_all_of(proc.job_user())


@needs_root
def test_a_sender_that_ends_without_having_sent_is_not_taken_for_one_that_did(monkeypatch):
    """It says 0 only after its `kill(-1)` returned: one that could not become the job's user says 1, and nothing is concluded from it."""
    monkeypatch.setattr(proc.os, "setresuid", lambda *ids: (_ for _ in ()).throw(PermissionError(1, "Operation not permitted")))
    began = time.monotonic()
    assert proc.end_all_of(proc.job_user(), limit=0.4) is False  # nobody of that user is running, and still
    assert 0.4 <= time.monotonic() - began < 1.5
    monkeypatch.undo()
    assert proc.end_all_of(proc.job_user()) is True


@needs_root
def test_a_sender_that_will_not_die_is_not_waited_for_past_the_limit(monkeypatch):
    """The wait on the sender is bounded even if root's kill of it did nothing: `end_all_of` says False, in time."""
    sleeper = subprocess.Popen([sys.executable, "-I", "-S", "-c", SLEEPS])  # noqa: S603 - a child of ours that outlives the call
    monkeypatch.setattr(proc, "_send_kill", lambda uid, gid: sleeper.pid)
    monkeypatch.setattr(proc, "_running_as", lambda uid: [sleeper.pid])
    monkeypatch.setattr(proc.signal, "pidfd_send_signal", lambda held, sent: None)
    try:
        began = time.monotonic()
        assert proc.end_all_of(proc.job_user(), limit=0.5) is False
        assert 0.5 <= time.monotonic() - began < 1.5
    finally:
        monkeypatch.undo()
        sleeper.kill()
        sleeper.wait()


# --- a kill by number goes to the process that was meant, or to nobody ---


def test_a_number_that_is_now_somebody_else_or_a_thread_of_ours_is_not_signalled():
    """As root every number can be signalled, and a number read a moment ago may have a new owner: a thread of our own
    (a signal to it ends the whole process), or a process that is not what was looked for."""
    ours, other = stray(SLEEPS), stray(SLEEPS)
    waiting, thread_id = threading.Event(), []
    thread = threading.Thread(target=lambda: (thread_id.append(threading.get_native_id()), waiting.wait(10)))
    thread.start()
    try:
        while not thread_id:
            time.sleep(0.01)
        proc._kill_if(thread_id[0], lambda: True)  # no hold can be had on a thread that is not a process's first: nothing is sent
        assert thread.is_alive()
        proc._kill_if(other.pid, lambda: str(os.getuid() + 12345).encode() in proc._users_of(other.pid))  # looked at again: not that user's
        assert other.poll() is None
        proc._kill_if(ours.pid, lambda: str(os.getuid()).encode() in proc._users_of(ours.pid))
        assert ours.wait(5) == -signal.SIGKILL
        proc._kill_if(ours.pid, lambda: True)  # gone and collected: nothing to hold, nothing sent
        assert proc._users_of(ours.pid) == []
    finally:
        waiting.set()
        thread.join()
        for process in (ours, other):
            process.kill()
            process.wait()


def test_a_program_that_could_not_be_started_is_our_fault_and_not_the_documents(tmp_path):
    """The launcher says 127 and `run` raises: the visitor is never told that the file could not be read."""
    with pytest.raises(RuntimeError, match="could not be started"):
        proc.run([str(tmp_path / "no-such-program")], cwd=tmp_path, env=ENVIRONMENT, timeout=10, check=lambda: None)
    assert proc.run([sys.executable, "-c", "raise SystemExit(3)"], cwd=tmp_path, env=ENVIRONMENT, timeout=10, check=lambda: None) == 3  # the program's own code is the program's
