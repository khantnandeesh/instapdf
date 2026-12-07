"""The door (app/door.py): the rule as a pure function (AC-1869) and the proxy on its own, without Chromium (AC-1870).

Every refusal has its control: the same request with the rule open reaches the canary, so a pass means the
door refused it and not that the test could not see it arrive.
"""

import ipaddress
import json
import socket
import threading
import time
from pathlib import Path

import pytest

from app import consent_hosts
from app import door as door_module
from app.door import BLOCKED, REFUSED_NETWORKS, UNRESOLVED, Door, Limits, Verdict, decide, is_public, resolve_ipv4

from .sites import NAMES, PRIVATE, PUBLIC, Listener, Pair, Site, closed_rule, open_rule, resolver


def never(_name: str) -> list[str]:
    pytest.fail("a name was looked up")


# --- AC-1869: the rule ---


def test_the_list_is_the_specs():
    assert [str(network) for network in REFUSED_NETWORKS] == [
        "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24",
        "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4",
    ]  # fmt: skip


@pytest.mark.parametrize("network", REFUSED_NETWORKS, ids=str)
def test_every_listed_range_is_refused_from_its_first_address_to_its_last(network):
    for address in (network[0], network[1], network[network.num_addresses // 2], network[-2], network[-1]):
        assert decide(str(address), never) == BLOCKED, address
        assert not is_public(address)


@pytest.mark.parametrize(
    "address",
    [
        "1.0.0.0", "8.8.8.8", "9.255.255.255", "11.0.0.0", "100.63.255.255", "100.128.0.0", "126.255.255.255", "128.0.0.0", "169.253.255.255",
        "169.255.0.0", "172.15.255.255", "172.32.0.0", "192.0.1.0", "192.0.3.0", "192.88.98.255", "192.88.100.0", "192.167.255.255", "192.169.0.0",
        "198.17.255.255", "198.20.0.0", "198.51.99.255", "198.51.101.0", "203.0.112.255", "203.0.114.0", "223.255.255.255",
    ],
)  # fmt: skip
def test_the_address_on_either_side_of_a_range_is_public(address):
    assert decide(address, never) == Verdict(address)


def test_the_metadata_address_and_loopback_are_refused():
    for address in ("169.254.169.254", "169.254.170.2", "127.0.0.1", "127.255.255.254", "0.0.0.0", "255.255.255.255"):  # noqa: S104
        assert decide(address, never) == BLOCKED


@pytest.mark.parametrize("which", ["python_says_public", "list_says_public"])
def test_an_address_the_two_tables_disagree_on_is_refused(monkeypatch, which):
    """Either table saying no is a no: a change in one of them cannot open the door alone."""
    assert decide("8.8.8.8", never) == Verdict("8.8.8.8")
    monkeypatch.setattr(door_module, which, lambda ip: False)
    assert decide("8.8.8.8", never) == BLOCKED
    monkeypatch.setattr(door_module, which, lambda ip: True)  # and one table saying yes to everything opens nothing
    for address in ("127.0.0.1", "169.254.169.254", "10.0.0.1", "192.168.1.1"):
        assert decide(address, never) == BLOCKED


def test_a_real_address_the_tables_disagree_on():
    """192.0.0.9 (Port Control Protocol anycast): Python calls it global from 3.12.4 on, our list refuses the whole /24."""
    assert decide("192.0.0.9", never) == BLOCKED
    assert not door_module.list_says_public(ipaddress.IPv4Address("192.0.0.9"))


@pytest.mark.parametrize(
    "spelling",
    ["127.0.0.1", "2130706433", "0x7f000001", "0x7f.1", "0x7f.0.0.1", "0177.0.0.1", "017700000001", "127.1", "127.0.1", "127.0.0.1.", "0", "0.0.0.0", "0x0", "169.254.169.254", "0xa9fea9fe", "2852039166", "0251.0376.0251.0376", "169.254.43518"],
)  # fmt: skip
def test_every_spelling_of_a_private_number_is_refused(spelling):
    assert decide(spelling, never) == BLOCKED


def test_a_public_number_in_an_odd_spelling_is_connected_to_as_the_number_it_is():
    for spelling in ("8.8.8.8", "0x08080808", "134744072", "010.010.010.010", "8.8.2056", "8.8.8.8."):
        assert decide(spelling, never) == Verdict("8.8.8.8")


@pytest.mark.parametrize(
    "host",
    [
        "localhost", "LOCALHOST", "localhost.", "metadata", "intranet", "a.localhost", "printer.local", "metadata.google.internal", "x.y.internal",
        "METADATA.GOOGLE.INTERNAL.", "", ".", "[::1]", "::1", "[::ffff:127.0.0.1]", "[fd00::1]", "１２７.０.０.１", "exa mple.com", "a..b", "-a.com",
        "a_b@c.com", "exämple.com", "a.com/x", "berrypdf.com", "www.berrypdf.com", "deep.www.BerryPDF.com", "staging.example.run.app",
    ],
)  # fmt: skip
def test_private_and_impossible_names_are_refused_before_any_lookup(host):
    assert decide(host, never, own_hosts=("berrypdf.com", "staging.example.run.app")) == BLOCKED


def test_a_name_is_looked_up_once_as_a_full_name_and_the_answer_is_what_is_connected_to():
    asked: list[str] = []
    assert decide("Example.COM", resolver({"example.com.": ["93.184.216.34"]}, asked)) == Verdict("93.184.216.34")
    assert asked == ["example.com."]  # the closing dot: the container's search list adds nothing
    asked.clear()
    assert decide("example.com.", resolver({"example.com.": ["93.184.216.34", "93.184.216.35"]}, asked)) == Verdict("93.184.216.34")
    assert asked == ["example.com."]
    # Our own name's look-alike is somebody else's name.
    assert decide("notberrypdf.com", resolver({"notberrypdf.com.": ["8.8.4.4"]}), own_hosts=("berrypdf.com",)) == Verdict("8.8.4.4")


def test_the_lookup_is_ipv4_only(monkeypatch):
    seen = {}

    def getaddrinfo(host, port, family=0, type=0, *rest, **more):  # noqa: A002 - the name socket uses
        seen.update(host=host, family=family)
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 0)), (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 0))]

    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)
    assert resolve_ipv4("example.com.") == ["93.184.216.34"]
    assert seen == {"host": "example.com.", "family": socket.AF_INET}

    def fails(*args, **kwargs):
        raise socket.gaierror("no such name")

    monkeypatch.setattr(socket, "getaddrinfo", fails)
    assert resolve_ipv4("nowhere.example.") == []


def test_one_private_answer_among_public_ones_refuses_the_name():
    for answers in (["93.184.216.34", "127.0.0.1"], ["10.0.0.5", "93.184.216.34"], ["169.254.169.254"], ["93.184.216.34", "::1"], ["not an address"]):
        assert decide("mixed.example", resolver({"mixed.example.": answers})) == BLOCKED, answers


def test_a_name_with_no_ipv4_answer_fails_to_load():
    assert decide("six.example", resolver({"six.example.": []})) == UNRESOLVED
    assert decide("nowhere.example", resolver({})) == UNRESOLVED


# --- AC-1870: the door alone ---


class Opened:
    """A door in front of a `Pair` of sites, and a plain socket client for it."""

    def __init__(self, pair: Pair, rule=closed_rule, limits: Limits = Limits(), skip=None) -> None:
        self.door = Door(rule=rule, limits=limits, ports=pair.ports, skip=skip)
        self.port = self.door.start()

    def connect(self) -> socket.socket:
        client = socket.create_connection(("127.0.0.1", self.port), timeout=5)
        client.settimeout(5)
        return client

    def ask(self, request: bytes, more: bytes = b"") -> bytes:
        """Send `request` (and `more`, a moment later) and return everything that comes back until the door closes."""
        with self.connect() as client:
            client.sendall(request)
            if more:
                time.sleep(0.1)
                try:
                    client.sendall(more)
                except OSError:
                    pass
            return read_all(client)


def read_all(client: socket.socket) -> bytes:
    data = b""
    try:
        while piece := client.recv(65536):
            data += piece
    except OSError:
        pass
    return data


HUNG_UP = 0  # no answer at all: what a refused plain request gets, so that Chromium sees a failed load and not an empty page


def status(answer: bytes) -> int:
    """The status of the answer, or HUNG_UP when the door closed the connection without one."""
    if answer == b"":
        return HUNG_UP
    return int(answer.split(b" ", 2)[1]) if answer.startswith(b"HTTP/1.") else -1


def get(host: str, path: str = "/", extra: str = "") -> bytes:
    return f"GET http://{host}{path} HTTP/1.1\r\nHost: {host}\r\nUser-Agent: test\r\n{extra}\r\n".encode()


@pytest.fixture
def pair():
    with Pair({"/": b"<p>public page</p>", "/big": (200, {"Content-Type": "text/plain"}, b"x" * 50_000)}) as made:
        yield made


@pytest.fixture
def opened(pair):
    made = Opened(pair)
    yield made
    made.door.shut()


def test_a_plain_request_for_a_public_site_is_carried(pair, opened):
    answer = opened.ask(get("site.test"))
    assert status(answer) == 200 and answer.endswith(b"<p>public page</p>")
    assert pair.site.paths() == ["/"] and pair.canary.paths() == []
    assert opened.door.stats == {"connections": 1, "refusals": 0, "skipped": 0, "fetched": len(answer) - len(b"Connection: close\r\n"), "sent": opened.door.stats["sent"]}
    assert opened.door.stats["sent"] > 0


@pytest.mark.parametrize("host", ["127.0.0.1", "localhost", "canary.test", "2130706433", "0x7f.1", "0177.0.0.1", "127.1", "127.0.0.1.", "both.test", "[::1]", "169.254.169.254"])
@pytest.mark.parametrize("how", ["plain", "tunnel"])
def test_a_request_for_the_canary_is_refused_and_the_canary_hears_nothing(pair, opened, host, how):
    request = get(host, "/secret") if how == "plain" else f"CONNECT {host}:443 HTTP/1.1\r\nHost: {host}:443\r\n\r\n".encode()
    assert status(opened.ask(request, b"hello")) == (HUNG_UP if how == "plain" else 403)
    assert opened.door.stats["refusals"] == 1
    time.sleep(0.2)
    assert pair.canary.paths() == [] and pair.tls_canary.connections == 0 and pair.site.paths() == []


@pytest.mark.parametrize("host", ["127.0.0.1", "localhost", "canary.test", "2130706433", "0x7f.1", "0177.0.0.1", "127.1", "127.0.0.1."])
@pytest.mark.parametrize("how", ["plain", "tunnel"])
def test_control_with_the_rule_open_the_same_request_reaches_the_canary(pair, host, how):
    opened = Opened(pair, rule=open_rule)
    try:
        if how == "plain":
            assert status(opened.ask(get(host, "/secret"))) == 200
            assert pair.canary.paths() == ["/secret"]
        else:
            answer = opened.ask(f"CONNECT {host}:443 HTTP/1.1\r\nHost: {host}:443\r\n\r\n".encode(), b"hello")
            assert status(answer) == 200
            time.sleep(0.3)
            assert pair.tls_canary.connections == 1 and pair.tls_canary.first == [b"hello"]
    finally:
        opened.door.shut()


def rebinding():
    """A name whose answer is public the first time it is asked for and private ever after."""
    asked: list[str] = []

    def resolve(name: str) -> list[str]:
        asked.append(name)
        return [PUBLIC] if len(asked) == 1 else [PRIVATE]

    return resolve, asked


def test_a_name_that_changes_its_answer_never_reaches_the_canary(pair):
    """DNS rebinding: the answer that was checked is the answer connected to, so there is no second lookup to win."""
    resolve, asked = rebinding()
    door = Door(resolve=resolve, allowed=lambda ip: str(ip) == PUBLIC, ports=pair.ports)
    opened = Opened.__new__(Opened)
    opened.door, opened.port = door, door.start()
    try:
        assert status(opened.ask(get("rebind.test", "/first"))) == 200  # checked public, connected to that
        assert status(opened.ask(get("rebind.test", "/second"))) == HUNG_UP  # a new connection is a new check: now private
        assert status(opened.ask(get("rebind.test", "/third"))) == HUNG_UP
        assert door.stats["refusals"] == 2
        assert asked == ["rebind.test."] * 3  # once per connection
        assert pair.site.paths() == ["/first"] and pair.canary.paths() == []
    finally:
        door.shut()


def test_control_a_door_that_looks_a_name_up_twice_is_led_to_the_canary(pair):
    resolve, _asked = rebinding()

    def looks_twice(host: str) -> Verdict:
        checked = decide(host, resolve, lambda ip: str(ip) == PUBLIC)
        return Verdict(resolve(host + ".")[0]) if checked.ip else checked  # the mistake: connect to a second answer

    opened = Opened(pair, rule=looks_twice)
    try:
        assert status(opened.ask(get("rebind.test", "/first"))) == 200
        assert pair.canary.paths() == ["/first"]
    finally:
        opened.door.shut()


@pytest.mark.parametrize(
    "request_bytes",
    [
        b"CONNECT site.test:80 HTTP/1.1\r\nHost: site.test:80\r\n\r\n",
        b"CONNECT site.test:8443 HTTP/1.1\r\nHost: site.test:8443\r\n\r\n",
        b"CONNECT site.test:25 HTTP/1.1\r\nHost: site.test:25\r\n\r\n",
        b"CONNECT site.test:22 HTTP/1.1\r\n\r\n",
        b"GET http://site.test:8080/ HTTP/1.1\r\nHost: site.test:8080\r\n\r\n",
        b"GET http://site.test:443/ HTTP/1.1\r\nHost: site.test:443\r\n\r\n",
        b"GET http://site.test:25/ HTTP/1.1\r\nHost: site.test:25\r\n\r\n",
    ],
)
def test_other_ports_are_refused(pair, opened, request_bytes):
    assert status(opened.ask(request_bytes)) == (403 if request_bytes.startswith(b"CONNECT") else HUNG_UP)
    assert opened.door.stats["refusals"] == 1
    assert pair.site.paths() == []


def test_the_ports_named_in_full_are_the_same_ports(pair, opened):
    assert status(opened.ask(b"GET http://site.test:80/ HTTP/1.1\r\nHost: site.test:80\r\n\r\n")) == 200
    assert pair.site.paths() == ["/"]


def test_a_second_request_on_a_plain_connection_is_not_forwarded(pair, opened):
    answer = opened.ask(get("site.test", "/first") + get("site.test", "/second"), get("site.test", "/third"))
    assert status(answer) == 200 and answer.count(b"HTTP/1.1 ") == 1
    assert b"Connection: close" in answer
    time.sleep(0.2)
    assert pair.site.paths() == ["/first"]


def test_what_follows_a_requests_body_is_not_forwarded(pair, opened):
    smuggled = get("127.0.0.1", "/smuggled") + get("site.test", "/smuggled")
    post = b"POST http://site.test/form HTTP/1.1\r\nHost: site.test\r\nContent-Length: 3\r\n\r\nabc"
    opened.ask(post + smuggled, smuggled)
    time.sleep(0.2)
    assert [(method, path, body) for method, path, _headers, body in pair.site.heard] == [("POST", "/form", b"abc")]
    assert pair.canary.paths() == []


def test_a_body_that_arrives_in_pieces_is_carried_whole_and_no_further(pair, opened):
    with opened.connect() as client:
        client.sendall(b"POST http://site.test/form HTTP/1.1\r\nHost: site.test\r\nContent-Length: 6\r\n\r\nab")
        time.sleep(0.1)
        client.sendall(b"cd")
        time.sleep(0.1)
        client.sendall(b"efGET http://site.test/after HTTP/1.1\r\nHost: site.test\r\n\r\n")
        read_all(client)
    time.sleep(0.2)
    assert [(method, path, body) for method, path, _headers, body in pair.site.heard] == [("POST", "/form", b"abcdef")]


@pytest.mark.parametrize(
    ("request_bytes", "code"),
    [
        (b"GET http://site.test/" + b"a" * 20_000 + b" HTTP/1.1\r\nHost: site.test\r\n\r\n", 431),
        (b"GET http://site.test/ HTTP/1.1\r\nHost: site.test\r\nX-Long: " + b"a" * 20_000 + b"\r\n\r\n", 431),
        (b"GET http://site.test/ HTTP/1.1\nHost: site.test\r\n\r\n", 400),  # a bare line feed
        (b"GET http://site.test/ HTTP/1.1\r\nHost: site.test\r\nX: a\rb\r\n\r\n", 400),  # a bare carriage return
        (b"GET  http://site.test/ HTTP/1.1\r\nHost: site.test\r\n\r\n", 400),
        (b"GET http://site.test/ HTTP/2.0\r\nHost: site.test\r\n\r\n", 400),
        (b"BREW http://site.test/ HTTP/1.1\r\nHost: site.test\r\n\r\n", 400),
        (b"GET / HTTP/1.1\r\nHost: site.test\r\n\r\n", 400),  # not a proxy request
        (b"GET https://site.test/ HTTP/1.1\r\nHost: site.test\r\n\r\n", 400),
        (b"GET ftp://site.test/ HTTP/1.1\r\nHost: site.test\r\n\r\n", 400),
        (b"GET http://user:pass@site.test/ HTTP/1.1\r\nHost: site.test\r\n\r\n", 400),
        (b"GET http://site.test/ HTTP/1.1\r\nHost: site.test\r\n folded: x\r\n\r\n", 400),
        (b"GET http://site.test/ HTTP/1.1\r\nHost: site.test\r\nNo colon here\r\n\r\n", 400),
        (b"GET http://site.test/ HTTP/1.1\r\nHost: site.test\r\nHost: 127.0.0.1\r\n\r\n", 400),
        (b"GET http://site.test/ HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n", 400),  # two readers must not see two hosts
        (b"GET http://site.test/ HTTP/1.1\r\nHost: canary.test\r\n\r\n", 400),
        (b"POST http://site.test/ HTTP/1.1\r\nHost: site.test\r\nContent-Length: 1\r\nContent-Length: 2\r\n\r\nab", 400),
        (b"POST http://site.test/ HTTP/1.1\r\nHost: site.test\r\nContent-Length: -1\r\n\r\n", 400),
        (b"POST http://site.test/ HTTP/1.1\r\nHost: site.test\r\nContent-Length: 1e3\r\n\r\n", 400),
        (b"POST http://site.test/ HTTP/1.1\r\nHost: site.test\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n", 411),
        (b"GET http://site.test/ HTTP/1.1\r\nHost: site.test\r\nMetadata-Flavor: Google\r\n\r\n", HUNG_UP),
        (b"GET http://site.test/ HTTP/1.1\r\nHost: site.test\r\nmetadata-flavor: Google\r\n\r\n", HUNG_UP),
        (b"CONNECT site.test:443 HTTP/1.1\r\nMetadata-Flavor: Google\r\n\r\n", 403),
        (b"CONNECT [::1]:443 HTTP/1.1\r\n\r\n", 403),
        (b"CONNECT site.test:99999 HTTP/1.1\r\n\r\n", 403),
        (b"CONNECT site.test:443:1 HTTP/1.1\r\n\r\n", 400),
        (b"\x16\x03\x01\x02\x00\x01\x00\x01\xfc\x03\x03" + b"\x00" * 40 + b"\r\n\r\n", 400),  # a TLS hello sent to the proxy itself
    ],
)
def test_an_overlong_or_malformed_head_and_the_metadata_header_are_refused(pair, opened, request_bytes, code):
    assert status(opened.ask(request_bytes)) == code
    assert opened.door.stats["refusals"] == (1 if code in (403, HUNG_UP) else 0)  # refused by the rule, or not understood
    time.sleep(0.1)
    assert pair.site.paths() == [] and pair.canary.paths() == [] and pair.tls_canary.connections == 0


def test_a_head_that_never_ends_is_dropped_at_the_silence_limit(pair):
    opened = Opened(pair, limits=Limits(silence_seconds=0.3))
    try:
        started = time.monotonic()
        assert opened.ask(b"GET http://site.test/ HTTP/1.1\r\nHost: site.test\r\n") == b""
        assert time.monotonic() - started < 3
        assert pair.site.paths() == []
    finally:
        opened.door.shut()


def test_no_header_is_added_and_the_proxys_own_are_taken_off(pair, opened):
    opened.ask(
        b"GET http://site.test/ HTTP/1.1\r\nHost: site.test\r\nUser-Agent: test\r\nAccept: */*\r\nCookie: a=b\r\nProxy-Connection: keep-alive\r\n"
        b"Proxy-Authorization: Basic eDp5\r\nConnection: keep-alive\r\nKeep-Alive: timeout=5\r\nUpgrade: websocket\r\n\r\n"
    )
    (_method, _path, headers, _body), = pair.site.heard
    assert headers == {"Host": "site.test", "User-Agent": "test", "Accept": "*/*", "Cookie": "a=b", "Connection": "close"}
    assert not {"via", "x-forwarded-for", "forwarded", "x-real-ip", "proxy-authorization"} & {name.lower() for name in headers}


def upstream(answer: bytes):
    """A page whose whole answer is these bytes, written as they are."""

    def write(handler) -> None:
        handler.wfile.write(answer)
        handler.close_connection = True

    return write


def test_the_door_never_asks_for_a_proxy_password_and_passes_no_upgrade(pair, opened):
    pair.site.pages["/407"] = upstream(b"HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm=x\r\nContent-Length: 0\r\n\r\n")
    pair.site.pages["/101"] = upstream(b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n")
    pair.site.pages["/401"] = upstream(b"HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm=x\r\nProxy-Authenticate: Basic realm=y\r\nContent-Length: 2\r\n\r\nno")
    pair.site.pages["/103"] = upstream(b"HTTP/1.1 103 Early Hints\r\nLink: </a.css>; rel=preload\r\n\r\nHTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok")
    pair.site.pages["/junk"] = upstream(b"SSH-2.0-OpenSSH_9.6\r\n\r\n")
    assert status(opened.ask(get("site.test", "/407"))) == HUNG_UP
    assert status(opened.ask(get("site.test", "/101"))) == HUNG_UP
    assert status(opened.ask(get("site.test", "/junk"))) == HUNG_UP  # something that does not speak HTTP is not passed on
    answer = opened.ask(get("site.test", "/401"))
    assert status(answer) == 401 and b"WWW-Authenticate" in answer and b"Proxy-Authenticate" not in answer and answer.endswith(b"no")
    answer = opened.ask(get("site.test", "/103"))
    assert status(answer) == 200 and answer.endswith(b"ok") and b"103" not in answer


def test_a_tunnel_carries_bytes_both_ways_and_counts_them(pair):
    echo = Listener(PUBLIC)
    door = Door(rule=closed_rule, ports={443: echo.port})
    port = door.start()
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=5) as client:
            client.sendall(b"CONNECT site.test:443 HTTP/1.1\r\nHost: site.test:443\r\n\r\n")
            assert client.recv(4096) == b"HTTP/1.1 200 Connection established\r\n\r\n"
            client.sendall(b"0123456789")
            time.sleep(0.3)
        assert echo.first == [b"0123456789"]
        assert door.stats["sent"] == 10 and door.stats["connections"] == 1 and door.stats["refusals"] == 0
    finally:
        door.shut()
        echo.close()


# --- the limits of §3.3 ---


def test_over_the_fetched_limit_the_door_shuts_and_says_which_limit(pair):
    opened = Opened(pair, limits=Limits(fetched_bytes=10_000))
    try:
        answer = opened.ask(get("site.test", "/big"))
        assert len(answer) < 50_000  # not carried whole
        time.sleep(0.2)
        assert opened.door.over == "fetched"
        with pytest.raises(OSError):  # shut: nothing is listening any more
            opened.connect()
    finally:
        opened.door.shut()


def test_under_the_fetched_limit_the_same_answer_is_carried_whole(pair, opened):
    assert opened.ask(get("site.test", "/big")).endswith(b"x" * 50_000)
    assert opened.door.over is None


@pytest.mark.parametrize("how", ["plain", "tunnel"])
def test_over_the_sent_limit_the_door_shuts_and_says_which_limit(pair, how):
    echo = Listener(PUBLIC, swallow=True)
    door = Door(rule=closed_rule, limits=Limits(sent_bytes=5_000), ports={80: pair.site.port, 443: echo.port})
    port = door.start()
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=5) as client:
            if how == "plain":
                client.sendall(b"POST http://site.test/form HTTP/1.1\r\nHost: site.test\r\nContent-Length: 20000\r\n\r\n" + b"x" * 20_000)
            else:
                client.sendall(b"CONNECT site.test:443 HTTP/1.1\r\n\r\n")
                assert status(client.recv(4096)) == 200
                try:
                    for _ in range(20):
                        client.sendall(b"x" * 1000)
                        time.sleep(0.01)
                except OSError:
                    pass
            read_all(client)
        time.sleep(0.2)
        assert door.over == "sent"
        assert door.stats["sent"] <= 5_000 + 65536  # counted before it is carried: at most the piece that crossed the line
        assert echo.taken < 20_000 and not [body for _m, _p, _h, body in pair.site.heard if len(body) == 20_000]  # not carried whole
        with pytest.raises(OSError):
            socket.create_connection(("127.0.0.1", port), timeout=2)
    finally:
        door.shut()
        echo.close()


def test_over_the_connection_limit_the_door_shuts_and_says_which_limit(pair):
    opened = Opened(pair, limits=Limits(connections=3))
    try:
        for _ in range(3):
            assert status(opened.ask(get("site.test"))) == 200
        assert opened.door.over is None
        assert opened.ask(get("site.test")) == b""  # the fourth: not answered, not carried
        time.sleep(0.2)
        assert opened.door.over == "connections" and len(pair.site.paths()) == 3
        with pytest.raises(OSError):
            opened.connect()
    finally:
        opened.door.shut()


def test_refused_requests_count_as_connections_too(pair):
    opened = Opened(pair, limits=Limits(connections=2))
    try:
        for _ in range(2):
            assert status(opened.ask(get("127.0.0.1"))) == HUNG_UP
        opened.ask(get("127.0.0.1"))
        time.sleep(0.2)
        assert opened.door.over == "connections" and opened.door.stats["refusals"] == 2
    finally:
        opened.door.shut()


def test_only_so_many_connections_are_carried_at_once_and_the_next_waits(pair):
    inside, most, lock = [0], [0], threading.Lock()

    def slow(handler) -> None:
        with lock:
            inside[0] += 1
            most[0] = max(most[0], inside[0])
        time.sleep(0.4)
        with lock:
            inside[0] -= 1
        handler.send_response(200)
        handler.send_header("Content-Length", "2")
        handler.end_headers()
        handler.wfile.write(b"ok")

    pair.site.pages["/slow"] = slow
    opened = Opened(pair, limits=Limits(at_once=2))
    try:
        answers: list[bytes] = []
        threads = [threading.Thread(target=lambda: answers.append(opened.ask(get("site.test", "/slow")))) for _ in range(5)]
        started = time.monotonic()
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(10)
        assert [status(answer) for answer in answers] == [200] * 5  # the ones that waited were carried, not refused
        assert most[0] == 2
        assert time.monotonic() - started >= 1.1  # five at two at a time: three rounds of 0.4 s
        assert opened.door.over is None
    finally:
        opened.door.shut()


def full_backlog():
    """A listening socket nobody accepts from, with its queue full: a connection to it gets no answer at all."""
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.bind((PUBLIC, 0))
    server.listen(0)
    fillers = []
    for _ in range(4):
        filler = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        filler.setblocking(False)
        try:
            filler.connect(server.getsockname())
        except BlockingIOError:
            pass
        fillers.append(filler)
    time.sleep(0.1)
    return server, fillers


@pytest.mark.parametrize("how", ["plain", "tunnel"])
def test_a_connection_that_is_not_answered_is_given_up_at_the_connect_limit(how):
    server, fillers = full_backlog()
    door = Door(rule=closed_rule, limits=Limits(connect_seconds=0.4), ports={80: server.getsockname()[1], 443: server.getsockname()[1]})
    port = door.start()
    try:
        started = time.monotonic()
        with socket.create_connection(("127.0.0.1", port), timeout=5) as client:
            client.sendall(get("site.test") if how == "plain" else b"CONNECT site.test:443 HTTP/1.1\r\n\r\n")
            answer = read_all(client)
        assert status(answer) == (HUNG_UP if how == "plain" else 504)
        assert 0.3 < time.monotonic() - started < 3
    finally:
        door.shut()
        for held in (server, *fillers):
            held.close()


def test_a_site_that_is_not_there_is_a_bad_gateway(pair):
    closed = socket.socket()
    closed.bind((PUBLIC, 0))
    free = closed.getsockname()[1]
    closed.close()
    door = Door(rule=closed_rule, ports={80: free})
    port = door.start()
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=5) as client:
            client.sendall(get("site.test"))
            assert status(read_all(client)) == HUNG_UP
        for request, code in ((get("six.test"), HUNG_UP), (b"CONNECT six.test:443 HTTP/1.1\r\n\r\n", 502)):  # a name with no IPv4 answer
            with socket.create_connection(("127.0.0.1", port), timeout=5) as client:
                client.sendall(request)
                assert status(read_all(client)) == code
        assert door.stats["refusals"] == 0  # not there is not refused
    finally:
        door.shut()


@pytest.mark.parametrize("how", ["plain", "tunnel"])
def test_a_connection_that_goes_silent_is_closed_at_the_silence_limit(pair, how):
    def stalls(handler) -> None:
        handler.send_response(200)
        handler.send_header("Content-Length", "1000")
        handler.end_headers()
        handler.wfile.write(b"begin")
        handler.wfile.flush()
        time.sleep(3)

    pair.site.pages["/stalls"] = stalls
    quiet = Listener(PUBLIC)  # accepts, reads once, then says nothing
    door = Door(rule=closed_rule, limits=Limits(silence_seconds=0.4), ports={80: pair.site.port, 443: quiet.port})
    port = door.start()
    try:
        started = time.monotonic()
        with socket.create_connection(("127.0.0.1", port), timeout=5) as client:
            if how == "plain":
                client.sendall(get("site.test", "/stalls"))
                assert read_all(client).endswith(b"begin")
            else:
                client.sendall(b"CONNECT site.test:443 HTTP/1.1\r\n\r\n")
                assert status(client.recv(4096)) == 200
                assert read_all(client) == b""
        assert 0.3 < time.monotonic() - started < 2.5
    finally:
        door.shut()
        quiet.close()


def test_a_shut_door_connects_nothing_and_closes_what_was_open(pair):
    echo = Listener(PUBLIC)
    door = Door(rule=closed_rule, ports={80: pair.site.port, 443: echo.port})
    port = door.start()
    tunnel = socket.create_connection(("127.0.0.1", port), timeout=5)
    tunnel.sendall(b"CONNECT site.test:443 HTTP/1.1\r\n\r\n")
    assert status(tunnel.recv(4096)) == 200
    waiting = socket.create_connection(("127.0.0.1", port), timeout=5)  # connected, has asked for nothing yet
    time.sleep(0.1)
    door.shut()
    door.shut()  # twice is once
    tunnel.settimeout(2)
    assert read_all(tunnel) == b""  # the open tunnel was closed
    try:
        waiting.sendall(get("site.test"))
        assert read_all(waiting) == b""
    except OSError:
        pass
    with pytest.raises(OSError):
        socket.create_connection(("127.0.0.1", port), timeout=2)
    time.sleep(0.2)
    assert pair.site.paths() == []
    for held in (tunnel, waiting):
        held.close()
    echo.close()


def test_quiet_for_says_how_long_nothing_has_moved(pair, opened):
    time.sleep(0.3)
    assert opened.door.quiet_for() >= 0.3
    opened.ask(get("site.test"))
    assert opened.door.quiet_for() < 0.25
    opened.ask(get("127.0.0.1"))  # a refused request is movement too: the page is still asking
    assert opened.door.quiet_for() < 0.25


def test_the_door_listens_on_loopback_only_and_keeps_nothing_but_numbers(pair, opened):
    assert opened.door._server.server_address[0] == "127.0.0.1"
    opened.ask(get("site.test", "/?secret=token"))
    assert set(opened.door.stats) == {"connections", "refusals", "skipped", "fetched", "sent"}
    assert all(isinstance(value, int) for value in opened.door.stats.values())
    kept = {name: value for name, value in vars(opened.door).items() if isinstance(value, (str, bytes))}
    assert kept == {}  # no host, no path, no header is held on the door


@pytest.mark.parametrize(
    ("target", "path"),
    [("http://site.test?a=/b", "/?a=/b"), ("http://site.test?a=b", "/?a=b"), ("http://site.test", "/"), ("http://site.test/x?y=/z", "/x?y=/z"), ("http://site.test/?q=http://127.0.0.1/", "/?q=http://127.0.0.1/")],
)
def test_the_host_ends_at_the_first_slash_or_question_mark_and_the_rest_is_asked_for_whole(pair, opened, target, path):
    """`http://host?a=/b` has no path and a query with a slash in it: the site is asked for `/?a=/b`, not for `/b`."""
    assert status(opened.ask(f"GET {target} HTTP/1.1\r\nHost: site.test\r\n\r\n".encode())) in (200, 404)
    assert pair.site.paths() == [path] and pair.canary.paths() == []


def test_an_exception_nobody_expected_is_logged_as_its_kind_and_nothing_else(pair, caplog, capfd):
    def broken(host: str):
        raise RuntimeError(f"secret-text about {host}")

    made = Opened(pair, rule=broken)
    try:
        with caplog.at_level("ERROR", logger="render"):
            assert made.ask(get("site.test", "/secret-path")) == b""
    finally:
        made.door.shut()
    (line,) = [record.getMessage() for record in caplog.records]
    assert json.loads(line) == {"message": "fault", "severity": "ERROR", "where": "door", "kind": "RuntimeError"}
    # Python's own handler would have printed the traceback, with the exception's text in it.
    printed = "".join(capfd.readouterr())
    assert "secret" not in caplog.text + printed and "site.test" not in caplog.text + printed and "Traceback" not in printed


def test_names_table_is_what_the_tests_think():
    assert NAMES["canary.test."] == [PRIVATE] and NAMES["site.test."] == [PUBLIC]
    assert closed_rule("site.test") == Verdict(PUBLIC) and closed_rule("canary.test") == BLOCKED and closed_rule("both.test") == BLOCKED
    assert open_rule("canary.test") == Verdict(PRIVATE) and open_rule("localhost") == Verdict(PRIVATE)
    assert Site  # used by Pair


# --- one table of addresses for the web app's check and ours (tests/fixtures/address-vectors.json) ---

_TABLE = json.loads((Path(__file__).parent / "fixtures" / "address-vectors.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("vector", _TABLE["vectors"], ids=lambda vector: vector["address"].encode("ascii", "backslashreplace").decode())
def test_the_shared_table_of_addresses_is_decided_here_as_the_web_app_decides_it(vector):
    """The web app's suite reads the same file: an address one side would fetch and the other refuse fails one of the two."""
    from app.errors import ConversionError
    from app.render import parse_address

    try:
        _, host = parse_address(vector["address"])
        verdict = decide(host, lambda _name: ["93.184.216.34"], own_hosts=_TABLE["own_hosts"])
    except ConversionError as refused:
        assert refused.code == "blocked"
        verdict = BLOCKED
    assert (verdict != BLOCKED) is vector["fetched"]
    if vector["fetched"]:
        # A name is the host as it stands; a number is connected to as the number it is, however it was spelled.
        assert verdict == Verdict(vector["host"] if vector["host"][0].isdigit() else "93.184.216.34")
        assert vector["host"][0].isdigit() or host.rstrip(".") == vector["host"]


# --- AC-1891: "Skip common cookie notices" at the door (§4.1) ---

LISTED = "consent.cookiebot.com"  # an entry of the list
UNDER = "geo.privacymanager.cdn.cookielaw.org"  # a name under an entry
# For these tests every name of a consent service is a public site, as it is in the world: the rule lets it
# through, and it is only the job's `skip` that turns it away.
CONSENT_NAMES = {**NAMES, **{f"{name}.": [PUBLIC] for name in (LISTED, UNDER, "www.cookiebot.com", "cookiebot.com", "notcookielaw.org", "cdn.cookielaw.org.example.com")}}


def consent_rule(host: str) -> Verdict:
    return decide(host, resolver(CONSENT_NAMES), lambda ip: str(ip) == PUBLIC)


def tunnel(host: str) -> bytes:
    return f"CONNECT {host}:443 HTTP/1.1\r\nHost: {host}:443\r\n\r\n".encode()


@pytest.fixture
def tls_pair():
    """The public site's port 443 is a bare listener here: a tunnel that is let through connects to it."""
    canary, site = Listener(PRIVATE), None
    for _ in range(50):
        try:
            site = Listener(PUBLIC, canary.port)
            break
        except OSError:
            canary.close()
            canary = Listener(PRIVATE)
    assert site is not None
    with Pair({"/": b"<p>public page</p>"}) as made:
        made.ports = {80: made.site.port, 443: site.port}
        made.tls_public, made.tls_private = site, canary
        yield made
    site.close()
    canary.close()


@pytest.mark.parametrize("host", [LISTED, UNDER, LISTED.upper(), LISTED + "."])
def test_with_skip_a_tunnel_for_a_listed_host_or_a_name_under_it_is_answered_403_and_nothing_is_connected(tls_pair, host):
    asked: list[str] = []
    rule = lambda name: decide(name, resolver(CONSENT_NAMES, asked), lambda ip: str(ip) == PUBLIC)  # noqa: E731
    opened = Opened(tls_pair, rule=rule, skip=consent_hosts.skipping("site.test"))
    try:
        assert status(opened.ask(tunnel(host), b"hello")) == 403
        time.sleep(0.2)
        assert tls_pair.tls_public.connections == 0 and tls_pair.tls_private.connections == 0
        assert asked == []  # not even looked up
        # Counted apart: it is not one of the door's refusals, which say a page reached for something private.
        assert opened.door.stats == {"connections": 1, "refusals": 0, "skipped": 1, "fetched": 0, "sent": 0}
        assert opened.door.over is None
    finally:
        opened.door.shut()


@pytest.mark.parametrize("host", [LISTED, UNDER])
@pytest.mark.parametrize("skip", [None, "the page is the service's own"])
def test_control_with_show_the_same_tunnel_connects(tls_pair, host, skip):
    """`notices: show` gives the door no `skip` at all; and a `skip` made for the service's own page leaves its entry out."""
    page_host = host if skip else "site.test"
    opened = Opened(tls_pair, rule=consent_rule, skip=consent_hosts.skipping(page_host) if skip else None)
    try:
        with opened.connect() as client:
            client.sendall(tunnel(host))
            assert client.recv(4096).startswith(b"HTTP/1.1 200")
            client.sendall(b"hello")
            time.sleep(0.2)
        assert tls_pair.tls_public.connections == 1 and tls_pair.tls_public.first == [b"hello"]
        assert opened.door.stats["skipped"] == 0 and opened.door.stats["refusals"] == 0
    finally:
        opened.door.shut()


def test_a_plain_request_for_a_listed_host_is_hung_up_on_and_counted_as_skipped(tls_pair):
    """As for any plain request the door turns away: no answer, which Chromium reads as a load that failed and never as an empty page."""
    opened = Opened(tls_pair, rule=consent_rule, skip=consent_hosts.skipping("site.test"))
    try:
        assert status(opened.ask(get(LISTED, "/uc.js"))) == HUNG_UP
        assert status(opened.ask(get("site.test"))) == 200  # everything else is carried as before
        time.sleep(0.2)
        assert tls_pair.site.paths() == ["/"]
        assert opened.door.stats["skipped"] == 1 and opened.door.stats["refusals"] == 0
    finally:
        opened.door.shut()
    shown = Opened(tls_pair, rule=consent_rule)
    try:
        assert shown.ask(get(LISTED, "/uc.js")).endswith(b"public")  # the control: with `show` the site is asked, and answers
        assert "/uc.js" in tls_pair.site.paths()
    finally:
        shown.door.shut()


@pytest.mark.parametrize("skip", [None, "skip"])
@pytest.mark.parametrize("host", ["127.0.0.1", "localhost", "canary.test", "169.254.169.254", "both.test"])
def test_a_private_address_is_refused_as_before_in_both_settings(tls_pair, skip, host):
    opened = Opened(tls_pair, rule=consent_rule, skip=consent_hosts.skipping("site.test") if skip else None)
    try:
        assert status(opened.ask(tunnel(host), b"hello")) == 403
        assert status(opened.ask(get(host, "/secret"))) == HUNG_UP
        time.sleep(0.2)
        assert opened.door.stats["refusals"] == 2 and opened.door.stats["skipped"] == 0
        assert tls_pair.canary.paths() == [] and tls_pair.tls_private.connections == 0 and tls_pair.tls_public.connections == 0
    finally:
        opened.door.shut()


@pytest.mark.parametrize(
    ("page_host", "host", "skipped"),
    [
        ("site.test", "consent.cookiebot.com", True),
        ("site.test", "a.b.consent.cookiebot.com", True),
        ("site.test", "CONSENT.Cookiebot.COM.", True),
        ("site.test", "cookiebot.com", False),  # above an entry is not the entry
        ("site.test", "www.cookiebot.com", False),
        ("site.test", "notconsent.cookiebot.com", False),  # a look-alike is somebody else's name
        ("site.test", "consent.cookiebot.com.example.com", False),
        ("site.test", "trustarc.com", True),
        ("site.test", "consent.trustarc.com", True),
        ("site.test", "nottrustarc.com", False),
        ("site.test", "site.test", False),
        # Never the page asked for: an entry the named address's host is, or is under, is left out for that job.
        ("consent.cookiebot.com", "consent.cookiebot.com", False),
        ("deep.consent.cookiebot.com", "consent.cookiebot.com", False),
        ("deep.consent.cookiebot.com", "other.consent.cookiebot.com", False),
        ("Consent.Cookiebot.com.", "consent.cookiebot.com", False),
        ("consent.cookiebot.com", "cdn.cookielaw.org", True),  # the other services' entries still hold
        ("www.cookiebot.com", "consent.cookiebot.com", True),  # the page is not under this entry
        ("www.trustarc.com", "consent.trustarc.com", False),
        ("trustarc.com", "consent.trustarc.com", False),
    ],
)
def test_a_host_matches_when_it_is_a_listed_name_or_under_it_and_never_for_the_page_asked_for(page_host, host, skipped):
    assert consent_hosts.skipping(page_host)(host) is skipped


def test_the_list_is_host_names_of_ours_each_with_its_source():
    """Our own list (charter rules 1 and 3): every entry is a plain host name the door could be asked for, written
    once, and the file names the documentation it was taken from. No filter list's syntax is anywhere in it."""
    assert len(consent_hosts.HOSTS) == len(set(consent_hosts.HOSTS)) >= 20
    for name in consent_hosts.HOSTS:
        assert door_module.HOST_NAME.fullmatch(name), name
        assert not door_module.private_name(name), name
        # No entry is so wide that it names a whole public suffix or one of the hosts everybody's pages load from.
        assert name.count(".") >= 1 and name.rsplit(".", 1)[-1] in ("com", "org", "eu", "net", "io"), name
    source = Path(consent_hosts.__file__).read_text()
    entries = source[source.index("HOSTS = (") : source.index("\n)\n")]
    blocks = [block for block in entries.split("    # ") if "https://" in block]
    listed = [line.strip().strip('",') for line in entries.splitlines() if line.strip().startswith('"')]
    assert listed == list(consent_hosts.HOSTS)
    # Every name stands under a comment that ends in the address of the service's own documentation.
    for name in consent_hosts.HOSTS:
        assert any(f'"{name}"' in block for block in blocks), name
    for marker in ("||", "##", "$third-party", "@@", "[Adblock"):
        assert marker not in source
    assert not list(Path(consent_hosts.__file__).parent.rglob("*.txt"))  # and no list file rides along in the package


def test_the_readme_says_whose_the_list_is_and_names_every_host_with_its_source():
    readme = (Path(consent_hosts.__file__).parents[1] / "README.md").read_text()
    licences = readme[readme.index("## Licences in the image") :]
    assert "`app/consent_hosts.py`" in licences and "under our licence" in licences and "not a filter list" in licences
    table = readme[readme.index("### Skip common cookie notices") : readme.index("Not listed, because no page")]
    for name in consent_hosts.HOSTS:
        assert f"`{name}`" in table, name
    rows = [row for row in table.splitlines() if row.startswith("| ") and "`" in row]
    assert all("https://" in row for row in rows) and sum(row.count("`") // 2 for row in rows) == len(consent_hosts.HOSTS)
