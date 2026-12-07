"""The worker's one call to the renderer (docs/specs/f14-html-to-pdf.md §3.2): `POST /render`, signed as the worker.

The renderer is a private Cloud Run service; what opens it is an identity token for the worker's own
account, asked of the metadata server. The address travels in the request's body only, never in a
URL and never in a log line.

A page is printed once. The renderer ends its process after every job, and for a moment afterwards Cloud
Run still hands requests to that instance (measured on staging, 7 Dec 2026: four of ten jobs started together
met an instance whose container had exited 0.4 to 0.7 s before, and the front end answered each 503 within
2 ms). So the call is sent again, with a growing pause and inside the one wait, for as long as each answer
proves that no page was begun:

- the renderer answered `503 {"code": "busy"}` itself: that container had had its job;
- Google's front end answered 429: no instance was free and the request was given to none (Cloud Run's
  troubleshooting page, "no available instance", which tells clients to try again with a backoff);
- the front end answered 503 with nothing of our renderer's in it, less than `NOT_BEGUN_SECONDS` after the
  request was written. The status alone proves nothing (the same 503 is said for a container that died with
  a request in hand). The time does, because of what the renderer promises (`ADDRESS_HOLD_SECONDS`, twice
  as long): it gives Chromium the address no sooner than that after taking a request, and only with its
  caller still connected. Whatever happened to a container this soon, no page had been asked for;
- the connection could not be opened: the request was never written. That one is tried `TRIES` times and no
  more, since it is Google's front end that is not there.

Anything else ends the job there. Once the request has been written, a dropped connection, or an answer that
is not our renderer's and came later than that, may be a renderer that had begun on the page and died: the
job is never run again, so a page cannot cost three runs, however quickly it kills its renderer. Which words
it ends in: a connection dropped with no answer is `unreachable`; an answer that is not our renderer's (a
front end's 502, a late 503, a 500) is `internal`, because nothing then says that the address is at fault.
There is no call ahead of this one to see whether the renderer is up: on Cloud Run a request waiting on a
starting container makes the next one start a second container, so the job's own call is the only call.

Standard library only (the Google clients are not needed for one signed request).
"""

import http.client
import json
import logging
import os
import re
import threading
import time
import urllib.request
from collections.abc import Callable, Mapping
from pathlib import Path
from urllib.parse import quote, urlsplit

from .converters.base import is_pdf
from .converters.html import ADDRESS_CODES, ADDRESS_HOLD_SECONDS, MAX_PDF_BYTES, TIME_LIMIT_SECONDS
from .errors import ConversionError

WAIT_SECONDS = TIME_LIMIT_SECONDS + 15.0  # the renderer's own limit, and the rest is its start
CODES = ADDRESS_CODES | {"internal"}  # the renderer's own, and its word for a fault of ours
TRIES = 3  # sends in all when the connection cannot even be opened
PAUSE_SECONDS = 0.25  # before the second send; doubled for each one after it, up to `PAUSE_GROWTH` times this
PAUSE_GROWTH = 8
# An answer that is not our renderer's and came this soon after the request was written: no page was begun
# (the renderer holds the address back for twice as long, app/render.py `_hold`).
NOT_BEGUN_SECONDS = ADDRESS_HOLD_SECONDS / 2
_METADATA = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience="
_RUN_APP = re.compile(r"https://[a-z0-9-]+(\.[a-z0-9-]+)*\.run\.app")
# What one send came to, besides a code of CODES or None (the PDF is saved): no page was begun, for one of four
# reasons (the module's own words say why each is proof).
_BUSY, _NO_ROOM, _GONE, _NOT_THERE = "busy", "no-room", "gone", "no-connection"
_NOT_BEGUN = (_BUSY, _NO_ROOM, _GONE, _NOT_THERE)

log = logging.getLogger("worker")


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
    """One `POST /render` on `connection`: None with the PDF saved to `out`, a code of CODES, or one of `_NOT_BEGUN`."""
    try:
        connection.connect()
    except OSError:
        return _NOT_THERE  # nobody took the connection: not a byte of the request was written
    try:
        # Two clocks, and the longer reading counts: one does not run while a machine is held still, the other can be set.
        written = (time.monotonic(), time.time())
        connection.request("POST", "/render", body=body, headers={"Content-Type": "application/json", "Authorization": f"Bearer {signed}"})
        answer = connection.getresponse()
        answered = max(time.monotonic() - written[0], time.time() - written[1])
        kind = (answer.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if answer.status == 200 and kind == "application/pdf":
            written_bytes = 0
            with out.open("wb") as handle:
                while piece := answer.read(1 << 16):
                    written_bytes += handle.write(piece)
                    if written_bytes > MAX_PDF_BYTES:
                        return "too-large"
            return None if is_pdf(out) else "internal"  # our renderer sends a PDF or says a code
        ours = False  # a JSON answer that names a code speaks our renderer's protocol, whoever sent it
        if kind == "application/json" and answer.status in (422, 500, 503):
            try:
                said = json.loads(answer.read(4096))
            except (ValueError, RecursionError):
                said = None
            code = said.get("code") if isinstance(said, dict) else None
            ours = isinstance(code, str)
            if answer.status == 503 and code == "busy":
                return _BUSY
            if answer.status != 503 and code in CODES:
                return code
        if answer.status == 429:
            return _NO_ROOM  # Google's front end: no instance free right now, and the request was handed to none
        if answer.status == 503 and not ours and answered < NOT_BEGUN_SECONDS:
            # The front end's own 503, at once: the instance it chose had ended (one job per container life) and
            # nothing took the request, or something did and is still holding the address back. No page was begun.
            return _GONE
        # An answer, and not our renderer's: the front end's own page (a 502, a 500, a 503 that took its time),
        # or something we do not know. A renderer may have begun on the page, so the job ends here; but nothing
        # says the address is at fault, so the words are ours ("failed on our side"), never "check the address".
        return "internal"
    except (OSError, http.client.HTTPException, ValueError, RecursionError):
        # No answer, or half of one: the connection was dropped, or the renderer died with the page in hand (a
        # page that eats its memory does that). The job ends here too, however soon, and this one is "couldn't load".
        return "unreachable"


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

    Raises ConversionError with the renderer's code, `unreachable` when it died or hung up, `internal` when
    something that is not our renderer answered, `timeout` when it took longer than `wait` or had no room for
    that long. `check` is called every `poll` seconds and may raise (Cancel): the connection is then dropped,
    which is how the renderer learns of it. `begun()` is called once, just before the first send: from then on
    the job is never run by another attempt of the worker. A failure before that (no token) is a fault of ours
    and is raised as it is. Every send shares the one `wait`; `pause` is the first pause between two of them.
    """
    signed = token(url)
    parts = urlsplit(url)
    connect = http.client.HTTPSConnection if parts.scheme == "https" else http.client.HTTPConnection
    body = json.dumps({"address": address, "options": dict(options)}).encode()
    begun()
    started = time.monotonic()
    deadline = started + wait
    code: str | None = "timeout"
    asked = dict.fromkeys(_NOT_BEGUN, 0)  # how often each proof that no page was begun came back
    sends, ended = 0, "stopped"
    try:
        while True:
            sends += 1
            result: list[str | None] = []
            connection = connect(parts.hostname, parts.port, timeout=max(1.0, deadline - time.monotonic()))
            thread = threading.Thread(target=lambda c=connection, r=result: r.append(_send(c, body, signed, out)), name="render-call", daemon=True)
            thread.start()
            try:
                while thread.is_alive():
                    left = deadline - time.monotonic()
                    if left <= 0:
                        ended = "timeout"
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
            if code not in _NOT_BEGUN:
                break
            asked[code] += 1
            if asked[_NOT_THERE] >= TRIES:
                break
            # No page was begun: ask again, a little later each time (a fresh container is on its way), until
            # the wait is over. Never a sleep through a Cancel: the check runs first and in every slice.
            rest = min(pause * min(2 ** (sum(asked.values()) - 1), PAUSE_GROWTH), deadline - time.monotonic())
            if rest <= 0:
                break
            until = time.monotonic() + rest
            while True:
                check()
                left = until - time.monotonic()
                if left <= 0:
                    break
                time.sleep(min(poll, left))
        # Still no room when the wait was over: "try again in a moment". Still nobody to connect to: it could not be loaded.
        ended = "done" if code is None else "unreachable" if code == _NOT_THERE else "timeout" if code in _NOT_BEGUN else code
    finally:
        # One line a call, numbers and our own words only: how often it was asked again and why. Never the address.
        log.info(json.dumps({"message": "render-call", "ended": ended, "sends": sends, **asked, "ms": round((time.monotonic() - started) * 1000)}))
    if code is not None:
        raise ConversionError(ended)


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
