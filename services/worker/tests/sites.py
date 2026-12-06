"""Test sites for the door and the renderer (docs/specs/f14-html-to-pdf.md §3.6). Nothing here leaves the machine.

A "public" site listens on 127.0.0.2 and a "private" one (the canary) on 127.0.0.1, on the same port number,
and the rule is handed to the door so a test can say which is which: `closed_rule` is the real rule with a
table that calls 127.0.0.2 public and a resolver that is a dictionary; `open_rule` lets everything through,
which is every refusal test's control. The door is told that port 80 is the sites' port (`ports`), because a
test cannot listen on 80.
"""

import ipaddress
import socket
import ssl
import subprocess
import threading
import time
from collections.abc import Callable, Mapping
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from app.door import Verdict, decide

PUBLIC, PRIVATE = "127.0.0.2", "127.0.0.1"
NAMES = {"site.test.": [PUBLIC], "canary.test.": [PRIVATE], "both.test.": [PUBLIC, PRIVATE], "six.test.": []}

Answer = bytes | tuple[int, Mapping[str, str], bytes] | Callable[["_Handler"], None]


def resolver(names: Mapping[str, list[str]] = NAMES, asked: list[str] | None = None) -> Callable[[str], list[str]]:
    def resolve(name: str) -> list[str]:
        if asked is not None:
            asked.append(name)
        return list(names.get(name, []))

    return resolve


def closed_rule(host: str) -> Verdict:
    """The real rule, where 127.0.0.2 stands for the public internet and the names are NAMES."""
    return decide(host, resolver(), lambda ip: str(ip) == PUBLIC)


def open_rule(host: str) -> Verdict:
    """The control: no rule at all. Every spelling goes where a socket would take it; `localhost` and the test names resolve."""
    host = host.lower().rstrip(".")
    if host in ("localhost", "canary.test"):
        return Verdict(PRIVATE)
    if host in ("site.test", "both.test"):
        return Verdict(PUBLIC)
    try:
        return Verdict(str(ipaddress.IPv4Address(socket.inet_aton(host))))
    except OSError:
        return Verdict(None, "unresolved")


class Site(ThreadingHTTPServer):
    """An HTTP site on a loopback address. `pages` maps a path to its answer; every request is kept in `heard`.

    With `icons_apart` (the public site of a `Pair`), a request for `/favicon.ico` is answered 404 and counted in
    `icons` instead: a full Chrome asks every site it shows for one and the headless shell never does, and both must
    pass the same tests. The canary keeps them in `heard`: nothing at all may reach it.
    """

    daemon_threads = True
    allow_reuse_address = True
    # As many callers may wait to be taken as the door lets through at once in any test (64). `socketserver` asks
    # for 5: past that the kernel drops the last step of a connection's opening and offers it again a second
    # later, so one load in a burst of hundreds was heard after its job had ended, or never (the door had sent
    # it; the site had not yet taken the caller). That is a slow test site, and not something a page did.
    request_queue_size = 128

    def __init__(
        self, ip: str, pages: Mapping[str, Answer] | None = None, port: int = 0, default: Answer | None = None, tls: tuple[Path, Path] | None = None
    ) -> None:
        self.pages, self.default = dict(pages or {}), default
        self.heard: list[tuple[str, str, dict[str, str], bytes]] = []  # method, path with query, headers, body
        self.icons_apart, self.icons = False, 0
        self._lock = threading.Lock()
        super().__init__((ip, port), _Handler)
        if tls:
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.load_cert_chain(*tls)
            # The handshake happens on the handler's thread, so a caller that never finishes one holds nobody up.
            self.socket = context.wrap_socket(self.socket, server_side=True, do_handshake_on_connect=False)
        threading.Thread(target=self.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True).start()

    def handle_error(self, request, client_address) -> None:
        pass  # a caller that hung up in the middle of an answer: expected in these tests, and not worth a traceback

    @property
    def port(self) -> int:
        return self.server_address[1]

    def paths(self) -> list[str]:
        with self._lock:
            return [path for _, path, _, _ in self.heard]

    def close(self) -> None:
        time.sleep(0.2)  # what was on its way arrives
        self.shutdown()
        self.server_close()


class _Handler(BaseHTTPRequestHandler):
    server: Site
    protocol_version = "HTTP/1.1"

    def _any(self) -> None:
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else b""
        if self.server.icons_apart and self.path == "/favicon.ico" and "/favicon.ico" not in self.server.pages:
            with self.server._lock:
                self.server.icons += 1
            self.send_response(404)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        with self.server._lock:
            self.server.heard.append((self.command, self.path, dict(self.headers.items()), body))
        page = self.server.pages.get(self.path.split("?")[0], self.server.default)
        if callable(page):
            page(self)
            return
        status, headers, content = (404, {}, b"not here") if page is None else page if isinstance(page, tuple) else (200, {"Content-Type": "text/html; charset=utf-8"}, page)
        self.send_response(status)
        for name, value in headers.items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(content)

    do_GET = do_POST = do_HEAD = do_PUT = do_OPTIONS = _any  # noqa: N815 - the names http.server calls

    def log_message(self, *_args) -> None:
        pass


class Listener:
    """A bare TCP listener: counts connections and keeps what each one sent first. With `swallow` it goes on
    reading (and counting in `taken`) until the other side closes; without, it closes after the first piece."""

    def __init__(self, ip: str = PRIVATE, port: int = 0, swallow: bool = False) -> None:
        self.swallow, self.taken = swallow, 0
        self.socket = socket.create_server((ip, port))
        self.port = self.socket.getsockname()[1]
        self.connections = 0
        self.first: list[bytes] = []
        self._readers: list[threading.Thread] = []
        threading.Thread(target=self._accept, daemon=True).start()

    def _accept(self) -> None:
        while True:
            try:
                connection, _ = self.socket.accept()
            except OSError:
                return
            self.connections += 1
            reader = threading.Thread(target=self._read, args=(connection,), daemon=True)
            self._readers.append(reader)
            reader.start()

    def _read(self, connection: socket.socket) -> None:
        connection.settimeout(5 if self.swallow else 0.5)
        try:
            piece = connection.recv(4096)
            self.first.append(piece)
            while self.swallow and piece:
                self.taken += len(piece)
                piece = connection.recv(65536)
        except OSError:
            pass
        connection.close()

    def close(self) -> None:
        time.sleep(0.2)
        self.socket.close()
        for reader in list(self._readers):
            reader.join(1)


def _same_port(private, public):
    """The private listener on a port the system picks, and the public one on the same number of its own address.
    That number can be taken there already (some other socket of the machine's): then both are made again."""
    for _ in range(50):
        first = private()
        try:
            return first, public(first.port)
        except OSError:
            first.close()
    raise OSError("no port is free on both loopback addresses")


class Pair:
    """The public site and the canary, on one port number, and a bare listener that stands for the canary's port 443."""

    def __init__(
        self,
        pages: Mapping[str, Answer] | None = None,
        canary_pages: Mapping[str, Answer] | None = None,
        tls: tuple[Path, Path] | None = None,
        tls_pages: Mapping[str, Answer] | None = None,
    ) -> None:
        """With `tls` (a certificate and its key) the public site also answers https, on the port of the canary's bare listener."""
        self.canary, self.site = _same_port(
            lambda: Site(PRIVATE, canary_pages, default=(200, {"Content-Type": "text/plain", "Access-Control-Allow-Origin": "*"}, b"canary")),
            lambda port: Site(PUBLIC, pages, port, default=(200, {"Content-Type": "text/plain"}, b"public")),
        )
        self.tls_canary, self.tls_site = _same_port(
            lambda: Listener(PRIVATE),
            lambda port: Site(PUBLIC, tls_pages, port, default=(200, {"Content-Type": "text/plain"}, b"public"), tls=tls) if tls else None,
        )
        self.site.icons_apart = True
        if self.tls_site:
            self.tls_site.icons_apart = True
        self.ports = {80: self.site.port, 443: self.tls_canary.port}

    def close(self) -> None:
        for part in (self.site, self.canary, self.tls_canary, self.tls_site):
            if part:
                part.close()

    def __enter__(self) -> "Pair":
        return self

    def __exit__(self, *_exc) -> None:
        self.close()


def make_certificate(folder: Path, name: str = "site.test") -> tuple[Path, Path]:
    """A certificate that `name` signed for itself, and its key: what a site with a bad certificate shows.

    Made by the `openssl` program (on every CI runner and in Debian's base), so the tests need no package for it.
    """
    cert_file, key_file = folder / "cert.pem", folder / "key.pem"
    subprocess.run(  # noqa: S603 - a fixed argument list
        ["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "30", "-subj", f"/CN={name}",
         "-addext", f"subjectAltName=DNS:{name},IP:{PUBLIC}", "-keyout", str(key_file), "-out", str(cert_file)],  # fmt: skip
        check=True,
        capture_output=True,
        timeout=30,
    )
    return cert_file, key_file
