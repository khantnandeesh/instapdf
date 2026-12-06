"""Word to PDF with LibreOffice headless.

The input is sniffed first, so LibreOffice only ever opens one of four known
formats through the import filter named here, in a profile that has macros,
link updates and network access switched off.
"""

import io
import os
import shutil
import zipfile
from collections.abc import Callable, Mapping
from pathlib import Path
from xml.sax.saxutils import escape, quoteattr

from .. import proc
from ..errors import ConversionError

TIME_LIMIT_SECONDS = 120.0

# Sniffed format -> LibreOffice import filter. The format also names the file on disk.
IMPORT_FILTERS = {
    "docx": "MS Word 2007 XML",
    "doc": "MS Word 97",
    "odt": "writer8",
    "rtf": "Rich Text Format",
}

# Profile settings: (component path, property, value). Names are checked against
# LibreOffice's own schema in tests/test_word.py.
PROFILE_SETTINGS = (
    # Macros: never run (Basic, BeanShell, JavaScript, Python), highest security level.
    ("/org.openoffice.Office.Common/Security/Scripting", "DisableMacrosExecution", "true"),
    ("/org.openoffice.Office.Common/Security/Scripting", "MacroSecurityLevel", "3"),
    # Embedded OLE objects and DDE are not activated.
    ("/org.openoffice.Office.Common/Security/Scripting", "DisableActiveContent", "true"),
    # Links from a document outside the trusted locations (there are none) are blocked.
    ("/org.openoffice.Office.Common/Security/Scripting", "BlockUntrustedRefererLinks", "true"),
    # Update links when loading: 0 = never.
    ("/org.openoffice.Office.Writer/Content/Update", "Link", "0"),
    # Any fetch that still gets through goes to a closed local port: 2 = manual proxy.
    ("/org.openoffice.Inet/Settings", "ooInetProxyType", "2"),
    ("/org.openoffice.Inet/Settings", "ooInetHTTPProxyName", "127.0.0.1"),
    ("/org.openoffice.Inet/Settings", "ooInetHTTPProxyPort", "9"),
    ("/org.openoffice.Inet/Settings", "ooInetHTTPSProxyName", "127.0.0.1"),
    ("/org.openoffice.Inet/Settings", "ooInetHTTPSProxyPort", "9"),
    ("/org.openoffice.Office.Common/Misc", "CrashReport", "false"),
)

_OLE_MAGIC = bytes.fromhex("d0cf11e0a1b11ae1")
_ODT_MIMETYPE = b"application/vnd.oasis.opendocument.text"
_MAX_ZIP_ENTRIES = 20_000
_MAX_UNZIPPED_BYTES = 2 * 1024**3
_MAX_MANIFEST_BYTES = 8 * 1024**2


def profile_xcu() -> str:
    items = "".join(
        f'<item oor:path={quoteattr(path)}><prop oor:name={quoteattr(name)} oor:op="fuse">'
        f"<value>{escape(value)}</value></prop></item>\n"
        for path, name, value in PROFILE_SETTINGS
    )
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<oor:items xmlns:oor="http://openoffice.org/2001/registry"'
        ' xmlns:xs="http://www.w3.org/2001/XMLSchema"'
        ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n'
        f"{items}</oor:items>\n"
    )


def _sniff_zip(path: Path) -> str:
    with zipfile.ZipFile(path) as archive:
        entries = {info.filename: info for info in archive.infolist()}
        if len(entries) > _MAX_ZIP_ENTRIES or sum(i.file_size for i in entries.values()) > _MAX_UNZIPPED_BYTES:
            raise ConversionError("unreadable")
        if "[Content_Types].xml" in entries and "word/document.xml" in entries:
            return "docx"
        mimetype = entries.get("mimetype")
        if mimetype and mimetype.file_size < 100 and archive.read(mimetype) == _ODT_MIMETYPE:
            manifest = entries.get("META-INF/manifest.xml")
            if manifest and manifest.file_size <= _MAX_MANIFEST_BYTES and b"encryption-data" in archive.read(manifest):
                raise ConversionError("password")
            return "odt"
    raise ConversionError("unreadable")


def _sniff_ole(path: Path) -> str:
    import olefile  # lazy: only .doc and encrypted .docx need it

    with olefile.OleFileIO(path) as ole:
        if ole.exists("EncryptedPackage"):  # an encrypted .docx is an OLE container
            raise ConversionError("password")
        if ole.exists("WordDocument"):
            with ole.openstream("WordDocument") as stream:
                fib = stream.read(12)
            # [MS-DOC] FibBase: bit 8 of the flags at offset 10 is fEncrypted.
            if len(fib) == 12 and fib[11] & 0x01:
                raise ConversionError("password")
            return "doc"
    raise ConversionError("unreadable")


def sniff(path: Path) -> str:
    """Return the document's real format, or raise ConversionError."""
    with path.open("rb") as handle:
        head = handle.read(8)
    try:
        if head.startswith(b"{\\rtf"):
            return "rtf"
        if head.startswith(b"PK\x03\x04"):
            return _sniff_zip(path)
        if head == _OLE_MAGIC:
            return _sniff_ole(path)
    except ConversionError:
        raise
    except Exception:  # a damaged container, whatever the parser calls it
        raise ConversionError("unreadable") from None
    raise ConversionError("unreadable")


def _sample_docx() -> bytes:
    """A one-line .docx of our own: the format most uploads have, so the warm-up loads what they will need."""
    parts = {
        "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml"'
        ' ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        "_rels/.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Target="word/document.xml"'
        ' Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"/></Relationships>',
        "word/document.xml": '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        "<w:body><w:p><w:r><w:t>Warm-up page</w:t></w:r></w:p></w:body></w:document>",
    }
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, xml in parts.items():
            archive.writestr(name, f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>{xml}')
    return data.getvalue()


class WordToPdf:
    extensions = frozenset(IMPORT_FILTERS)
    sample = _sample_docx()
    output_extension = "pdf"
    content_type = "application/pdf"

    def __init__(self, time_limit: float = TIME_LIMIT_SECONDS, poll: float = proc.POLL_SECONDS) -> None:
        self.time_limit = time_limit
        self.poll = poll

    def convert(self, src: Path, workdir: Path, check: Callable[[], None], options: Mapping[str, object] | None = None) -> Path:
        kind = sniff(src)
        soffice = shutil.which(os.environ.get("SOFFICE_BIN", "soffice"))
        if soffice is None:
            raise RuntimeError("soffice is not installed")

        document = src.rename(workdir / f"input.{kind}")
        profile, home, out = workdir / "profile", workdir / "home", workdir / "out"
        for directory in (profile / "user", home, out):
            directory.mkdir(parents=True)
        (profile / "user" / "registrymodifications.xcu").write_text(profile_xcu(), encoding="utf-8")

        code = proc.run(
            [
                soffice,
                f"-env:UserInstallation={profile.as_uri()}",
                "--headless",
                "--invisible",
                "--norestore",
                "--nolockcheck",
                "--nodefault",
                "--nologo",
                f"--infilter={IMPORT_FILTERS[kind]}",
                "--convert-to",
                "pdf:writer_pdf_Export",
                "--outdir",
                str(out),
                str(document),
            ],
            cwd=workdir,
            # A clean environment: no credentials or proxy settings reach LibreOffice.
            env={
                "HOME": str(home),
                "TMPDIR": str(home),
                "PATH": "/usr/bin:/bin",
                "LANG": "C.UTF-8",
                "SAL_USE_VCLPLUGIN": "svp",
            },
            timeout=self.time_limit,
            check=check,
            poll=self.poll,
        )
        pdf = out / "input.pdf"
        if code != 0 or not pdf.is_file():
            raise ConversionError("unreadable")
        with pdf.open("rb") as handle:
            if handle.read(5) != b"%PDF-":
                raise ConversionError("unreadable")
        return pdf
