"""Firestore and Cloud Storage behind the interfaces in jobs.py.

Imported on the first job, not at start-up: the Google clients are slow to load.
"""

import os
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

from google.api_core import exceptions
from google.cloud import firestore, storage

from .jobs import Snapshot, TooLarge


class FirestoreJobs:
    """Job documents, in the env's own database (`jobs-<env>`): the only one this service's account may open."""

    def __init__(self) -> None:
        self._db = firestore.Client(
            project=os.environ.get("GCP_PROJECT_ID") or None, database=f"jobs-{os.environ['APP_ENV']}"
        )

    def _ref(self, env: str, job_id: str) -> firestore.DocumentReference:
        return self._db.document("env", env, "jobs", job_id)

    def get(self, env: str, job_id: str) -> Snapshot | None:
        snap = self._ref(env, job_id).get()
        return Snapshot(snap.to_dict() or {}, snap.update_time) if snap.exists else None

    def update(self, env: str, job_id: str, fields: Mapping[str, Any], version: Any, remove: Sequence[str] = ()) -> bool:
        try:
            # A dotted path names a field inside a map (`input.address`); deleting one that is not there is not an error.
            changes = {**fields, **{path: firestore.DELETE_FIELD for path in remove}}
            self._ref(env, job_id).update(changes, option=self._db.write_option(last_update_time=version))
        except (exceptions.FailedPrecondition, exceptions.NotFound):
            return False
        return True


class BucketBlobs:
    def __init__(self) -> None:
        self._bucket = storage.Client(project=os.environ.get("GCP_PROJECT_ID") or None).bucket(
            os.environ["JOBS_BUCKET"]
        )

    def download(self, name: str, path: Path, limit: int) -> int | None:
        blob = self._bucket.get_blob(name)
        if blob is None:
            return None
        if blob.size > limit:
            raise TooLarge
        # Pinned to the generation that was measured, so a rewrite cannot slip a larger file in.
        try:
            self._bucket.blob(name, generation=blob.generation).download_to_filename(str(path))
        except exceptions.NotFound:
            return None
        return blob.size

    def upload(self, path: Path, name: str, content_type: str) -> None:
        self._bucket.blob(name).upload_from_filename(str(path), content_type=content_type)

    def delete(self, name: str) -> None:
        try:
            self._bucket.blob(name).delete()
        except exceptions.NotFound:
            pass
