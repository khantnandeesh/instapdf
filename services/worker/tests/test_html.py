"""The HTML converter: real Chromium runs, what a page may load (nothing) and the page options."""

import base64
import http.server
import io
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
    assert page_css(b"<p>", {}) == page_css(b"<p>", {"size": "a4", "orientation": "portrait", "margin": "small"})
    assert "size:210mm 297mm;margin:10mm" in page_css(b"<p>", {"size": "</style><script>", "margin": "1px}x{"})
    assert "size:11in 8.5in;margin:0" in page_css(b"<p>", {"size": "letter", "orientation": "landscape", "margin": "none"})


@needs_chromium
def test_a_file_that_sets_its_own_page_keeps_it(tmp_path):
    out = convert(tmp_path, PAGE.format("<style>@page { size: A5 }</style><p>Own page</p>"), size="a3")
    assert page_sizes(out) == [(420, 595)]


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


@needs_chromium
@pytest.mark.parametrize("layers", ["both", "policy", "proxy", "none"])
def test_nothing_is_fetched(tmp_path, monkeypatch, layers):
    """Each layer alone stops every fetch; "none" is the control that shows the page does try."""
    requests = []

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            requests.append(self.path)
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.end_headers()
            self.wfile.write(png())

        do_HEAD = do_POST = do_OPTIONS = do_GET

        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    there = f"http://127.0.0.1:{server.server_address[1]}"
    if layers in ("proxy", "none"):
        monkeypatch.setattr(html, "POLICY", "")
    if layers in ("policy", "none"):
        without_proxy(monkeypatch)
    page = PAGE.format(
        f"<img src='{there}/img.png'><link rel='stylesheet' href='{there}/style.css'>"
        f"<iframe src='{there}/frame'></iframe><object data='{there}/object'></object>"
        f"<video src='{there}/video' autoplay></video><script src='{there}/script.js'></script>"
        f"<div style=\"background:url('{there}/background.png')\">x</div>"
        f"<meta http-equiv='refresh' content='0;url={there}/refresh'>"
        f"<script>fetch('{there}/fetch'); new Image().src = '{there}/pixel'</script>"
    )
    try:
        convert(tmp_path, page)
    except ConversionError:
        # Without the policy the refresh leaves the page, and some Chromium builds then print nothing.
        assert layers in ("proxy", "none")
    finally:
        server.shutdown()
        server.server_close()
    if layers == "none":
        assert {"/img.png", "/style.css", "/frame"} <= set(requests)
    else:
        assert requests == []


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


@needs_chromium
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


def test_the_added_css_goes_after_the_document():
    body, content_type = prepare(b"<!doctype html><p>x", {})
    assert body.startswith(b"<!doctype html><p>x\n<style>@page{")
    assert content_type == "text/html; charset=utf-8"
    assert prepare(b"<p>caf\xe9", {})[1] == "text/html"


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
