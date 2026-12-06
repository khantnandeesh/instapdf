"""The renderer: a web address in, a PDF out (docs/specs/f14-html-to-pdf.md §3). `python -m app.render` serves it.

This is the second service (`render-<env>`), and the only place where a stranger's scripts run. It is
built so that nothing is worth taking from it: its account has no role, it holds no bucket, no
database and no Google library, and its process ends after one job, so nothing a page left behind
meets the next visitor's address. It shares the Chromium code with the worker's HTML converter
(`converters/html.py`: the arguments, `Layout`, `print_page`) and differs in three things: the page
is loaded from its real address through the door (`door.py`), its scripts run, and limits bound what
it may fetch.

`POST /render {"address", "options"}` answers 200 with the PDF, or 422 `{"code"}` (`blocked`,
`unreachable`, `timeout`, `too-large`), or 500 `{"code": "internal"}` for a fault of ours.
`GET /health` is the startup probe and the wake. One line is logged per job, with numbers only:
never the address, the host, the page's title or anything Chromium said.

Standard library only: this image installs no Python package.
"""

import functools
import json
import logging
import os
import re
import select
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

from .converters.html import ADDRESS_METHODS, HtmlToPdf, Layout, Visit, address_args, dismiss_dialogs, find_chromium, print_page, run_chromium
from .devtools import DevTools, DevToolsError
from .door import Door, Limits, decide, is_public, resolve_ipv4
from .errors import ConversionError
from .warmup import Warmup

TIME_LIMIT_SECONDS = 60.0
MAX_ADDRESS_LENGTH = 2048
MAX_BODY_BYTES = 8 * 1024
CODES = frozenset({"blocked", "unreachable", "timeout", "too-large"})
PORTS = {"http": 80, "https": 443}
# Our token, for site owners: who this is, where to read about it, and what to block.
TOKEN = "BerryPDF/1"
DEFAULT_SITE_HOST = "www.berrypdf.com"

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


_HOST = re.compile(r"[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?")


def site_hosts(setting: str | None) -> tuple[str, ...]:
    """`SITE_HOSTS`: our own public host names, the first one being the site's. Anything that is not a host name is dropped."""
    return tuple(host for host in (part.strip().lower() for part in (setting or "").split(",")) if _HOST.fullmatch(host))


class _Stop(Exception):
    """The job must end now: a limit of the door's was passed."""


@dataclass
class Rendering:
    """How one address job ended: the PDF, or the code of the failure, and the door's numbers either way."""

    pdf: Path | None = None
    code: str | None = None
    stats: dict[str, int] = field(default_factory=lambda: {"connections": 0, "refusals": 0, "fetched": 0, "sent": 0})


class AddressToPdf:
    def __init__(
        self,
        *,
        own_hosts: tuple[str, ...] = (),
        time_limit: float = TIME_LIMIT_SECONDS,
        poll: float = 2.0,
        resolve: Callable[[str], list[str]] = resolve_ipv4,
        allowed: Callable = is_public,
        limits: Limits = Limits(),
        ports: Mapping[int, int] | None = None,
        visit: Mapping[str, float] | None = None,
        args: Callable[[list[str]], list[str]] = lambda args: args,
    ) -> None:
        """`resolve`, `allowed`, `ports`, `visit` and `args` are for tests: a site on a loopback address, shorter waits, a flag taken out for a control."""
        self.own_hosts, self.time_limit, self.poll = own_hosts, time_limit, poll
        self._resolve, self._allowed, self._limits, self._ports = resolve, allowed, limits, ports
        self._visit, self._args = dict(visit or {}), args

    def render(self, address: object, options: Mapping[str, object], workdir: Path, check: Callable[[], None]) -> Rendering:
        """Print the page at `address` to a PDF under `workdir`. Raises only for a fault of ours, or whatever `check` raises."""
        done = Rendering()
        try:
            url, host = parse_address(address)
            # The first address is checked before Chromium starts, which is what gives the "refused" words.
            verdict = decide(host, self._resolve, self._allowed, self.own_hosts)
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
        layout = Layout.of(options)
        pdf = workdir / "out.pdf"
        door = Door(resolve=self._resolve, allowed=self._allowed, own_hosts=self.own_hosts, limits=self._limits, ports=self._ports)
        port = door.start()

        def check_all() -> None:
            check()
            if door.over:
                raise _Stop  # past a byte or connection limit: nothing is printed in part

        try:
            run_chromium(
                lambda profile: self._args(address_args(binary, port, profile, agent)),
                workdir,
                timeout=self.time_limit,
                check=check_all,
                talk=lambda pipe: print_page(
                    DevTools(pipe, ADDRESS_METHODS, dismiss_dialogs), url, layout, pdf, Visit(quiet_for=door.quiet_for, shut=door.shut, **self._visit)
                ),
                poll=self.poll,
            )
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
        elif done.code is None:
            with pdf.open("rb") as handle:
                if handle.read(5) != b"%PDF-":
                    done.code = "unreachable"
        if done.code is None:
            done.pdf = pdf
        else:
            pdf.unlink(missing_ok=True)
        return done


# --- the HTTP surface ---


class _Gone(Exception):
    """The caller hung up (the visitor pressed Cancel): the job stops."""


class _Service(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address: tuple[str, int], renderer: AddressToPdf, warmup: Warmup | None) -> None:
        self.renderer, self.warmup = renderer, warmup
        self._taken = threading.Lock()
        self.served = threading.Event()  # set when the one job has been answered
        super().__init__(address, _Api)

    def take(self) -> bool:
        """True for the first job only: one job per container life."""
        return self._taken.acquire(blocking=False)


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
        except ValueError:
            body = None
        if not isinstance(body, dict) or not isinstance(body.get("address"), str):
            self._json(400, {"code": "invalid"})
            return
        if not self.server.take():
            # Never a second job in this container: Cloud Run sends the next one to a fresh one.
            self._json(503, {"code": "busy"})
            return
        try:
            self._render(body["address"], body.get("options") if isinstance(body.get("options"), dict) else {})
        finally:
            # The answer is on its way out in full before the process is allowed to end.
            try:
                self.connection.shutdown(socket.SHUT_WR)
            except OSError:
                pass
            self.server.served.set()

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

    def _render(self, address: str, options: dict) -> None:
        began = time.monotonic()
        done, outcome = Rendering(), "fault"
        try:
            with tempfile.TemporaryDirectory(prefix="render-") as tmp:
                try:
                    done = self.server.renderer.render(address, options, Path(tmp), self._hung_up)
                    outcome = "done" if done.pdf else "failed"
                    if done.pdf:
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
                        self.close_connection = True
                    else:
                        self._json(422, {"code": done.code})
                except _Gone:
                    outcome = "stopped"
                    self.close_connection = True
                except OSError:
                    outcome = "stopped"  # the caller left while the answer was being written
                    self.close_connection = True
                except Exception:  # a fault of ours: only its kind is logged below, its text can quote the page
                    done.code = "internal"
                    try:
                        self._json(500, {"code": "internal"})
                    except OSError:
                        pass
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


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    # The only settings read: the port, the environment's name, the warm-up switch and our own public host
    # names (for the user agent's link, and so the door refuses this site). No bucket, no database, no key.
    renderer = AddressToPdf(own_hosts=site_hosts(os.environ.get("SITE_HOSTS")))
    # Chromium's first start in a new container is the slow part, and every address job gets a new container:
    # it is paid here, on a page of ours, while the wake's head start lasts (app/warmup.py).
    warmup = None if os.environ.get("WARMUP") == "off" else Warmup({"chromium": HtmlToPdf()}, {"version": _warm_version})
    if warmup:
        warmup.start()
    service = serve(int(os.environ.get("PORT", "8080")), renderer, warmup)
    service.served.wait()
    # One job per container life: the answer is out, so the process ends and Cloud Run starts a fresh
    # container for the next job. Whatever the page left behind (a process, a file, a profile) goes with it.
    service.shutdown()
    logging.shutdown()
    sys.stdout.flush()
    os._exit(0)


if __name__ == "__main__":
    main()
