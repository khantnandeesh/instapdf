"""The door: the only way out for the Chromium of an address job (docs/specs/f14-html-to-pdf.md §3.2, §3.3).

A small forward proxy on a loopback port, started for one job. Chromium is told to send every
request to it and to resolve no name itself, so what a page may reach is decided here, once per
connection, on the address the connection is opened to and never on the text of the request:

- the host is a name or a number. A number in any spelling a socket would take is read the way a
  socket reads it. A name is refused outright when it is a private kind of name, and otherwise looked
  up once, IPv4 only, as a full name; every answer must be public, and the connection goes to the
  answer that was checked, by number. Nobody looks the name up a second time.
- public means two tables agree: Python's own (`is_global`) and the list below.
- port 80 for a plain request and 443 for a tunnel, nothing else.
- a plain connection carries one request; a tunnel is counted by bytes and time.
- a refusal is never a page. A tunnel that is refused is answered 403 (Chromium then fails that load). A
  plain request that is refused, or whose site is not there, is hung up on with no answer at all: an
  answer would be a document to Chromium, empty but real, and a page that was sent on to a private
  address would be printed as a blank sheet instead of failing.
- a job may also name hosts to skip (`skip`: the consent services a cookie notice is drawn from, §4.1). Such a
  host is turned away the same way, before any lookup, and counted apart (`skipped`): it is not one of the
  refusals above, which say that a page reached for something private.

Standard library only. The numbers in `Door.stats` are all that leaves; the one thing ever logged is that
a connection ended in an exception nobody expected, as the kind of the exception and nothing else.
"""

import ipaddress
import json
import logging
import re
import select
import socket
import socketserver
import sys
import threading
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass

REFUSED_NETWORKS = tuple(
    ipaddress.IPv4Network(block)
    for block in (
        "0.0.0.0/8",
        "10.0.0.0/8",
        "100.64.0.0/10",  # carrier-grade NAT
        "127.0.0.0/8",
        "169.254.0.0/16",  # link-local: the cloud metadata address
        "172.16.0.0/12",
        "192.0.0.0/24",
        "192.0.2.0/24",
        "192.88.99.0/24",
        "192.168.0.0/16",
        "198.18.0.0/15",
        "198.51.100.0/24",
        "203.0.113.0/24",
        "224.0.0.0/4",
        "240.0.0.0/4",
    )
)
REFUSED_NAME_ENDINGS = (".localhost", ".local", ".internal")


def python_says_public(ip: ipaddress.IPv4Address) -> bool:
    return ip.is_global


def list_says_public(ip: ipaddress.IPv4Address) -> bool:
    return not any(ip in network for network in REFUSED_NETWORKS)


def is_public(ip: ipaddress.IPv4Address) -> bool:
    """Both tables must say so: a change in either cannot open the door alone."""
    return python_says_public(ip) and list_says_public(ip)


def resolve_ipv4(name: str) -> list[str]:
    """Every IPv4 answer for `name`, which ends in a dot: the container's search list adds nothing. Empty when there is none."""
    try:
        found = socket.getaddrinfo(name, None, family=socket.AF_INET, type=socket.SOCK_STREAM)
    except (OSError, UnicodeError):
        return []
    return list(dict.fromkeys(entry[4][0] for entry in found))


# A host name as the door will look one up: lower-case labels with a dot between them. Also what one of our own
# names must look like to be taken from the `SITE_HOSTS` setting (app/render.py).
HOST_NAME = re.compile(r"(?!-)[a-z0-9_-]{1,63}(?<!-)(\.(?!-)[a-z0-9_-]{1,63}(?<!-))+")


def private_name(host: str, own_hosts: Sequence[str] = ()) -> bool:
    """True for a name that is refused before any lookup. `host` is lower case, without a closing dot."""
    if host == "localhost" or "." not in host or host.endswith(REFUSED_NAME_ENDINGS):
        return True
    return any(host == own or host.endswith("." + own) for own in own_hosts if own)


@dataclass(frozen=True)
class Verdict:
    """Where a connection may go: `ip` to connect to, or why not (`blocked`, or `unresolved`: no public IPv4 answer exists)."""

    ip: str | None
    refusal: str | None = None


BLOCKED, UNRESOLVED = Verdict(None, "blocked"), Verdict(None, "unresolved")


def decide(
    host: str,
    resolve: Callable[[str], list[str]] = resolve_ipv4,
    allowed: Callable[[ipaddress.IPv4Address], bool] = is_public,
    own_hosts: Sequence[str] = (),
) -> Verdict:
    """The rule, as a pure function of the host, the resolver and the table."""
    host = host.lower()
    if host.endswith("."):
        host = host[:-1]
    if not host or not host.isascii() or host.startswith("[") or ":" in host:
        return BLOCKED  # nothing, a spelling no socket takes, or IPv6 (not in this version)
    try:
        # Every numeric spelling a socket would accept (`2130706433`, `0x7f.1`, `0177.0.0.1`, `127.1`), read as the socket reads it.
        number = ipaddress.IPv4Address(socket.inet_aton(host))
    except OSError:
        number = None
    if number is not None:
        return Verdict(str(number)) if allowed(number) else BLOCKED
    if private_name(host, own_hosts) or not HOST_NAME.fullmatch(host):
        return BLOCKED
    answers = resolve(host + ".")  # once: this answer is the one connected to
    if not answers:
        return UNRESOLVED
    try:
        numbers = [ipaddress.IPv4Address(answer) for answer in answers]
    except ValueError:
        return BLOCKED
    # One private answer among public ones refuses the name: we would otherwise be picking for the attacker.
    return Verdict(str(numbers[0])) if all(allowed(number) for number in numbers) else BLOCKED


@dataclass(frozen=True)
class Limits:
    fetched_bytes: int = 60 * 1024 * 1024
    sent_bytes: int = 2 * 1024 * 1024
    connections: int = 500
    at_once: int = 32
    connect_seconds: float = 5.0
    silence_seconds: float = 10.0
    head_bytes: int = 16 * 1024


_TOKEN = r"[!#$%&'*+.^_`|~0-9A-Za-z-]+"
_REQUEST_LINE = re.compile(rb"(GET|HEAD|POST|PUT|DELETE|OPTIONS|PATCH|CONNECT) ([\x21-\x7e]+) HTTP/1\.[01]")
_HEADER = re.compile(rb"(" + _TOKEN.encode() + rb"):[ \t]*([\x20-\x7e\x80-\xff\t]*)")
_AUTHORITY = re.compile(r"([^:@/\[\]\s]+)(?::([0-9]{1,5}))?")
# Never passed on: they speak to the proxy, or keep a connection open for a second request.
_DROPPED = frozenset({b"connection", b"proxy-connection", b"proxy-authorization", b"keep-alive", b"upgrade", b"te", b"trailer"})
_RESPONSE_HEAD_BYTES = 64 * 1024
_SAID_ON_A_PLAIN_CONNECTION = frozenset({400, 411, 431})


class _Refused(Exception):
    def __init__(self, status: int, counted: bool = False) -> None:
        self.status, self.counted = status, counted


_REASONS = {400: "Bad Request", 403: "Forbidden", 411: "Length Required", 431: "Request Header Fields Too Large", 502: "Bad Gateway", 504: "Gateway Timeout"}


def _answer(status: int) -> bytes:
    return f"HTTP/1.1 {status} {_REASONS[status]}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".encode()


def _authority(text: str, default_port: int) -> tuple[str, int]:
    if text.startswith("["):
        raise _Refused(403, counted=True)  # an IPv6 number: not in this version
    found = _AUTHORITY.fullmatch(text)
    if not found:
        raise _Refused(400)
    return found[1], int(found[2]) if found[2] else default_port


log = logging.getLogger("render")


def fault_line(where: str, kind: type | None) -> str:
    """The log line for an exception nobody expected: our own name for the place and the exception's class. Never
    its text and never a traceback: either can quote a request, a host or a page."""
    return json.dumps({"message": "fault", "severity": "ERROR", "where": where, "kind": kind.__name__ if kind else None})


class _Server(socketserver.ThreadingTCPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 128
    door: "Door"

    def handle_error(self, request, client_address) -> None:
        log.error(fault_line("door", sys.exc_info()[0]))  # the default prints a traceback


class _Handler(socketserver.BaseRequestHandler):
    server: _Server

    def handle(self) -> None:
        self.server.door._serve(self.request)


class Door:
    """One job's proxy. `start()` gives the port; `shut()` ends it: no new connection, and the open ones closed."""

    def __init__(
        self,
        *,
        resolve: Callable[[str], list[str]] = resolve_ipv4,
        allowed: Callable[[ipaddress.IPv4Address], bool] = is_public,
        own_hosts: Sequence[str] = (),
        limits: Limits = Limits(),
        ports: Mapping[int, int] | None = None,
        rule: Callable[[str], Verdict] | None = None,
        skip: Callable[[str], bool] | None = None,
    ) -> None:
        """`skip(host)` is True for a host this job leaves out (app/consent_hosts.py); None skips nothing.

        `ports` and `rule` are for tests: the port really connected to for 80 and for 443 (a test site cannot
        listen on those), and the whole rule handed in, so a control can run with it open."""
        self._rule = rule or (lambda host: decide(host, resolve, allowed, tuple(own_hosts)))
        self._skip = skip
        self.limits = limits
        self._ports = dict(ports or {})
        self._lock = threading.Lock()
        self._slots = threading.BoundedSemaphore(limits.at_once)
        self._open: set[socket.socket] = set()
        self._server: _Server | None = None
        self._thread: threading.Thread | None = None
        self._shut = False
        self._last = time.monotonic()
        self.connections = 0  # requests Chromium brought, allowed or not
        self.refusals = 0  # of those, how many the rule refused
        self.skipped = 0  # and how many were for a host this job skips: not a refusal
        self.fetched = 0  # bytes from the internet
        self.sent = 0  # bytes to the internet
        self.over: str | None = None  # the limit a job went past: "fetched", "sent" or "connections"

    # --- life ---

    def start(self) -> int:
        self._server = _Server(("127.0.0.1", 0), _Handler)
        self._server.door = self
        self._thread = threading.Thread(target=self._server.serve_forever, kwargs={"poll_interval": 0.05}, name="door", daemon=True)
        self._thread.start()
        return self._server.server_address[1]

    def shut(self) -> None:
        """No new connection is taken and every open one is closed. Safe to call twice."""
        with self._lock:
            already, self._shut = self._shut, True
            held = list(self._open)
        for held_socket in held:
            _close(held_socket)
        if already or self._server is None:
            return
        self._server.shutdown()
        self._server.server_close()
        if self._thread:
            self._thread.join(2)

    def quiet_for(self) -> float:
        """Seconds since the door last carried a byte or took a connection."""
        with self._lock:
            return time.monotonic() - self._last

    @property
    def stats(self) -> dict[str, int]:
        with self._lock:
            return {"connections": self.connections, "refusals": self.refusals, "skipped": self.skipped, "fetched": self.fetched, "sent": self.sent}

    # --- counting ---

    def _hold(self, held: socket.socket) -> None:
        with self._lock:
            if self._shut:
                _close(held)
                raise _Refused(502)
            self._open.add(held)

    def _count(self, fetched: int = 0, sent: int = 0) -> None:
        """Count carried bytes. Past a limit the whole door shuts: the job fails, it is not printed with holes."""
        with self._lock:
            self.fetched += fetched
            self.sent += sent
            self._last = time.monotonic()
            over = "fetched" if self.fetched > self.limits.fetched_bytes else "sent" if self.sent > self.limits.sent_bytes else None
            if over and self.over is None:
                self.over = over
        if over:
            self._shut_from_inside()
            raise _Refused(502)

    def _shut_from_inside(self) -> None:
        # `shut` joins the accepting thread, which a handler must not wait for while it is being torn down itself.
        threading.Thread(target=self.shut, name="door-shut", daemon=True).start()

    # --- one connection from Chromium ---

    def _serve(self, client: socket.socket) -> None:
        upstream = None
        tunnel = False
        try:
            self._hold(client)
            with self._lock:
                self.connections += 1
                self._last = time.monotonic()
                over = self.connections > self.limits.connections
                if over and self.over is None:
                    self.over = "connections"
            if over:
                self._shut_from_inside()
                return
            client.settimeout(self.limits.silence_seconds)
            head, rest = self._read_head(client, self.limits.head_bytes)
            lines = head.split(b"\r\n")
            if b"\r" in head.replace(b"\r\n", b"") or b"\n" in head.replace(b"\r\n", b""):
                raise _Refused(400)
            line = _REQUEST_LINE.fullmatch(lines[0])
            if not line:
                raise _Refused(400)
            method, target = line[1], line[2].decode("ascii")
            tunnel = method == b"CONNECT"
            headers = []
            for raw in lines[1:]:
                header = _HEADER.fullmatch(raw)
                if not header:
                    raise _Refused(400)  # also a folded line, which hides a header from one reader and not another
                headers.append((header[1], header[2]))
            names = [name.lower() for name, _ in headers]
            if b"metadata-flavor" in names:
                raise _Refused(403, counted=True)
            if names.count(b"host") > 1 or names.count(b"content-length") > 1:
                raise _Refused(400)

            if tunnel:
                host, port = _authority(target, 443)
                if port != 443:
                    raise _Refused(403, counted=True)
                with self._slots:
                    upstream = self._connect(host, 443)
                    client.sendall(b"HTTP/1.1 200 Connection established\r\n\r\n")
                    if rest:
                        self._count(sent=len(rest))
                        upstream.sendall(rest)
                    self._relay(client, upstream, from_client=None)
                return

            if not target.lower().startswith("http://"):
                raise _Refused(400)
            # The host ends at the first "/" or "?", whichever comes first: `http://host?a=/b` asks for `/?a=/b`.
            rest_of_target = target[len("http://") :]
            cut = min((at for at in (rest_of_target.find("/"), rest_of_target.find("?")) if at >= 0), default=len(rest_of_target))
            authority, asked_for = rest_of_target[:cut], rest_of_target[cut:]
            host, port = _authority(authority, 80)
            if port != 80:
                raise _Refused(403, counted=True)
            if b"transfer-encoding" in names:
                raise _Refused(411)  # a body we cannot measure could hide a second request
            length = 0
            for name, value in headers:
                if name.lower() == b"content-length":
                    if not value.strip().isdigit():
                        raise _Refused(400)
                    length = int(value.strip())
                if name.lower() == b"host" and _authority(value.strip().decode("latin-1"), 80) != (host, 80):
                    raise _Refused(400)  # two readers of one request must not see two hosts
            origin_form = asked_for if asked_for.startswith("/") else "/" + asked_for
            kept = [name + b": " + value for name, value in headers if name.lower() not in _DROPPED]
            out = b"\r\n".join([method + b" " + origin_form.encode("ascii") + b" HTTP/1.1", *kept, b"Connection: close"]) + b"\r\n\r\n"
            with self._slots:
                upstream = self._connect(host, 80)
                self._count(sent=len(out))
                upstream.sendall(out)
                # The body: exactly as many bytes as the request said. Anything after it is a second request and goes nowhere.
                body = rest[:length]
                if body:
                    self._count(sent=len(body))
                    upstream.sendall(body)
                left = self._send_body(client, upstream, length - len(body))
                self._send_response_head(client, upstream)
                self._relay(client, upstream, from_client=left)
        except _Refused as refused:
            if refused.counted:
                with self._lock:
                    self.refusals += 1
            # A request we could not read is told so. A refusal and a site that is not there are an answer only
            # to a tunnel; on a plain connection they are a hang-up (see the top of this file).
            if tunnel or refused.status in _SAID_ON_A_PLAIN_CONNECTION:
                try:
                    client.sendall(_answer(refused.status))
                except OSError:
                    pass
        except (OSError, ValueError):
            pass  # a side hung up, or the door shut and closed the sockets under us
        finally:
            for held in (client, upstream):
                if held is not None:
                    with self._lock:
                        self._open.discard(held)
                    _close(held)

    def _read_head(self, source: socket.socket, limit: int) -> tuple[bytes, bytes]:
        """The bytes up to the empty line, and whatever came with them after it."""
        data = b""
        while b"\r\n\r\n" not in data:
            if len(data) > limit:
                raise _Refused(431)
            piece = source.recv(4096)
            if not piece:
                raise OSError("closed before the head ended")
            data += piece
        head, _, rest = data.partition(b"\r\n\r\n")
        if len(head) > limit:
            raise _Refused(431)
        return head, rest

    def _connect(self, host: str, port: int) -> socket.socket:
        if self._skip is not None and self._skip(host):
            # Left out, not refused: nothing is looked up or connected, and Chromium is told what it is told for
            # any subresource it may not have (403 to a tunnel, a hang-up on a plain request).
            with self._lock:
                self.skipped += 1
            raise _Refused(403)
        verdict = self._rule(host)
        if verdict.ip is None:
            raise _Refused(403 if verdict.refusal == "blocked" else 502, counted=verdict.refusal == "blocked")
        with self._lock:
            if self._shut:
                raise _Refused(502)
        upstream = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self._hold(upstream)
        upstream.settimeout(self.limits.connect_seconds)
        try:
            # By number, to the answer that was checked. Nothing resolves again.
            upstream.connect((verdict.ip, self._ports.get(port, port)))
        except TimeoutError:
            raise _Refused(504) from None
        except OSError:
            raise _Refused(502) from None
        upstream.settimeout(self.limits.silence_seconds)
        return upstream

    def _send_body(self, client: socket.socket, upstream: socket.socket, left: int) -> int:
        """Carry the rest of a request's body (`left` bytes of it are still to come) until it is whole or the site
        starts to answer, whichever is first. Returns how many bytes of it are still to come."""
        while left > 0:
            ready, _, _ = select.select([client, upstream], [], [], self.limits.silence_seconds)
            if not ready:
                raise _Refused(504)
            if upstream in ready:
                break  # an early answer (the site will not take the body): pass it on
            piece = client.recv(min(65536, left))
            if not piece:
                raise OSError("closed before the body ended")
            self._count(sent=len(piece))
            upstream.sendall(piece)
            left -= len(piece)
        return left

    def _send_response_head(self, client: socket.socket, upstream: socket.socket) -> None:
        """Pass the answer's head on with `Connection: close`, so Chromium sends this connection nothing more."""
        data = b""
        while True:
            while b"\r\n\r\n" not in data:
                if len(data) > _RESPONSE_HEAD_BYTES:
                    raise _Refused(502)
                piece = upstream.recv(4096)
                if not piece:
                    raise _Refused(502)
                self._count(fetched=len(piece))
                data += piece
            head, _, rest = data.partition(b"\r\n\r\n")
            lines = head.split(b"\r\n")
            status = lines[0].split(b" ")
            # 407 would have Chromium ask for a proxy password: the door never asks for one. 101 would turn a
            # checked request into a stream the door no longer reads (a WebSocket goes through a tunnel instead).
            if len(status) < 2 or not status[0].startswith(b"HTTP/1.") or status[1] in (b"407", b"101"):
                raise _Refused(502)
            if not status[1].startswith(b"1"):
                break
            data = rest  # 100 Continue, 103 Early Hints: not the answer; the real one follows
        kept = [line for line in lines[1:] if line.split(b":", 1)[0].strip().lower() not in _DROPPED | {b"proxy-authenticate"}]
        client.sendall(b"\r\n".join([lines[0], *kept, b"Connection: close"]) + b"\r\n\r\n" + rest)

    def _relay(self, client: socket.socket, upstream: socket.socket, from_client: int | None) -> None:
        """Carry bytes both ways until one side ends or says nothing for too long. `from_client`: how many more bytes
        the client may send (a plain request's body), or None for a tunnel, which is bounded by the job's total."""
        pair = {client: upstream, upstream: client}
        while True:
            ready, _, _ = select.select([client, upstream], [], [], self.limits.silence_seconds)
            if not ready:
                return  # silence
            for source in ready:
                piece = source.recv(65536)
                if not piece:
                    return
                if source is client:
                    if from_client is not None:
                        piece = piece[:from_client]
                        from_client -= len(piece)
                        if not piece:
                            continue  # past the body: a second request, which goes nowhere
                    self._count(sent=len(piece))
                else:
                    self._count(fetched=len(piece))
                pair[source].sendall(piece)


def _close(held: socket.socket) -> None:
    try:
        held.shutdown(socket.SHUT_RDWR)
    except OSError:
        pass
    try:
        held.close()
    except OSError:
        pass
