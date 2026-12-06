"""Fixtures: generated documents and in-memory stand-ins for Firestore and the bucket."""

import itertools
import os
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path

import pytest

from app.converters.html import find_chromium
from app.jobs import Snapshot, TooLarge

PAGE_TEXTS = ("Quarterly report alpha", "Second page omega")
JOB_ID = "0123456789abcdef0123456789abcdef"
ENV = "test"

needs_soffice = pytest.mark.skipif(shutil.which("soffice") is None, reason="LibreOffice (soffice) is not installed")
# With CHROMIUM_BIN set (CI sets it) the tests run and fail if that browser is missing; they never skip.
needs_chromium = pytest.mark.skipif(
    "CHROMIUM_BIN" not in os.environ and find_chromium() is None, reason="Chromium is not installed"
)


class FakeStore:
    def __init__(self) -> None:
        self.docs: dict[tuple[str, str], tuple[dict, int]] = {}
        self._versions = itertools.count(1)
        self._lock = threading.Lock()
        self.before_get = lambda: None  # tests hook in here to change a job mid-run

    def put(self, data: dict, job_id: str = JOB_ID) -> None:
        self.docs[(ENV, job_id)] = (dict(data), next(self._versions))

    def data(self, job_id: str = JOB_ID) -> dict:
        return self.docs[(ENV, job_id)][0]

    def get(self, env, job_id):
        self.before_get()
        with self._lock:
            found = self.docs.get((env, job_id))
            return Snapshot(dict(found[0]), found[1]) if found else None

    def update(self, env, job_id, fields, version, remove=()):
        with self._lock:
            found = self.docs.get((env, job_id))
            if found is None or found[1] != version:
                return False
            data = {**found[0], **fields}
            for path in remove:  # a dotted path names a field inside a map, as in Firestore
                *maps, last = path.split(".")
                inside = data
                for name in maps:
                    inside = inside[name] = dict(inside[name]) if isinstance(inside.get(name), dict) else {}
                inside.pop(last, None)
            self.docs[(env, job_id)] = (data, next(self._versions))
            return True


class FakeBlobs:
    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}

    def download(self, name, path, limit):
        if name not in self.objects:
            return None
        if len(self.objects[name]) > limit:
            raise TooLarge
        Path(path).write_bytes(self.objects[name])
        return len(self.objects[name])

    def upload(self, path, name, content_type):
        self.objects[name] = Path(path).read_bytes()

    def delete(self, name):
        self.objects.pop(name, None)


@pytest.fixture
def store():
    return FakeStore()


@pytest.fixture
def blobs():
    return FakeBlobs()


@pytest.fixture
def queue_job(store, blobs):
    """Put an upload in the bucket and its job document in the store."""

    def queue(content: bytes, name: str, state: str = "queued", **extra) -> None:
        blobs.objects[f"jobs/{JOB_ID}/in"] = content
        store.put(
            {
                "tool": "word-to-pdf",
                "state": state,
                "input": {"object": f"jobs/{JOB_ID}/in", "name": name, "size": len(content)},
                **extra,
            }
        )

    return queue


@pytest.fixture(autouse=True)
def job_tmp(tmp_path, monkeypatch):
    """Every job works under this directory; it must be empty again afterwards."""
    root = tmp_path / "jobs-tmp"
    root.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(root))
    yield root
    assert list(root.iterdir()) == [], "a job left files behind"


@pytest.fixture(scope="session")
def docx_bytes() -> bytes:
    """fixtures/sample.docx: two pages, PAGE_TEXTS[0] on the first and PAGE_TEXTS[1] on the second."""
    return (Path(__file__).parent / "fixtures" / "sample.docx").read_bytes()


@pytest.fixture(scope="session")
def documents(docx_bytes, tmp_path_factory) -> dict[str, bytes]:
    """The same two-page document as .docx, .doc, .odt and .rtf (the last three made by LibreOffice)."""
    if shutil.which("soffice") is None:
        pytest.skip("LibreOffice (soffice) is not installed")
    folder = tmp_path_factory.mktemp("documents")
    (folder / "sample.docx").write_bytes(docx_bytes)
    made = {"docx": docx_bytes}
    for extension in ("doc", "odt", "rtf"):
        subprocess.run(
            [
                "soffice",
                f"-env:UserInstallation={(folder / 'profile').as_uri()}",
                "--headless",
                "--convert-to",
                extension,
                "--outdir",
                str(folder),
                str(folder / "sample.docx"),
            ],
            check=True,
            timeout=120,
            capture_output=True,
        )
        made[extension] = (folder / f"sample.{extension}").read_bytes()
    return made
