"""The worker's one call to the renderer (docs/specs/f14-html-to-pdf.md §3.2): `POST /render`, signed as the worker.

The renderer is a private Cloud Run service; what opens it is an identity token for the worker's own
account, asked of the metadata server. The address travels in the request's body only, never in a
URL and never in a log line. The call is made once: whatever happens after it has begun, the job
ends there and is not run again, so a page cannot cost three runs.

Standard library only (the Google clients are not needed for one signed request).
"""

import http.client
import json
import os
import re
import threading
import time
import urllib.request
from collections.abc import Callable, Mapping
from pathlib import Path
from urllib.parse import quote, urlsplit

from .errors import ConversionError

WAIT_SECONDS = 75.0  # the renderer's own limit is 60 s; the rest is its start
MAX_PDF_BYTES = 50 * 1024 * 1024
CODES = frozenset({"blocked", "unreachable", "timeout", "too-large", "internal"})
_METADATA = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience="
_RUN_APP = re.compile(r"https://[a-z0-9-]+(\.[a-z0-9-]+)*\.run\.app")


def render_url(env: Mapping[str, str] = os.environ) -> str | None:
    """The renderer's address (`RENDER_URL`), only if it is one of ours: an https Cloud Run address, nothing else."""
    url = env.get("RENDER_URL", "").rstrip("/")
    return url if _RUN_APP.fullmatch(url) else None


def identity_token(audience: str) -> str:
    """This service's identity token for `audience`, from the metadata server."""
    request = urllib.request.Request(_METADATA + quote(audience, safe=""), headers={"Metadata-Flavor": "Google"})  # noqa: S310 - a fixed http address
    with urllib.request.urlopen(request, timeout=5) as answer:  # noqa: S310
        return answer.read().decode("ascii").strip()


def fetch_pdf(
    url: str,
    address: str,
    options: Mapping[str, object],
    out: Path,
    check: Callable[[], None],
    begun: Callable[[], None] = lambda: None,
    *,
    token: Callable[[str], str] = identity_token,
    wait: float = WAIT_SECONDS,
    poll: float = 2.0,
) -> None:
    """Have the renderer at `url` print `address` and save the PDF to `out`.

    Raises ConversionError with the renderer's code, `unreachable` when it died or answered nothing we
    know, `timeout` when it took longer than `wait` or had no room. `check` is called every `poll` seconds
    and may raise (Cancel): the connection is then dropped, which is how the renderer learns of it.
    `begun()` is called once, just before the request is sent: from then on the job is never run again.
    A failure before that (no token) is a fault of ours and is raised as it is.
    """
    signed = token(url)
    parts = urlsplit(url)
    secure = parts.scheme == "https"
    connection = (http.client.HTTPSConnection if secure else http.client.HTTPConnection)(parts.hostname, parts.port, timeout=wait)
    body = json.dumps({"address": address, "options": dict(options)}).encode()
    result: dict[str, object] = {}

    def call() -> None:
        try:
            connection.request("POST", "/render", body=body, headers={"Content-Type": "application/json", "Authorization": f"Bearer {signed}"})
            answer = connection.getresponse()
            kind = (answer.headers.get("Content-Type") or "").split(";")[0].strip().lower()
            if answer.status == 200 and kind == "application/pdf":
                written = 0
                with out.open("wb") as handle:
                    while piece := answer.read(1 << 16):
                        written += handle.write(piece)
                        if written > MAX_PDF_BYTES:
                            result["code"] = "too-large"
                            return
                with out.open("rb") as handle:
                    result["code"] = None if handle.read(5) == b"%PDF-" else "unreachable"
            elif kind == "application/json" and answer.status in (422, 500):
                said = json.loads(answer.read(4096))
                code = said.get("code") if isinstance(said, dict) else None
                result["code"] = code if code in CODES else "unreachable"
            else:
                # Google's front end, not our renderer: 429 is "no room right now"; anything else, the container died.
                result["code"] = "timeout" if answer.status == 429 else "unreachable"
        except (OSError, http.client.HTTPException, ValueError):
            result["code"] = "unreachable"  # it died, or the connection was dropped

    begun()
    thread = threading.Thread(target=call, name="render-call", daemon=True)
    deadline = time.monotonic() + wait
    thread.start()
    try:
        while thread.is_alive():
            left = deadline - time.monotonic()
            if left <= 0:
                raise ConversionError("timeout")
            thread.join(min(poll, left))
            if thread.is_alive():
                check()
    finally:
        # Whether it ended, timed out or was cancelled: hanging up is what stops the renderer.
        _drop(connection)
        thread.join(5)
    code = result.get("code", "unreachable")
    if code is not None:
        out.unlink(missing_ok=True)
        raise ConversionError(str(code))


def _drop(connection: http.client.HTTPConnection) -> None:
    sock = connection.sock
    if sock is not None:
        try:
            sock.shutdown(2)
        except OSError:
            pass
    try:
        connection.close()
    except OSError:
        pass
