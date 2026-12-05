"""The HTML converter: real Chromium runs, what a page may load (nothing) and the page options."""

import base64
import io
import socket
import threading
import time
from pathlib import Path

import pikepdf
import pypdfium2
import pytest

from app.converters import CONVERTERS, html
from app.converters.html import HtmlToPdf, page_css, prepare
from app.errors import ConversionError
from app.jobs import run_job

from .conftest import ENV, JOB_ID, needs_chromium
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
