"""The HTML converter: real Chromium runs, what a page may load (nothing) and the page options."""

import base64
import io
import json
import os
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

import pikepdf
import pypdfium2
import pytest

from app import proc
from app.converters import CONVERTERS, html
from app.converters.html import HtmlToPdf, page_css, prepare
from app.errors import ConversionError
from app.jobs import run_job

from .conftest import ENV, JOB_ID, needs_chromium
from .test_devtools import FakePipe, message
from .test_word import pdf_pages, png

A4, LETTER = (595, 842), (612, 792)
PAGE = "<!doctype html><html><head><meta charset='utf-8'><title>t</title></head><body>{}</body></html>"


def convert(tmp_path: Path, content: bytes | str, converter=None, check=lambda: None, **options) -> bytes:
    src = tmp_path / "input"
    src.write_bytes(content.encode() if isinstance(content, str) else content)
    return (converter or HtmlToPdf()).convert(src, tmp_path, check, options).read_bytes()


def page_sizes(data: bytes) -> list[tuple[int, int]]:
    pdf = pypdfium2.PdfDocument(data)
    try:
        return [tuple(round(side) for side in pdf[i].get_size()) for i in range(len(pdf))]
    finally:
        pdf.close()


def images(data: bytes) -> int:
    with pikepdf.open(io.BytesIO(data)) as pdf:
        return sum(len(page.get_images()) for page in pdf.pages)


def chromium_processes(workdir: Path) -> list[str]:
    found = []
    for entry in Path("/proc").iterdir():
        try:
            command = (entry / "cmdline").read_bytes()
        except OSError:
            continue
        if entry.name.isdigit() and str(workdir).encode() in command:
            found.append(entry.name)
    return found


# --- AC-1840: a page becomes a PDF with its text, on the page the visitor chose ---


def test_is_the_converter_for_html_files():
    assert CONVERTERS["html-to-pdf"].extensions == {"html", "htm"}
    assert CONVERTERS["html-to-pdf"].output_extension == "pdf"


@needs_chromium
def test_converts_with_the_text_and_the_page_breaks(tmp_path):
    out = convert(tmp_path, PAGE.format("<p>First page alpha</p><p style='break-before:page'>Second page omega</p>"))
    pages = pdf_pages(out)
    assert len(pages) == 2
    assert "First page alpha" in pages[0] and "Second page omega" in pages[1]
    assert page_sizes(out) == [A4, A4]


@needs_chromium
@pytest.mark.parametrize(
    ("options", "size"),
    [
        ({"size": "letter"}, LETTER),
        ({"size": "letter", "orientation": "landscape"}, LETTER[::-1]),
        ({"size": "a3", "margin": "none"}, (842, 1191)),
        # Anything the converter does not know is its default, never an error and never passed on.
        ({"size": "}body{display:none", "orientation": 7, "margin": None}, A4),
    ],
)
def test_page_options(tmp_path, options, size):
    out = convert(tmp_path, PAGE.format("<p>Sized</p>"), **options)
    assert page_sizes(out) == [size]
    assert "Sized" in pdf_pages(out)[0]


def test_only_known_option_values_reach_the_css():
    assert page_css({}) == page_css({"size": "a4", "orientation": "portrait", "margin": "small"})
    assert "size:210mm 297mm;margin:10mm" in page_css({"size": "</style><script>", "margin": "1px}x{"})
    assert "size:11in 8.5in;margin:0" in page_css({"size": "letter", "orientation": "landscape", "margin": "none"})


A3_LANDSCAPE = (1191, 842)


@needs_chromium
@pytest.mark.parametrize(
    ("body", "size"),
    [
        ("<style>@page { size: A5 }</style><p>x</p>", (420, 595)),  # the file's own size wins
        ("<style>@PAGE{size:A5}</style><p>x</p>", (420, 595)),
        ("<style>@page { margin: 2in }</style><p>x</p>", A3_LANDSCAPE),  # only a margin: the chosen size stays
        ("<p>mail bob@pageone.com</p>", A3_LANDSCAPE),  # the word in the text changes nothing
        ("<style>@media screen { @page { size: A5 } }</style><p>x</p>", A3_LANDSCAPE),
    ],
)
def test_the_files_own_page_rule_wins_for_what_it_sets(tmp_path, body, size):
    assert page_sizes(convert(tmp_path, PAGE.format(body), size="a3", orientation="landscape", margin="none")) == [size]


@needs_chromium
@pytest.mark.parametrize("ending", ["<textarea>", "<xmp>", "<plaintext>", "<!--", "<script>", "<style>", "<title>", "<iframe>", "<p title='"])
def test_a_file_that_ends_inside_an_element_still_gets_the_chosen_page(tmp_path, ending):
    out = convert(tmp_path, f"<!doctype html><p>Kept</p>{ending}", size="letter")
    assert page_sizes(out) == [LETTER]
    assert "print-color-adjust" not in pdf_pages(out)[0]


@needs_chromium
def test_backgrounds_are_printed(tmp_path):
    out = convert(tmp_path, PAGE.format("<div style='background:#c00;height:200px'></div>"), margin="none")
    pdf = pypdfium2.PdfDocument(out)
    try:
        assert pdf[0].render(scale=0.5).to_pil().convert("RGB").getpixel((100, 40)) == (204, 0, 0)
    finally:
        pdf.close()


@needs_chromium
@pytest.mark.parametrize(
    "content",
    [
        "<p>café naïve €</p>".encode(),  # UTF-8 that does not say so
        b"<meta charset='iso-8859-1'><p>caf\xe9 na\xefve \xa4</p>".replace(b"\xa4", b"&euro;"),
        "﻿<p>café naïve €</p>".encode("utf-16"),
    ],
    ids=["utf-8", "latin-1", "utf-16"],
)
def test_reads_the_usual_encodings(tmp_path, content):
    assert "café naïve €" in pdf_pages(convert(tmp_path, content))[0]


# --- AC-1841: not a page ---


@pytest.mark.parametrize("content", [b"", b"  \n", b"%PDF-1.7 not a page", b"PK\x03\x04zip", b"<p>\x00\x00binary", b"\xff\xfe\x00\xd8"])
def test_not_a_page_is_refused_before_chromium(tmp_path, monkeypatch, content):
    monkeypatch.setattr(html, "find_chromium", lambda: pytest.fail("Chromium was asked for"))
    with pytest.raises(ConversionError) as caught:
        convert(tmp_path, content)
    assert caught.value.code == "unreadable"


# --- AC-1842: the page loads nothing and runs nothing ---

SCRIPT = PAGE.format("<p id='p'>script did not run</p><script>document.getElementById('p').textContent = 'SCRIPT RAN'</script>")


def without_proxy(monkeypatch):
    real = html.chromium_args

    def args(*a):
        return [x for x in real(*a) if not x.startswith(("--proxy", "--host-resolver"))]

    monkeypatch.setattr(html, "chromium_args", args)


@needs_chromium
@pytest.mark.parametrize("policy", [True, False])
def test_scripts_do_not_run(tmp_path, monkeypatch, policy):
    """policy=False is the control: without our policy the script does run, so it is the policy that stops it."""
    if not policy:
        monkeypatch.setattr(html, "POLICY", "default-src 'unsafe-inline'")
    text = pdf_pages(convert(tmp_path, SCRIPT))[0]
    assert ("script did not run" in text) is policy
    assert ("SCRIPT RAN" in text) is not policy


class Listener:
    """Counts every TCP connection made to a loopback port, and those that went on to send anything."""

    def __init__(self) -> None:
        self.socket = socket.create_server(("127.0.0.1", 0))
        self.port = self.socket.getsockname()[1]
        self.connections = 0
        self.requests = 0
        self.readers: list[threading.Thread] = []
        threading.Thread(target=self._accept, daemon=True).start()

    def _accept(self) -> None:
        while True:
            try:
                connection, _ = self.socket.accept()
            except OSError:
                return
            self.connections += 1
            # Each on its own, so a bare connection never hides a request behind it.
            reader = threading.Thread(target=self._read, args=(connection,), daemon=True)
            self.readers.append(reader)
            reader.start()

    def _read(self, connection: socket.socket) -> None:
        connection.settimeout(0.5)
        try:
            self.requests += bool(connection.recv(1))
        except OSError:
            pass
        connection.close()

    def close(self) -> None:
        time.sleep(0.3)  # what was on its way arrives
        self.socket.close()
        for reader in list(self.readers):
            reader.join(1)


def reaching(port: int) -> str:
    """A page that tries every way we know to reach a port on this machine."""
    parts = []
    for host in ("127.0.0.1", "localhost", "127.1", "0.0.0.0"):  # noqa: S104 - an address to try, not to bind
        there = f"http://{host}:{port}"
        parts.append(
            f"<link rel='preconnect' href='{there}'><link rel='prefetch' href='{there}/prefetch'>"
            f"<link rel='dns-prefetch' href='{there}'><link rel='preload' as='image' href='{there}/preload'>"
            f"<link rel='stylesheet' href='{there}/style.css'><style>@import url('{there}/import.css');"
            f"@font-face{{font-family:f;src:url('{there}/font')}}p{{font-family:f}}</style>"
            f"<img src='{there}/img.png'><img srcset='{there}/set.png 2x'><picture><source srcset='{there}/source'><img></picture>"
            f"<iframe src='{there}/frame'></iframe><object data='{there}/object'></object><embed src='{there}/embed'>"
            f"<video src='{there}/video' autoplay poster='{there}/poster'></video><audio src='{there}/audio' autoplay></audio>"
            f"<svg><image href='{there}/svg-image'/><use href='{there}/use#a'/></svg>"
            f"<div style=\"background:url('{there}/background.png')\">x</div>"
            f"<form id='f' action='{there}/form' method='post'></form><a href='{there}/ping' ping='{there}/ping'>a</a>"
            f"<script src='{there}/script.js'></script>"
            f"<script>fetch('{there}/fetch'); new Image().src='{there}/pixel'; new WebSocket('ws://{host}:{port}/ws');"
            f"navigator.sendBeacon('{there}/beacon'); document.getElementById('f').submit()</script>"
        )
    parts.append(f"<meta http-equiv='refresh' content='0;url=http://127.0.0.1:{port}/refresh'>")
    return PAGE.format("<p>x</p>" + "".join(parts))


@needs_chromium
@pytest.mark.parametrize("layers", ["both", "policy", "proxy", "none"])
def test_nothing_is_fetched(tmp_path, monkeypatch, layers):
    """Together, and with the proxy alone, no connection is made. The policy alone stops every request;
    a browser may still open a bare connection for `rel=preconnect`, which no policy governs and which
    carries nothing. "none" is the control that shows the page does try."""
    listener = Listener()
    if layers in ("proxy", "none"):
        monkeypatch.setattr(html, "POLICY", "")
    if layers in ("policy", "none"):
        without_proxy(monkeypatch)
    try:
        convert(tmp_path, reaching(listener.port))
    except ConversionError:
        # Without the policy the refresh or the form leaves the page, and Chromium then prints nothing.
        assert layers in ("proxy", "none")
    finally:
        listener.close()
    if layers == "none":
        # How many get out before the refresh or the form takes the page away varies; that some do is the point.
        assert listener.requests > 2
    elif layers == "policy":
        assert listener.requests == 0
    else:
        assert listener.connections == 0


@needs_chromium
def test_no_udp_goes_around_the_proxy(tmp_path, monkeypatch):
    """With the policy lost and scripts running, a WebRTC lookup still sends nothing."""
    monkeypatch.setattr(html, "POLICY", "")
    udp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    udp.bind(("127.0.0.1", 0))
    udp.settimeout(1.5)
    script = (
        "<script>const c = new RTCPeerConnection({iceServers: [{urls: 'stun:127.0.0.1:%d'}]});"
        "c.createDataChannel('x'); c.createOffer().then((o) => c.setLocalDescription(o))</script>" % udp.getsockname()[1]
    )
    try:
        convert(tmp_path, PAGE.format("<p>x</p>" + script))
        with pytest.raises(TimeoutError):
            udp.recvfrom(100)
    finally:
        udp.close()


def red_pixels(data: bytes) -> int:
    pdf = pypdfium2.PdfDocument(data)
    try:
        picture = pdf[0].render(scale=0.25).to_pil().convert("RGB")
    finally:
        pdf.close()
    data = picture.tobytes()
    return sum(1 for i in range(0, len(data), 3) if data[i : i + 3] == b"\xff\x00\x00")


@needs_chromium
def test_files_on_the_worker_are_not_loaded_and_embedded_pictures_are(tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "private.png").write_bytes(png())  # one red pixel
    (outside / "private.txt").write_text("PRIVATE WORDS")
    picture = "<img src='{}' width='200' height='200'>"
    shown = {}
    for name, source in (("local", (outside / "private.png").as_uri()), ("embedded", "data:image/png;base64," + base64.b64encode(png()).decode())):
        work = tmp_path / name
        work.mkdir()
        out = convert(work, PAGE.format(picture.format(source) + f"<iframe src='{(outside / 'private.txt').as_uri()}'></iframe><p>Shown</p>"))
        assert "PRIVATE WORDS" not in pdf_pages(out)[0] and "Shown" in pdf_pages(out)[0]
        shown[name] = red_pixels(out)
    assert shown["local"] == 0
    assert shown["embedded"] > 1000


def test_the_server_gives_out_one_address_only():
    import urllib.error
    import urllib.request

    server = html._OneFile(b"<p>x", "text/html")
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with urllib.request.urlopen(server.url) as response:  # noqa: S310 - loopback
            assert response.headers["Content-Security-Policy"] == html.POLICY
            assert response.read() == b"<p>x"
        for path in ("/", "/other", server.path + "more"):
            with pytest.raises(urllib.error.HTTPError) as caught:
                urllib.request.urlopen(f"http://127.0.0.1:{server.server_address[1]}{path}")  # noqa: S310
            assert caught.value.code == 404
    finally:
        server.shutdown()
        server.server_close()


@pytest.mark.parametrize(
    ("start", "rest"),
    [
        (b"<!doctype html>", b"<p>x"),
        (b"\xef\xbb\xbf \n<!-- saved --><!DOCTYPE HTML PUBLIC '-//W3C//DTD HTML 4.01//EN'>", b"<html>"),
        (b"", b"<p>no doctype"),
        (b"<?xml version='1.0' encoding='UTF-8'?>\n<!DOCTYPE html PUBLIC '-//W3C//DTD XHTML 1.0 Strict//EN' 'x'>", b"<html>"),
        (b"<!-- a comment -->", b"<html><!doctype html>"),
    ],
)
def test_the_added_css_goes_first_and_a_doctype_stays_ahead_of_it(start, rest):
    body, content_type = prepare(start + rest, {})
    assert body == start + f"<style>{page_css({})}</style>".encode() + rest
    assert content_type == "text/html; charset=utf-8"


@needs_chromium
@pytest.mark.parametrize(
    ("start", "mode"),
    [
        ("<!doctype html>", "CSS1Compat"),
        ("<?xml version='1.0' encoding='UTF-8'?>\n<!DOCTYPE html PUBLIC '-//W3C//DTD XHTML 1.0 Strict//EN' 'http://www.w3.org/TR/xhtml1/DTD/xhtml1-strict.dtd'>", "CSS1Compat"),
        ("<!-- saved from a browser -->\n<!DOCTYPE html>", "CSS1Compat"),
        ("", "BackCompat"),  # no doctype: quirks, as in any browser
    ],
)
def test_the_page_keeps_its_layout_mode(tmp_path, monkeypatch, start, mode):
    monkeypatch.setattr(html, "POLICY", "")  # scripts on, only to read the mode back
    out = convert(tmp_path, start + "<html><body><p id='m'></p><script>document.getElementById('m').textContent = 'mode:' + document.compatMode</script></body></html>")
    assert f"mode:{mode}" in pdf_pages(out)[0]


def test_an_older_encoding_is_left_for_chromium_to_read():
    assert prepare(b"<p>caf\xe9", {})[1] == "text/html"


def test_a_file_over_the_size_limit_is_not_read(tmp_path, monkeypatch):
    monkeypatch.setattr(html, "MAX_BYTES", 5)
    monkeypatch.setattr(html, "prepare", lambda *a: pytest.fail("the file was read"))
    with pytest.raises(ConversionError) as caught:
        convert(tmp_path, "<p>too long</p>")
    assert caught.value.code == "timeout"


# --- AC-1843: the time limit and a stop request kill Chromium ---


@needs_chromium
def test_over_the_time_limit_fails_and_kills_chromium(tmp_path):
    started = time.monotonic()
    with pytest.raises(ConversionError) as caught:
        convert(tmp_path, PAGE.format("<p>x</p>"), HtmlToPdf(time_limit=0.01, poll=0.005))
    assert caught.value.code == "timeout"
    assert time.monotonic() - started < 5
    assert chromium_processes(tmp_path) == []


@needs_chromium
def test_stop_request_kills_chromium(tmp_path):
    class Stop(Exception):
        pass

    def check():
        raise Stop

    with pytest.raises(Stop):
        convert(tmp_path, PAGE.format("<p>x</p>" * 200_000), HtmlToPdf(poll=0.01), check)
    assert chromium_processes(tmp_path) == []


# --- AC-1844: through the whole job ---


@needs_chromium
def test_job_converts_with_its_options(store, blobs, queue_job):
    queue_job(PAGE.format("<p>Through the job</p>").encode(), "Saved page.HTML", tool="html-to-pdf", options={"size": "letter"})
    assert run_job(store, blobs, ENV, JOB_ID) == "done"
    job = store.data()
    out = blobs.objects[f"jobs/{JOB_ID}/out"]
    assert job["output"] == {"object": f"jobs/{JOB_ID}/out", "name": "Saved page.pdf", "size": len(out)}
    assert page_sizes(out) == [LETTER] and "Through the job" in pdf_pages(out)[0]
    assert f"jobs/{JOB_ID}/in" not in blobs.objects


@pytest.mark.parametrize(("content", "name"), [(b"%PDF-1.7", "a.html"), (b"<p>fine</p>", "a.docx")])
def test_job_fails_in_this_tools_words(store, blobs, queue_job, content, name):
    queue_job(content, name, tool="html-to-pdf")
    assert run_job(store, blobs, ENV, JOB_ID) == "failed"
    assert store.data()["error"] == {
        "code": "unreadable",
        "message": "This file couldn't be read as a web page. Check that it opens in your browser, then try again.",
    }
    assert blobs.objects == {}


# --- AC-1847: screen or print styles, one long page, a custom margin ---

MM = 72 / 25.4  # points
MAX_PAGE = 14400  # 5080 mm in points
MODES = [{"styles": "screen"}, {"pages": "long"}, {"styles": "screen", "pages": "long"}]
mode_ids = ["screen", "long", "screen-long"]
MEDIA = (
    "<style>.s, .p { display: none } @media screen { .s { display: block } } @media print { .p { display: block } }</style>"
    "<p class='s'>SCREEN ONLY</p><p class='p'>PRINT ONLY</p><p>Both</p>"
)
THREE_PAGES = "".join(f"<p style='height:250mm;margin:0'>Part {n}</p>" for n in (1, 2, 3))


def first_letter(data: bytes, page: int = 0) -> tuple[float, float]:
    """Where the first letter of a page starts: its left edge, and its top measured down from the page's top, in points."""
    pdf = pypdfium2.PdfDocument(data)
    try:
        left, _bottom, _right, top = pdf[page].get_textpage().get_charbox(0)
        return left, pdf[page].get_size()[1] - top
    finally:
        pdf.close()


def starts_at(points: float, margin_mm: float, room: float) -> bool:
    """True when a letter starts at the margin: within `room` points after it (Chromium places things to 1/300 in)."""
    return margin_mm * MM - 0.5 <= points < margin_mm * MM + room


def pixel(data: bytes, x_mm: float, y_mm: float) -> tuple[int, int, int]:
    pdf = pypdfium2.PdfDocument(data)
    try:
        return pdf[0].render(scale=1).to_pil().convert("RGB").getpixel((round(x_mm * MM), round(y_mm * MM)))
    finally:
        pdf.close()


@needs_chromium
@pytest.mark.parametrize(
    ("options", "shown", "hidden"),
    [
        ({}, "PRINT ONLY", "SCREEN ONLY"),
        ({"styles": "print"}, "PRINT ONLY", "SCREEN ONLY"),
        ({"styles": "screen"}, "SCREEN ONLY", "PRINT ONLY"),
        ({"styles": "screen", "pages": "long"}, "SCREEN ONLY", "PRINT ONLY"),
        ({"pages": "long"}, "PRINT ONLY", "SCREEN ONLY"),
        ({"styles": "SCREEN"}, "PRINT ONLY", "SCREEN ONLY"),  # not a listed value: the default
    ],
)
def test_screen_styles_draw_what_a_window_shows_and_print_styles_what_a_printer_does(tmp_path, options, shown, hidden):
    text = pdf_pages(convert(tmp_path, PAGE.format(MEDIA), **options))[0]
    assert shown in text and "Both" in text
    assert hidden not in text


@needs_chromium
@pytest.mark.parametrize(
    ("options", "width"),
    [
        ({}, 1280),  # A4 portrait
        ({"orientation": "landscape"}, 1810),  # 1280 x 297 / 210
        ({"size": "letter"}, 1316),
        ({"size": "a3", "margin": "none"}, 1810),
        ({"pages": "long", "margin": "large"}, 1280),
    ],
)
def test_screen_styles_are_laid_out_in_a_window_in_proportion_to_the_paper(tmp_path, options, width):
    """The window is 1280 px wide for A4 portrait: a rule for exactly that width applies, and one for a pixel either side does not."""
    rules = "".join(
        f"@media (min-width: {w}px) and (max-width: {w}px) {{ .w{w} {{ display: block }} }}" for w in (width - 1, width, width + 1)
    )
    words = "".join(f"<p class='w{w}'>WIDTH{w}</p>" for w in (width - 1, width, width + 1))
    text = pdf_pages(convert(tmp_path, PAGE.format(f"<style>p {{ display: none }} {rules}</style>{words}"), styles="screen", **options))[0]
    assert text.split() == [f"WIDTH{width}"]


@needs_chromium
@pytest.mark.parametrize(("options", "left", "right"), [({}, 10, 200), ({"margin": "none"}, 0, 210), ({"pages": "long", "margin": "large"}, 25, 185)])
def test_the_screen_window_fits_the_page_between_its_margins(tmp_path, options, left, right):
    """A bar as wide as the window ends where the right margin starts: scaled to fit, not cut off and not short."""
    bar = "<body style='margin:0'><div style='width:100vw;height:400px;background:#c00'></div>"
    out = convert(tmp_path, "<!doctype html>" + bar, styles="screen", **options)
    y = 10 + (25 if options.get("margin") == "large" else 10 if "margin" not in options else 0)
    red, white = (204, 0, 0), (255, 255, 255)
    assert pixel(out, left + 2, y) == red and pixel(out, right - 2, y) == red
    if left:
        assert pixel(out, left - 2, y) == white and pixel(out, right + 2, y) == white


@needs_chromium
@pytest.mark.parametrize("styles", ["print", "screen"])
def test_one_long_page_is_as_wide_as_the_chosen_size_and_as_tall_as_the_content(tmp_path, styles):
    paged, long = tmp_path / "paged", tmp_path / "long"
    paged.mkdir()
    long.mkdir()
    assert len(page_sizes(convert(paged, PAGE.format(THREE_PAGES), styles=styles))) == (3 if styles == "print" else 2)
    out = convert(long, PAGE.format(THREE_PAGES), styles=styles, pages="long")
    [(width, height)] = page_sizes(out)
    assert abs(width - A4[0]) <= 1
    # Print styles: three parts of 250 mm and two margins of 10 mm, with the body's own 8 px either end.
    if styles == "print":
        assert 770 * MM < height < 780 * MM
    else:  # the same content drawn smaller, in a 1280 px window
        assert 430 * MM < height < 450 * MM
    assert all(f"Part {n}" in pdf_pages(out)[0] for n in (1, 2, 3))


@needs_chromium
def test_one_long_page_is_only_as_tall_as_a_short_page_needs(tmp_path):
    [(width, height)] = page_sizes(convert(tmp_path, PAGE.format("<p>Short</p>"), pages="long", size="letter", orientation="landscape"))
    assert width == LETTER[1]
    assert 20 * MM + 30 < height < 20 * MM + 60  # two margins and a line with the space around it


@needs_chromium
@pytest.mark.parametrize("margin", ["none", "small"])
def test_one_long_page_of_nothing_is_still_a_page(tmp_path, margin):
    [(width, height)] = page_sizes(convert(tmp_path, "<!doctype html><body style='margin:0'><p style='margin:0'></p>", pages="long", margin=margin))
    assert abs(width - A4[0]) <= 1 and 0 < height < 100


@needs_chromium
@pytest.mark.parametrize(
    "body",
    [
        "<p>One</p><p style='break-before:page'>Two</p><p style='page-break-before:always'>Three</p>",
        "<style>h2 { break-after: page !important } section { page: wide } @page wide { size: A3 landscape }</style>"
        "<p>One</p><h2>Two</h2><section>Three</section>",
        # The file's own page rule, which wins on a paged PDF, does not set the size or the margin of one long page.
        "<style>@page { size: A5 !important; margin: 3in !important } @page :first { size: A3 }</style><p>One</p><p style='break-before:page'>Two</p><p>Three</p>",
    ],
    ids=["break-before", "important-and-named", "own-page-rule"],
)
@pytest.mark.parametrize("styles", ["print", "screen"])
def test_one_long_page_is_not_split_by_a_page_break(tmp_path, body, styles):
    paged, long = tmp_path / "paged", tmp_path / "long"
    paged.mkdir()
    long.mkdir()
    assert len(page_sizes(convert(paged, PAGE.format(body), styles=styles))) > 1  # the control: it does split a paged PDF
    out = convert(long, PAGE.format(body), styles=styles, pages="long")
    [(width, _height)] = page_sizes(out)
    assert abs(width - A4[0]) <= 1
    text = pdf_pages(out)[0]
    assert "One" in text and "Two" in text and "Three" in text
    left, top = first_letter(out)
    assert starts_at(left, 10, 8) and starts_at(top, 10, 20)  # our margin, not the file's 3 in


@needs_chromium
@pytest.mark.parametrize("styles", ["print", "screen"])
def test_one_long_page_stops_at_the_tallest_page_a_pdf_may_have(tmp_path, styles):
    """Content past 5080 mm goes on to further pages of that height; none is lost."""
    tall = "<p>Top</p>" + "<div style='height:30000px'></div><p>Middle</p>" * (2 if styles == "print" else 4) + "<p>End</p>"
    out = convert(tmp_path, PAGE.format(tall), pages="long", styles=styles)
    sizes = page_sizes(out)
    assert len(sizes) > 1
    assert all(abs(width - A4[0]) <= 1 and height == MAX_PAGE for width, height in sizes)
    text = pdf_pages(out)
    assert "Top" in text[0] and "End" in text[-1]


@pytest.mark.parametrize(
    ("options", "margin"),
    [
        ({"margin": "custom", "marginMm": "40"}, 40),
        ({"margin": "custom", "marginMm": "0"}, 0),
        ({"margin": "custom", "marginMm": "50"}, 50),
        ({"margin": "custom", "marginMm": "7"}, 7),
        # An unlisted number, or none: the default margin.
        ({"margin": "custom", "marginMm": "51"}, 10),
        ({"margin": "custom", "marginMm": "-1"}, 10),
        ({"margin": "custom", "marginMm": "4.5"}, 10),
        ({"margin": "custom", "marginMm": "07"}, 10),
        ({"margin": "custom", "marginMm": " 7"}, 10),
        ({"margin": "custom", "marginMm": "1e1"}, 10),
        ({"margin": "custom", "marginMm": "٤٠"}, 10),  # digits, but not ours
        ({"margin": "custom", "marginMm": 40}, 10),  # options are text
        ({"margin": "custom", "marginMm": ["40"]}, 10),
        ({"margin": "custom", "marginMm": "1mm}body{display:none"}, 10),
        ({"margin": "custom"}, 10),
        # Only a custom margin reads the number.
        ({"margin": "large", "marginMm": "40"}, 25),
        ({"marginMm": "40"}, 10),
    ],
)
def test_a_custom_margin_is_a_whole_number_of_millimetres_from_0_to_50(options, margin):
    layout = html.Layout.of(options)
    assert layout.margin_mm == margin
    css = "0" if margin == 0 else f"{margin}mm"
    assert f"size:210mm 297mm;margin:{css}}}" in page_css(options)
    assert f";margin:{css}!important}}" in page_css({**options, "pages": "long"})
    paper = layout.paper()
    assert {round(paper[side] * 25.4, 6) for side in ("marginTop", "marginBottom", "marginLeft", "marginRight")} == {margin}


@needs_chromium
@pytest.mark.parametrize(
    ("options", "margin"),
    [
        ({"margin": "custom", "marginMm": "40"}, 40),
        ({"margin": "custom", "marginMm": "0"}, 0),
        ({"margin": "custom", "marginMm": "33", "pages": "long"}, 33),
        ({"margin": "custom", "marginMm": "33", "styles": "screen"}, 33),
        ({"margin": "custom", "marginMm": "51"}, 10),
        ({"margin": "custom", "marginMm": "abc", "pages": "long"}, 10),
        ({"margin": "large", "pages": "long"}, 25),
    ],
)
def test_a_custom_margin_is_where_the_page_starts(tmp_path, options, margin):
    out = convert(tmp_path, "<!doctype html><body style='margin:0'><p style='margin:0;line-height:1'>Margin</p>", **options)
    left, top = first_letter(out)
    assert starts_at(left, margin, 3) and starts_at(top, margin, 6)


@needs_chromium
@pytest.mark.parametrize("styles", ["print", "screen"])
def test_the_files_own_margin_wins_on_a_paged_pdf_one_side_at_a_time(tmp_path, styles):
    """The margin that goes with the print command never overrules the file's `@page`."""
    body = "<style>@page { margin-left: 2in }</style><body style='margin:0'><p style='margin:0;line-height:1'>Margin</p>"
    left, top = first_letter(convert(tmp_path, "<!doctype html>" + body, margin="custom", marginMm="30", styles=styles))
    assert starts_at(left, 2 * 25.4, 3) and starts_at(top, 30, 6)


def test_only_known_values_of_the_new_options_reach_the_css_and_the_print_command():
    hostile = {"styles": "screen}x{", "pages": "long;", "margin": "custom", "marginMm": "9}*{display:none"}
    assert html.Layout.of(hostile) == html.Layout.of({})
    assert page_css(hostile) == page_css({})
    assert html.Layout.of({}) == html.Layout(210, 297, "mm", 10, screen=False, long=False)
    # A paged PDF asks for the CSS page size, so a file's own `@page` still wins; one long page does not.
    assert html.Layout.of({}).paper()["preferCSSPageSize"] is True
    assert html.Layout.of({"pages": "long"}).paper(100)["preferCSSPageSize"] is False
    assert all(html.Layout.of(mode).paper(100)["printBackground"] is True for mode in [{}, *MODES])
    # Print styles on a paged PDF are Chromium's own print layout, at full size.
    assert html.Layout.of({}).viewport() is None and html.Layout.of({}).paper()["scale"] == 1
    # The page size has one owner: the print command for one long page, the `@page` rule otherwise.
    assert "size:auto!important" in page_css({"pages": "long"}) and "210mm" not in page_css({"pages": "long"})


def test_one_long_page_is_never_taller_than_a_pdf_allows():
    for mode in ({"pages": "long"}, {"pages": "long", "styles": "screen"}, {"pages": "long", "margin": "custom", "marginMm": "50"}):
        layout = html.Layout.of(mode)
        assert layout.paper(10**9)["paperHeight"] == 200  # inches
        assert layout.paper(0)["paperHeight"] > 0
        assert layout.paper(1000)["paperWidth"] == pytest.approx(210 / 25.4)


@needs_chromium
@pytest.mark.parametrize("options", MODES, ids=mode_ids)
def test_backgrounds_are_printed_with_screen_styles_and_on_one_long_page(tmp_path, options):
    out = convert(tmp_path, "<!doctype html><body style='margin:0;background:#00c'><div style='background:#c00;height:400px'></div>", margin="none", **options)
    assert pixel(out, 20, 10) == (204, 0, 0)


@needs_chromium
def test_job_makes_one_long_page_with_screen_styles_and_a_custom_margin(store, blobs, queue_job):
    options = {"pages": "long", "styles": "screen", "margin": "custom", "marginMm": "20", "size": "letter"}
    queue_job(PAGE.format(MEDIA + THREE_PAGES).encode(), "long.html", tool="html-to-pdf", options=options)
    assert run_job(store, blobs, ENV, JOB_ID) == "done"
    out = blobs.objects[f"jobs/{JOB_ID}/out"]
    [(width, height)] = page_sizes(out)
    assert width == LETTER[0] and height > LETTER[1]
    assert "SCREEN ONLY" in pdf_pages(out)[0] and "Part 3" in pdf_pages(out)[0]
    assert starts_at(first_letter(out)[0], 20, 5)


# --- AC-1847: every AC-1842 check again, with screen styles and on one long page ---


@needs_chromium
@pytest.mark.parametrize("options", MODES, ids=mode_ids)
@pytest.mark.parametrize("policy", [True, False])
def test_scripts_do_not_run_with_screen_styles_or_on_one_long_page(tmp_path, monkeypatch, policy, options):
    if not policy:  # the control, as above
        monkeypatch.setattr(html, "POLICY", "default-src 'unsafe-inline'")
    text = pdf_pages(convert(tmp_path, SCRIPT, **options))[0]
    assert ("script did not run" in text) is policy
    assert ("SCRIPT RAN" in text) is not policy


@needs_chromium
@pytest.mark.parametrize("options", MODES, ids=mode_ids)
@pytest.mark.parametrize("layers", ["both", "policy", "proxy", "none"])
def test_nothing_is_fetched_with_screen_styles_or_on_one_long_page(tmp_path, monkeypatch, layers, options):
    listener = Listener()
    if layers in ("proxy", "none"):
        monkeypatch.setattr(html, "POLICY", "")
    if layers in ("policy", "none"):
        without_proxy(monkeypatch)
    try:
        convert(tmp_path, reaching(listener.port), **options)
    except ConversionError:
        assert layers in ("proxy", "none")
    finally:
        listener.close()
    if layers == "none":
        assert listener.requests > 2
    elif layers == "policy":
        assert listener.requests == 0
    else:
        assert listener.connections == 0


def staying_up(monkeypatch, seconds: float) -> None:
    """Keep Chromium running for a while after the PDF is written, so anything a page set going has time to happen."""
    real = html.print_page

    def print_page(*args):
        real(*args)
        time.sleep(seconds)

    monkeypatch.setattr(html, "print_page", print_page)


def has_a_network() -> bool:
    """True when this machine has a way out other than loopback. Nothing is sent to find out."""
    probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        probe.connect(("192.0.2.1", 9))  # an address kept for documentation: only the route is looked up
        return not probe.getsockname()[0].startswith("127.")
    except OSError:
        return False
    finally:
        probe.close()


@needs_chromium
@pytest.mark.parametrize("options", [{}, *MODES], ids=["paged", *mode_ids])
@pytest.mark.parametrize("guarded", [True, False])
def test_no_udp_goes_around_the_proxy_however_long_chromium_stays_up(tmp_path, monkeypatch, guarded, options):
    """Chromium is killed as soon as the PDF is written, which alone could hide a lookup: here it stays up.

    guarded=False is the control: without the proxy and the WebRTC switches the lookup does arrive."""
    monkeypatch.setattr(html, "POLICY", "")
    staying_up(monkeypatch, 1.0)
    if not guarded:
        if not has_a_network():
            pytest.skip("this machine has loopback only: WebRTC has no address to look up from, so the control cannot show anything")
        real = html.chromium_args
        monkeypatch.setattr(html, "chromium_args", lambda *a: [x for x in real(*a) if not x.startswith(("--proxy", "--host-resolver", "--force-webrtc", "--webrtc"))])
    udp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    udp.bind(("127.0.0.1", 0))
    udp.settimeout(1.5)
    script = (
        "<script>const c = new RTCPeerConnection({iceServers: [{urls: 'stun:127.0.0.1:%d'}]});"
        "c.createDataChannel('x'); c.createOffer().then((o) => c.setLocalDescription(o))</script>" % udp.getsockname()[1]
    )
    try:
        convert(tmp_path, PAGE.format("<p>x</p>" + script), **options)
        if guarded:
            with pytest.raises(TimeoutError):
                udp.recvfrom(100)
        else:
            assert udp.recvfrom(100)
    finally:
        udp.close()


@needs_chromium
@pytest.mark.parametrize("options", MODES, ids=mode_ids)
def test_files_on_the_worker_are_not_loaded_with_screen_styles_or_on_one_long_page(tmp_path, options):
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "private.png").write_bytes(png())
    (outside / "private.txt").write_text("PRIVATE WORDS")
    shown = {}
    for name, source in (("local", (outside / "private.png").as_uri()), ("embedded", "data:image/png;base64," + base64.b64encode(png()).decode())):
        work = tmp_path / name
        work.mkdir()
        # 400 px, so the picture is as large on the page of a 1280 px window as 200 px is in print.
        body = f"<img src='{source}' width='400' height='400'><iframe src='{(outside / 'private.txt').as_uri()}'></iframe><p>Shown</p>"
        out = convert(work, PAGE.format(body), **options)
        assert "PRIVATE WORDS" not in pdf_pages(out)[0] and "Shown" in pdf_pages(out)[0]
        shown[name] = red_pixels(out)
    assert shown["local"] == 0
    assert shown["embedded"] > 1000


# --- The DevTools pipe: no port, no script, and nothing left running ---


def test_chromium_is_driven_over_the_pipe_and_never_a_port(tmp_path):
    args = html.chromium_args("chromium", 4321, tmp_path)
    assert "--remote-debugging-pipe" in args
    assert not [a for a in args if a.startswith(("--remote-debugging-port", "--remote-debugging-address", "--remote-allow-origins", "--print-to-pdf"))]
    assert [a for a in args[1:] if not a.startswith("--")] == ["about:blank"]  # the file's address is not on the command line


def listening_sockets(workdir: Path) -> tuple[int, list[str]]:
    """How many Chromium processes of this job there are, and the TCP ports any of them listens on."""
    listening = {}
    for table in ("tcp", "tcp6"):
        try:
            rows = Path(f"/proc/net/{table}").read_text().splitlines()[1:]
        except FileNotFoundError:  # a machine without IPv6
            continue
        for row in rows:
            fields = row.split()
            if fields[3] == "0A":  # listening
                listening[fields[9]] = fields[1]  # inode -> address:port
    processes = chromium_processes(workdir)
    # Read as the user Chromium is: in a container root has no leave to look into another user's process, and a
    # look that fails must fail the test (only a process that has just ended is passed over), never count as "none".
    user = proc.job_user()
    looked = subprocess.run(  # noqa: S603 - a fixed program
        [sys.executable, "-I", "-c", _DESCRIPTORS, *map(str, processes)], capture_output=True, timeout=20, check=True, text=True,
        user=user and user[0], group=user and user[1], extra_groups=[] if user else None,
    )  # fmt: skip
    links = looked.stdout.split()
    return len(processes), [listening[link[8:-1]] for link in links if link.startswith("socket:[") and link[8:-1] in listening]


_DESCRIPTORS = """
import os, sys
for pid in sys.argv[1:]:
    try:
        names = os.listdir(f"/proc/{pid}/fd")
    except (FileNotFoundError, ProcessLookupError):
        continue
    for name in names:
        try:
            print(os.readlink(f"/proc/{pid}/fd/{name}"))
        except FileNotFoundError:
            pass
"""


@needs_chromium
@pytest.mark.parametrize("port", [False, True])
def test_chromium_listens_on_no_port(tmp_path, monkeypatch, port):
    """port=True is the control: asked for a debugging port as well, Chromium does listen, and this test sees it."""
    seen = {}
    real_print, real_args = html.print_page, html.chromium_args

    def print_page(*args):
        real_print(*args)
        # A port is opened a moment after the start: wait for it (the control), or give one half a second to show up.
        until = time.monotonic() + (10 if port else 0.5)
        while time.monotonic() < until:
            seen["processes"], seen["listening"] = listening_sockets(tmp_path)
            if seen["listening"]:
                break
            time.sleep(0.05)

    monkeypatch.setattr(html, "print_page", print_page)
    if port:
        monkeypatch.setattr(html, "chromium_args", lambda *a: [*real_args(*a)[:-1], "--remote-debugging-port=0", "about:blank"])
    convert(tmp_path, PAGE.format("<p>x</p>"))
    assert seen["processes"] > 0
    assert bool(seen["listening"]) is port


@needs_chromium
@pytest.mark.parametrize("options", [{}, *MODES], ids=["paged", *mode_ids])
def test_only_listed_methods_are_sent_and_none_runs_script(tmp_path, monkeypatch, options):
    sent = []
    real = html.DevTools.call

    def call(self, method, *args, **kwargs):
        sent.append(method)
        return real(self, method, *args, **kwargs)

    monkeypatch.setattr(html.DevTools, "call", call)
    convert(tmp_path, SCRIPT, **options)
    assert "Page.printToPDF" in sent and set(sent) <= html.METHODS
    assert ("Emulation.setEmulatedMedia" in sent) is bool(options)
    assert ("Page.getLayoutMetrics" in sent) is (options.get("pages") == "long")
    assert not [m for m in html.METHODS if m.startswith(("Runtime.", "Debugger.", "Page.addScript", "Page.setDocumentContent", "Fetch.", "Network."))]
    assert not [m for m in html.METHODS if "evaluate" in m.lower() or "script" in m.lower()]


def test_a_method_that_is_not_listed_is_never_sent():
    class NoPipe:
        def write(self, data):
            pytest.fail("something was sent")

    with pytest.raises(ValueError, match="Runtime.evaluate"):
        html.DevTools(NoPipe(), html.METHODS).call("Runtime.evaluate", {"expression": "1"})


@needs_chromium
def test_a_browser_that_opens_no_page_of_its_own_gets_one(tmp_path, monkeypatch):
    real = html.chromium_args
    monkeypatch.setattr(html, "chromium_args", lambda *a: [x for x in real(*a) if x != "about:blank"])
    assert "Made" in pdf_pages(convert(tmp_path, PAGE.format("<p>Made</p>")))[0]


def _talk(tmp_path, targets, *after_navigate):
    """`print_page` against a browser that is a list of messages: these page targets, then what it says once asked to navigate."""
    pipe = FakePipe(
        message(id=1, result={"targetInfos": targets}),
        *([] if any(target["url"] == "about:blank" for target in targets) else [message(id=2, result={"targetId": "MADE"})]),
    )
    start = len(pipe.chunks) + 1
    pipe.chunks += [message(id=start, result={"sessionId": "S"}), message(id=start + 1, result={}), message(id=start + 2, result={})]
    pipe.chunks += [*after_navigate, message(id=start + 4, result={"stream": "1"}), message(id=start + 5, result={"data": "%PDF-1.4", "eof": True})]
    html.print_page(html.DevTools(pipe, html.METHODS), "http://127.0.0.1:1/x/", html.Layout.of({}), tmp_path / "out.pdf")
    return [json.loads(part) for part in pipe.written.split(b"\0") if part]


def _arrival(loader: str) -> bytes:
    return message(method="Page.frameNavigated", params={"frame": {"id": "F", "loaderId": loader}}, sessionId="S")


_LOAD = message(method="Page.lifecycleEvent", params={"name": "load", "frameId": "F", "loaderId": "OURS"}, sessionId="S")


def test_a_page_the_browser_opened_for_itself_is_never_the_one_printed_on(tmp_path):
    """A full Chrome started with no address has its new-tab page open (and the runner's Chrome lists a window part too)."""
    theirs = [{"targetId": "UI", "type": "browser_ui", "url": "chrome://omnibox-popup.top-chrome/"}, {"targetId": "NTP", "type": "page", "url": "chrome://newtab/"}]
    sent = _talk(tmp_path, theirs, message(id=6, result={"frameId": "F", "loaderId": "OURS"}), _arrival("OURS"), _LOAD)
    assert [(call["method"], call["params"]) for call in sent[1:3]] == [("Target.createTarget", {"url": "about:blank"}), ("Target.attachToTarget", {"targetId": "MADE", "flatten": True})]
    # The empty page named on the command line is used as it is: nothing is made.
    ours = [*theirs, {"targetId": "BLANK", "type": "page", "url": "about:blank"}]
    sent = _talk(tmp_path, ours, message(id=5, result={"frameId": "F", "loaderId": "OURS"}), _arrival("OURS"), _LOAD)
    assert [(call["method"], call["params"]) for call in sent[1:2]] == [("Target.attachToTarget", {"targetId": "BLANK", "flatten": True})]


def test_the_first_pages_late_arrival_is_not_the_document_leaving(tmp_path):
    """As the runner's Chrome said it, one start in 120: the page that was there first arrives after our navigation has begun."""
    blank = [{"targetId": "BLANK", "type": "page", "url": "about:blank"}]
    _talk(tmp_path, blank, _arrival("FIRST"), message(id=5, result={"frameId": "F", "loaderId": "OURS"}), _arrival("OURS"), _LOAD)
    assert (tmp_path / "out.pdf").read_bytes() == b"%PDF-1.4"
    # The control: once ours has arrived, another arrival is the document leaving, and nothing is printed.
    with pytest.raises(html.DevToolsError, match="the page left"):
        _talk(tmp_path, blank, message(id=5, result={"frameId": "F", "loaderId": "OURS"}), _arrival("OURS"), _arrival("ELSEWHERE"), _LOAD)


@needs_chromium
@pytest.mark.parametrize("options", MODES, ids=mode_ids)
def test_over_the_time_limit_kills_chromium_with_screen_styles_or_on_one_long_page(tmp_path, options):
    started = time.monotonic()
    with pytest.raises(ConversionError) as caught:
        convert(tmp_path, PAGE.format("<p>x</p>"), HtmlToPdf(time_limit=0.01, poll=0.005), **options)
    assert caught.value.code == "timeout"
    assert time.monotonic() - started < 5
    assert chromium_processes(tmp_path) == []


@needs_chromium
@pytest.mark.parametrize("after", ["Target.attachToTarget", "Page.navigate", "Page.getLayoutMetrics", "Page.printToPDF", "IO.read"])
@pytest.mark.parametrize("how", ["stop", "limit"])
def test_a_stop_or_the_time_limit_at_any_step_kills_chromium(tmp_path, monkeypatch, after, how):
    """Chromium is up and the pipe is in use when the job has to end: nothing is left, and no read waits on."""

    class Stop(Exception):
        pass

    state = {"stop": False}
    real = html.DevTools.call

    def call(self, method, *args, **kwargs):
        result = real(self, method, *args, **kwargs)
        if method == after:
            state["stop"] = True
            if how == "limit":
                self._pipe._deadline = time.monotonic()
        return result

    def check():
        if state["stop"] and how == "stop":
            raise Stop

    monkeypatch.setattr(html.DevTools, "call", call)
    started = time.monotonic()
    with pytest.raises(Stop if how == "stop" else ConversionError) as caught:
        convert(tmp_path, PAGE.format("<p>x</p>" * 2_000), HtmlToPdf(poll=0.001), check, pages="long")
    if how == "limit":
        assert caught.value.code == "timeout"
    assert state["stop"] and time.monotonic() - started < 10
    assert chromium_processes(tmp_path) == []
    assert not (tmp_path / "out.pdf").exists() or after in ("Page.printToPDF", "IO.read")


@needs_chromium
def test_chromium_dying_in_the_middle_is_a_file_that_could_not_be_read(tmp_path, monkeypatch):
    import signal

    real = html.DevTools.call

    def call(self, method, *args, **kwargs):
        if method == "Page.printToPDF":
            for pid in chromium_processes(tmp_path):
                os.kill(int(pid), signal.SIGKILL)
        return real(self, method, *args, **kwargs)

    monkeypatch.setattr(html.DevTools, "call", call)
    started = time.monotonic()
    with pytest.raises(ConversionError) as caught:
        convert(tmp_path, PAGE.format("<p>x</p>"))
    assert caught.value.code == "unreadable"
    assert time.monotonic() - started < 10
    assert chromium_processes(tmp_path) == []


@needs_chromium
def test_no_pipe_is_left_open_after_a_conversion(tmp_path):
    def open_pipes() -> int:
        found = 0
        for link in Path("/proc/self/fd").iterdir():
            try:
                found += os.readlink(link).startswith("pipe:")
            except OSError:  # the descriptor the listing itself used
                pass
        return found

    before = open_pipes()
    for n, options in enumerate([{}, {"pages": "long"}]):
        work = tmp_path / str(n)
        work.mkdir()
        convert(work, PAGE.format("<p>x</p>"), **options)
    work = tmp_path / "late"
    work.mkdir()
    with pytest.raises(ConversionError):
        convert(work, PAGE.format("<p>x</p>"), HtmlToPdf(time_limit=0.01, poll=0.005))
    assert open_pipes() == before
