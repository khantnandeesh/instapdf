"""The renderer: a web address in, a PDF out (docs/specs/f14-html-to-pdf.md §3). `python -m app.render` serves it.

This is the second service (`render-<env>`), and the only place where a stranger's scripts run. It is
built so that nothing is worth taking from it: its account has no role, it holds no bucket, no
database and no Google library, and its process ends after one job, so nothing a page left behind
meets the next visitor's address. It shares the Chromium code with the worker's HTML converter
(`converters/html.py`: the arguments, `Layout`, `print_page`) and differs in three things: the page
is loaded from its real address through the door (`door.py`), its scripts run, and limits bound what
it may fetch.

`POST /render {"address", "options"}` answers 200 with the PDF, or 422 `{"code"}` (`blocked`,
`unreachable`, `timeout`, `too-large`), or 500 `{"code": "internal"}` for a fault of ours, or
503 `{"code": "busy"}` when this container has had its one job (the caller asks again and gets a
fresh one). `GET /health` is the startup probe and the wake. One line is logged per job, with
numbers only: never the address, the host, the page's title or anything Chromium said, and none of the
job's options (not the language either).

How the one job begins: Chromium's process is started, and is given the address no sooner than
`HOLD_SECONDS` after the request was taken (`_hold`; the wait runs alongside Chromium's own start, which
is most of it), and not at all if the caller is seen to have gone by then. Until then nothing of the page
has run. So a caller that was answered sooner than that by anything but this
service (Cloud Run's front end, for a container that had gone) knows that no page was begun, and may ask
again (app/remote.py); a page that kills its renderer cannot do it that early.

How the one job ends: the listening socket is closed before the answer is written, so nothing more
can be handed to a process that is about to go; the answer is sent in full and the caller's close is
waited for; then the process ends.

Standard library only: this image installs no Python package.
"""

import functools
import json
import logging
import os
import re
import select
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from . import consent_hosts, proc
from .converters.base import is_pdf
from .converters.html import (
    ADDRESS_CODES as CODES,
    ADDRESS_HOLD_SECONDS as HOLD_SECONDS,
    ADDRESS_METHODS,
    TIME_LIMIT_SECONDS,
    HtmlToPdf,
    Layout,
    NotLoaded,
    Visit,
    listed,
    pick,
    address_args,
    dismiss_dialogs,
    find_chromium,
    print_page,
    run_chromium,
)
from .devtools import DevTools, DevToolsError, Reflex
from .door import HOST_NAME, Door, Limits, Verdict, decide, fault_line, is_public, resolve_ipv4
from .errors import ConversionError
from .warmup import Warmup

POLL_SECONDS = 0.5  # how often a job looks for a caller that hung up (Cancel) and for a limit the door went past
LINGER_SECONDS = 2.0  # how long the answered caller is given to take the last bytes before the process ends
MAX_ADDRESS_LENGTH = 2048
MAX_BODY_BYTES = 8 * 1024
PORTS = {"http": 80, "https": 443}
# Our token, for site owners: who this is, where to read about it, and what to block.
TOKEN = "BerryPDF/1"
DEFAULT_SITE_HOST = "www.berrypdf.com"

# `lang`: the languages a visitor may choose for an address job (spec §4.1), the first being the default for
# everyone: never the visitor's own browser's, which would tell the site something about them.
_TAGS = (
    "en-US ar am bg bn ca cs da de el en-AU en-GB es es-419 et fa fi fil fr gu he hi hr hu id it ja kn ko lt lv ml mr ms nl nb pl "
    "pt-BR pt-PT ro ru sk sl sr sv sw ta te th tr uk vi zh-CN zh-TW en-IN en-CA fr-CA de-CH ur pa ne si"
).split()


def _accepted(tag: str) -> str:
    """What a browser set to `tag` tells a site: the tag, its base language when it has a region, then English."""
    return ",".join(dict.fromkeys((tag, tag.split("-")[0], "en")))


# Tag -> the list given to Chromium (`--accept-lang`). The command line gets a value of this table, looked up by
# the option's text; the text itself never goes anywhere.
LANGUAGES = {tag: _accepted(tag) for tag in _TAGS}
NOTICES = ("skip", "show")  # `notices`: leave out the hosts of app/consent_hosts.py (the default), or not

log = logging.getLogger("render")


def parse_address(address: object) -> tuple[str, str]:
    """The address as Chromium is given it, and its host. Raises ConversionError("blocked") for anything but a plain web address.

    The web app has checked the same things; this is the renderer not trusting its caller. It is still
    only the text: where a connection may really go is the door's decision, on every connection.
    """
    if not isinstance(address, str) or not 0 < len(address) <= MAX_ADDRESS_LENGTH or not address.isascii():
        raise ConversionError("blocked")
    if any(ord(char) <= 0x20 or ord(char) == 0x7F for char in address) or "\\" in address:
        raise ConversionError("blocked")
    try:
        parts = urlsplit(address)
        port = parts.port
    except ValueError:
        raise ConversionError("blocked") from None
    scheme = parts.scheme.lower()
    # `file:`, `chrome:`, `view-source:`, `ftp:`, `javascript:`, `about:`, `data:`, `blob:` and every other scheme end here.
    if scheme not in PORTS or not address.lower().startswith(scheme + "://"):
        raise ConversionError("blocked")
    if "@" in parts.netloc or not parts.hostname or port not in (None, PORTS[scheme]):
        raise ConversionError("blocked")
    return address, parts.hostname


@functools.cache
def chrome_major(binary: str) -> str:
    """The installed Chromium's major version, from its own `--version` (asked once per container)."""
    said = subprocess.run(  # noqa: S603 - argument list, our own binary
        [binary, "--version"], capture_output=True, timeout=20, check=False, stdin=subprocess.DEVNULL, env={"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8"}
    ).stdout.decode("ascii", "replace")
    found = re.search(r"(\d+)\.\d+\.\d+\.\d+", said)
    if not found:
        raise RuntimeError("chromium did not say its version")
    return found[1]


def user_agent(major: str, site_host: str) -> str:
    """Chrome's own string for this version, without the word Headless, ending in our token and a link (spec §3.3)."""
    return (
        f"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{major}.0.0.0 Safari/537.36 "
        f"{TOKEN} (+https://{site_host}/html-to-pdf)"
    )


def site_hosts(setting: str | None) -> tuple[str, ...]:
    """`SITE_HOSTS`: our own public host names, the first one being the site's. Anything that is not a host name, by
    the door's own pattern for one, is dropped."""
    return tuple(host for host in (part.strip().lower() for part in (setting or "").split(",")) if HOST_NAME.fullmatch(host))


class _Stop(Exception):
    """The job must end now: a limit of the door's was passed."""


@dataclass
class Rendering:
    """How one address job ended: the PDF, or the code of the failure, and the door's numbers either way."""

    pdf: Path | None = None
    code: str | None = None
    stats: dict[str, int] = field(default_factory=lambda: {"connections": 0, "refusals": 0, "skipped": 0, "fetched": 0, "sent": 0})


class AddressToPdf:
    def __init__(
        self,
        *,
        own_hosts: tuple[str, ...] = (),
        time_limit: float = TIME_LIMIT_SECONDS,
        poll: float = POLL_SECONDS,
        resolve: Callable[[str], list[str]] = resolve_ipv4,
        allowed: Callable = is_public,
        limits: Limits = Limits(),
        ports: Mapping[int, int] | None = None,
        visit: Mapping[str, object] | None = None,
        args: Callable[[list[str]], list[str]] = lambda args: args,
        rule: Callable[[str], Verdict] | None = None,
        methods: frozenset[str] = ADDRESS_METHODS,
        reflex: Reflex | None = dismiss_dialogs,
    ) -> None:
        """Everything after `limits` is for tests: a site on a loopback address (`resolve`, `allowed`, `ports`),
        the whole rule handed in (`rule`), shorter waits (`visit`), a flag or a DevTools step taken out for a control."""
        self.own_hosts, self.time_limit, self.poll = own_hosts, time_limit, poll
        self._rule = rule or (lambda host: decide(host, resolve, allowed, own_hosts))
        self._limits, self._ports = limits, ports
        self._visit, self._args, self._methods, self._reflex = dict(visit or {}), args, methods, reflex

    def render(
        self, address: object, options: Mapping[str, object], workdir: Path, check: Callable[[], None], begin: Callable[[], None] = lambda: None
    ) -> Rendering:
        """Print the page at `address` to a PDF under `workdir`. Raises only for a fault of ours, or whatever `check` or `begin` raises.

        `begin()` is called once, when Chromium's process has been started and its pipe is open (it may still
        be coming up), before anything is said to it and so before it is given the address: nothing of the page has been asked for or run until it returns (the address has only been read
        and its host looked up, as the door will again). It may wait, and may raise to stop the job there."""
        done = Rendering()
        try:
            url, host = parse_address(address)
            # The first address is checked before Chromium starts, which is what gives the "refused" words.
            verdict = self._rule(host)
        except ConversionError as error:
            done.code = error.code
            return done
        if verdict.ip is None:
            done.code = "blocked" if verdict.refusal == "blocked" else "unreachable"
            return done
        binary = find_chromium()
        if binary is None:
            raise RuntimeError("chromium is not installed")
        agent = user_agent(chrome_major(binary), self.own_hosts[0] if self.own_hosts else DEFAULT_SITE_HOST)
        layout = Layout.of(options, address=True)
        languages = listed(options, "lang", LANGUAGES, LANGUAGES[_TAGS[0]])
        # Cookie notices drawn by a consent service's script are left out by never fetching the script (spec §4.1).
        skip = consent_hosts.skipping(host) if pick(options, "notices", NOTICES) == "skip" else None
        pdf = workdir / "out.pdf"
        door = Door(rule=self._rule, limits=self._limits, ports=self._ports, skip=skip)
        port = door.start()

        def check_all() -> None:
            check()
            if door.over:
                raise _Stop  # past a byte or connection limit: nothing is printed in part

        def talk(pipe: proc.Pipe) -> None:
            begin()
            print_page(DevTools(pipe, self._methods, self._reflex), url, layout, pdf, Visit(quiet_for=door.quiet_for, shut=door.shut, **self._visit))

        try:
            run_chromium(
                lambda profile: self._args(address_args(binary, port, profile, agent, languages)),
                workdir,
                timeout=self.time_limit,
                check=check_all,
                talk=talk,
                poll=self.poll,
            )
        except NotLoaded:
            # The first load failed. If the door refused something by then, that was it (a redirect to a private
            # address): nothing else is fetched before a page exists. Otherwise the site is not there, or is no page
            # (or it sent us on to a host this job skips, which is counted apart and is not a refusal).
            done.code = "blocked" if door.stats["refusals"] else "unreachable"
        except ConversionError as error:
            done.code = error.code if error.code in CODES else "unreachable"
        except (DevToolsError, EOFError, _Stop):
            # Chromium ended, or would not show or print the page. Its own words are not kept: they can quote the page.
            done.code = "unreachable"
        finally:
            door.shut()
            done.stats = door.stats
        if door.over:
            done.code = "too-large"
        elif done.code is None and not is_pdf(pdf):
            done.code = "unreachable"
        if done.code is None:
            done.pdf = pdf
        else:
            pdf.unlink(missing_ok=True)
        return done


# --- the HTTP surface ---


class _Gone(Exception):
    """The caller hung up (the visitor pressed Cancel): the job stops."""


class _Left(Exception):
    """A process of the job's user outlived the job and could not be killed: the container is not clean."""


class _Service(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address: tuple[str, int], renderer: AddressToPdf, warmup: Warmup | None) -> None:
        self.renderer, self.warmup = renderer, warmup
        self._taken = threading.Lock()
        self.taken = threading.Event()  # set when the one job has been taken
        self._retired = threading.Lock()
        self.served = threading.Event()  # set when the one job has been answered, in full
        super().__init__(address, _Api)

    def handle_error(self, request, client_address) -> None:
        """An exception nothing above caught: said as its kind and no more. The default prints a traceback, whose
        text can quote the request (the address) or the page."""
        log.error(fault_line("render-http", sys.exc_info()[0]))

    def take(self) -> bool:
        """True for the first job only: one job per container life."""
        if not self._taken.acquire(blocking=False):
            return False
        self.taken.set()
        return True

    def retire(self) -> None:
        """Stop listening, for good. Called before the one job is answered: a request that arrives while the
        answer is on its way out, or after it, is refused by the kernel and never handed to a process about
        to end (the caller asks again and gets a fresh container).

        From this moment the port is free for anyone in the container to listen on. So it is called only once
        no process of the job's user is left (`proc.end_all_of`): the only other processes here are ours. If
        one were left, the socket is kept, open and ours, until the process ends (`_render`)."""
        if self._retired.acquire(blocking=False):
            self.shutdown()  # the accepting loop runs on another thread (see `serve`)
            self.server_close()


class _Api(BaseHTTPRequestHandler):
    server: _Service
    protocol_version = "HTTP/1.1"

    def log_message(self, *_args) -> None:  # the default writes the request line to stderr
        pass

    def _json(self, status: int, body: dict) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(data)
        self.close_connection = True

    def do_GET(self) -> None:  # noqa: N802 - the name http.server calls
        if self.path != "/health":
            self._json(404, {"code": "not-found"})
            return
        ok = self.server.warmup is None or self.server.warmup.ready()
        self._json(200 if ok else 503, {"ok": ok})

    def do_POST(self) -> None:  # noqa: N802
        if self.path != "/render":
            self._json(404, {"code": "not-found"})
            return
        try:
            length = int(self.headers.get("Content-Length") or "")
        except ValueError:
            length = -1
        if not 0 < length <= MAX_BODY_BYTES:
            self._json(400, {"code": "invalid"})
            return
        try:
            body = json.loads(self.rfile.read(length))
        except (ValueError, RecursionError):  # not JSON, or brackets nested deeper than the parser goes
            body = None
        if not isinstance(body, dict) or not isinstance(body.get("address"), str):
            self._json(400, {"code": "invalid"})
            return
        if not self.server.take():
            # Never a second job in this container. The caller knows nothing was begun and asks again.
            self._json(503, {"code": "busy"})
            return
        took = time.monotonic()
        try:
            self._render(body["address"], body.get("options") if isinstance(body.get("options"), dict) else {}, took)
        finally:
            self._let_go()
            self.server.served.set()

    def _let_go(self) -> None:
        """The answer is out in full, and taken, before the process is allowed to end: our side is closed for
        writing and the caller's close is waited for (a short while: it may have gone already)."""
        try:
            self.wfile.flush()
            self.connection.shutdown(socket.SHUT_WR)
            self.connection.settimeout(LINGER_SECONDS)
            until = time.monotonic() + LINGER_SECONDS
            while time.monotonic() < until and self.connection.recv(4096):
                pass
        except (OSError, ValueError):
            pass

    def _hung_up(self) -> None:
        """Raises _Gone once the caller has closed the connection. Nothing is read from it."""
        try:
            readable, _, _ = select.select([self.connection], [], [], 0)
            if readable and self.connection.recv(1, socket.MSG_PEEK | socket.MSG_DONTWAIT) == b"":
                raise _Gone
        except (BlockingIOError, InterruptedError):
            pass
        except OSError:
            raise _Gone from None

    def _hold(self, took: float, held: list[int]) -> None:
        """Wait until `HOLD_SECONDS` after the request was taken (`took`), then see that the caller is still there.

        Called once Chromium's process has been started (it comes up while this waits) and before it has the
        address. The worker reads an answer that reached it
        within half of this time, and was not ours, as proof that no page was begun, and sends the call again
        (app/remote.py). That holds because of this wait: whatever became of this container so soon, the
        address had not been given to Chromium. A second safeguard, not part of that proof: should the front
        end have answered for us while we still hold the request, and its connection to us is seen to be gone
        by now, the job stops here (`_Gone`) and the page is run only by the container that gets the second
        send. Whether Cloud Run closes that connection so soon is to be measured on staging (AC-1885). Chromium's
        own start is most of the wait, so little or nothing is added; `held` gets the milliseconds that were, for the log line."""
        left = took + HOLD_SECONDS - time.monotonic()
        held.append(round(max(0.0, left) * 1000))
        while left > 0:
            time.sleep(min(left, 0.05))
            left = took + HOLD_SECONDS - time.monotonic()
        self._hung_up()

    def _render(self, address: str, options: dict, took: float) -> None:
        began = time.monotonic()
        done, outcome, held = Rendering(), "fault", []
        try:
            with tempfile.TemporaryDirectory(prefix="render-") as tmp:
                try:
                    clean = False
                    try:
                        done = self.server.renderer.render(address, options, Path(tmp), self._hung_up, lambda: self._hold(took, held))
                    finally:
                        # Whatever the page started as Chromium's user is killed, by user and not by name or
                        # group, before the port is let go of. With something of that user left alive we keep
                        # listening to the end (a later caller is told `busy` or is dropped as the process
                        # exits; it is never answered by anybody else) and the job is a fault of ours.
                        clean = proc.end_all_of(proc.job_user())
                        if clean:
                            self.server.retire()
                    if not clean:
                        raise _Left
                    outcome = "done" if done.pdf else "failed"
                except _Gone:
                    outcome = "stopped"
                except Exception:  # a fault of ours, whatever its kind: only our own code for it is said and logged
                    done.code = "internal"
                self.close_connection = True
                try:
                    if outcome == "done":
                        size = done.pdf.stat().st_size
                        self.send_response(200)
                        self.send_header("Content-Type", "application/pdf")
                        self.send_header("Content-Length", str(size))
                        self.send_header("Cache-Control", "no-store")
                        self.send_header("Connection", "close")
                        self.end_headers()
                        with done.pdf.open("rb") as handle:
                            while piece := handle.read(1 << 16):
                                self.wfile.write(piece)
                    elif outcome == "failed":
                        self._json(422, {"code": done.code})
                    elif outcome == "fault":
                        self._json(500, {"code": "internal"})
                except OSError:
                    # The caller left while the answer was being written. A fault of ours stays a fault in the log.
                    outcome = "stopped" if outcome != "fault" else outcome
        finally:
            # Numbers and our own codes only: never the address, the host, the page's title or what Chromium said.
            log.info(
                json.dumps(
                    {
                        "message": "render",
                        "severity": "ERROR" if outcome == "fault" else "INFO",
                        "outcome": outcome,
                        "code": done.code,
                        "ms": round((time.monotonic() - began) * 1000),
                        # How long Chromium, started, was kept from the address (`_hold`); None when the job ended before that.
                        # The door's numbers follow: connections, refusals, `skipped` (hosts of consent services left out), bytes.
                        "held": held[0] if held else None,
                        **done.stats,
                    }
                )
            )


def _warm_version() -> None:
    binary = find_chromium()
    if binary:
        chrome_major(binary)


def serve(port: int, renderer: AddressToPdf, warmup: Warmup | None = None, host: str = "0.0.0.0") -> _Service:  # noqa: S104
    """Start the service on a thread and return it; `served` is set once its one job has been answered."""
    service = _Service((host, port), renderer, warmup)
    threading.Thread(target=service.serve_forever, kwargs={"poll_interval": 0.05}, name="render-http", daemon=True).start()
    return service


PR_SET_DUMPABLE = 4


def keep_to_ourselves() -> None:
    """Mark this process as one no other may attach to or read the memory of (Linux `PR_SET_DUMPABLE` 0).

    Chromium already runs as another user (`proc.job_user`); this is the second lock on the same door, and
    the only one where a kernel would let one process trace another of the same user.
    """
    import ctypes

    if ctypes.CDLL(None, use_errno=True).prctl(PR_SET_DUMPABLE, 0, 0, 0, 0) != 0:
        raise OSError(ctypes.get_errno(), "prctl(PR_SET_DUMPABLE, 0) failed")


# The longest a taken job may take to be answered: its own limit, the waits for what it started to be gone, the
# answer and the caller's close, and room besides. The worker has stopped waiting by then (75 s).
OVERDUE_SECONDS = TIME_LIMIT_SECONDS + 20.0


def end_everything() -> bool:
    """The last thing before the process ends, in the render container only: root's `kill(-1, SIGKILL)`.

    When this process ends its listening socket closes, a moment before the container is gone, and a process of
    the job's user alive in that moment could listen in its place. This kill reaches every process but the
    first (tini) and ourselves, in one pass and with no helper that could be held up; after it nobody is left
    to take the port. It is what makes the two ways out that follow a failed clean-up safe (the watchdog, a
    process `end_all_of` could not answer for), and it is sent on the ordinary way out as well.

    Outside the container it would end everything on the machine (a developer's, when the tests run as root),
    so it is sent only where the image says it is the image (`RENDER_CONTAINER=1`, set by the Dockerfile's
    render stage and by nothing else), and only as root. False when it was not sent.
    """
    if os.environ.get("RENDER_CONTAINER") != "1" or proc.job_user() is None:
        return False
    os.kill(-1, signal.SIGKILL)
    return True


def leave(code: int) -> None:
    """End the process, the port never having been free for anybody else: see `end_everything`."""
    try:
        try:
            logging.shutdown()
            sys.stdout.flush()
        except Exception:  # a broken stdout must not cost the last kill
            pass
        end_everything()
    finally:
        os._exit(code)


def watch(service: _Service, seconds: float = OVERDUE_SECONDS, leave: Callable[[], None] = lambda: leave(1)) -> threading.Thread:
    """End the process if the one job, once taken, is not answered within `seconds`.

    Every wait in a job has its own limit; this is the limit for the case that one of them is wrong, or that
    something the page started holds the server up. The process is left as it stands: the listening socket is
    never closed first, and everything else in the container is killed before the process ends (`leave`), so
    the port is never free for anybody else while this container lives.
    """

    def overdue() -> None:
        service.taken.wait()
        if not service.served.wait(seconds):
            try:
                log.error(fault_line("render-overdue", TimeoutError))
            finally:
                leave()

    thread = threading.Thread(target=overdue, name="render-watch", daemon=True)
    thread.start()
    return thread


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    keep_to_ourselves()
    # The only settings read: the port, the warm-up switch and our own public host names (for the user
    # agent's link, and so the door refuses this site). No bucket, no database, no project, no key.
    renderer = AddressToPdf(own_hosts=site_hosts(os.environ.get("SITE_HOSTS")))
    # Chromium's first start in a new container is the slow part, and every address job gets a new container.
    # It is paid here, on a page of ours, before the startup probe passes: a container on request-time CPU
    # has none to spare once it is idle, so this is the only time to do it (app/warmup.py).
    warmup = None if os.environ.get("WARMUP") == "off" else Warmup({"chromium": HtmlToPdf()}, {"version": _warm_version})
    if warmup:
        warmup.start()
    service = serve(int(os.environ.get("PORT", "8080")), renderer, warmup)
    watch(service)
    service.served.wait()
    # One job per container life: the answer is out, so the process ends and Cloud Run starts a fresh
    # container for the next job. Whatever the page left behind (a process, a file, a profile) goes with it.
    leave(0)


if __name__ == "__main__":
    main()
