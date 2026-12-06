"""The worker's HTTP surface: `POST /run` for Cloud Tasks and `GET /health` (the startup probe and the web app's wake call)."""

import logging
import os
from typing import Annotated

from fastapi import FastAPI, Header, HTTPException, Response
from pydantic import BaseModel, Field

from .jobs import Blobs, JobStore, run_job
from .warmup import Warmup

logging.basicConfig(level=logging.INFO, format="%(message)s")
log = logging.getLogger("worker")


class RunRequest(BaseModel):
    env: str
    # 128 random bits in hex or base64url; the pattern also keeps it safe in a path.
    id: Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{16,64}$")]


def create_app(store: JobStore | None = None, blobs: Blobs | None = None, warmup: Warmup | None = None) -> FastAPI:
    app = FastAPI(
        title="InstaPDF worker",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        # No request telemetry: nothing about a job leaves the service.
        telemetry={"tracing": False, "metrics": False, "logs": False},
    )
    backends: dict[str, object] = {"store": store, "blobs": blobs}

    def backend(name: str, factory: str):
        if backends[name] is None:
            from . import gcp  # lazy: keeps the cold start short

            backends[name] = getattr(gcp, factory)()
        return backends[name]

    @app.get("/health")
    def health(response: Response) -> dict[str, bool]:
        # Not ready while the warm-up runs (app/warmup.py): Cloud Run sends an instance nothing before
        # its startup probe passes, so no job ever meets a toolchain that has not started once.
        ok = warmup is None or warmup.ready()
        if not ok:
            response.status_code = 503
        return {"ok": ok}

    @app.post("/run")
    def run(
        body: RunRequest,
        retry_count: Annotated[int, Header(alias="X-CloudTasks-TaskRetryCount", ge=0)] = 0,
    ) -> dict[str, str]:
        if body.env != os.environ.get("APP_ENV"):
            raise HTTPException(status_code=403, detail="wrong environment")
        try:
            outcome = run_job(
                backend("store", "FirestoreJobs"), backend("blobs", "BucketBlobs"), body.env, body.id, retry_count
            )
        except Exception as error:
            # Only the kind of fault: its text can carry the job id or object names.
            log.error('{"message": "fault", "severity": "ERROR", "type": "%s"}', type(error).__name__)
            raise HTTPException(status_code=500, detail="failed, retry") from None
        return {"outcome": outcome}

    return app


app = create_app()
