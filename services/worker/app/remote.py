"""The worker's one call to the renderer (docs/specs/f14-html-to-pdf.md §3.2): `POST /render`, signed as the worker.

The renderer is a private Cloud Run service; what opens it is an identity token for the worker's own
account, asked of the metadata server. The address travels in the request's body only, never in a
URL and never in a log line.

A page is printed once. The renderer ends its process after every job, and Cloud Run hands a request
to an instance that may be on its way out, or has none free for a moment; so the call is sent again,
a few times at most and inside the same wait, but only when the renderer provably began nothing:

- it answered `503 {"code": "busy"}` itself (that container had had its job);
- Google's front end answered 429 (no instance free right now);
- the connection failed, or something that is not our renderer answered, within `QUICK_SECONDS` of
  the send: too soon for a page to have been loaded and printed.

Anything else ends the job there, whatever it was: a renderer that died half-way is a failed job,
never a fault of ours to run again, so a page cannot cost three runs. There is no call ahead of this
one to see whether the renderer is up: on Cloud Run a request waiting on a starting container makes
the next one start a second container, so the job's own call is the only call.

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
TRIES = 3  # sends in all, the first included
QUICK_SECONDS = 3.0  # a call that failed this soon after it was sent printed nothing
PAUSE_SECONDS = 1.0  # before asking again: a fresh container is on its way
_METADATA = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience="
_RUN_APP = re.compile(r"https://[a-z0-9-]+(\.[a-z0-9-]+)*\.run\.app")
# What one send came to, besides a code of CODES or None (the PDF is saved): nothing was begun, for one of two reasons.
_BUSY, _NOT_THERE = "busy", "not-there"


def render_url(env: Mapping[str, str] = os.environ) -> str | None:
    """The renderer's address (`RENDER_URL`), only if it is one of ours: an https Cloud Run address, nothing else."""
    url = env.get("RENDER_URL", "").rstrip("/")
    return url if _RUN_APP.fullmatch(url) else None


def identity_token(audience: str) -> str:
    """This service's identity token for `audience`, from the metadata server."""
    request = urllib.request.Request(_METADATA + quote(audience, safe=""), headers={"Metadata-Flavor": "Google"})  # noqa: S310 - a fixed http address
    with urllib.request.urlopen(request, timeout=5) as answer:  # noqa: S310
        return answer.read().decode("ascii").strip()


def _send(connection: http.client.HTTPConnection, body: bytes, signed: str, out: Path) -> str | None:
    """One `POST /render` on `connection`: None with the PDF saved to `out`, a code of CODES, `_BUSY` or `_NOT_THERE`."""
    sent = time.monotonic()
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
                        return "too-large"
            with out.open("rb") as handle:
                return None if handle.read(5) == b"%PDF-" else "unreachable"
        if kind == "application/json" and answer.status in (422, 500, 503):
            said = json.loads(answer.read(4096))
            code = said.get("code") if isinstance(said, dict) else None
            if answer.status == 503:
                return _BUSY if code == "busy" else "unreachable"
            return code if code in CODES else "unreachable"
        if answer.status == 429:
            return _BUSY  # Google's front end: no instance free right now, and nothing was handed to one
    except (OSError, http.client.HTTPException, ValueError):
        pass  # it died, or the connection was dropped
    # Not our renderer's answer, or none at all: its container was not there, or died. Only a quick one is known to have begun nothing.
    return _NOT_THERE if time.monotonic() - sent < QUICK_SECONDS else "unreachable"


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
    pause: float = PAUSE_SECONDS,
) -> None:
    """Have the renderer at `url` print `address` and save the PDF to `out`.

    Raises ConversionError with the renderer's code, `unreachable` when it died or answered nothing we
    know, `timeout` when it took longer than `wait` or had no room. `check` is called every `poll` seconds
    and may raise (Cancel): the connection is then dropped, which is how the renderer learns of it.
    `begun()` is called once, just before the first send: from then on the job is never run by another
    attempt of the worker. A failure before that (no token) is a fault of ours and is raised as it is.
    """
    signed = token(url)
    parts = urlsplit(url)
    connect = http.client.HTTPSConnection if parts.scheme == "https" else http.client.HTTPConnection
    body = json.dumps({"address": address, "options": dict(options)}).encode()
    begun()
    deadline = time.monotonic() + wait
    code: str | None = "timeout"
    for attempt in range(TRIES):
        if attempt:
            # Not a sleep through a Cancel: the check runs first, and the pause is short.
            check()
            time.sleep(max(0.0, min(pause, deadline - time.monotonic())))
        result: list[str | None] = []
        connection = connect(parts.hostname, parts.port, timeout=max(1.0, deadline - time.monotonic()))
        thread = threading.Thread(target=lambda c=connection, r=result: r.append(_send(c, body, signed, out)), name="render-call", daemon=True)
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
            if not result or result[0] is not None:
                out.unlink(missing_ok=True)
        code = result[0] if result else "unreachable"
        if code not in (_BUSY, _NOT_THERE):
            break
    if code is not None:
        # Still no room after every try: "try again in a moment". Still nobody there: it could not be loaded.
        raise ConversionError({_BUSY: "timeout", _NOT_THERE: "unreachable"}.get(code, code))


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
