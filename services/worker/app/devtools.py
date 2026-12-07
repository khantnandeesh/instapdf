"""A small client for Chromium's DevTools protocol over `--remote-debugging-pipe`.

Each message is one JSON object followed by a zero byte, in both directions. No port is
opened: the only way to talk to the browser is the pair of pipes its parent holds
(`proc.converse`). Standard library only.
"""

import json
from collections.abc import Callable, Collection

from .proc import Pipe

# No single answer comes near this (a printed PDF is read back in pieces of READ_BYTES).
MAX_MESSAGE_BYTES = 16 * 1024 * 1024
MAX_KEPT_EVENTS = 1000
CRASHED = "Inspector.targetCrashed"
READ_BYTES = 1024 * 1024


class DevToolsError(Exception):
    """The browser refused a command, or said something that is not the protocol."""


Reflex = Callable[[str, dict], tuple[str, dict] | None]


class DevTools:
    def __init__(self, pipe: Pipe, allowed: Collection[str], reflex: Reflex | None = None) -> None:
        """`allowed` is every method this client will ever send; anything else is a bug and is not sent.

        `reflex(method, params)` is asked about each event as it is read, and may name one command to send
        back to that event's session at once (it must be in `allowed`). It is how a dialog is dismissed while
        another command is waiting for its answer. The command is fixed by us; nothing of the event is run
        or passed on, and the command's own answer is dropped.
        """
        self._pipe = pipe
        self._allowed = frozenset(allowed)
        self._reflex = reflex
        self._buffer = bytearray()
        self._scanned = 0  # the buffer holds no zero byte before this place
        self._last_id = 0
        self._events: list[dict] = []  # those that came in ahead of the last command's answer

    def _next(self, until: float | None = None) -> dict:
        while True:
            end = self._buffer.find(b"\0", self._scanned)
            if end >= 0:
                break
            self._scanned = len(self._buffer)
            if self._scanned > MAX_MESSAGE_BYTES:
                raise DevToolsError("a message is too long")
            self._buffer += self._pipe.read() if until is None else self._pipe.read(until)
        raw = bytes(self._buffer[:end])
        del self._buffer[: end + 1]
        self._scanned = 0
        try:
            message = json.loads(raw)
        except ValueError:
            raise DevToolsError("not JSON") from None
        if not isinstance(message, dict):
            raise DevToolsError("not a message")
        if self._reflex is not None and "id" not in message:
            method, params, session = message.get("method"), message.get("params"), message.get("sessionId")
            if isinstance(method, str) and isinstance(params, dict) and (session is None or isinstance(session, str)):
                back = self._reflex(method, params)
                if back is not None:
                    self._send(back[0], back[1], session)
        return message

    def _send(self, method: str, params: dict | None, session: str | None) -> int:
        if method not in self._allowed:
            raise ValueError(f"{method} is not a method this client sends")  # our mistake, never the file's
        self._last_id += 1
        message: dict = {"id": self._last_id, "method": method, "params": params or {}}
        if session is not None:
            message["sessionId"] = session
        self._pipe.write(json.dumps(message, separators=(",", ":")).encode() + b"\0")
        return self._last_id

    def call(self, method: str, params: dict | None = None, session: str | None = None) -> dict:
        """Send one command and return its result.

        Events that arrive ahead of the answer are kept for `wait_for`, and those of earlier commands are dropped.
        """
        if method not in self._allowed:
            raise ValueError(f"{method} is not a method this client sends")  # our mistake, never the file's
        self._events.clear()
        mine = self._send(method, params, session)
        while True:
            answer = self._next()
            if answer.get("id") != mine:  # an event, or the answer to a reflex
                if answer.get("method") == CRASHED:
                    raise DevToolsError("the page crashed")  # no answer will come: say so now, not at the time limit
                if "method" in answer and len(self._events) < MAX_KEPT_EVENTS:
                    self._events.append(answer)
                continue
            if "error" in answer:
                raise DevToolsError(method)  # the browser's own words can quote the document: not kept
            result = answer.get("result")
            return result if isinstance(result, dict) else {}

    def wait_for(self, wanted: Callable[[str, dict], bool], session: str | None = None, until: float | None = None) -> dict:
        """The parameters of the first event of `session`, since the last command was sent, that `wanted(method, params)` accepts.

        With `until` (a `time.monotonic()` value), raises `proc.Late` when none came by then.
        """
        while True:
            event = self._events.pop(0) if self._events else self._next(until)
            method, params = event.get("method"), event.get("params")
            if isinstance(method, str) and isinstance(params, dict) and event.get("sessionId") == session and wanted(method, params):
                return params
