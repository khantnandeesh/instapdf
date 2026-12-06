"""HTML to PDF with headless Chromium.

The file is a stranger's page, so Chromium gets it in a way that lets it draw
and nothing else. A server on a loopback port hands over that one file with a
Content-Security-Policy that switches scripts off and allows no load except
data: pictures, fonts and inline styles. A second layer backs the policy up:
every address but that port goes to a closed proxy, and no name resolves.
Chromium is driven over the DevTools pipe (no port is opened) and its own
print-to-PDF writes the pages.

Who decides what (each thing has one owner; `Layout` holds the numbers for both sides):

- Paged: the page size and margin are the `@page` rule in the `<style>` we put first.
  Being first it loses, property by property, to an `@page` of the file's own, and the
  print command asks for the CSS size (`preferCSSPageSize`). The same size and margin go
  with the print command only as what Chromium falls back on; they never differ.
- One long page: the print command decides the size, because the height is measured
  after the page has loaded. Our style then says `size: auto`, the margin, and no forced
  break, all `!important` in the first cascade layer, which nothing in a style sheet of
  the file's can outrank: one page needs one width and one margin for the measure to hold.
- Backgrounds: the print command (`printBackground`). The style says nothing about them.
- Print or screen styles, and the width a page is laid out at: DevTools emulation.
"""

import base64
import math
import os
import re
import secrets
import shutil
import tempfile
import threading
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .. import proc
from ..devtools import READ_BYTES, DevTools, DevToolsError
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

# Option -> allowed values; the first is the default. Paper sizes are width, height and their CSS unit.
SIZES = {"a4": (210, 297, "mm"), "letter": (8.5, 11, "in"), "a3": (297, 420, "mm"), "legal": (8.5, 14, "in")}
MARGINS = {"small": 10, "none": 0, "large": 25, "custom": None}  # millimetres; custom takes `marginMm`
MARGIN_MM = {str(mm): mm for mm in range(51)}  # the text a custom margin may be
ORIENTATIONS = ("portrait", "landscape")
STYLES = ("print", "screen")
PAGES = ("paged", "long")

MM_PER_INCH = 25.4
POINTS_PER_INCH = 72
PX_PER_POINT = 96 / POINTS_PER_INCH  # CSS pixels
SCREEN_WIDTH_PX = 1280  # the window Screen styles are laid out in, for a page 210 mm wide
SCREEN_WIDTH_MM = 210
MAX_PAGE_MM = 5080  # 200 in: the tallest page a PDF may have
MIN_LONG_PAGE_MM = 10  # an empty page still has a height Chromium will print

# Every DevTools method the converter sends. None of them runs script in the page.
METHODS = frozenset(
    {
        "Target.getTargets",
        "Target.createTarget",
        "Target.attachToTarget",
        "Page.enable",
        "Page.setLifecycleEventsEnabled",
        "Emulation.setDeviceMetricsOverride",
        "Emulation.setEmulatedMedia",
        "Page.navigate",
        "Page.getLayoutMetrics",
        "Page.printToPDF",
        "IO.read",
    }
)

_BINARY_STARTS = (b"%PDF-", b"PK\x03\x04", bytes.fromhex("d0cf11e0a1b11ae1"), b"\x89PNG", b"\xff\xd8\xff", b"GIF8", b"{\\rtf")


def _pick(options: Mapping[str, object], key: str, allowed) -> str:
    value = options.get(key)
    return value if isinstance(value, str) and value in allowed else next(iter(allowed))


@dataclass(frozen=True)
class Layout:
    """The visitor's choices as numbers: the one place the CSS we add and the print command both read."""

    width: float  # the paper, turned for landscape, in `unit`
    height: float
    unit: str
    margin_mm: int
    screen: bool
    long: bool

    @classmethod
    def of(cls, options: Mapping[str, object]) -> "Layout":
        """Only values from our own lists get in; anything else is that option's default."""
        width, height, unit = SIZES[_pick(options, "size", SIZES)]
        if _pick(options, "orientation", ORIENTATIONS) == "landscape":
            width, height = height, width
        margin = MARGINS[_pick(options, "margin", MARGINS)]
        if margin is None:
            text = options.get("marginMm")
            margin = MARGIN_MM.get(text, MARGINS["small"]) if isinstance(text, str) else MARGINS["small"]
        return cls(width, height, unit, margin, _pick(options, "styles", STYLES) == "screen", _pick(options, "pages", PAGES) == "long")

    @property
    def width_in(self) -> float:
        return self.width if self.unit == "in" else self.width / MM_PER_INCH

    @property
    def height_in(self) -> float:
        return self.height if self.unit == "in" else self.height / MM_PER_INCH

    @property
    def margin_in(self) -> float:
        return self.margin_mm / MM_PER_INCH

    @property
    def _content_px(self) -> float:
        """The width Chromium lays a printed page out at, at full size, in CSS pixels.

        Measured on Chromium 158 (headless shell and full Chrome): the print command's paper is
        rounded up to whole points and each margin down, whatever `@page` says. If a later Chromium
        rounds another way, the window and the page differ by a point or two and no more.
        """
        points = math.ceil(self.width_in * POINTS_PER_INCH - 1e-6) - 2 * math.floor(self.margin_in * POINTS_PER_INCH + 1e-6)
        return points * PX_PER_POINT

    def css(self) -> str:
        margin = f"{self.margin_mm}mm" if self.margin_mm else "0"
        if self.long:
            # The first layer's `!important` outranks every style sheet rule that follows, `!important` or not.
            return (
                f"@layer{{@page{{size:auto!important;margin:{margin}!important}}"
                "*,*::before,*::after{break-before:auto!important;break-after:auto!important;"
                "break-inside:auto!important;page:auto!important}}"
            )
        return f"@page{{size:{self.width:g}{self.unit} {self.height:g}{self.unit};margin:{margin}}}"

    def viewport(self) -> tuple[int, int] | None:
        """The window the page is laid out in before printing, or None to leave Chromium's own.

        Screen styles: 1280 px for a page 210 mm wide, and in proportion. One long page with print
        styles: the width between the margins, so the height measured is the height printed.
        """
        if self.screen:
            width = round(SCREEN_WIDTH_PX * self.width_in * MM_PER_INCH / SCREEN_WIDTH_MM)
        elif self.long:
            width = round(self._content_px)
        else:
            return None
        # A long page is measured: a window one pixel tall adds nothing of its own to the content's height.
        return width, 1 if self.long else round(width * self.height_in / self.width_in)

    def scale(self) -> float:
        """The print scale at which the window's width is the width of the printed page's layout."""
        viewport = self.viewport()
        return self._content_px / viewport[0] if viewport else 1.0

    def paper(self, content_height_px: float | None = None) -> dict:
        """The print command's settings. `content_height_px` is the measured height, for one long page."""
        height = self.height_in
        if self.long:
            # One pixel to spare, so a height that rounds differently in print cannot start a second page.
            content = ((content_height_px or 0) + 1) * self.scale() / PX_PER_POINT / POINTS_PER_INCH
            height = min(MAX_PAGE_MM, max(MIN_LONG_PAGE_MM, (content + 2 * self.margin_in) * MM_PER_INCH)) / MM_PER_INCH
        return {
            "paperWidth": self.width_in,
            "paperHeight": height,
            "marginTop": self.margin_in,
            "marginBottom": self.margin_in,
            "marginLeft": self.margin_in,
            "marginRight": self.margin_in,
            "scale": self.scale(),
            "preferCSSPageSize": not self.long,
            "printBackground": True,
            "displayHeaderFooter": False,
            "transferMode": "ReturnAsStream",
        }




def page_css(options: Mapping[str, object]) -> str:
    """The CSS put ahead of the file's own: the page the visitor chose (see the top of this file)."""
    return Layout.of(options).css()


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
    # CSS: a file that sets its page size or margin with @page keeps what it sets (not on one long page).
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


def chromium_args(binary: str, port: int, profile: Path) -> list[str]:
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
        # No crash reporter: full Chrome starts its handler in a session of its own, where the kill of
        # our process group would not reach it, and a crash report would hold parts of the document.
        "--disable-breakpad",
        "--disable-crash-reporter",
        f"--user-data-dir={profile}",
        # Everything but the one loopback port goes to a closed proxy, and no name resolves.
        "--proxy-server=http://127.0.0.1:9",
        f"--proxy-bypass-list=<-loopback>;127.0.0.1:{port}",
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
        # The proxy carries no UDP, so nothing may go around it that way either.
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        "--webrtc-ip-handling-policy=disable_non_proxied_udp",
        # DevTools over the two pipes we hold (descriptors 3 and 4), and never over a port.
        "--remote-debugging-pipe",
        # An empty first page: full Chrome would open its new-tab page otherwise.
        "about:blank",
    ]


def _text(value: object) -> str:
    if not isinstance(value, str) or not value:
        raise DevToolsError("an answer is missing a name")
    return value


def print_page(tools: DevTools, url: str, layout: Layout, pdf: Path) -> None:
    """Load `url` in the browser behind `tools` and write its PDF to `pdf`. No step runs script in the page."""
    # The headless shell and full Chrome both open the page named on the command line; a browser
    # that opened none gets one made.
    targets = tools.call("Target.getTargets").get("targetInfos")
    pages = [target for target in targets if isinstance(target, dict) and target.get("type") == "page"] if isinstance(targets, list) else []
    target = pages[0].get("targetId") if pages else tools.call("Target.createTarget", {"url": "about:blank"}).get("targetId")
    page = _text(tools.call("Target.attachToTarget", {"targetId": _text(target), "flatten": True}).get("sessionId"))

    tools.call("Page.enable", session=page)
    tools.call("Page.setLifecycleEventsEnabled", {"enabled": True}, page)
    viewport = layout.viewport()
    if viewport:
        tools.call("Emulation.setDeviceMetricsOverride", {"width": viewport[0], "height": viewport[1], "deviceScaleFactor": 1, "mobile": False}, page)
    if layout.screen or layout.long:
        # Screen styles when asked. A long page is measured before it is printed, so print styles are switched on for the measuring.
        tools.call("Emulation.setEmulatedMedia", {"media": "screen" if layout.screen else "print"}, page)

    started = tools.call("Page.navigate", {"url": url}, page)
    if started.get("errorText"):
        raise DevToolsError("the page did not load")
    frame, loader = _text(started.get("frameId")), _text(started.get("loaderId"))

    def loaded(method: str, params: dict) -> bool:
        if method == "Inspector.targetCrashed":
            raise DevToolsError("the page crashed")
        if method == "Page.frameNavigated":
            went = params.get("frame")
            if isinstance(went, dict) and went.get("id") == frame and went.get("loaderId") != loader:
                # Only without our policy: a refresh or a form took the page somewhere else.
                raise DevToolsError("the page left")
        # This load, not an earlier one of the empty first page.
        return method == "Page.lifecycleEvent" and params.get("name") == "load" and params.get("frameId") == frame and params.get("loaderId") == loader

    tools.wait_for(loaded, page)

    height = None
    if layout.long:
        size = tools.call("Page.getLayoutMetrics", session=page).get("cssContentSize")
        height = size.get("height") if isinstance(size, dict) else None
        if not isinstance(height, (int, float)) or isinstance(height, bool) or height < 0:
            raise DevToolsError("the page has no height")
    stream = _text(tools.call("Page.printToPDF", layout.paper(height), page).get("stream"))
    # Read back in pieces, so a long PDF is never one message held in memory.
    with pdf.open("wb") as out:
        while True:
            piece = tools.call("IO.read", {"handle": stream, "size": READ_BYTES}, page)
            data = piece.get("data")
            if not isinstance(data, str):
                raise DevToolsError("a piece of the PDF is missing")
            out.write(base64.b64decode(data) if piece.get("base64Encoded") else data.encode())
            if piece.get("eof"):
                return


def find_chromium() -> str | None:
    named = os.environ.get("CHROMIUM_BIN")
    for name in (named,) if named else BINARIES:
        found = shutil.which(name)
        if found:
            return found
    return None


class HtmlToPdf:
    extensions = frozenset({"html", "htm"})
    sample = b"<!doctype html><title>Warm-up</title><p>Warm-up page</p>"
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
        options = options or {}
        body, content_type = prepare(src.read_bytes(), options)
        layout = Layout.of(options)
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
            # Chromium is not asked to leave when the PDF is written: the runner kills its whole process group.
            proc.converse(
                chromium_args(binary, server.server_address[1], profile),
                cwd=workdir,
                # A clean environment: no credentials or proxy settings reach Chromium.
                env={"HOME": str(home), "TMPDIR": str(scratch), "PATH": "/usr/bin:/bin", "LANG": "C.UTF-8"},
                timeout=self.time_limit,
                check=check,
                talk=lambda pipe: print_page(DevTools(pipe, METHODS), server.url, layout, pdf),
                poll=self.poll,
            )
        except (DevToolsError, EOFError):
            # Chromium ended, refused the page or could not print it: as when it used to leave no PDF behind.
            raise ConversionError("unreadable") from None
        finally:
            if thread.is_alive():
                server.shutdown()
                thread.join(2)
            server.server_close()
            if scratch:
                shutil.rmtree(scratch, ignore_errors=True)
        if not pdf.is_file():
            raise ConversionError("unreadable")
        with pdf.open("rb") as handle:
            if handle.read(5) != b"%PDF-":
                raise ConversionError("unreadable")
        return pdf
