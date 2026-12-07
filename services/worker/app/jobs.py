"""Run one job: claim it, convert, write the result, delete the upload.

The job document (`env/<env>/jobs/<id>`) is shared with the web app; its fields
are in docs/specs/f14-word-to-pdf.md §3. The worker adds one field of its own,
`attempt`: the Cloud Tasks retry count of the delivery that holds the job. Every
write is guarded by the document's update time, so the worker never overwrites a
`cancelled` it has not seen, and an attempt that was taken over writes nothing.

A job made from a web address (docs/specs/f14-html-to-pdf.md §3) has no upload:
`input.address` is handed to the converter, which has the renderer load it. Such a
job gets a second field, `rendering`, written just before the one call to the
renderer: a job that has it is never run again, whatever became of the attempt
that set it. When the job ends, the address and that field are removed, and so is
`input.name`: it was made from the address (the site's host and the last part of the
path). The result's name, made from it, stays on `output` for as long as the result
does; the web app's sweep removes it with the file. What stays is the web app's mark
that this was an address job (`input.kind: "address"`, §4.4), which holds nothing of
the address: it is how the words for a fault of ours are picked once the address is gone.
"""

import hashlib
import json
import logging
import tempfile
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Protocol

from .converters import CONVERTERS, Converter
from .errors import MESSAGES, ConversionError

MAX_INPUT_BYTES = 100 * 1024 * 1024
FINAL_ATTEMPT = 2  # retry count of the third try: a fault there ends the job as failed
# What an address job must not keep once it has ended: the address itself, the mark of its one call, and
# the name made from the address. A file's job (it has `input.object`) keeps its name. `input.kind` stays.
ENDED_WITHOUT = ("input.address", "rendering", "input.name")
ADDRESS_KIND = "address"  # `input.kind` of a job made from a web address: written by the web app when the job is made


def is_from_address(job: Mapping[str, Any]) -> bool:
    """Was this job made from a web address? By the address while it is there, and by the mark when it is not."""
    source = job.get("input")
    return isinstance(source, Mapping) and (isinstance(source.get("address"), str) or source.get("kind") == ADDRESS_KIND)


def ended_without(job: Mapping[str, Any]) -> Sequence[str]:
    """The fields the final write removes (the web app's `endedWithout`, lib/server-tools/jobs.ts)."""
    source = job.get("input")
    return () if isinstance(source, Mapping) and "object" in source else ENDED_WITHOUT
UPLOAD_TRIES = 3  # of a rendered PDF, which cannot be made a second time
UPLOAD_PAUSE_SECONDS = 1.0

log = logging.getLogger("worker")


@dataclass(frozen=True)
class Snapshot:
    data: dict[str, Any]
    version: Any  # opaque: hand it back to JobStore.update


class JobStore(Protocol):
    def get(self, env: str, job_id: str) -> Snapshot | None: ...

    def update(self, env: str, job_id: str, fields: Mapping[str, Any], version: Any, remove: Sequence[str] = ()) -> bool:
        """Write `fields` and delete the fields at the dotted paths in `remove`, only if the document is still at `version`. False when it is not."""
        ...


class TooLarge(Exception):
    pass


class Blobs(Protocol):
    def download(self, name: str, path: Path, limit: int) -> int | None:
        """Save the object to `path` and return its size; None when it does not exist.

        Raises TooLarge, before reading any bytes, when the object is over `limit`.
        """
        ...

    def upload(self, path: Path, name: str, content_type: str) -> None: ...

    def delete(self, name: str) -> None:
        """Delete the object. A missing object is not an error."""
        ...


class _Stopped(Exception):
    """The job is no longer this attempt's: cancelled, or taken over by a retry."""


def _output_name(input_name: str, extension: str) -> str:
    stem, dot, _ = input_name.rpartition(".")
    return f"{stem if dot else input_name}.{extension}"


class _Job:
    def __init__(self, store: JobStore, blobs: Blobs, env: str, job_id: str, attempt: int) -> None:
        self.store, self.blobs, self.env, self.id, self.attempt = store, blobs, env, job_id, attempt
        self.input, self.output = f"jobs/{job_id}/in", f"jobs/{job_id}/out"

    def _get(self) -> Snapshot | None:
        return self.store.get(self.env, self.id)

    def _status(self, snap: Snapshot | None) -> str:
        if snap is None or snap.data.get("state") == "cancelled":
            return "cancelled"  # the web app deletes the document on Cancel, or marks it
        mine = snap.data.get("state") == "working" and snap.data.get("attempt") == self.attempt
        return "mine" if mine else "other"

    def claim(self) -> dict[str, Any] | None:
        """Move the job to `working` for this attempt. None when it is not ours to run."""
        snap = self._get()
        if snap is None:
            return None
        state = snap.data.get("state")
        # A retry may take over a job left `working` by an earlier attempt that died.
        stale = state == "working" and snap.data.get("attempt", 0) < self.attempt
        if state != "queued" and not stale:
            return None
        fields = {"state": "working", "startedAt": datetime.now(UTC), "attempt": self.attempt}
        return snap.data if self.store.update(self.env, self.id, fields, snap.version) else None

    def check(self) -> None:
        if self._status(self._get()) != "mine":
            raise _Stopped

    def finish(self, fields: dict[str, Any]) -> str:
        """Write the final state if the job is still ours, then delete what must not stay.

        Returns the state the job ended in for this attempt.
        """
        fields = {**fields, "finishedAt": datetime.now(UTC)}
        while True:
            snap = self._get()
            status = self._status(snap)
            if status != "mine" or self.store.update(self.env, self.id, fields, snap.version, ended_without(snap.data)):
                break
        if status == "other":  # a retry holds the job now and needs the upload
            return "superseded"
        self.blobs.delete(self.input)
        if status == "cancelled" or fields["state"] != "done":
            self.blobs.delete(self.output)
        return "cancelled" if status == "cancelled" else fields["state"]

    def fail(self, code: str, converter: Converter | None = None, from_address: bool = False) -> str:
        words = getattr(converter, "address_messages" if from_address else "messages", {})
        return self.finish({"state": "failed", "error": {"code": code, "message": words.get(code) or MESSAGES.get(code) or MESSAGES["internal"]}})

    def begin_render(self) -> None:
        """Mark the job, in a guarded write, as one whose call to the renderer has begun: it is never run a second time."""
        snap = self._get()
        if self._status(snap) != "mine" or not self.store.update(self.env, self.id, {"rendering": True}, snap.version):
            raise _Stopped

    def convert_address(self, job: Mapping[str, Any], converter: Converter, address: str) -> str:
        """A job made from a web address: nothing to download, and the converter has it fetched somewhere else."""
        render = getattr(converter, "convert_address", None)
        if render is None:
            raise ConversionError("internal")  # the web app only makes these for a tool that takes addresses
        with tempfile.TemporaryDirectory(prefix="job-") as tmp:
            workdir = Path(tmp)
            options = job.get("options")
            try:
                result = render(address, workdir, self.check, options if isinstance(options, Mapping) else {}, self.begin_render)
            except (_Stopped, ConversionError):
                raise
            except Exception:
                # Once the call has begun nothing is our fault to try again: a page must not cost three runs.
                if self._rendering():
                    raise ConversionError("unreachable") from None
                raise
            self.check()
            size = result.stat().st_size
            self._upload_rendered(result, converter.content_type)
        output = {"object": self.output, "name": _output_name(str(job["input"]["name"]), converter.output_extension), "size": size}
        return self.finish({"state": "done", "output": output})

    def _upload_rendered(self, result: Path, content_type: str) -> None:
        """Store the PDF of an address job, trying again here if the bucket fails.

        The task's own retry is no use to this job: the page has been printed, a job marked `rendering` is
        never run again, and the PDF in hand would be thrown away and the visitor told the page was too
        slow. So the upload is what is tried again, in this attempt; if the bucket still fails it is a
        fault of ours and is said as one.
        """
        for left in range(UPLOAD_TRIES - 1, -1, -1):
            try:
                self.blobs.upload(result, self.output, content_type)
                return
            except Exception:
                if not left:
                    raise ConversionError("internal") from None
                self.check()
                time.sleep(UPLOAD_PAUSE_SECONDS)

    def _rendering(self) -> bool:
        snap = self._get()
        return snap is not None and bool(snap.data.get("rendering"))

    def convert(self, job: Mapping[str, Any], converter: Converter) -> str:
        address = job["input"].get("address")
        if isinstance(address, str):
            return self.convert_address(job, converter, address)
        if is_from_address(job):
            raise ConversionError("internal")  # an address job whose address is gone: nothing is left to convert, and it is no file
        name = str(job["input"]["name"])
        if name.rpartition(".")[2].lower() not in converter.extensions:
            raise ConversionError("unreadable")
        with tempfile.TemporaryDirectory(prefix="job-") as tmp:
            workdir = Path(tmp)
            src = workdir / "input"  # our name, never the visitor's
            try:
                if self.blobs.download(self.input, src, MAX_INPUT_BYTES) is None:
                    raise RuntimeError("the upload is missing")
            except TooLarge:  # the web app refuses these, so this upload went around it
                raise ConversionError("internal") from None
            options = job.get("options")
            result = converter.convert(src, workdir, self.check, options if isinstance(options, Mapping) else {})
            self.check()
            size = result.stat().st_size
            self.blobs.upload(result, self.output, converter.content_type)
        output = {"object": self.output, "name": _output_name(name, converter.output_extension), "size": size}
        return self.finish({"state": "done", "output": output})


def run_job(
    store: JobStore,
    blobs: Blobs,
    env: str,
    job_id: str,
    attempt: int = 0,
    converters: Mapping[str, Converter] = CONVERTERS,
) -> str:
    """Run the job and return how it ended: skipped, done, failed, cancelled or superseded.

    Raises on a fault of ours while tries remain, with the job left `working` and
    the upload in place for the retry.
    """
    started = time.monotonic()
    job = _Job(store, blobs, env, job_id, attempt)
    claimed = job.claim()
    code = None
    converter = None
    from_address = False
    if claimed is None:
        outcome = "skipped"
    else:
        try:
            converter = converters[claimed["tool"]]
            from_address = is_from_address(claimed)
            if claimed.get("rendering"):
                # Taken over from an attempt that died after its call to the renderer had begun: not run again.
                raise ConversionError("timeout")
            outcome = job.convert(claimed, converter)
        except _Stopped:
            outcome = job.finish({"state": "cancelled"})  # writes nothing: the job is not ours
        except ConversionError as error:
            code = error.code
            outcome = job.fail(code, converter, from_address)
        except Exception:
            if attempt < FINAL_ATTEMPT:
                raise
            code = "internal"
            outcome = job.fail(code, converter, from_address)  # an address job has no file to speak of
    # No file names and no job id (the id is the key to the result): a digest is enough to trace.
    log.info(
        json.dumps(
            {
                "message": "job",
                "job": hashlib.sha256(job_id.encode()).hexdigest()[:12],
                "outcome": outcome,
                "code": code,
                "attempt": attempt,
                "ms": round((time.monotonic() - started) * 1000),
            }
        )
    )
    return outcome
