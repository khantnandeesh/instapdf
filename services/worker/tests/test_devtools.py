"""The DevTools client: messages framed by a zero byte, answers matched by id, events kept in order."""

import json

import pytest

from app import devtools
from app.devtools import DevTools, DevToolsError


class FakePipe:
    """Hands back `chunks` one read at a time, whatever was written."""

    def __init__(self, *chunks: bytes) -> None:
        self.chunks = list(chunks)
        self.written = b""

    def write(self, data: bytes) -> None:
        self.written += data

    def read(self) -> bytes:
        if not self.chunks:
            raise EOFError
        return self.chunks.pop(0)


def message(**fields) -> bytes:
    return json.dumps(fields).encode() + b"\0"


def test_a_command_is_one_json_object_and_a_zero_byte():
    pipe = FakePipe(message(id=1, result={"a": 1}), message(id=2, result={}))
    tools = DevTools(pipe, {"A.b", "C.d"})
    assert tools.call("A.b", {"x": "é"}) == {"a": 1}
    assert tools.call("C.d", session="S") == {}
    first, second, rest = pipe.written.split(b"\0")
    assert json.loads(first) == {"id": 1, "method": "A.b", "params": {"x": "é"}}
    assert json.loads(second) == {"id": 2, "method": "C.d", "params": {}, "sessionId": "S"}
    assert rest == b""


def test_an_answer_may_come_in_pieces_or_several_at_once():
    whole = message(method="E.one", params={}) + message(id=1, result={"text": "x" * 1000}) + message(method="E.two", params={"n": 2})
    pipe = FakePipe(*(whole[i : i + 7] for i in range(0, len(whole), 7)))
    tools = DevTools(pipe, {"A.b"})
    assert tools.call("A.b") == {"text": "x" * 1000}
    assert tools.wait_for(lambda method, params: method == "E.two") == {"n": 2}

    tools = DevTools(FakePipe(whole), {"A.b"})
    assert tools.call("A.b") == {"text": "x" * 1000}
    assert tools.wait_for(lambda method, params: method == "E.two") == {"n": 2}


def test_events_ahead_of_an_answer_are_kept_for_the_wait_and_older_ones_are_not():
    pipe = FakePipe(
        message(method="Page.old", params={}, sessionId="S"),
        message(id=1, result={}),
        message(method="Page.load", params={"n": 1}, sessionId="other"),
        message(method="Page.load", params={"n": 2}, sessionId="S"),
        message(id=2, result={}),
        message(method="Page.load", params={"n": 3}, sessionId="S"),
    )
    tools = DevTools(pipe, {"A.b"})
    tools.call("A.b")
    tools.call("A.b")
    seen = []

    def wanted(method, params):
        seen.append((method, params["n"] if params else None))
        return method == "Page.load"

    # Only its own session's, in the order they came, starting from the last command.
    assert tools.wait_for(wanted, "S") == {"n": 2}
    assert tools.wait_for(wanted, "S") == {"n": 3}
    assert seen == [("Page.load", 2), ("Page.load", 3)]


def test_a_refusal_an_answer_that_is_not_the_protocol_and_the_end_of_the_pipe():
    with pytest.raises(DevToolsError) as caught:
        DevTools(FakePipe(message(id=1, error={"message": "words from the page"})), {"A.b"}).call("A.b")
    assert "words from the page" not in str(caught.value)
    for junk in (b"not json\0", b"[1]\0", b"\xff\xfe\0"):
        with pytest.raises(DevToolsError):
            DevTools(FakePipe(junk), {"A.b"}).call("A.b")
    with pytest.raises(EOFError):
        DevTools(FakePipe(message(id=7, result={})), {"A.b"}).call("A.b")  # an answer to something else, then nothing
    assert DevTools(FakePipe(message(id=1, result=None)), {"A.b"}).call("A.b") == {}


def test_a_message_without_end_is_not_read_for_ever(monkeypatch):
    monkeypatch.setattr(devtools, "MAX_MESSAGE_BYTES", 1000)
    with pytest.raises(DevToolsError):
        DevTools(FakePipe(*[b"x" * 300] * 10), {"A.b"}).call("A.b")


def test_events_kept_are_bounded(monkeypatch):
    monkeypatch.setattr(devtools, "MAX_KEPT_EVENTS", 3)
    tools = DevTools(FakePipe(*[message(method="E.e", params={"n": n}) for n in range(10)], message(id=1, result={})), {"A.b"})
    tools.call("A.b")
    assert [event["params"]["n"] for event in tools._events] == [0, 1, 2]


def test_only_the_methods_it_was_given_are_sent():
    pipe = FakePipe()
    with pytest.raises(ValueError, match="Runtime.evaluate"):
        DevTools(pipe, {"A.b"}).call("Runtime.evaluate")
    assert pipe.written == b""


def test_a_crash_while_a_command_waits_is_an_error_at_once():
    # No answer follows a crashed page: without this the wait runs to the job's time limit.
    pipe = FakePipe(message(method="Inspector.targetCrashed", params={}, sessionId="S"), message(id=1, result={}))
    tools = DevTools(pipe, {"A.b"})
    with pytest.raises(DevToolsError):
        tools.call("A.b", session="S")
    assert len(pipe.chunks) == 1
