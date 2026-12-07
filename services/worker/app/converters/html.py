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
- Print or screen styles, and the width a page is laid out at: DevTools emulation, and the print
  command's scale, which fits that width between the side margins.
- The address and date at the foot of a page from the web: the print command's footer template.
"""

import base64
import math
import os
import re
import secrets
import shutil
import tempfile
import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import MappingProxyType

from .. import proc
from ..devtools import CRASHED, READ_BYTES, DevTools, DevToolsError
from ..errors import ConversionError
from .base import PDF_START, is_pdf

TIME_LIMIT_SECONDS = 60.0  # one Chromium, for a file and for an address (the renderer's limit is this one)
# The renderer gives Chromium a visitor's address no sooner than this long after it took the request, and only
# with its caller still on the line (app/render.py `_hold`). It is what lets the worker read an answer that came
# back sooner than half of it as "no page was begun" and send the call again (app/remote.py).
ADDRESS_HOLD_SECONDS = 0.4
MAX_BYTES = 10 * 1024 * 1024
MAX_PDF_BYTES = 50 * 1024 * 1024  # the PDF of an address job: the renderer stops writing past it, and the worker stops reading
BINARIES = ("chromium-headless-shell", "chromium", "google-chrome")

# Scripts never run (`sandbox` without allow-scripts, and no script source), nothing is fetched
# (not from the internet, not from this machine), forms go nowhere and a refresh cannot leave the page.
POLICY = (
    "sandbox; default-src 'none'; img-src data:; media-src data:; font-src data:; "
    "style-src 'unsafe-inline' data:; form-action 'none'; base-uri 'none'"
)

# Option -> allowed values; the first is the default. Paper sizes are width, height and their CSS unit.
SIZES = {"a4": (210, 297, "mm"), "letter": (8.5, 11, "in"), "a3": (297, 420, "mm"), "a2": (420, 594, "mm"), "legal": (8.5, 14, "in")}
MARGINS = {"small": 10, "none": 0, "large": 25, "custom": None}  # millimetres; custom takes a length in `marginUnit`


def _lengths(most: int, steps: int) -> dict[str, float]:
    """Every length from 0 to `most` in steps of 1/`steps`, by its one spelling: a dot, no leading zero but the one
    before the dot, no closing zeros ("0", "0.1", "2.5", "50"). The text a visitor's length may be, and nothing else."""
    return {f"{n / steps:g}": n / steps for n in range(most * steps + 1)}


MARGIN_UNITS = ("mm", "in")
MARGIN_MM = _lengths(50, 10)  # `marginMm`: 0 to 50, one decimal
MARGIN_IN = _lengths(2, 100)  # `marginIn`: 0 to 2, two decimals
ORIENTATIONS = ("portrait", "landscape", "auto")
STYLES = ("print", "screen")
PAGES = ("paged", "long")
# `width`: the width the page is laid out at, in CSS pixels. None is worked out: for `auto` from the styles and
# the paper, for `custom` from `widthPx`.
WIDTHS = {"auto": None, "390": 390, "768": 768, "1280": 1280, "1920": 1920, "custom": None}
WIDTH_PX = {str(px): px for px in range(320, 3841)}
# For a job made from a web address only (`Layout.of(..., address=True)`): a line at the foot of every page.
STAMPS = ("off", "on")

MM_PER_INCH = 25.4
POINTS_PER_INCH = 72
PX_PER_POINT = 96 / POINTS_PER_INCH  # CSS pixels
SCREEN_WIDTH_PX = 1280  # the window Screen styles are laid out in, for a page 210 mm wide; also `widthPx`'s default
SCREEN_WIDTH_MM = 210
# Chromium prints at 0.1 to 2 times and refuses the command outside that (measured on 158, headless shell and full;
# a test holds it). The widest layout on the narrowest printable width we allow stays above the least; a narrow
# layout on wide paper would need more than the most, and gets wider side margins instead (`Layout._side_points`).
MIN_SCALE, MAX_SCALE = 0.1, 2.0
# Auto orientation: landscape when the layout is wider than this many times the portrait page's printable width
# (the page would otherwise be printed under about 70% of its size).
AUTO_LANDSCAPE_RATIO = 1.4
FOOT_MM = 10  # the least bottom margin while the address and date are printed there
FOOT_SIDE_MM = 5  # the least the line stands in from the paper's edges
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

# A page fetched from its own address runs its scripts, so two more are sent for it and for nothing else
# (docs/specs/f14-html-to-pdf.md §3.2): one switches downloads off, the other dismisses a dialog a script opened.
ADDRESS_METHODS = METHODS | {"Browser.setDownloadBehavior", "Page.handleJavaScriptDialog"}

_BINARY_STARTS = (PDF_START, b"PK\x03\x04", bytes.fromhex("d0cf11e0a1b11ae1"), b"\x89PNG", b"\xff\xd8\xff", b"GIF8", b"{\\rtf")


def pick(options: Mapping[str, object], key: str, allowed) -> str:
    value = options.get(key)
    return value if isinstance(value, str) and value in allowed else next(iter(allowed))


def listed[T](options: Mapping[str, object], key: str, table: Mapping[str, T], default: T) -> T:
    """The value our own table gives for the text under `key`; `default` for anything that is not in it."""
    text = options.get(key)
    return table.get(text, default) if isinstance(text, str) else default


_DAY = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")


def _day(text: object, today: str | None) -> str:
    """The date printed with the address: `text` when it is a calendar day written `2026-12-07`, else our own UTC day.

    Digits and dashes are all that can come out of here, and so all that is ever written into the footer's markup."""
    if isinstance(text, str) and _DAY.fullmatch(text):
        try:
            return date.fromisoformat(text).isoformat()
        except ValueError:
            pass
    return today if today is not None else datetime.now(UTC).date().isoformat()


# The footer of an address job's pages. The markup is ours and fixed; the two things that vary are numbers of our
# own (`side`: inches; `day`: digits and dashes, `_day`). The address is not in it: Chromium writes the page's own
# address, as text, into the element of class `url`, the one the page ended at after its redirects. A template
# sets its own font size (Chromium's default for one is too small to read) and nothing of the page's title.
_FOOTER = (
    "<div style='box-sizing:border-box;width:100%;padding:0 {side:.3f}in;display:flex;font:8pt sans-serif;color:#666'>"
    "<span class='url' style='flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'></span>"
    "<span style='flex:none;padding-left:8pt'>{day}</span></div>"
)
_NO_HEADER = "<span></span>"  # without one Chromium prints its own header: the date and the page's title


@dataclass(frozen=True)
class Layout:
    """The visitor's choices as numbers: the one place the CSS we add and the print command both read."""

    width: float  # the paper, turned for landscape, in `unit`
    height: float
    unit: str
    margin_mm: float
    screen: bool
    long: bool
    # The width the page is laid out at, in CSS pixels. None: print styles at full size, the width between the margins.
    layout_px: int | None = None
    stamp: str | None = None  # the day to print with the address at the foot of every page; None prints neither

    @classmethod
    def of(cls, options: Mapping[str, object], *, address: bool = False, today: str | None = None) -> "Layout":
        """Only values from our own lists get in; anything else is that option's default.

        `address`: the job is made from a web address. Only then are `stamp` and `day` read. `today` stands in
        for a `day` that is missing or is no date (None: our own UTC day)."""
        width, height, unit = SIZES[pick(options, "size", SIZES)]
        orientation = pick(options, "orientation", ORIENTATIONS)
        if orientation == "landscape":
            width, height = height, width
        margin = MARGINS[pick(options, "margin", MARGINS)]
        if margin is None:
            if pick(options, "marginUnit", MARGIN_UNITS) == "in":
                inches = listed(options, "marginIn", MARGIN_IN, None)
                margin = MARGINS["small"] if inches is None else round(inches * MM_PER_INCH, 3)
            else:
                margin = listed(options, "marginMm", MARGIN_MM, MARGINS["small"])
        screen = pick(options, "styles", STYLES) == "screen"
        to_mm = MM_PER_INCH if unit == "in" else 1
        choice = pick(options, "width", WIDTHS)
        layout_px = listed(options, "widthPx", WIDTH_PX, SCREEN_WIDTH_PX) if choice == "custom" else WIDTHS[choice]
        if layout_px is None and screen:
            # Auto, with Screen styles: 1280 px for paper 210 mm wide, and in proportion (for Auto orientation, the portrait paper).
            layout_px = round(SCREEN_WIDTH_PX * width * to_mm / SCREEN_WIDTH_MM)
        if orientation == "auto":
            # Decided from the options alone, so it is the same everywhere and needs no page: would the layout,
            # fitted between the portrait page's margins, be printed under about 70% of its size?
            printable_px = (width * to_mm - 2 * margin) / MM_PER_INCH * POINTS_PER_INCH * PX_PER_POINT
            if layout_px is not None and layout_px > AUTO_LANDSCAPE_RATIO * printable_px:
                width, height = height, width
        stamp = _day(options.get("day"), today) if address and pick(options, "stamp", STAMPS) == "on" else None
        return cls(width, height, unit, margin, screen, pick(options, "pages", PAGES) == "long", layout_px, stamp)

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
    def bottom_mm(self) -> float:
        """The bottom margin: the chosen one, and room for the address and date when they are printed."""
        return max(self.margin_mm, FOOT_MM) if self.stamp else self.margin_mm

    # What Chromium makes of the print command's paper and margins, in whole points. Measured on Chromium 158
    # (headless shell and full Chrome): the paper is rounded up to whole points and each margin down, whatever
    # `@page` says. If a later Chromium rounds another way, the window and the page differ by a point or two and no more.

    @property
    def _paper_points(self) -> int:
        return math.ceil(self.width_in * POINTS_PER_INCH - 1e-6)

    @property
    def _side_points(self) -> int | None:
        """The side margins in whole points when they have to be wider than the chosen margin, else None.

        A layout narrower than half the width between the margins would need a print scale over `MAX_SCALE`. It
        is printed at that scale (or a hair under: the margins are whole points, so that the layout is exactly
        the width asked for) and the two side margins grow equally to take up the rest."""
        chosen = math.floor(self.margin_in * POINTS_PER_INCH + 1e-6)
        if self.layout_px is None or (self._paper_points - 2 * chosen) * PX_PER_POINT <= MAX_SCALE * self.layout_px:
            return None
        return math.ceil((self._paper_points - MAX_SCALE * self.layout_px / PX_PER_POINT) / 2 - 1e-6)

    @property
    def side_in(self) -> float:
        """The left and the right margin."""
        wider = self._side_points
        return self.margin_in if wider is None else wider / POINTS_PER_INCH

    @property
    def _content_px(self) -> float:
        """The width Chromium lays a printed page out at, at full size, in CSS pixels."""
        return (self._paper_points - 2 * math.floor(self.side_in * POINTS_PER_INCH + 1e-6)) * PX_PER_POINT

    def css(self) -> str:
        top, bottom, wider = f"{self.margin_mm:g}mm", f"{self.bottom_mm:g}mm", self._side_points
        side = top if wider is None else f"{wider}pt"
        margin = ("0" if not self.margin_mm else top) if top == side == bottom else f"{top} {side} {bottom}"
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

        The layout width when there is one (a screen width that was chosen, or Screen styles: 1280 px for a page
        210 mm wide, and in proportion). One long page with print styles and no chosen width: the width between
        the margins, so the height measured is the height printed.
        """
        if self.layout_px is not None:
            width = self.layout_px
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

    def paper(self, content_height_px: float | None = None, whole_points: bool = False) -> dict:
        """The print command's settings. `content_height_px` is the measured height, for one long page.

        `whole_points`: for a paged PDF whose size no `@page` of ours sets (a page from the web). Chromium rounds
        the command's paper up to whole points, which makes A4 (595.28 pt wide) 596; asked for the nearest whole
        point, a hair under so the rounding up lands on it, the page is the 595 x 842 an `@page` gives.
        """
        width, height = self.width_in, self.height_in
        bottom_in = self.bottom_mm / MM_PER_INCH
        if self.long:
            # One pixel to spare, so a height that rounds differently in print cannot start a second page.
            content = ((content_height_px or 0) + 1) * self.scale() / PX_PER_POINT / POINTS_PER_INCH
            height = min(MAX_PAGE_MM, max(MIN_LONG_PAGE_MM, (content + self.margin_in + bottom_in) * MM_PER_INCH)) / MM_PER_INCH
        elif whole_points:
            width, height = ((round(side * POINTS_PER_INCH) - 0.01) / POINTS_PER_INCH for side in (width, height))
        settings = {
            "paperWidth": width,
            "paperHeight": height,
            "marginTop": self.margin_in,
            "marginBottom": bottom_in,
            "marginLeft": self.side_in,
            "marginRight": self.side_in,
            "scale": self.scale(),
            "preferCSSPageSize": not self.long,
            "printBackground": True,
            "displayHeaderFooter": False,
            "transferMode": "ReturnAsStream",
        }
        if self.stamp:
            side = max(self.side_in, FOOT_SIDE_MM / MM_PER_INCH)
            settings |= {"displayHeaderFooter": True, "headerTemplate": _NO_HEADER, "footerTemplate": _FOOTER.format(side=side, day=self.stamp)}
        return settings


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


# What a full Chromium fetches for itself, on top of what the switches below stop. The headless shell (what
# both images run) has none of these; a full Chromium or Chrome (a developer's, CI's) asked for each of them
# through the door, counted as the page's own (measured on a full Chrome 158, a developer's and CI's, with
# its own network log; the images' headless shell, whatever its version, was never seen to ask for one):
QUIET_FEATURES = (
    "NetworkTimeServiceQuerying",  # the time, from clients2.google.com, at every start
    "SafeBrowsingHashPrefixRealTimeLookups",  # a key from www.gstatic.com, at every start
    "PreconnectToSearch",  # a connection to the search engine at every start and for every frame a page makes
    "AimEnabled",  # whether the search engine's AI mode is offered, from www.google.com, at every start
    "AimServerRequestOnStartupEnabled",
)


def _common_args(binary: str, profile: Path) -> list[str]:
    """What every Chromium of ours is started with, whatever it is to load."""
    return [
        binary,
        "--headless",
        # The container gives Chromium no user namespaces to build its own sandbox from. A file's page
        # runs no script and loads nothing, and the worker itself runs unprivileged, one job at a time.
        # An address's page does run script: it runs in a service of its own, whose account can do nothing.
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--no-first-run",
        "--disable-extensions",
        "--disable-sync",
        "--disable-background-networking",
        "--disable-component-update",
        "--disable-default-apps",
        f"--disable-features={','.join(QUIET_FEATURES)}",
        "--hide-scrollbars",
        # No crash reporter: a crash report would hold parts of the document. A full Chrome still keeps its
        # handler running, in a session of its own where the kill of our process group does not reach it
        # (158, with both switches): `proc.end_strays` ends it with the job. The headless shell has none.
        "--disable-breakpad",
        "--disable-crash-reporter",
        f"--user-data-dir={profile}",
    ]


FIRST_PAGE = "about:blank"
# No name resolves in Chromium: a file's page may reach nothing, and for an address the door looks each name up, once.
# The one number left alone is loopback's (the file's own port; the door's, which the rule would otherwise hide too).
NO_NAMES = "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"
_LAST_ARGS = [
    # The proxy carries no UDP, so nothing may go around it that way either.
    "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
    "--webrtc-ip-handling-policy=disable_non_proxied_udp",
    # DevTools over the two pipes we hold (descriptors 3 and 4), and never over a port.
    "--remote-debugging-pipe",
    # An empty first page: full Chrome would open its new-tab page otherwise.
    FIRST_PAGE,
]


def chromium_args(binary: str, port: int, profile: Path) -> list[str]:
    """For a file: one loopback port is all Chromium can reach."""
    return [
        *_common_args(binary, profile),
        # Everything but the one loopback port goes to a closed proxy, and no name resolves.
        "--proxy-server=http://127.0.0.1:9",
        f"--proxy-bypass-list=<-loopback>;127.0.0.1:{port}",
        NO_NAMES,
        *_LAST_ARGS,
    ]


V8_HEAP_MB = 512


def address_args(binary: str, door: int, profile: Path, user_agent: str, languages: str) -> list[str]:
    """For a web address: the door (app/door.py) on loopback port `door` is Chromium's only route.

    `languages` is a list from the renderer's own table (app/render.py `LANGUAGES`), never a visitor's text."""
    return [
        *_common_args(binary, profile),
        f"--proxy-server=http://127.0.0.1:{door}",
        # Nothing goes around the proxy: this takes loopback and link-local out of Chromium's own bypass
        # list, so they reach the door like every other address and are refused there.
        "--proxy-bypass-list=<-loopback>",
        # Chromium resolves no name: the door looks each one up, once. A page asking for loopback still goes to the door.
        NO_NAMES,
        "--disable-quic",  # HTTP/3 is UDP, which the door does not carry
        "--block-new-web-contents",  # no pop-up, no new tab
        # Nothing of the page is kept on disk beyond the job's own profile (which is memory in the container).
        "--disk-cache-size=1",
        "--media-cache-size=1",
        f"--js-flags=--max-old-space-size={V8_HEAP_MB}",
        f"--user-agent={user_agent}",
        # The languages the site is told (`Accept-Language`) and a script reads (`navigator.language`, `languages`).
        # This one switch does both, on the headless shell and on a full Chromium (measured on 158); without it the
        # headless shell sends no such header at all. `--lang` was measured beside it and changes neither, nor what
        # `Intl` or the browser's own words on a form follow, so it is not sent.
        f"--accept-lang={languages}",
        *_LAST_ARGS,
    ]


def _text(value: object) -> str:
    if not isinstance(value, str) or not value:
        raise DevToolsError("an answer is missing a name")
    return value


@dataclass(frozen=True)
class Visit:
    """What differs when the page is fetched from its own address and runs its scripts (the renderer, app/render.py).

    `quiet_for()` is how long the door has carried nothing; `shut()` closes it. The page is printed once it has
    loaded and gone quiet: Chromium says its network is idle and the door has been quiet for `quiet_seconds`. Past a limit the visit ends
    with a ConversionError whose code the renderer answers with: `unreachable`, `timeout` or `too-large`.
    """

    quiet_for: Callable[[], float]
    shut: Callable[[], None]
    load_seconds: float = 30.0  # until the page's `load`
    quiet_seconds: float = 0.5  # printed once nothing has moved for this long after `load`...
    settle_seconds: float = 5.0  # ...and at the latest this long after it
    redirects: int = 5  # navigations a script may start after the first
    pdf_bytes: int = MAX_PDF_BYTES
    look_seconds: float = 0.05  # how often the settling wait looks at the door
    # The door stays open while the PDF is written, and is shut the moment it is. Chromium fetches the
    # pictures a page marked `loading="lazy"` only when it prints (measured on Chromium 158: with the door
    # shut first, every lazy picture further than a few screens down is missing from the PDF). Every limit
    # of the door and the job's time limit hold through the printing as before it. False shuts it first.
    fetch_while_printing: bool = True
    # Sent before the page loads: nothing a page starts as a download is written. None sends nothing (a test's control).
    downloads: Mapping[str, object] | None = MappingProxyType({"behavior": "deny"})


class NotLoaded(ConversionError):
    """The first load of an address never became a page: no such host, a refusal at the door, a bad
    certificate, a download. The renderer answers `unreachable`, or `blocked` when the door refused it."""

    def __init__(self) -> None:
        super().__init__("unreachable")


def dismiss_dialogs(method: str, _params: dict) -> tuple[str, dict] | None:
    """The pipe client's reflex for an address job: a dialog is dismissed as it opens, its text unread."""
    return ("Page.handleJavaScriptDialog", {"accept": False}) if method == "Page.javascriptDialogOpening" else None


def _arrive(tools: DevTools, page: str, frame: str, loader: str, visit: Visit) -> None:
    """Wait until the page from the web has loaded and then gone quiet, following where its scripts take it."""
    current, committed, loaded_at, idle, hops = loader, False, None, False, 0
    load_by = time.monotonic() + visit.load_seconds

    def seen(method: str, params: dict) -> bool:
        nonlocal current, committed, loaded_at, idle, hops, load_by
        if method == CRASHED:
            raise ConversionError("too-large")  # a page that ran out of memory took its renderer down
        if method == "Page.frameNavigated":
            went = params.get("frame")
            if isinstance(went, dict) and went.get("id") == frame and not went.get("parentId"):
                if went.get("unreachableUrl"):
                    raise NotLoaded  # the page sent itself somewhere that did not load: Chromium's error page is not printed
                if went.get("mimeType") == "application/pdf":
                    raise ConversionError("unreachable")  # a PDF is not a page (full Chrome would show it in its viewer)
                if went.get("loaderId") != current:
                    # A refresh or a script sent the page on: the newest load is the one to wait for.
                    hops += 1
                    if hops > visit.redirects:
                        raise ConversionError("unreachable")
                    current, loaded_at, idle, load_by = went.get("loaderId"), None, False, time.monotonic() + visit.load_seconds
                committed = True
        elif method == "Page.lifecycleEvent" and params.get("frameId") == frame and params.get("loaderId") == current:
            if params.get("name") == "load":
                loaded_at = time.monotonic()
            elif params.get("name") == "networkIdle":
                idle = True  # Chromium's own word that no request has been in flight for half a second
        elif method == "Page.frameStoppedLoading" and params.get("frameId") == frame and committed and loaded_at is None:
            # A page that starts a navigation Chromium then cancels (`location = "mailto:..."`, a link into an
            # app) never gets its `load`: its loading is stopped instead. What it has shown is the page.
            loaded_at = time.monotonic()
        return True

    while True:
        now = time.monotonic()
        if loaded_at is None:
            if now >= load_by:
                # Said here too: a page that keeps the pipe busy (a flood of dialogs) never lets a read run late.
                raise ConversionError("timeout")
            until = load_by
        elif (idle and min(now - loaded_at, visit.quiet_for()) >= visit.quiet_seconds) or now - loaded_at >= visit.settle_seconds:
            # Quiet on both counts: Chromium has nothing in flight (it knows of a request still waiting for its
            # answer, which the door cannot tell from an idle tunnel), and the door has carried nothing either
            # (it sees what Chromium's count leaves out: a WebSocket, a request made after the page first went idle).
            return
        else:
            until = now + visit.look_seconds
        try:
            tools.wait_for(seen, page, until=until)
        except proc.Late:
            if loaded_at is None:
                raise ConversionError("timeout") from None


def print_page(tools: DevTools, url: str, layout: Layout, pdf: Path, visit: Visit | None = None) -> None:
    """Load `url` in the browser behind `tools` and write its PDF to `pdf`. No step runs script in the page.

    With `visit` the page comes from the web through the door: downloads are switched off first, the wait
    is for the page to load and go quiet, the door is shut when the PDF is written (or before, see `Visit`),
    and the PDF has a size limit.
    """
    if visit and visit.downloads is not None:
        tools.call("Browser.setDownloadBehavior", dict(visit.downloads))
    # The headless shell and full Chrome both open the empty page named on the command line, and that is the
    # page used. Without it one is made. A page the browser opened on its own account is never used: a full
    # Chrome started with no address opens its new-tab page, which is still loading when we get here, and
    # whose own arrival would then be mistaken for the document leaving.
    targets = tools.call("Target.getTargets").get("targetInfos")
    ours = [t for t in targets if isinstance(t, dict) and t.get("type") == "page" and t.get("url") == FIRST_PAGE] if isinstance(targets, list) else []
    target = ours[0].get("targetId") if ours else tools.call("Target.createTarget", {"url": FIRST_PAGE}).get("targetId")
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
        # From the web: no such host, a refusal at the door, a bad certificate, or a download (which is not a page).
        raise NotLoaded if visit else DevToolsError("the page did not load")
    frame, loader = _text(started.get("frameId")), _text(started.get("loaderId"))

    arrived = False

    def loaded(method: str, params: dict) -> bool:
        nonlocal arrived
        if method == CRASHED:
            raise DevToolsError("the page crashed")
        if method == "Page.frameNavigated":
            went = params.get("frame")
            if isinstance(went, dict) and went.get("id") == frame:
                if went.get("loaderId") == loader:
                    arrived = True
                elif arrived:
                    # Only without our policy: a refresh or a form took the page somewhere else.
                    raise DevToolsError("the page left")
                # Before ours has arrived, another arrival is the page that was there first, finishing late
                # (Chromium reports it after our navigation has begun). Nothing of ours has left.
        # This load, not an earlier one of the empty first page.
        return method == "Page.lifecycleEvent" and params.get("name") == "load" and params.get("frameId") == frame and params.get("loaderId") == loader

    if visit:
        _arrive(tools, page, frame, loader, visit)
        if not visit.fetch_while_printing:
            visit.shut()  # nothing more is fetched from here on: what is printed is what had arrived
    else:
        tools.wait_for(loaded, page)

    height = None
    if layout.long:
        size = tools.call("Page.getLayoutMetrics", session=page).get("cssContentSize")
        height = size.get("height") if isinstance(size, dict) else None
        if not isinstance(height, (int, float)) or isinstance(height, bool) or height < 0:
            raise DevToolsError("the page has no height")
    stream = _text(tools.call("Page.printToPDF", layout.paper(height, whole_points=visit is not None), page).get("stream"))
    # Read back in pieces, so a long PDF is never one message held in memory.
    written = 0
    with pdf.open("wb") as out:
        while True:
            piece = tools.call("IO.read", {"handle": stream, "size": READ_BYTES}, page)
            data = piece.get("data")
            if not isinstance(data, str):
                raise DevToolsError("a piece of the PDF is missing")
            written += out.write(base64.b64decode(data) if piece.get("base64Encoded") else data.encode())
            if visit and written > visit.pdf_bytes:
                raise ConversionError("too-large")
            if piece.get("eof"):
                break
    if visit:
        visit.shut()


def find_chromium() -> str | None:
    named = os.environ.get("CHROMIUM_BIN")
    for name in (named,) if named else BINARIES:
        found = shutil.which(name)
        if found:
            return found
    return None


def run_chromium[T](
    args: Callable[[Path], list[str]],
    workdir: Path,
    *,
    timeout: float,
    check: Callable[[], None],
    talk: Callable[[proc.Pipe], T],
    poll: float = proc.POLL_SECONDS,
) -> T:
    """Start Chromium for one job and talk to it; `args(profile)` gives its command line.

    A fresh profile and home under `workdir`, a clean environment, its own process group, killed however
    this ends (`proc.converse`). The same for a file and for an address. Where we are root (the renderer's
    container) it runs as the unprivileged user and we stay who we are.
    """
    profile, home = workdir / "profile", workdir / "home"
    for directory in (profile, home):
        directory.mkdir()
    user = proc.job_user()
    scratch = None
    try:
        # Chromium keeps a socket under TMPDIR, and a socket's path may be 107 bytes at most: a short one of its own.
        scratch = Path(tempfile.mkdtemp(prefix="cr-", dir="/tmp"))  # noqa: S108 - the worker's only writable place
        if user:
            # Chromium is another user than we are (the renderer, see `proc.job_user`): its three directories
            # are made its own, and it may pass through the job's directory but not list it or write to it
            # (the PDF is ours: it comes back over the pipe and Chromium never touches the file).
            for directory in (profile, home, scratch):
                os.chown(directory, *user)
            workdir.chmod(workdir.stat().st_mode | 0o011)
        # Chromium is not asked to leave when the PDF is written: the runner kills its whole process group.
        return proc.converse(
            args(profile),
            cwd=workdir,
            # A clean environment: no credentials or proxy settings reach Chromium.
            env={"HOME": str(home), "TMPDIR": str(scratch), "PATH": "/usr/bin:/bin", "LANG": "C.UTF-8"},
            timeout=timeout,
            check=check,
            talk=talk,
            poll=poll,
            user=user,
        )
    finally:
        # The group is gone (`proc.converse`). What a full browser started outside it goes here; see `end_strays`.
        proc.end_strays([profile, home])
        if scratch:
            shutil.rmtree(scratch, ignore_errors=True)


class HtmlToPdf:
    extensions = frozenset({"html", "htm"})
    sample = b"<!doctype html><title>Warm-up</title><p>Warm-up page</p>"
    output_extension = "pdf"
    content_type = "application/pdf"
    messages = {
        "unreadable": "This file couldn't be read as a web page. Check that it opens in your browser, then try again.",
        "timeout": "This page took too long to convert. Try a smaller file.",
    }

    # The words for a job made from a web address (docs/specs/f14-html-to-pdf.md §3.5): the renderer's codes.
    address_messages = {
        "blocked": "Only public web pages can be converted, not private networks or this site.",
        "unreachable": "We couldn't load a web page from that address. Check that it opens in your browser without signing in, or change the address.",
        "timeout": "This page took too long to load and convert. Try again in a moment.",
        "too-large": "This page is too large to convert: it loads more than 60 MB or makes a PDF over 50 MB.",
        # A fault of ours on an address job: there is no file to speak of (errors.py has the words for a file).
        "internal": "The conversion failed on our side and the address was deleted. Try again.",
    }

    def __init__(self, time_limit: float = TIME_LIMIT_SECONDS, poll: float = proc.POLL_SECONDS) -> None:
        self.time_limit = time_limit
        self.poll = poll

    def convert_address(
        self, address: str, workdir: Path, check: Callable[[], None], options: Mapping[str, object], begun: Callable[[], None]
    ) -> Path:
        """A web address is not loaded here: the renderer, a service with nothing to lose, loads and prints it (app/render.py).

        `begun()` is called just before the one call to it is sent. From then on every failure is the job's
        (a ConversionError), never a fault of ours to try again.
        """
        from .. import remote  # lazy: only an address job needs it

        url = remote.render_url()
        if url is None:
            raise RuntimeError("this worker has no renderer")
        pdf = workdir / "out.pdf"
        remote.fetch_pdf(url, address, options, pdf, check, begun, poll=self.poll)
        return pdf

    def convert(self, src: Path, workdir: Path, check: Callable[[], None], options: Mapping[str, object] | None = None) -> Path:
        if src.stat().st_size > MAX_BYTES:  # the web app refuses these: a page this long would not print in time
            raise ConversionError("timeout")
        options = options or {}
        body, content_type = prepare(src.read_bytes(), options)
        layout = Layout.of(options)
        binary = find_chromium()
        if binary is None:
            raise RuntimeError("chromium is not installed")

        pdf = workdir / "out.pdf"
        server = _OneFile(body, content_type)
        thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        try:
            thread.start()
            run_chromium(
                lambda profile: chromium_args(binary, server.server_address[1], profile),
                workdir,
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
        if not is_pdf(pdf):
            raise ConversionError("unreadable")
        return pdf


# Every code an address job can fail with, in one place: the renderer answers with these and no other, the
# worker reads these (and `internal`, a fault of ours, which the renderer never says of a page), and each
# has its words above.
ADDRESS_CODES = frozenset(HtmlToPdf.address_messages) - {"internal"}
