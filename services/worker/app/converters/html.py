"""HTML to PDF with headless Chromium.

The file is a stranger's page, so Chromium gets it in a way that lets it draw
and nothing else. A server on a loopback port hands over that one file with a
Content-Security-Policy that switches scripts off and allows no load except
data: pictures, fonts and inline styles. A second layer backs the policy up:
every address but that port goes to a closed proxy, and no name resolves.
Chromium's own print-to-PDF then writes the pages.
"""

import os
import re
import secrets
import shutil
import tempfile
import threading
from collections.abc import Callable, Mapping
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .. import proc
from ..errors import ConversionError

TIME_LIMIT_SECONDS = 60.0
MAX_BYTES = 10 * 1024 * 1024
BINARIES = ("chromium-headless-shell", "chromium", "google-chrome")

# Scripts never run (`sandbox` without allow-scripts, and no script source), nothing is fetched
# (not from the internet, not from this machine), forms go nowhere and a refresh cannot leave the page.
POLICY = (
    "sandbox; default-src 'none'; img-src data:; media-src data:; font-src data:; "
    "style-src 'unsafe-inline' data:; form-action 'none'; base-uri 'none'"
)

# Option -> allowed values; the first is the default. Sizes are CSS page sizes, margins CSS lengths.
SIZES = {"a4": "210mm 297mm", "letter": "8.5in 11in", "a3": "297mm 420mm", "legal": "8.5in 14in"}
MARGINS = {"small": "10mm", "none": "0", "large": "25mm"}
ORIENTATIONS = ("portrait", "landscape")

_BINARY_STARTS = (b"%PDF-", b"PK\x03\x04", bytes.fromhex("d0cf11e0a1b11ae1"), b"\x89PNG", b"\xff\xd8\xff", b"GIF8", b"{\\rtf")


def _pick(options: Mapping[str, object], key: str, allowed) -> str:
    value = options.get(key)
    return value if isinstance(value, str) and value in allowed else next(iter(allowed))


def page_css(options: Mapping[str, object]) -> str:
    """The CSS put ahead of the file's own: backgrounds are printed, on the page the visitor chose."""
    width, height = SIZES[_pick(options, "size", SIZES)].split()
    if _pick(options, "orientation", ORIENTATIONS) == "landscape":
        width, height = height, width
    return (
        f"@page{{size:{width} {height};margin:{MARGINS[_pick(options, 'margin', MARGINS)]}}}"
        "*,*::before,*::after{-webkit-print-color-adjust:exact;print-color-adjust:exact}"
    )


# What may come before our style: a byte-order mark, white space, comments, an XML declaration and the doctype.
_PROLOGUE = re.compile(rb"\A(?:\xef\xbb\xbf)?(?:\s+|<!--.*?-->|<\?[^>]*>)*(?:<!doctype[^>]*>)?", re.IGNORECASE | re.DOTALL)


def prepare(raw: bytes, options: Mapping[str, object]) -> tuple[bytes, str]:
    """The bytes Chromium is given and their Content-Type. Raises ConversionError for a file that is not a page."""
    if raw.startswith((b"\xff\xfe", b"\xfe\xff")):
        try:
            raw = raw.decode("utf-16").encode("utf-8")
        except UnicodeDecodeError:
            raise ConversionError("unreadable") from None
    if not raw.strip() or raw.startswith(_BINARY_STARTS) or b"\x00" in raw[:4096]:
        raise ConversionError("unreadable")
    try:
        raw.decode("utf-8")
        content_type = "text/html; charset=utf-8"
    except UnicodeDecodeError:
        content_type = "text/html"  # an older encoding: Chromium reads the file's own <meta charset>
    # Our style is the first thing in the document (a doctype stays ahead of it, so the page keeps its
    # layout mode). Nothing in the file can swallow it there, and being first it loses to the file's own
    # CSS: a file that sets its page size or margin with @page keeps what it sets.
    at = _PROLOGUE.match(raw).end()
    return raw[:at] + f"<style>{page_css(options)}</style>".encode("ascii") + raw[at:], content_type


class _OneFile(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, body: bytes, content_type: str) -> None:
        self.body, self.content_type = body, content_type
        self.path = f"/{secrets.token_urlsafe(16)}/"
        super().__init__(("127.0.0.1", 0), _Handler)

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server_address[1]}{self.path}"


class _Handler(BaseHTTPRequestHandler):
    server: _OneFile

    def do_GET(self) -> None:  # noqa: N802 - the name http.server calls
        if self.path != self.server.path:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", self.server.content_type)
        self.send_header("Content-Security-Policy", POLICY)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(self.server.body)))
        self.end_headers()
        self.wfile.write(self.server.body)

    def log_message(self, *_args) -> None:  # the default writes to stderr
        pass


def chromium_args(binary: str, url: str, port: int, profile: Path, pdf: Path) -> list[str]:
    return [
        binary,
        "--headless",
        # The container gives Chromium no user namespaces to build its own sandbox from. The page
        # runs no script and loads nothing, and the worker itself runs unprivileged, one job at a time.
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--no-first-run",
        "--disable-extensions",
        "--disable-sync",
        "--disable-background-networking",
        "--disable-component-update",
        "--disable-default-apps",
        "--hide-scrollbars",
        f"--user-data-dir={profile}",
        # Everything but the one loopback port goes to a closed proxy, and no name resolves.
        "--proxy-server=http://127.0.0.1:9",
        f"--proxy-bypass-list=<-loopback>;127.0.0.1:{port}",
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
        # The proxy carries no UDP, so nothing may go around it that way either.
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        "--webrtc-ip-handling-policy=disable_non_proxied_udp",
        "--no-pdf-header-footer",
        f"--print-to-pdf={pdf}",
        url,
    ]


def find_chromium() -> str | None:
    named = os.environ.get("CHROMIUM_BIN")
    for name in (named,) if named else BINARIES:
        found = shutil.which(name)
        if found:
            return found
    return None


class HtmlToPdf:
    extensions = frozenset({"html", "htm"})
    output_extension = "pdf"
    content_type = "application/pdf"
    messages = {
        "unreadable": "This file couldn't be read as a web page. Check that it opens in your browser, then try again.",
        "timeout": "This page took too long to convert. Try a smaller file.",
    }

    def __init__(self, time_limit: float = TIME_LIMIT_SECONDS, poll: float = proc.POLL_SECONDS) -> None:
        self.time_limit = time_limit
        self.poll = poll

    def convert(self, src: Path, workdir: Path, check: Callable[[], None], options: Mapping[str, object] | None = None) -> Path:
        if src.stat().st_size > MAX_BYTES:  # the web app refuses these: a page this long would not print in time
            raise ConversionError("timeout")
        body, content_type = prepare(src.read_bytes(), options or {})
        binary = find_chromium()
        if binary is None:
            raise RuntimeError("chromium is not installed")

        profile, home, pdf = workdir / "profile", workdir / "home", workdir / "out.pdf"
        for directory in (profile, home):
            directory.mkdir()
        server = _OneFile(body, content_type)
        thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        scratch = None
        try:
            # Chromium keeps a socket under TMPDIR, and a socket's path may be 107 bytes at most: a short one of its own.
            scratch = Path(tempfile.mkdtemp(prefix="cr-", dir="/tmp"))  # noqa: S108 - the worker's only writable place
            thread.start()
            code = proc.run(
                chromium_args(binary, server.url, server.server_address[1], profile, pdf),
                cwd=workdir,
                # A clean environment: no credentials or proxy settings reach Chromium.
                env={"HOME": str(home), "TMPDIR": str(scratch), "PATH": "/usr/bin:/bin", "LANG": "C.UTF-8"},
                timeout=self.time_limit,
                check=check,
                poll=self.poll,
            )
        finally:
            if thread.is_alive():
                server.shutdown()
                thread.join(2)
            server.server_close()
            if scratch:
                shutil.rmtree(scratch, ignore_errors=True)
        if code != 0 or not pdf.is_file():
            raise ConversionError("unreadable")
        with pdf.open("rb") as handle:
            if handle.read(5) != b"%PDF-":
                raise ConversionError("unreadable")
        return pdf
