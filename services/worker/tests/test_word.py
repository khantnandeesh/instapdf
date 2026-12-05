"""The Word converter: real LibreOffice runs, the format sniffer and the safety settings."""

import http.server
import io
import os
import re
import shutil
import struct
import threading
import time
import xml.etree.ElementTree as ET
import zipfile
import zlib
from pathlib import Path

import docx
import pikepdf
import pypdfium2
import pytest

from app.converters import CONVERTERS
from app.converters.word import PROFILE_SETTINGS, WordToPdf, sniff
from app.errors import ConversionError

from .conftest import PAGE_TEXTS, needs_soffice

FIXTURES = Path(__file__).parent / "fixtures"


def pdf_pages(data: bytes) -> list[str]:
    pdf = pypdfium2.PdfDocument(data)
    try:
        return [pdf[i].get_textpage().get_text_range() for i in range(len(pdf))]
    finally:
        pdf.close()


def convert(tmp_path: Path, content: bytes, converter=None, check=lambda: None) -> bytes:
    src = tmp_path / "input"
    src.write_bytes(content)
    return (converter or WordToPdf()).convert(src, tmp_path, check).read_bytes()


def rezip(data: bytes, edit) -> bytes:
    """Copy a zip, passing each entry through `edit(name, content) -> content`."""
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as src, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            dst.writestr(info, edit(info.filename, src.read(info)))
    return out.getvalue()


def png() -> bytes:
    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))

    header = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(b"\0\xff\0\0")) + chunk(b"IEND", b"")


# --- AC-1810: each format becomes a PDF with the same text and page count ---


@needs_soffice
@pytest.mark.parametrize("extension", ["docx", "doc", "odt", "rtf"])
def test_converts_with_same_text_and_page_count(documents, extension, tmp_path):
    pages = pdf_pages(convert(tmp_path, documents[extension]))
    assert len(pages) == len(PAGE_TEXTS)
    for page, text in zip(pages, PAGE_TEXTS, strict=True):
        assert text in page


def test_accepts_exactly_the_spec_formats():
    assert CONVERTERS["word-to-pdf"].extensions == {"docx", "doc", "odt", "rtf"}


@pytest.mark.parametrize("extension", ["docx", "doc", "odt", "rtf"])
def test_sniff_names_each_format(documents, extension, tmp_path):
    path = tmp_path / "input"
    path.write_bytes(documents[extension])
    assert sniff(path) == extension


# --- AC-1814: not a document, password-protected, too slow ---


def not_documents() -> dict[str, bytes]:
    plain_zip = io.BytesIO()
    with zipfile.ZipFile(plain_zip, "w") as archive:
        archive.writestr("readme.txt", "hello")
    sheet = io.BytesIO()
    with zipfile.ZipFile(sheet, "w") as archive:
        archive.writestr("mimetype", "application/vnd.oasis.opendocument.spreadsheet")
    return {
        "empty": b"",
        "text": b"just some words\n",
        "pdf": b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\n",
        "html": b"<html><body>hi</body></html>",
        "zip": plain_zip.getvalue(),
        "spreadsheet": sheet.getvalue(),
        "broken-zip": b"PK\x03\x04" + b"\0" * 64,
        "broken-ole": bytes.fromhex("d0cf11e0a1b11ae1") + b"\0" * 64,
    }


def test_not_a_document_is_refused_before_libreoffice(tmp_path, monkeypatch):
    monkeypatch.setenv("SOFFICE_BIN", "/nonexistent/soffice")  # reaching it would be a fault, not "unreadable"
    for label, content in not_documents().items():
        with pytest.raises(ConversionError) as caught:
            convert(tmp_path, content)
        assert caught.value.code == "unreadable", label


def test_zip_that_unpacks_too_large_is_refused(docx_bytes, tmp_path, monkeypatch):
    monkeypatch.setattr("app.converters.word._MAX_UNZIPPED_BYTES", 1000)
    with pytest.raises(ConversionError) as caught:
        convert(tmp_path, docx_bytes)
    assert caught.value.code == "unreadable"


@needs_soffice
def test_damaged_document_is_unreadable(docx_bytes, tmp_path):
    damaged = rezip(docx_bytes, lambda name, content: b"<not xml" if name == "word/document.xml" else content)
    with pytest.raises(ConversionError) as caught:
        convert(tmp_path, damaged)
    assert caught.value.code == "unreadable"


@pytest.mark.parametrize("extension", ["docx", "doc", "odt"])
def test_password_protected_is_detected(extension, tmp_path, monkeypatch):
    """fixtures/locked.* are the conftest document saved by LibreOffice with a password."""
    monkeypatch.setenv("SOFFICE_BIN", "/nonexistent/soffice")
    with pytest.raises(ConversionError) as caught:
        convert(tmp_path, (FIXTURES / f"locked.{extension}").read_bytes())
    assert caught.value.code == "password"


def soffice_processes(marker: Path) -> list[str]:
    found = []
    for entry in Path("/proc").iterdir():
        if entry.name.isdigit():
            try:
                command = (entry / "cmdline").read_bytes()
            except OSError:
                continue
            if str(marker).encode() in command:
                found.append(entry.name)
    return found


@needs_soffice
def test_over_the_time_limit_fails_and_kills_libreoffice(docx_bytes, tmp_path):
    started = time.monotonic()
    with pytest.raises(ConversionError) as caught:
        convert(tmp_path, docx_bytes, WordToPdf(time_limit=0.3, poll=0.1))
    assert caught.value.code == "timeout"
    assert time.monotonic() - started < 5
    assert soffice_processes(tmp_path) == []


# --- AC-1813 (converter half): a stop request kills LibreOffice ---


@needs_soffice
def test_stop_request_kills_libreoffice(docx_bytes, tmp_path):
    class Stop(Exception):
        pass

    def check():
        raise Stop

    with pytest.raises(Stop):
        convert(tmp_path, docx_bytes, WordToPdf(poll=0.05), check)
    assert soffice_processes(tmp_path) == []


# --- Safety ---


def test_profile_settings_exist_in_libreoffice_schema():
    """Every setting we pre-seed must be a real key of the installed LibreOffice."""
    soffice = shutil.which("soffice")
    registry = soffice and Path(os.path.realpath(soffice)).parent.parent / "share/registry/main.xcd"
    if not registry or not registry.is_file():
        pytest.skip("LibreOffice's registry (main.xcd) was not found")
    oor = "{http://openoffice.org/2001/registry}"
    known = set()

    def walk(node, path):
        for child in node:
            name = child.get(f"{oor}name")
            if child.tag == "prop":
                known.add((path, name))
            elif child.tag in ("group", "set", "node"):
                walk(child, f"{path}/{name}")

    for schema in ET.parse(registry).getroot().iter(f"{oor}component-schema"):
        component = schema.find("component")
        if component is not None:
            walk(component, f"/{schema.get(f'{oor}package')}.{schema.get(f'{oor}name')}")
    missing = [(path, name) for path, name, _ in PROFILE_SETTINGS if (path, name) not in known]
    assert missing == []


def docx_with_linked_image(url: str) -> bytes:
    """A .docx whose picture is not embedded but linked to `url`."""
    document = docx.Document()
    document.add_paragraph(PAGE_TEXTS[0])
    document.add_picture(io.BytesIO(png()))
    buffer = io.BytesIO()
    document.save(buffer)

    def edit(name, content):
        if name == "word/_rels/document.xml.rels":
            content, count = re.subn(rb'Target="media/[^"]+"', b'Target="' + url.encode() + b'" TargetMode="External"', content)
            assert count == 1
        if name == "word/document.xml":
            content, count = re.subn(rb"r:embed=", b"r:link=", content)
            assert count == 1
        return content

    return rezip(buffer.getvalue(), edit)


@needs_soffice
@pytest.mark.parametrize("hardened", [True, False])
def test_linked_local_picture_is_not_loaded(tmp_path, monkeypatch, hardened):
    """hardened=False is the control: where the link is live, it is our settings that block it."""
    if not hardened:
        monkeypatch.setattr("app.converters.word.PROFILE_SETTINGS", ())
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "private.png").write_bytes(png())
    work = tmp_path / "work"
    work.mkdir()
    with pikepdf.open(io.BytesIO(convert(work, docx_with_linked_image((outside / "private.png").as_uri())))) as pdf:
        images = sum(len(page.get_images()) for page in pdf.pages)
    if not hardened and images == 0:
        pytest.skip("this LibreOffice does not load a linked picture even without our settings")
    assert images == (0 if hardened else 1)


@needs_soffice
def test_linked_remote_picture_is_not_fetched(tmp_path):
    """A guard: LibreOffice 24.2 does not fetch this even unhardened, a later version might."""
    requests = []

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            requests.append(self.path)
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.end_headers()
            self.wfile.write(png())

        do_HEAD = do_OPTIONS = do_PROPFIND = do_GET

        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        url = f"http://127.0.0.1:{server.server_address[1]}/tracker.png"
        pages = pdf_pages(convert(tmp_path, docx_with_linked_image(url)))
    finally:
        server.shutdown()
        server.server_close()
    assert PAGE_TEXTS[0] in pages[0]
    assert requests == []
