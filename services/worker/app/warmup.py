"""The warm-up: each toolchain's first start, paid when the container starts and not by the first job.

LibreOffice and Chromium are slow the first time they run in a new container (their files are read
in for the first time), and the Google clients are slow to import. So, once per container and
side by side: every converter converts its own `sample` through the very code a job uses (the same
profile set-up, arguments and environment), and the clients are imported. `/health` answers 503
until that is over, and Cloud Run sends an instance no request before its startup probe passes: a
job never runs beside the warm-up, and waits for no more of it than it would have paid itself. The
web app's wake call (docs/specs/f14-word-to-pdf.md §4) starts the container before the job is there.

What it never does: touch the job store or the bucket (it has neither), keep a process (the
converters' runner kills the whole process group and waits for it), leave a file (its directory is
removed with everything in it), or hold the service up (it stops itself at `limit`, and `/health`
stops waiting for it at `gate` whatever it is doing).
"""

import json
import logging
import tempfile
import threading
import time
from collections.abc import Callable, Mapping
from pathlib import Path

from .converters import CONVERTERS, Converter

# Side by side on a starting container the parts took 6.6 to 9.7 s on staging (6 Dec 2026, in
# docs/evals/f14-word-to-pdf.md), so 10 s left no room; a part still going after this long is
# stopped at its next check (the converters check every 2 s).
LIMIT_SECONDS = 20.0
# `/health` turns ready after this long whatever a part is doing: the limit, the last check and the kill.
GATE_SECONDS = 25.0

log = logging.getLogger("worker")


class _Over(Exception):
    """The warm-up has had its time."""


def _import_clients() -> None:
    from . import gcp  # noqa: F401 - loaded here so the first job does not wait for the import


class Warmup:
    def __init__(
        self,
        converters: Mapping[str, Converter] = CONVERTERS,
        extra: Mapping[str, Callable[[], None]] | None = None,
        limit: float = LIMIT_SECONDS,
        gate: float = GATE_SECONDS,
    ) -> None:
        self._parts: dict[str, Callable[[], None]] = {
            **{name: (lambda converter=converter: self._convert(converter)) for name, converter in converters.items()},
            **({"clients": _import_clients} if extra is None else extra),
        }
        self._limit, self._gate = limit, gate
        self._started: float | None = None
        self._threads: list[threading.Thread] = []

    def start(self) -> None:
        """Start every part on a thread of its own. Returns at once; a second call does nothing."""
        if self._started is not None:
            return
        self._started = time.monotonic()
        for name, part in self._parts.items():
            thread = threading.Thread(target=self._run, args=(name, part), name=f"warm-{name}", daemon=True)
            self._threads.append(thread)
            thread.start()

    def ready(self) -> bool:
        """True once every part has ended, or the gate's time is up. Never started counts as ready."""
        if self._started is None:
            return True
        return time.monotonic() - self._started >= self._gate or not any(t.is_alive() for t in self._threads)

    def wait(self, timeout: float) -> bool:
        """Wait for every part to end (tests). True when they all have."""
        until = time.monotonic() + timeout
        for thread in self._threads:
            thread.join(max(0.0, until - time.monotonic()))
        return not any(t.is_alive() for t in self._threads)

    def _check(self) -> None:
        if self._started is not None and time.monotonic() - self._started > self._limit:
            raise _Over

    def _convert(self, converter: Converter) -> None:
        with tempfile.TemporaryDirectory(prefix="warm-") as tmp:
            workdir = Path(tmp)
            src = workdir / "input"
            src.write_bytes(converter.sample)
            converter.convert(src, workdir, self._check, {})

    def _run(self, name: str, part: Callable[[], None]) -> None:
        began = time.monotonic()
        try:
            part()
            fault = None
        except Exception as error:  # a warm-up that fails changes nothing: the first job starts cold, as before
            fault = type(error).__name__
        # A failed part is a warning: the container serves, but its first job starts cold.
        log.log(
            logging.INFO if fault is None else logging.WARNING,
            json.dumps(
                {
                    "message": "warm",
                    "severity": "INFO" if fault is None else "WARNING",
                    "part": name,
                    "ok": fault is None,
                    "fault": fault,
                    "ms": round((time.monotonic() - began) * 1000),
                }
            ),
        )
