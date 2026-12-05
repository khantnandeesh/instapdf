"""Run one job: claim it, convert, write the result, delete the upload.

The job document (`env/<env>/jobs/<id>`) is shared with the web app; its fields
are in docs/specs/f14-word-to-pdf.md §3. The worker adds one field of its own,
`attempt`: the Cloud Tasks retry count of the delivery that holds the job. Every
write is guarded by the document's update time, so the worker never overwrites a
`cancelled` it has not seen, and an attempt that was taken over writes nothing.
"""

import hashlib
import json
import logging
import tempfile
import time
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Protocol

from .converters import CONVERTERS, Converter
from .errors import MESSAGES, ConversionError

MAX_INPUT_BYTES = 100 * 1024 * 1024
FINAL_ATTEMPT = 2  # retry count of the third try: a fault there ends the job as failed

log = logging.getLogger("worker")


@dataclass(frozen=True)
class Snapshot:
    data: dict[str, Any]
    version: Any  # opaque: hand it back to JobStore.update


class JobStore(Protocol):
    def get(self, env: str, job_id: str) -> Snapshot | None: ...

    def update(self, env: str, job_id: str, fields: Mapping[str, Any], version: Any) -> bool:
        """Write `fields` only if the document is still at `version`. False when it is not."""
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
            if status != "mine" or self.store.update(self.env, self.id, fields, snap.version):
                break
        if status == "other":  # a retry holds the job now and needs the upload
            return "superseded"
        self.blobs.delete(self.input)
        if status == "cancelled" or fields["state"] != "done":
            self.blobs.delete(self.output)
        return "cancelled" if status == "cancelled" else fields["state"]

    def fail(self, code: str, converter: Converter | None = None) -> str:
        message = getattr(converter, "messages", {}).get(code, MESSAGES[code])
        return self.finish({"state": "failed", "error": {"code": code, "message": message}})

    def convert(self, job: Mapping[str, Any], converter: Converter) -> str:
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
    if claimed is None:
        outcome = "skipped"
    else:
        try:
            converter = converters[claimed["tool"]]
            outcome = job.convert(claimed, converter)
        except _Stopped:
            outcome = job.finish({"state": "cancelled"})  # writes nothing: the job is not ours
        except ConversionError as error:
            code = error.code
            outcome = job.fail(code, converter)
        except Exception:
            if attempt < FINAL_ATTEMPT:
                raise
            code = "internal"
            outcome = job.fail(code)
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
