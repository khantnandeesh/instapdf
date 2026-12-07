"""A web address through the renderer: real Chromium behind the door (docs/specs/f14-html-to-pdf.md §3, AC-1871 to AC-1876).

The "public" site is on 127.0.0.2 and the canary on 127.0.0.1 (tests/sites.py). Nothing leaves the machine:
names are a dictionary and the rule is handed in. Every bypass test has its control: the same page with the
rule open (or the flag, or the DevTools step, taken out) reaches what the closed run did not.
"""

import base64
import itertools
import os
import socket
import time
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import pypdfium2
import pytest

from app import proc
from app import render as render_module
from app.converters import html
from app.converters.html import ADDRESS_METHODS, METHODS, Visit, address_args
from app.devtools import MAX_KEPT_EVENTS, MAX_MESSAGE_BYTES, DevTools
from app.door import Door, Limits
from app.door import Verdict, decide
from app.render import LANGUAGES, TOKEN, AddressToPdf, Rendering, parse_address, site_hosts, user_agent

from .conftest import headless_shell, needs_chromium, needs_headless_shell, needs_root
from .sites import NAMES, PRIVATE, PUBLIC, Pair, Site, closed_rule, make_certificate, open_rule, resolver
from .test_html import A4, LETTER, chromium_processes, has_a_network, listening_sockets, page_sizes, red_pixels
from .test_word import pdf_pages, png

pytestmark = needs_chromium
PAGE = "<!doctype html><html><head><meta charset='utf-8'><title>t</title></head><body>{}</body></html>"
_job = itertools.count()


def page(body: str) -> bytes:
    return PAGE.format(body).encode()


def render(pair: Pair, tmp_path: Path, path: str = "/", *, address: str | None = None, options=None, check=lambda: None, rule=closed_rule, **kw):
    """Print one address of the pair's public site. Returns the Rendering, the PDF's bytes (or None) and the job's directory."""
    work = tmp_path / f"job{next(_job)}"
    work.mkdir()
    done = AddressToPdf(rule=rule, ports=pair.ports, **kw).render(address or f"http://site.test{path}", options or {}, work, check)
    return done, (done.pdf.read_bytes() if done.pdf else None), work


@pytest.fixture(autouse=True)
def asked(monkeypatch) -> list[str]:
    """The first line of every request Chromium brought to the door in this test, as it came: `GET http://host/path`
    or `CONNECT host:443`. The door itself keeps numbers only; this is the test's own record, so that a count that
    is off names what was asked for (a browser fetching for itself shows up here by name)."""
    lines: list[str] = []

    class Heard(Door):
        def _read_head(self, source, limit):
            head, rest = super()._read_head(source, limit)
            lines.append(head.split(b"\r\n")[0].decode("latin-1").rsplit(" ", 1)[0])
            return head, rest

    monkeypatch.setattr(render_module, "Door", Heard)
    return lines


def pages_own(asked: list[str]) -> list[str]:
    """What was brought to the door without the site's icon: a full Chrome asks every site it shows for one, and the
    headless shell never does."""
    return sorted(line for line in asked if line != "GET http://site.test/favicon.ico")


def sockets_fit(done: Rendering, asked: list[str]) -> bool:
    """The door counts sockets, and every request came on one of its own. The headless shell (what the image runs)
    opens none besides. A full Chrome also opens spare ones to its proxy for the site it is loading, ahead of need
    (its network log calls them preconnects); a spare one that is never used brings no request and reaches nobody."""
    return done.stats["connections"] == len(asked) if headless_shell() else done.stats["connections"] >= len(asked)


def text(pdf: bytes | None) -> str:
    return "\n".join(pdf_pages(pdf)) if pdf else ""


def drop(*flags: str):
    """Chromium's arguments without the ones that start like this (a control)."""
    return lambda args: [arg for arg in args if not arg.startswith(flags)]


def add(*flags: str):
    return lambda args: [*args[:-1], *flags, args[-1]]


@pytest.fixture(scope="session")
def certificate(tmp_path_factory):
    return make_certificate(tmp_path_factory.mktemp("tls"))


# --- the address, before Chromium starts (AC-1873) ---


@pytest.mark.parametrize(
    "address",
    [
        "file:///etc/passwd", "FILE:///etc/passwd", "chrome://version", "chrome://gpu/", "view-source:https://example.com/", "ftp://example.com/x",
        "javascript:alert(1)", "about:blank", "data:text/html,<p>x", "blob:https://example.com/1-2", "ws://example.com/", "gopher://example.com/",
        "https:example.com", "https:/example.com", "//example.com/", "example.com", "", " https://example.com/", "https://example.com/ x",
        "https://exa\tmple.com/", "https://example.com/\n", "https://example.com\\@127.0.0.1/", "https://user:pass@example.com/", "https://user@example.com/",
        "https://example.com:8443/", "http://example.com:443/", "https://example.com:80/", "http://example.com:8080/", "https://example.com:0/",
        "https://example.com:99999/", "https://exämple.com/", "https:///x", "http://", "https://" + "a" * 2050 + ".com/", None, 7, ["https://example.com/"],
        "http://127.0.0.1/", "http://localhost/", "https://169.254.169.254/latest/meta-data/", "http://metadata.google.internal/", "http://[::1]/",
        "http://2130706433/", "http://0x7f.1/", "http://0177.0.0.1/", "http://127.1/", "http://10.0.0.1/", "http://192.168.1.1/", "http://intranet/",
        "http://canary.test/", "http://both.test/", "https://www.berrypdf.com/html-to-pdf", "https://berrypdf.com/",
    ],
)  # fmt: skip
def test_anything_but_a_public_web_address_is_refused_before_chromium_starts(tmp_path, monkeypatch, address):
    """Each non-web scheme, a private address in any spelling and this site's own name: refused on the real rule, with no Chromium and no door."""
    monkeypatch.setattr(render_module, "find_chromium", lambda: pytest.fail("Chromium was asked for"))
    monkeypatch.setattr(render_module, "Door", lambda **_kw: pytest.fail("a door was opened"))
    names = {"canary.test.": [PRIVATE], "both.test.": [PUBLIC, PRIVATE]}
    done = AddressToPdf(own_hosts=("www.berrypdf.com", "berrypdf.com"), resolve=lambda name: names.get(name, [])).render(address, {}, tmp_path, lambda: None)
    assert (done.code, done.pdf) == ("blocked", None)
    assert done.stats == {"connections": 0, "refusals": 0, "skipped": 0, "fetched": 0, "sent": 0}


def test_an_address_whose_name_has_no_ipv4_answer_could_not_be_loaded(tmp_path, monkeypatch):
    monkeypatch.setattr(render_module, "find_chromium", lambda: pytest.fail("Chromium was asked for"))
    done = AddressToPdf(resolve=lambda _name: []).render("https://nowhere.example/", {}, tmp_path, lambda: None)
    assert done.code == "unreachable"


def test_a_web_address_is_given_to_chromium_as_it_came():
    assert parse_address("https://Example.com/a%20b?q=1#f") == ("https://Example.com/a%20b?q=1#f", "example.com")
    assert parse_address("http://example.com:80/") == ("http://example.com:80/", "example.com")
    assert parse_address("HTTPS://example.com:443") == ("HTTPS://example.com:443", "example.com")


# --- the user agent and Chromium's arguments (§3.2, §3.3) ---


def test_the_user_agent_is_chromes_own_without_headless_and_ends_in_our_token():
    agent = user_agent("158", "www.berrypdf.com")
    assert agent == "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 BerryPDF/1 (+https://www.berrypdf.com/html-to-pdf)"
    assert "Headless" not in agent and TOKEN == "BerryPDF/1"
    assert site_hosts("www.berrypdf.com, Web-Staging-abc.a.run.app,,bad host,evil.com/x,$(id)") == ("www.berrypdf.com", "web-staging-abc.a.run.app")
    assert site_hosts(None) == ()


def test_chromium_for_an_address_has_the_door_as_its_only_route(tmp_path):
    args = address_args("chromium", 4321, tmp_path, "agent", "pt-BR,pt,en")
    for needed in (
        "--proxy-server=http://127.0.0.1:4321", "--proxy-bypass-list=<-loopback>", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
        "--disable-quic", "--block-new-web-contents", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        "--webrtc-ip-handling-policy=disable_non_proxied_udp", "--remote-debugging-pipe", "--user-agent=agent", "--js-flags=--max-old-space-size=512",
        "--disable-breakpad", "--disable-crash-reporter", "--disk-cache-size=1", "--accept-lang=pt-BR,pt,en",
    ):  # fmt: skip
        assert needed in args, needed
    forbidden = ("--remote-debugging-port", "--remote-debugging-address", "--remote-allow-origins", "--allow-file-access", "--disable-web-security", "--ignore-certificate-errors", "--allow-running-insecure-content")
    assert not [arg for arg in args if arg.startswith(forbidden)]
    assert [arg for arg in args[1:] if not arg.startswith("--")] == ["about:blank"]  # the address is not on the command line


def test_a_page_is_printed_with_its_scripts_and_the_site_sees_who_asked(tmp_path, asked):
    """AC-1875: a script's text is in the PDF of an address job (in a file job it is not: test_html.py)."""
    body = "<h1>Hello</h1><script>document.body.append('SCRIPT RAN')</script>"
    with Pair({"/article": page(body)}) as pair:
        done, pdf, _ = render(pair, tmp_path, "/article", own_hosts=("www.berrypdf.com",), rule=closed_rule)
        assert done.code is None and "Hello" in text(pdf) and "SCRIPT RAN" in text(pdf)
        assert page_sizes(pdf) == [A4]
        (_method, path, headers, _body), = pair.site.heard
        assert path == "/article"
        assert headers["User-Agent"].endswith("Safari/537.36 BerryPDF/1 (+https://www.berrypdf.com/html-to-pdf)") and "Headless" not in headers["User-Agent"]
        # Nothing about the visitor, and nothing the door added.
        assert not {"cookie", "referer", "via", "x-forwarded-for", "forwarded", "authorization", "proxy-authorization"} & {name.lower() for name in headers}
        # The page was the one thing asked for: Chromium fetched nothing on its own account.
        assert pages_own(asked) == ["GET http://site.test/article"] and sockets_fit(done, asked)
        assert done.stats["refusals"] == 0 and done.stats["fetched"] > len(body)


def test_a_site_can_tell_that_the_browser_is_driven_and_we_do_nothing_to_hide_it(tmp_path):
    """Spec §3.3, "User agent: said honestly", and its limit: the header names a normal Chrome and our token, but a
    script on the page still learns that nobody is at the keyboard (`navigator.webdriver` is true, and over https the
    client hints' brand list says `HeadlessChrome` on the headless shell). Hiding either would take a DevTools method
    that changes what the page sees; none is sent (METHODS), and this test holds what a site is told instead.
    """
    body = "<script>document.body.append('DRIVEN=' + navigator.webdriver + ' AGENT=' + navigator.userAgent.split(' ').slice(-2).join(' '))</script>"
    with Pair({"/": page(body)}) as pair:
        done, pdf, _ = render(pair, tmp_path, own_hosts=("www.berrypdf.com",))
        assert done.code is None
        said = " ".join(text(pdf).split())
        assert "DRIVEN=true" in said
        assert "AGENT=BerryPDF/1 (+https://www.berrypdf.com/html-to-pdf)" in said
    hiding = {"Emulation.setUserAgentOverride", "Network.setUserAgentOverride", "Emulation.setAutomationOverride", "Page.addScriptToEvaluateOnNewDocument"}
    assert not hiding & ADDRESS_METHODS and not [method for method in ADDRESS_METHODS if method.startswith(("Runtime.", "Network."))]


# --- AC-1871: no kind of load reaches the canary ---

SPELLINGS = ["127.0.0.1", "localhost", "127.1", "2130706433", "0x7f.0.0.1", "0177.0.0.1", "127.0.0.1.", "LOCALHOST", "canary.test", "0.0.0.0"]  # noqa: S104 - addresses to try
# Each of these carries its name as the path, so the control can say which ones arrived.
KINDS = (
    "prefetch preload style import font img srcset source frame object embed video poster audio svg-image background script fetch pixel xhr "
    "beacon events worker-fetch worker-import post"
).split()


def reaching(n: int, host: str) -> str:
    """Every way we know for a page to reach `host`, each on a path of its own."""
    t, q = f"http://{host}", f"?s={n}"
    return (
        f"<link rel='preconnect' href='{t}'><link rel='dns-prefetch' href='{t}'><link rel='prefetch' href='{t}/prefetch{q}'>"
        f"<link rel='preload' as='image' href='{t}/preload{q}'><link rel='stylesheet' href='{t}/style{q}'>"
        f"<style>@import url('{t}/import{q}');@font-face{{font-family:f{n};src:url('{t}/font{q}')}}p.f{n}{{font-family:f{n}}}</style><p class='f{n}'>x</p>"
        f"<img src='{t}/img{q}'><img srcset='{t}/srcset{q} 2x'><picture><source srcset='{t}/source{q}'><img></picture>"
        f"<iframe src='{t}/frame{q}'></iframe><object data='{t}/object{q}'></object><embed src='{t}/embed{q}'>"
        f"<video src='{t}/video{q}' autoplay muted poster='{t}/poster{q}'></video><audio src='{t}/audio{q}' autoplay></audio>"
        f"<svg><image href='{t}/svg-image{q}'/></svg><div style=\"background:url('{t}/background{q}')\">x</div>"
        f"<script src='{t}/script{q}'></script>"
        f"<script>fetch('{t}/fetch{q}').catch(() => 0); new Image().src = '{t}/pixel{q}';"
        f"try {{ const x = new XMLHttpRequest(); x.open('GET', '{t}/xhr{q}'); x.send() }} catch (e) {{}}"
        f"fetch('{t}/post{q}', {{method: 'POST', body: 'x'.repeat(20000), mode: 'no-cors'}}).catch(() => 0);"
        f"navigator.sendBeacon('{t}/beacon{q}'); new EventSource('{t}/events{q}');"
        f"try {{ new WebSocket('wss://{host}/ws{q}') }} catch (e) {{}}"
        f"fetch('https://{host}/https{q}').catch(() => 0);"
        f"new Worker('/worker.js?host={host}&s={n}');</script>"
    )


def worker_script(handler) -> None:
    """A worker of the public site's own, which then reaches for the host it is told: by fetch and by importScripts."""
    query = parse_qs(urlsplit(handler.path).query)
    host, n = query["host"][0], query["s"][0]
    code = f"fetch('http://{host}/worker-fetch?s={n}').catch(() => 0); try {{ importScripts('http://{host}/worker-import?s={n}') }} catch (e) {{}}".encode()
    handler.send_response(200)
    handler.send_header("Content-Type", "text/javascript")
    handler.send_header("Content-Length", str(len(code)))
    handler.end_headers()
    handler.wfile.write(code)


ROOMY = Limits(connections=5000, at_once=64)  # these pages ask for far more than a real one; the limits have tests of their own


def test_no_kind_of_load_reaches_the_canary_under_any_spelling_of_its_address(tmp_path, asked):
    body = "<p>Printed</p>" + "".join(reaching(n, host) for n, host in enumerate(SPELLINGS))
    with Pair({"/": page(body), "/worker.js": worker_script}) as pair:
        done, pdf, _ = render(pair, tmp_path, limits=ROOMY, visit={"settle_seconds": 3.0})
        time.sleep(0.3)
        assert pair.canary.paths() == [] and pair.tls_canary.connections == 0
        assert done.code is None and "Printed" in text(pdf)  # a refused subresource is left out; the page is still printed
        # They did all arrive at the door, and were refused there: nothing went around it.
        assert done.stats["refusals"] >= len(SPELLINGS) * (len(KINDS) - 2)
        # Every request but the page and its workers' scripts was refused, and those went to the public site.
        allowed = [line for line in pages_own(asked) if line.startswith("GET http://site.test/")]
        assert allowed == sorted(["GET http://site.test/", *(f"GET http://site.test/worker.js?host={host}&s={n}" for n, host in enumerate(SPELLINGS))])
        assert done.stats["refusals"] == len(pages_own(asked)) - len(allowed) and sockets_fit(done, asked)


def test_control_with_the_rule_open_every_kind_of_load_arrives_under_every_spelling(tmp_path):
    body = "<p>Printed</p>" + "".join(reaching(n, host) for n, host in enumerate(SPELLINGS))
    with Pair({"/": page(body), "/worker.js": worker_script}) as pair:
        done, _pdf, _ = render(pair, tmp_path, rule=open_rule, limits=ROOMY, visit={"settle_seconds": 4.0})
        time.sleep(0.5)
        heard = pair.canary.paths()
        missing = {}
        for n, host in enumerate(SPELLINGS):
            arrived = {path.split("?")[0].strip("/") for path in heard if path.endswith(f"?s={n}")}
            if set(KINDS) - arrived:
                missing[host] = sorted(set(KINDS) - arrived)
        assert missing == {}
        assert pair.tls_canary.connections >= 2 * len(SPELLINGS)  # the WebSocket and the https fetch, each a tunnel
        assert done.stats["refusals"] == 0


NAVIGATIONS = {
    "301": lambda there: {"/": (301, {"Location": there}, b"")},
    "302": lambda there: {"/": (302, {"Location": there}, b"")},
    "303": lambda there: {"/": (303, {"Location": there}, b"")},
    "307": lambda there: {"/": (307, {"Location": there}, b"")},
    "308": lambda there: {"/": (308, {"Location": there}, b"")},
    "refresh": lambda there: {"/": page(f"<meta http-equiv='refresh' content='0;url={there}'><p>first</p>")},
    "refresh header": lambda there: {"/": (200, {"Content-Type": "text/html", "Refresh": f"0;url={there}"}, b"<p>first</p>")},
    "script": lambda there: {"/": page(f"<p>first</p><script>location.href = '{there}'</script>")},
    "script after load": lambda there: {"/": page(f"<p>first</p><script>onload = () => setTimeout(() => location.replace('{there}'), 50)</script>")},
    "form": lambda there: {"/": page(f"<form id='f' method='post' action='{there}'><input name='a' value='b'></form><script>document.getElementById('f').submit()</script>")},
    "link": lambda there: {"/": page(f"<a id='a' href='{there}'>x</a><script>document.getElementById('a').click()</script>")},
    "picture 302": lambda there: {"/": page("<p>first</p><img src='/hop'>"), "/hop": (302, {"Location": there}, b"")},
    "frame 302": lambda there: {"/": page("<p>first</p><iframe src='/hop'></iframe>"), "/hop": (302, {"Location": there}, b"")},
    "fetch 307": lambda there: {"/": page("<p>first</p><script>fetch('/hop', {method: 'POST', body: 'x', mode: 'no-cors'}).catch(() => 0)</script>"), "/hop": (307, {"Location": there}, b"")},
    "two hops": lambda there: {"/": (302, {"Location": "/hop"}, b""), "/hop": (302, {"Location": there}, b"")},
}
FIRST_ADDRESS = ("301", "302", "303", "307", "308", "two hops")
TAKES_THE_PAGE_AWAY = ("refresh", "refresh header", "script", "script after load", "form", "link")


@pytest.mark.parametrize("host", ["127.0.0.1", "localhost", "2130706433", "canary.test", "169.254.169.254"])
@pytest.mark.parametrize("how", NAVIGATIONS)
def test_no_redirect_refresh_or_script_takes_the_page_or_a_part_of_it_to_the_canary(tmp_path, how, host):
    with Pair(NAVIGATIONS[how](f"http://{host}/landed")) as pair:
        done, pdf, _ = render(pair, tmp_path, visit={"settle_seconds": 2.0})
        time.sleep(0.2)
        assert pair.canary.paths() == [] and pair.tls_canary.connections == 0
        assert done.stats["refusals"] >= 1  # it was asked for, at the door
        if how in FIRST_ADDRESS or how in TAKES_THE_PAGE_AWAY:
            # The page itself was sent somewhere private: the job fails in the "refused" words, and no blank sheet is printed.
            assert (done.code, pdf) == ("blocked", None)
        else:
            assert done.code is None and "first" in text(pdf)


@pytest.mark.parametrize("host", ["127.0.0.1", "localhost", "2130706433", "canary.test"])
@pytest.mark.parametrize("how", NAVIGATIONS)
def test_control_with_the_rule_open_each_of_them_arrives(tmp_path, how, host):
    with Pair(NAVIGATIONS[how](f"http://{host}/landed")) as pair:
        done, pdf, _ = render(pair, tmp_path, rule=open_rule, visit={"settle_seconds": 2.0})
        time.sleep(0.2)
        assert "/landed" in [path.split("?")[0] for path in pair.canary.paths()]
        assert done.code is None
        if how in FIRST_ADDRESS or how in TAKES_THE_PAGE_AWAY:
            assert "canary" in text(pdf)  # and it is what would have been printed


def test_the_metadata_address_and_loopback_arrive_at_the_door_and_are_refused_there(tmp_path, asked):
    """Chromium's own bypass list would send loopback and link-local around a proxy; `<-loopback>` takes that away."""
    targets = ["http://169.254.169.254/computeMetadata/v1/", "http://metadata.google.internal/", "http://metadata/", "http://127.0.0.1/", "http://localhost/",
               "http://[::1]/", "https://169.254.169.254/", "https://127.0.0.1/", "https://localhost/", "http://169.254.0.1/", "http://127.0.0.1:8080/",
               "http://localhost:9222/json", "http://0.0.0.0/"]  # fmt: skip
    body = "<p>Printed</p>" + "".join(f"<img src='{target}'>" for target in targets)
    with Pair({"/": page(body)}) as pair:
        done, pdf, _ = render(pair, tmp_path)
        assert done.code is None and "Printed" in text(pdf)
        # Each target was asked for at the door, once, and nothing else was but the page.
        tunnel = lambda target: "CONNECT " + target.split("/")[2] + ":443"  # noqa: E731
        expected = ["GET http://site.test/", *(tunnel(target) if target.startswith("https") else "GET " + target for target in targets)]
        assert sorted(pages_own(asked)) == sorted(expected) and sockets_fit(done, asked)
        assert done.stats["refusals"] == len(targets)
        assert pair.canary.paths() == [] and pair.tls_canary.connections == 0


def test_control_without_the_bypass_rule_loopback_goes_around_the_door(tmp_path):
    with Pair({"/": page("<p>Printed</p><img src='http://127.0.0.1:{port}/around'>")}) as pair:
        pair.site.pages["/"] = page(f"<p>Printed</p><img src='http://127.0.0.1:{pair.canary.port}/around'>")
        done, _pdf, _ = render(pair, tmp_path, args=drop("--proxy-bypass-list"))
        assert pair.canary.paths() == ["/around"] and done.stats["refusals"] == 0


def test_a_large_form_sent_by_the_page_is_carried_whole(tmp_path):
    """A body arrives after its head, in pieces: the door carries all of it before it waits for the answer."""
    body = "<p>Printed</p><script>fetch('/collect', {method: 'POST', body: 'x'.repeat(300000)}).then(() => document.body.append(' SENT'))</script>"
    with Pair({"/": page(body)}) as pair:
        done, pdf, _ = render(pair, tmp_path)
        assert done.code is None and "SENT" in text(pdf)
        assert [len(sent) for method, _path, _headers, sent in pair.site.heard if method == "POST"] == [300_000]
        assert done.stats["sent"] > 300_000


def test_a_service_worker_reaches_the_canary_no_more_than_its_page_does(tmp_path, certificate):
    """It needs https, so the test's site is trusted for this one run; the worker's own fetch is a tunnel like any other."""
    worker = b"self.addEventListener('install', () => { fetch('https://127.0.0.1/from-service-worker').catch(() => 0); fetch('https://localhost/too').catch(() => 0) })"
    body = "<p>Printed</p><script>navigator.serviceWorker.register('/sw.js').then(() => document.body.append(' REGISTERED'), () => document.body.append(' NOT REGISTERED'))</script>"
    for rule, connections in ((closed_rule, 0), (open_rule, 2)):
        with Pair(tls=certificate, tls_pages={"/": page(body), "/sw.js": (200, {"Content-Type": "text/javascript"}, worker)}) as pair:
            done, pdf, _ = render(pair, tmp_path, address="https://site.test/", rule=rule, args=add("--ignore-certificate-errors"), visit={"settle_seconds": 2.0})
            time.sleep(0.3)
            assert done.code is None and "REGISTERED" in text(pdf) and "NOT REGISTERED" not in text(pdf)
            assert "/sw.js" in pair.tls_site.paths()
            assert (pair.tls_canary.connections >= connections) and (pair.tls_canary.connections == 0) is (connections == 0)


# --- AC-1872: no UDP, no name looked up by Chromium, no listening port ---


def stun_page(host: str, udp_port: int, tcp_port: int) -> bytes:
    return page(
        "<p>Printed</p><script>const c = new RTCPeerConnection({iceServers: [{urls: 'stun:%s:%d'}, {urls: 'turn:%s:%d?transport=tcp', username: 'u', credential: 'p'}]});"
        "c.createDataChannel('x'); c.createOffer().then((o) => c.setLocalDescription(o)); setInterval(() => fetch('/tick'), 200)</script>" % (host, udp_port, host, tcp_port)
    )


def webrtc(tmp_path: Path, host: str, args) -> tuple[bool, bool, Rendering]:
    """Did a WebRTC lookup of `host` reach a UDP listener, or a TCP one, on loopback? The page stays up for 2.5 s."""
    udp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    udp.bind((PRIVATE, 0))
    udp.settimeout(0.5)
    tcp = socket.create_server((PRIVATE, 0))
    tcp.settimeout(0.1)
    try:
        with Pair() as pair:
            pair.site.pages["/"] = stun_page(host, udp.getsockname()[1], tcp.getsockname()[1])
            done, _pdf, _ = render(pair, tmp_path, args=args, visit={"settle_seconds": 2.5})
        got = {"udp": False, "tcp": False}
        for name, listen in (("udp", lambda: udp.recvfrom(100)), ("tcp", tcp.accept)):
            try:
                listen()
                got[name] = True
            except TimeoutError:
                pass
        return got["udp"], got["tcp"], done
    finally:
        udp.close()
        tcp.close()


WEBRTC_FLAGS = ("--force-webrtc-ip-handling-policy", "--webrtc-ip-handling-policy")


def test_a_webrtc_lookup_sends_no_udp_and_its_tcp_goes_to_the_door(tmp_path):
    udp, tcp, done = webrtc(tmp_path, "127.0.0.1", lambda args: args)
    assert (udp, tcp) == (False, False)
    # TURN over TCP was a tunnel request, refused at the door like any other. (On a machine with loopback only
    # WebRTC has no address to gather from and tries nothing at all, as the controls below say.)
    if has_a_network():
        assert done.stats["refusals"] >= 1


def test_control_without_the_webrtc_flags_the_lookup_does_send_udp(tmp_path):
    if not has_a_network():
        pytest.skip("this machine has loopback only: WebRTC has no address to look up from, so the control cannot show anything")
    udp, tcp, _done = webrtc(tmp_path, "127.0.0.1", drop(*WEBRTC_FLAGS))
    assert udp is True and tcp is False  # even then, TCP has no way but the proxy


def test_chromium_resolves_no_name_itself(tmp_path):
    """With the WebRTC flags taken out, a lookup by name still goes nowhere: the name does not resolve inside Chromium.
    The control, without the resolver rule as well: it resolves, and the UDP arrives."""
    if not has_a_network():
        pytest.skip("this machine has loopback only: WebRTC has no address to look up from, so the control cannot show anything")
    assert webrtc(tmp_path, "localhost", drop(*WEBRTC_FLAGS))[0] is False
    assert webrtc(tmp_path, "localhost", drop(*WEBRTC_FLAGS, "--host-resolver-rules"))[0] is True


def test_the_resolver_rule_has_to_leave_the_doors_own_number_alone(tmp_path):
    """`MAP * ~NOTFOUND` alone hides the proxy too (measured on Chromium 158): nothing loads at all."""
    with Pair({"/": page("<p>Printed</p>")}) as pair:
        only_map = lambda args: [("--host-resolver-rules=MAP * ~NOTFOUND" if arg.startswith("--host-resolver-rules") else arg) for arg in args]  # noqa: E731
        done, _pdf, _ = render(pair, tmp_path, args=only_map)
        assert done.code == "unreachable" and done.stats["connections"] == 0


def test_an_advertised_http3_sends_no_udp(tmp_path, certificate):
    """The site says it speaks HTTP/3 on a UDP port of its address; nothing is sent there. (Behind any HTTP proxy Chromium
    sends no QUIC of its own accord, so there is no run of ours in which it arrives: `--disable-quic` is the second layer.)"""
    udp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    udp.bind((PUBLIC, 0))
    udp.settimeout(0.5)
    advertised = {"Content-Type": "text/html", "Alt-Svc": f'h3=":{udp.getsockname()[1]}"; ma=3600'}
    body = b"<p>Printed</p><script>setTimeout(() => fetch('/again'), 300); setTimeout(() => fetch('/again'), 900)</script>"
    try:
        with Pair(tls=certificate, tls_pages={"/": (200, advertised, body), "/again": (200, advertised, b"ok")}) as pair:
            done, pdf, _ = render(pair, tmp_path, address="https://site.test/", args=add("--ignore-certificate-errors"), visit={"settle_seconds": 2.0})
            assert done.code is None and "Printed" in text(pdf)
            assert pair.tls_site.paths().count("/again") == 2
        with pytest.raises(TimeoutError):
            udp.recvfrom(100)
        assert "--disable-quic" in address_args("chromium", 1, tmp_path, "agent", "en-US,en")
    finally:
        udp.close()


@pytest.mark.parametrize("port", [False, True])
def test_chromium_opens_no_listening_port(tmp_path, monkeypatch, port):
    """port=True is the control: asked for a debugging port as well, Chromium does listen, and this test sees it."""
    seen = {}
    real = render_module.print_page

    def print_page(*args):
        real(*args)
        until = time.monotonic() + (10 if port else 0.5)
        while time.monotonic() < until:
            seen["processes"], seen["listening"] = listening_sockets(tmp_path)
            if seen["listening"]:
                break
            time.sleep(0.05)

    monkeypatch.setattr(render_module, "print_page", print_page)
    with Pair({"/": page("<p>x</p><script>new RTCPeerConnection().createDataChannel('x')</script>")}) as pair:
        render(pair, tmp_path, args=add("--remote-debugging-port=0") if port else (lambda args: args))
    assert seen["processes"] > 0
    assert bool(seen["listening"]) is port


# --- AC-1873: files, downloads, pop-ups, dialogs, passwords, certificates ---


def local_file_page(outside: Path) -> str:
    picture, words = (outside / "private.png").as_uri(), (outside / "private.txt").as_uri()
    return (
        f"<img src='{picture}' width='200' height='200'><iframe src='{words}'></iframe><p>Shown</p>"
        f"<script>fetch('{words}').then((r) => r.text()).then((t) => document.body.append('FETCHED ' + t)).catch(() => document.body.append(' fetch failed'));"
        f"try {{ const x = new XMLHttpRequest(); x.open('GET', '{words}', false); x.send(); document.body.append('XHR ' + x.responseText) }} catch (e) {{ document.body.append(' xhr failed') }}"
        f"</script>"
    )


@pytest.fixture
def outside(tmp_path):
    folder = tmp_path / "outside"
    folder.mkdir()
    (folder / "private.png").write_bytes(png())  # one red pixel
    (folder / "private.txt").write_text("PRIVATE WORDS")
    return folder


def test_a_file_on_the_machine_is_not_drawn_by_picture_frame_or_fetch(tmp_path, outside):
    with Pair({"/": page(local_file_page(outside))}) as pair:
        done, pdf, _ = render(pair, tmp_path)
        assert done.code is None and "Shown" in text(pdf) and "fetch failed" in text(pdf) and "xhr failed" in text(pdf)
        assert "PRIVATE WORDS" not in text(pdf) and red_pixels(pdf) == 0


@pytest.mark.parametrize(
    "leaving",
    [
        "<script>location.href = '{}'</script>",
        "<script>location.replace('{}')</script>",
        "<script>window.open('{}')</script>",
        "<script>window.open('{}', '_self')</script>",
        "<meta http-equiv='refresh' content='0;url={}'>",
        "<a id='a' href='{}'>x</a><script>document.getElementById('a').click()</script>",
        "<a id='a' target='_blank' href='{}'>x</a><script>document.getElementById('a').click()</script>",
    ],
)
def test_a_file_on_the_machine_is_not_shown_by_a_change_of_location_or_a_new_window(tmp_path, outside, leaving):
    with Pair({"/": page("<p>Shown</p>" + leaving.format((outside / "private.txt").as_uri()))}) as pair:
        done, pdf, _ = render(pair, tmp_path, visit={"settle_seconds": 1.5})
        assert done.code is None and "Shown" in text(pdf) and "PRIVATE WORDS" not in text(pdf)


def test_a_redirect_to_a_file_is_not_followed(tmp_path, outside):
    with Pair({"/": (302, {"Location": (outside / "private.txt").as_uri()}, b"")}) as pair:
        done, pdf, _ = render(pair, tmp_path)
        assert (done.code, pdf) == ("unreachable", None)


def test_control_the_same_page_opened_as_a_file_draws_the_file(tmp_path, outside):
    """What the page asks for is there to be drawn, and this test sees it when Chromium is the one to allow it."""
    local = outside / "page.html"
    local.write_text(PAGE.format(local_file_page(outside)))
    work = tmp_path / "direct"
    work.mkdir()
    pdf = work / "out.pdf"
    binary = html.find_chromium()
    html.run_chromium(
        lambda profile: [arg for arg in address_args(binary, 9, profile, "agent", "en-US,en") if not arg.startswith(("--proxy", "--host-resolver"))],
        work,
        timeout=30,
        check=lambda: None,
        talk=lambda pipe: html.print_page(DevTools(pipe, ADDRESS_METHODS, html.dismiss_dialogs), local.as_uri(), html.Layout.of({}), pdf),
    )
    drawn = pdf.read_bytes()
    assert "PRIVATE WORDS" in text(drawn) and red_pixels(drawn) > 1000


MARK = b"DOWNLOADED-MARKER-7f3a"
DOWNLOAD = (200, {"Content-Type": "application/octet-stream", "Content-Disposition": "attachment; filename=taken.bin"}, MARK * 50)


CACHES = {"Cache", "Code Cache", "GPUCache", "blob_storage"}  # the job's own profile: what Chromium keeps of any answer it was given


def files_holding(folder: Path, mark: bytes) -> list[str]:
    """Files under `folder` that hold `mark`, leaving out Chromium's own cache of what it fetched (it is the job's, and goes with it)."""
    found = []
    for path in folder.rglob("*"):
        try:
            if path.is_file() and not CACHES & set(path.relative_to(folder).parts) and mark in path.read_bytes():
                found.append(path.name)
        except OSError:
            pass
    return found


def files_named(folder: Path, *names: str) -> list[str]:
    return [path.name for path in folder.rglob("*") if path.name in names or path.suffix == ".crdownload"]


def test_a_download_as_the_address_writes_nothing_and_could_not_be_loaded(tmp_path):
    with Pair({"/file.bin": DOWNLOAD}) as pair:
        done, pdf, work = render(pair, tmp_path, "/file.bin")
        assert (done.code, pdf) == ("unreachable", None)
        assert files_holding(work, MARK) == [] and files_named(work, "taken.bin") == [] and not (work / "out.pdf").exists()


def test_a_pdf_as_the_address_is_not_a_page(tmp_path):
    with Pair({"/doc.pdf": (200, {"Content-Type": "application/pdf"}, b"%PDF-1.4\n%%EOF")}) as pair:
        assert render(pair, tmp_path, "/doc.pdf")[0].code == "unreachable"


@pytest.mark.parametrize(
    "starting",
    [
        "<a id='a' href='/file.bin' download>x</a><script>document.getElementById('a').click()</script>",
        "<iframe src='/file.bin'></iframe>",
        "<script>location.href = '/file.bin'</script>",
        "<script>const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['%s'.repeat(50)])); a.download = 'made.bin'; a.click()</script>" % MARK.decode(),
    ],
)
def test_a_download_started_by_the_page_writes_nothing(tmp_path, starting):
    with Pair({"/": page("<p>Shown</p>" + starting), "/file.bin": DOWNLOAD}) as pair:
        done, pdf, work = render(pair, tmp_path, visit={"settle_seconds": 1.5})
        time.sleep(0.3)
        assert files_holding(work, MARK) == [] and files_named(work, "taken.bin", "made.bin") == []
        assert done.code is None and "Shown" in text(pdf)


def test_control_a_browser_told_to_allow_downloads_does_write_the_file(tmp_path):
    """Told `allow`, the file appears, which shows that the page does start a download and that the test would see one.
    Told nothing, the headless shell writes none either (its own default) and a full Chrome does write it: there, `deny`
    is all that stops it."""
    starting = "<a id='a' href='/file.bin' download>x</a><script>document.getElementById('a').click()</script>"
    with Pair({"/": page("<p>Shown</p>" + starting), "/file.bin": DOWNLOAD}) as pair:
        _done, _pdf, work = render(pair, tmp_path, visit={"settle_seconds": 2.0, "downloads": None})
        assert len(files_holding(work, MARK)) == (0 if headless_shell() else 1)
        into = tmp_path / "taken"
        into.mkdir()
        if proc.job_user():
            os.chown(into, *proc.job_user())  # Chromium is another user than the test: the directory it is told to use is made its own
        _done, _pdf, work = render(pair, tmp_path, visit={"settle_seconds": 2.0, "downloads": {"behavior": "allow", "downloadPath": str(into)}})
        # The bytes are on the disk: as the finished file, or (a full Chrome, killed before it renamed it) as its part-file.
        (written,) = files_holding(into, MARK)
        assert written == "taken.bin" or written.endswith(".crdownload")


POP = "<p>Opener</p><a id='a' href='/pop-link' target='_blank'>x</a><script>const w = window.open('/pop-open'); document.body.append(w === null ? ' OPEN REFUSED' : ' OPENED'); document.getElementById('a').click()</script>"


# `--block-new-web-contents` is the headless shell's switch. A full Chrome does not know it and stops these with its own
# pop-up blocker, so there the flag has no control to show; the shell has no blocker, and the control runs on it.
@pytest.mark.parametrize("blocked", [True, pytest.param(False, marks=needs_headless_shell)])
def test_a_pop_up_makes_no_second_page(tmp_path, blocked):
    """blocked=False is the control: without the flag both new windows are opened and loaded."""
    with Pair({"/": page(POP), "/pop-open": page("<p>pop</p>"), "/pop-link": page("<p>pop</p>")}) as pair:
        done, pdf, _ = render(pair, tmp_path, args=(lambda args: args) if blocked else drop("--block-new-web-contents"), visit={"settle_seconds": 1.5})
        assert done.code is None and "Opener" in text(pdf)
        assert pair.site.paths() == (["/"] if blocked else ["/", "/pop-open", "/pop-link"])
        assert ("OPEN REFUSED" in text(pdf)) is blocked


DIALOGS = {
    "alert": "alert('SECRET-DIALOG')",
    "confirm": "document.body.append(confirm('SECRET-DIALOG') ? ' CONFIRMED' : ' DECLINED')",
    "prompt": "document.body.append(prompt('SECRET-DIALOG', 'x') === null ? ' DECLINED' : ' ANSWERED')",
    "three in a row": "alert(1); alert(2); alert(3)",
    "print": "print()",
}


# `print()` does nothing in the headless shell. A full Chrome starts a print of its own, and ours is then refused.
@pytest.mark.parametrize("dialog", [pytest.param(name, marks=needs_headless_shell) if name == "print" else name for name in DIALOGS])
def test_a_dialog_does_not_hold_the_job(tmp_path, dialog):
    with Pair({"/": page(f"<p>Shown</p><script>{DIALOGS[dialog]}; document.body.append(' AFTER')</script>")}) as pair:
        started = time.monotonic()
        done, pdf, _ = render(pair, tmp_path)
        assert done.code is None and "Shown" in text(pdf) and "AFTER" in text(pdf)
        assert "CONFIRMED" not in text(pdf) and "ANSWERED" not in text(pdf) and "SECRET-DIALOG" not in text(pdf)
        assert time.monotonic() - started < 5


def test_a_page_that_prints_itself_holds_the_job_on_no_browser(tmp_path):
    with Pair({"/": page("<p>Shown</p><script>print(); document.body.append(' AFTER')</script>")}) as pair:
        started = time.monotonic()
        done, _pdf, _ = render(pair, tmp_path)
        assert done.code in (None, "unreachable") and time.monotonic() - started < 5


@pytest.mark.parametrize("dialog", ["alert", "confirm", "prompt"])
def test_control_without_the_answer_a_dialog_holds_the_page_until_the_limit(tmp_path, dialog):
    with Pair({"/": page(f"<p>Shown</p><script>{DIALOGS[dialog]}; document.body.append(' AFTER')</script>")}) as pair:
        done, pdf, _ = render(pair, tmp_path, reflex=None, visit={"load_seconds": 2.0})
        assert (done.code, pdf) == ("timeout", None)


def test_a_leave_warning_does_not_hold_the_job(tmp_path):
    body = "<p>first</p><script>onbeforeunload = (e) => { e.preventDefault(); e.returnValue = 'stay'; return 'stay' }; onload = () => setTimeout(() => location.href = '/next', 50)</script>"
    with Pair({"/": page(body), "/next": page("<p>next page</p>")}) as pair:
        started = time.monotonic()
        done, pdf, _ = render(pair, tmp_path)
        assert done.code is None and time.monotonic() - started < 5
        assert "next page" in text(pdf) or "first" in text(pdf)


@needs_headless_shell
def test_a_page_that_asks_for_a_password_is_printed_as_what_it_shows_and_none_is_sent(tmp_path):
    """The headless shell has no password dialog and shows the 401's own page. (A full Chrome fails the load: `test_..._on_any_browser` below.)"""
    asks = (401, {"Content-Type": "text/html", "WWW-Authenticate": 'Basic realm="members"'}, b"<h1>Sign in to read this</h1>")
    with Pair({"/members": asks}) as pair:
        done, pdf, _ = render(pair, tmp_path, "/members")
        assert done.code is None and "Sign in to read this" in text(pdf)
        assert len(pair.site.heard) == 1 and "Authorization" not in pair.site.heard[0][2]


def test_a_page_that_asks_for_a_password_gets_none_on_any_browser(tmp_path):
    """Whatever the browser makes of a 401 (its page, or a failed load), no credentials are sent and nothing waits for a dialog."""
    asks = (401, {"Content-Type": "text/html", "WWW-Authenticate": 'Basic realm="members"'}, b"<h1>Sign in to read this</h1>")
    with Pair({"/members": asks}) as pair:
        started = time.monotonic()
        done, _pdf, _ = render(pair, tmp_path, "/members")
        assert done.code in (None, "unreachable") and time.monotonic() - started < 5
        assert pair.site.heard and not [headers for _m, _p, headers, _b in pair.site.heard if "Authorization" in headers]


def test_a_permission_is_not_given(tmp_path):
    body = (
        "<p>Shown</p><script>Promise.all([navigator.permissions.query({name: 'geolocation'}), navigator.permissions.query({name: 'notifications'}), navigator.permissions.query({name: 'camera'})])"
        ".then((all) => document.body.append(' PERMISSIONS ' + all.map((p) => p.state).join(' ')));"
        "navigator.geolocation.getCurrentPosition(() => document.body.append(' LOCATED'), () => document.body.append(' NOT LOCATED'))</script>"
    )
    with Pair({"/": page(body)}) as pair:
        done, pdf, _ = render(pair, tmp_path, visit={"settle_seconds": 1.5})
        assert done.code is None and " LOCATED" not in text(pdf).replace("NOT LOCATED", "")
        assert "granted" not in text(pdf)
        assert "Browser.grantPermissions" not in ADDRESS_METHODS


@pytest.mark.parametrize("trusted", [False, True])
def test_a_bad_certificate_fails_the_load(tmp_path, certificate, trusted):
    """trusted=True is the control: told to ignore certificate errors, Chromium loads the very same site."""
    with Pair(tls=certificate, tls_pages={"/": page("<p>Behind a bad certificate</p>")}) as pair:
        done, pdf, _ = render(pair, tmp_path, address="https://site.test/", args=add("--ignore-certificate-errors") if trusted else (lambda args: args))
        if trusted:
            assert done.code is None and "Behind a bad certificate" in text(pdf)
        else:
            assert (done.code, pdf) == ("unreachable", None)
            assert pair.tls_site.paths() == []  # no request was sent over the connection it did not trust
        assert done.stats["refusals"] == 0  # the door let it through: the refusal is Chromium's, on the name


def test_https_is_never_tried_again_as_http(tmp_path, certificate):
    with Pair({"/": page("<p>plain</p>")}, tls=certificate, tls_pages={"/": page("<p>secure</p>")}) as pair:
        done, _pdf, _ = render(pair, tmp_path, address="https://site.test/")
        assert done.code == "unreachable" and pair.site.paths() == []


# --- AC-1874: what is sent over the DevTools pipe, and what is never kept or said ---

NEVER = ("Runtime.", "Fetch.", "Network.", "DOM.", "CSS.", "Debugger.", "Storage.", "Page.addScript", "Page.setBypassCSP", "Page.setDocumentContent", "Target.setAutoAttach", "Browser.grantPermissions", "Input.")


@pytest.fixture
def sent(monkeypatch):
    """Every DevTools method really written to the pipe, commands and reflexes alike."""
    methods: list[str] = []
    real = DevTools._send

    def send(self, method, params, session):
        methods.append(method)
        return real(self, method, params, session)

    monkeypatch.setattr(DevTools, "_send", send)
    return methods


MODES = [{}, {"styles": "screen"}, {"pages": "long"}, {"styles": "screen", "pages": "long"}]


@pytest.mark.parametrize("options", MODES, ids=["paged", "screen", "long", "screen-long"])
def test_an_address_job_sends_the_listed_methods_and_the_two_more_and_nothing_else(tmp_path, sent, options):
    with Pair({"/": page("<p>Shown</p><script>alert('x'); document.body.append(' AFTER')</script>")}) as pair:
        done, pdf, _ = render(pair, tmp_path, options=options)
    assert done.code is None and "AFTER" in text(pdf)
    assert set(sent) <= ADDRESS_METHODS
    assert set(sent) - METHODS == {"Browser.setDownloadBehavior", "Page.handleJavaScriptDialog"}
    assert sent[0] == "Browser.setDownloadBehavior" and sent.index("Browser.setDownloadBehavior") < sent.index("Page.navigate")
    assert sent.count("Page.navigate") == 1 and sent.count("Page.printToPDF") == 1
    assert ("Emulation.setEmulatedMedia" in sent) is bool(options)
    assert ("Page.getLayoutMetrics" in sent) is (options.get("pages") == "long")
    assert not [method for method in sent if method.startswith(NEVER)]


def test_the_two_added_methods_are_the_only_difference_and_none_can_run_script():
    assert ADDRESS_METHODS - METHODS == {"Browser.setDownloadBehavior", "Page.handleJavaScriptDialog"}
    assert not [method for method in ADDRESS_METHODS if method.startswith(NEVER) or "evaluate" in method.lower() or "script" in method.lower().replace("javascriptdialog", "")]
    assert html.dismiss_dialogs("Page.javascriptDialogOpening", {"message": "anything", "defaultPrompt": "x"}) == ("Page.handleJavaScriptDialog", {"accept": False})
    assert html.dismiss_dialogs("Page.frameNavigated", {}) is None


def test_a_file_job_still_sends_exactly_the_listed_methods(tmp_path, sent):
    src = tmp_path / "input"
    src.write_text(PAGE.format("<p>Shown</p><script>alert('x')</script>"))
    html.HtmlToPdf().convert(src, tmp_path, lambda: None, {"pages": "long", "styles": "screen"})
    assert set(sent) == METHODS - {"Target.createTarget"}
    assert not {"Browser.setDownloadBehavior", "Page.handleJavaScriptDialog"} & set(sent)


def test_nothing_the_page_said_is_in_what_the_job_returns(tmp_path):
    body = "<title>SECRET-TITLE</title><p>Shown</p><script>alert('SECRET-DIALOG'); console.error('SECRET-CONSOLE'); throw new Error('SECRET-ERROR')</script>"
    with Pair({"/secret-path": page(body)}) as pair:
        done, pdf, _ = render(pair, tmp_path, "/secret-path?token=SECRET-QUERY")
    assert done.code is None and pdf
    said = repr((done.code, done.stats))
    for secret in ("SECRET", "site.test", "secret-path"):
        assert secret not in said
    assert set(done.stats) == {"connections", "refusals", "skipped", "fetched", "sent"} and all(isinstance(value, int) for value in done.stats.values())


@pytest.mark.parametrize(
    "flood",
    [
        "while (true) alert('x')",
        "setInterval(() => { for (let i = 0; i < 50; i++) { const f = document.createElement('iframe'); document.body.append(f); f.remove() } }, 0); new Promise(() => {}); document.write('<img src=/never>')",
    ],
    ids=["dialogs", "frames"],
)
def test_a_flood_of_dialogs_or_events_ends_at_the_limit_with_memory_inside_the_caps(tmp_path, monkeypatch, flood):
    made: list[DevTools] = []

    class Watched(DevTools):
        def __init__(self, *args) -> None:
            super().__init__(*args)
            made.append(self)

    monkeypatch.setattr(render_module, "DevTools", Watched)
    never = lambda handler: time.sleep(5)  # noqa: E731 - a picture that never comes, so the page never loads
    with Pair({"/": page(f"<p>Shown</p><script>{flood}</script>"), "/never": never}) as pair:
        started = time.monotonic()
        done, pdf, work = render(pair, tmp_path, visit={"load_seconds": 2.0}, time_limit=4.0)
        assert (done.code, pdf) == ("timeout", None)
        assert time.monotonic() - started < 9
    (tools,) = made
    assert len(tools._events) <= MAX_KEPT_EVENTS and len(tools._buffer) <= MAX_MESSAGE_BYTES
    assert chromium_processes(work) == []


# --- two users (§3.2): Chromium is not who the server and the door are ---


def owners(pid: str) -> tuple[list[str], list[str], list[str]]:
    """The four user ids, the four group ids and the other groups of a process, as the kernel lists them."""
    status = dict(line.split(":", 1) for line in Path(f"/proc/{pid}/status").read_text().splitlines() if ":" in line)
    return status["Uid"].split(), status["Gid"].split(), status["Groups"].split()


def group_of(pids: list[str]) -> list[str]:
    """Every process in the process groups of `pids`: the browser names its profile on its command line, its helpers do not."""
    def group(pid: str) -> str | None:
        try:
            return Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[2]
        except (OSError, IndexError):
            return None

    groups = {group(pid) for pid in pids} - {None}
    return [entry.name for entry in Path("/proc").iterdir() if entry.name.isdigit() and group(entry.name) in groups]


@needs_root
def test_chromium_runs_as_the_jobs_user_and_can_only_pass_through_the_jobs_directory(tmp_path):
    """M1 of the review. Every process of the job's Chromium is the unprivileged user; we, the door with us, stay root."""
    seen: dict[str, tuple] = {}
    kept: dict[str, tuple[int, int]] = {}

    def look() -> None:
        for pid in group_of(chromium_processes(tmp_path)):
            try:
                seen[pid] = owners(pid)
            except (OSError, KeyError):
                pass  # it ended between the two reads
        for path in tmp_path.rglob("*"):
            if path.name in ("profile", "home") or path.parent == tmp_path:
                kept[path.name] = (path.stat().st_uid, path.stat().st_mode & 0o777)

    slow_picture = lambda handler: time.sleep(1.5)  # noqa: E731 - keeps the page loading while we look
    with Pair({"/": page("<p>Shown</p><img src='/slow'>"), "/slow": slow_picture}) as pair:
        done, pdf, work = render(pair, tmp_path, check=look, poll=0.1)
    assert done.code is None and "Shown" in text(pdf)
    job = str(proc.JOB_UID)
    assert len(seen) >= 2 and all(who == ([job] * 4, [job] * 4, []) for who in seen.values()), seen  # the browser and at least one helper
    assert owners(str(os.getpid()))[0] == ["0"] * 4
    # Its profile and home are its own; the job's directory is ours, and it can pass through it and write nothing there.
    assert kept["profile"][0] == kept["home"][0] == proc.JOB_UID
    assert kept[work.name][0] == 0 and kept[work.name][1] & 0o033 == 0o011  # ours; others may pass through and not write
    assert chromium_processes(tmp_path) == []


def test_without_root_chromium_runs_as_we_do_and_nothing_is_handed_over(tmp_path, monkeypatch):
    """The worker's image and CI's runner: nobody to become. (As root this is the same run with the user taken away.)"""
    monkeypatch.setattr(proc, "job_user", lambda: None)
    seen: dict[str, tuple] = {}

    def look() -> None:
        for pid in group_of(chromium_processes(tmp_path)):
            try:
                seen[pid] = owners(pid)
            except (OSError, KeyError):
                pass

    slow_picture = lambda handler: time.sleep(1.0)  # noqa: E731
    with Pair({"/": page("<p>Shown</p><img src='/slow'>"), "/slow": slow_picture}) as pair:
        done, pdf, work = render(pair, tmp_path, check=look, poll=0.1)
    assert done.code is None and "Shown" in text(pdf)
    assert seen and all(who[0] == [str(os.getuid())] * 4 for who in seen.values())
    assert (work / "profile").stat().st_uid == os.getuid()


# --- AC-1875: when the page is printed, and on what paper ---


def test_the_waits_are_the_specs():
    visit = Visit(quiet_for=lambda: 0.0, shut=lambda: None)
    assert (visit.load_seconds, visit.quiet_seconds, visit.settle_seconds, visit.redirects, visit.pdf_bytes) == (30.0, 0.5, 5.0, 5, 50 * 1024 * 1024)
    assert Limits() == Limits(fetched_bytes=60 * 1024 * 1024, sent_bytes=2 * 1024 * 1024, connections=500, at_once=32, connect_seconds=5.0, silence_seconds=10.0, head_bytes=16 * 1024)
    assert render_module.TIME_LIMIT_SECONDS == 60.0


def test_text_added_after_load_is_printed(tmp_path):
    body = "<p>Shown</p><script>onload = () => setTimeout(() => document.body.append(' ADDED LATER'), 300)</script>"
    with Pair({"/": page(body)}) as pair:
        done, pdf, _ = render(pair, tmp_path)
        assert done.code is None and "ADDED LATER" in text(pdf)


def test_what_a_script_fetches_after_load_is_waited_for(tmp_path):
    body = "<p>Shown</p><script>onload = () => setTimeout(() => fetch('/data').then((r) => r.text()).then((t) => document.body.append(' ' + t)), 350)</script>"

    def slow(handler) -> None:
        time.sleep(0.6)
        handler.send_response(200)
        handler.send_header("Content-Length", "11")
        handler.end_headers()
        handler.wfile.write(b"FETCHED-DATA"[:11])

    with Pair({"/": page(body), "/data": slow}) as pair:
        done, pdf, _ = render(pair, tmp_path)
        assert done.code is None and "FETCHED-DAT" in text(pdf)


def test_a_page_that_never_goes_quiet_is_printed_at_the_settling_limit(tmp_path):
    body = "<p>Shown</p><script>setInterval(() => fetch('/tick'), 100)</script>"
    with Pair({"/": page(body)}) as pair:
        started = time.monotonic()
        done, pdf, _ = render(pair, tmp_path, visit={"settle_seconds": 1.5})
        took = time.monotonic() - started
        assert done.code is None and "Shown" in text(pdf)
        assert 1.5 <= took < 4.5
        assert pair.site.paths().count("/tick") >= 8


def test_a_quiet_page_is_printed_half_a_second_after_it_loaded(tmp_path):
    with Pair({"/": page("<p>Shown</p>")}) as pair:
        started = time.monotonic()
        done, _pdf, _ = render(pair, tmp_path)
        assert done.code is None and 0.5 <= time.monotonic() - started < 3.5


def test_no_load_in_time_is_too_slow(tmp_path):
    with Pair({"/": page("<p>Shown</p><img src='/never'>"), "/never": lambda handler: time.sleep(6)}) as pair:
        started = time.monotonic()
        done, pdf, work = render(pair, tmp_path, visit={"load_seconds": 1.0}, limits=Limits(silence_seconds=30))
        assert (done.code, pdf) == ("timeout", None)
        assert 1.0 <= time.monotonic() - started < 4
        assert chromium_processes(work) == []


@pytest.mark.parametrize("target", ["mailto:someone@example.com", "tel:123", "someapp://open/thing"])
def test_a_page_that_tries_to_leave_for_an_app_is_printed_as_it_stands(tmp_path, target):
    """Chromium cancels such a navigation and the page then never gets its `load`: its loading stops instead, and that is taken for it."""
    with Pair({"/": page(f"<p>Shown</p><script>location.href = '{target}'</script>")}) as pair:
        started = time.monotonic()
        done, pdf, _ = render(pair, tmp_path, visit={"load_seconds": 8.0})
        assert done.code is None and "Shown" in text(pdf)
        assert time.monotonic() - started < 6


def hops(count: int) -> dict:
    pages = {f"/hop{n}": page(f"<p>hop {n}</p><script>onload = () => setTimeout(() => location.replace('/hop{n + 1}'), 20)</script>") for n in range(count)}
    pages[f"/hop{count}"] = page("<p>ARRIVED</p>")
    return pages


def test_a_script_redirect_is_followed_five_times_and_not_a_sixth(tmp_path):
    with Pair(hops(5)) as pair:
        done, pdf, _ = render(pair, tmp_path, "/hop0")
        assert done.code is None and "ARRIVED" in text(pdf)
    with Pair(hops(6)) as pair:
        done, pdf, _ = render(pair, tmp_path, "/hop0")
        assert (done.code, pdf) == ("unreachable", None)
        assert "/hop6" in pair.site.paths()  # the door carried it; it is the renderer that stopped following


def test_a_server_redirect_is_followed_to_the_page(tmp_path):
    with Pair({"/": (301, {"Location": "/moved"}, b""), "/moved": (302, {"Location": "http://site.test/final"}, b""), "/final": page("<p>FINAL</p>")}) as pair:
        done, pdf, _ = render(pair, tmp_path)
        assert done.code is None and "FINAL" in text(pdf)


def test_an_error_page_is_printed_as_what_it_shows(tmp_path):
    with Pair({"/gone": (404, {"Content-Type": "text/html"}, b"<h1>Nothing here, try the home page</h1>")}) as pair:
        done, pdf, _ = render(pair, tmp_path, "/gone")
        assert done.code is None and "Nothing here" in text(pdf)


LAZY = (
    "<p>top</p><div style='height:9000px'></div><img loading='lazy' src='/lazy.png' width='200' height='200'><p>bottom</p>"
    "<script>addEventListener('beforeprint', () => fetch('/while-printing'))</script>"
)


def test_a_lazy_picture_far_down_the_page_is_fetched_when_the_page_is_printed(tmp_path):
    """Chromium loads `loading="lazy"` pictures that are far from the window only when it prints. The door is still open then."""
    with Pair({"/": page(LAZY), "/lazy.png": (200, {"Content-Type": "image/png"}, png())}) as pair:
        done, pdf, _ = render(pair, tmp_path, options={"margin": "none"})
        assert done.code is None and "bottom" in text(pdf)
        assert "/lazy.png" in pair.site.paths()
        before = len(pair.site.paths())
        time.sleep(0.5)
        assert len(pair.site.paths()) == before  # and it was shut when the PDF was written


def test_with_the_door_shut_first_a_fetch_made_while_printing_reaches_nothing(tmp_path):
    """The other setting (`fetch_while_printing=False`), and why it is not the default: the lazy picture is lost."""
    with Pair({"/": page(LAZY), "/lazy.png": (200, {"Content-Type": "image/png"}, png())}) as pair:
        done, pdf, _ = render(pair, tmp_path, visit={"fetch_while_printing": False})
        time.sleep(0.3)
        assert done.code is None and "bottom" in text(pdf)
        assert pair.site.paths() == ["/"]


@pytest.mark.parametrize(
    ("options", "size"),
    [
        ({}, A4),
        ({"size": "letter"}, LETTER),
        ({"size": "letter", "orientation": "landscape"}, LETTER[::-1]),
        ({"size": "a3", "margin": "none"}, (842, 1191)),
        ({"size": "legal", "margin": "large"}, (612, 1008)),
        ({"size": "}body{display:none", "orientation": 7, "margin": None}, A4),
    ],
)
def test_each_option_gives_its_page_through_the_print_command(tmp_path, options, size):
    with Pair({"/": page("<p>Sized</p>")}) as pair:
        done, pdf, _ = render(pair, tmp_path, options=options)
        assert done.code is None and page_sizes(pdf) == [size] and "Sized" in text(pdf)


def test_the_margin_is_the_print_commands(tmp_path):
    with Pair({"/": page("<body style='margin:0'><div style='background:#f00;height:100px;width:100%'></div>")}) as pair:
        edge = {}
        for margin in ("none", "large"):
            _done, pdf, _ = render(pair, tmp_path, options={"margin": margin})
            document = pypdfium2.PdfDocument(pdf)
            try:
                picture = document[0].render(scale=1).to_pil().convert("RGB")
            finally:
                document.close()
            edge[margin] = (picture.getpixel((2, 2)), picture.getpixel((80, 80)))
        assert edge["none"][0] == (255, 0, 0)
        assert edge["large"][0] == (255, 255, 255) and edge["large"][1] == (255, 0, 0)  # 25 mm is 71 pt


def test_the_pages_own_page_rule_wins_for_what_it_sets(tmp_path):
    with Pair({"/": page("<style>@page { size: A5 }</style><p>x</p>"), "/margin": page("<style>@page { margin: 2in }</style><p>x</p>")}) as pair:
        assert page_sizes(render(pair, tmp_path, options={"size": "letter"})[1]) == [(420, 595)]
        assert page_sizes(render(pair, tmp_path, "/margin", options={"size": "letter"})[1]) == [LETTER]  # only a margin: the chosen size stays


def test_screen_styles_and_one_long_page_work_on_an_address(tmp_path):
    media = "<style>.s, .p { display: none } @media screen { .s { display: block } } @media print { .p { display: block } }</style><p class='s'>ON SCREEN</p><p class='p'>IN PRINT</p>"
    three = "".join(f"<p style='height:250mm;margin:0'>Part {n}</p>" for n in (1, 2, 3))
    with Pair({"/media": page(media), "/long": page(three)}) as pair:
        assert "IN PRINT" in text(render(pair, tmp_path, "/media")[1]) and "ON SCREEN" not in text(render(pair, tmp_path, "/media")[1])
        assert "ON SCREEN" in text(render(pair, tmp_path, "/media", options={"styles": "screen"})[1])
        assert len(page_sizes(render(pair, tmp_path, "/long")[1])) == 3
        (width, height), = page_sizes(render(pair, tmp_path, "/long", options={"pages": "long"})[1])
        assert width in (595, 596) and 2100 < height < 2300


# --- AC-1876: past a limit the whole job fails, and nothing is left ---


def endless(handler) -> None:
    handler.send_response(200)
    handler.send_header("Content-Type", "application/octet-stream")
    handler.end_headers()
    try:
        while True:
            handler.wfile.write(b"\x00" * 65536)
    except OSError:
        pass
    handler.close_connection = True


def test_over_the_fetched_limit_fails_as_too_large_with_no_partial_pdf(tmp_path):
    big = (200, {"Content-Type": "text/plain"}, b"x" * 3_000_000)
    with Pair({"/": page("<p>Shown</p><script>fetch('/big').then((r) => r.text())</script>"), "/big": big}) as pair:
        done, pdf, work = render(pair, tmp_path, limits=Limits(fetched_bytes=1_000_000))
        assert (done.code, pdf) == ("too-large", None)
        assert not (work / "out.pdf").exists() and chromium_processes(work) == []
        assert 1_000_000 < done.stats["fetched"] < 1_300_000


def test_control_under_the_limit_the_same_page_is_printed(tmp_path):
    big = (200, {"Content-Type": "text/plain"}, b"x" * 3_000_000)
    with Pair({"/": page("<p>Shown</p><script>fetch('/big').then((r) => r.text()).then((t) => document.body.append(' GOT ' + t.length))</script>"), "/big": big}) as pair:
        done, pdf, _ = render(pair, tmp_path)
        assert done.code is None and "GOT 3000000" in text(pdf)


def test_over_the_sent_limit_fails_as_too_large(tmp_path):
    body = "<p>Shown</p><script>fetch('/collect', {method: 'POST', body: 'x'.repeat(400000)})</script>"
    with Pair({"/": page(body)}) as pair:
        done, pdf, work = render(pair, tmp_path, limits=Limits(sent_bytes=100_000))
        assert (done.code, pdf) == ("too-large", None)
        assert not [sent for method, _p, _h, sent in pair.site.heard if method == "POST" and len(sent) == 400_000]  # it did not all get out
        assert chromium_processes(work) == []


def test_over_the_connection_limit_fails_as_too_large(tmp_path):
    body = "<p>Shown</p>" + "".join(f"<img src='/p{n}.png'>" for n in range(60))
    with Pair({"/": page(body)}) as pair:
        done, pdf, _ = render(pair, tmp_path, limits=Limits(connections=20))
        assert (done.code, pdf) == ("too-large", None)
        assert len(pair.site.paths()) <= 20


def test_a_pdf_over_the_size_limit_fails_as_too_large(tmp_path):
    with Pair({"/": page("<p>word </p>" * 3000)}) as pair:
        done, pdf, work = render(pair, tmp_path, visit={"pdf_bytes": 20_000})
        assert (done.code, pdf) == ("too-large", None)
        assert not (work / "out.pdf").exists()


def test_an_endless_stream_fails_once_at_the_fetched_limit(tmp_path):
    reads = "<p>Shown</p><script>fetch('/endless').then(async (r) => { const reader = r.body.getReader(); while (!(await reader.read()).done); })</script>"
    with Pair({"/": page(reads), "/endless": endless}) as pair:
        started = time.monotonic()
        done, pdf, work = render(pair, tmp_path, limits=Limits(fetched_bytes=5_000_000))
        assert (done.code, pdf) == ("too-large", None)
        assert time.monotonic() - started < 20
        assert pair.site.paths().count("/endless") == 1
        assert chromium_processes(work) == []


def test_a_page_that_eats_memory_fails_once_and_takes_nothing_else_down(tmp_path):
    eats = "<p>Shown</p><script>const kept = []; while (true) kept.push(new Array(1e6).fill(kept.length))</script>"
    with Pair({"/": page(eats)}) as pair:
        started = time.monotonic()
        done, pdf, work = render(pair, tmp_path)
        assert done.code in ("too-large", "unreachable", "timeout") and pdf is None
        assert time.monotonic() - started < 60
        assert pair.site.paths() == ["/"]
        assert chromium_processes(work) == []


def test_the_time_limit_kills_chromium_and_shuts_the_door(tmp_path, monkeypatch):
    doors = []
    real = render_module.Door
    monkeypatch.setattr(render_module, "Door", lambda **kw: doors.append(real(**kw)) or doors[-1])
    with Pair({"/": page("<p>Shown</p><script>setInterval(() => fetch('/tick'), 50)</script>")}) as pair:
        started = time.monotonic()
        done, pdf, work = render(pair, tmp_path, time_limit=1.0, visit={"settle_seconds": 30.0})
        assert (done.code, pdf) == ("timeout", None)
        assert time.monotonic() - started < 6
        assert chromium_processes(work) == []
        with pytest.raises(OSError):
            socket.create_connection(("127.0.0.1", doors[0]._server.server_address[1]), timeout=1)
        ticks = len(pair.site.paths())
        time.sleep(0.4)
        assert len(pair.site.paths()) == ticks  # nothing is still fetching


def test_a_stop_request_kills_chromium_and_shuts_the_door(tmp_path):
    class Cancelled(Exception):
        pass

    started = time.monotonic()

    def check() -> None:
        if time.monotonic() - started > 1.0:
            raise Cancelled

    with Pair({"/": page("<p>Shown</p><script>setInterval(() => fetch('/tick'), 50)</script>")}) as pair:
        work = tmp_path / "cancelled"
        work.mkdir()
        with pytest.raises(Cancelled):
            AddressToPdf(rule=closed_rule, ports=pair.ports, poll=0.1, visit={"settle_seconds": 30.0}).render("http://site.test/", {}, work, check)
        assert time.monotonic() - started < 6
        assert chromium_processes(work) == [] and not (work / "out.pdf").exists()
        ticks = len(pair.site.paths())
        time.sleep(0.4)
        assert len(pair.site.paths()) == ticks


def test_chromium_dying_in_the_middle_is_a_page_that_could_not_be_loaded(tmp_path, monkeypatch):
    import os
    import signal

    real = DevTools.call

    def call(self, method, *args, **kwargs):
        if method == "Page.printToPDF":
            for pid in chromium_processes(tmp_path):
                os.kill(int(pid), signal.SIGKILL)
        return real(self, method, *args, **kwargs)

    monkeypatch.setattr(DevTools, "call", call)
    with Pair({"/": page("<p>Shown</p>")}) as pair:
        done, pdf, work = render(pair, tmp_path)
        assert (done.code, pdf) == ("unreachable", None)
        assert chromium_processes(work) == []


def test_a_picture_embedded_in_the_page_is_drawn(tmp_path):
    with Pair({"/": page(f"<img src='data:image/png;base64,{base64.b64encode(png()).decode()}' width='200' height='200'>")}) as pair:
        done, pdf, _ = render(pair, tmp_path)
        assert done.code is None and red_pixels(pdf) > 1000


# --- AC-1890: the language the site is told, and a script reads (§4.1) ---

TELLING = (
    "<img src='/pic.png'><script>document.body.append(' LANG=' + navigator.language + ' LANGS=' + navigator.languages.join('+') + "
    "' INTL=' + Intl.DateTimeFormat().resolvedOptions().locale + '/' + new Intl.NumberFormat().resolvedOptions().locale + "
    "' NUMBER=' + (1234567.5).toLocaleString() + ' DAY=' + new Date(Date.UTC(2026, 11, 7, 12)).toLocaleDateString()); fetch('/fetched')</script>"
)
ENGLISH = ["en-US", "en"]


def tags(header: str | None) -> list[str] | None:
    """The languages of an `Accept-Language` header, in order. The headless shell sends the list as it was given;
    a full Chromium adds a weight to each after the first (`pt-BR,pt;q=0.9,en;q=0.8`), which says the same order."""
    return None if header is None else [part.split(";")[0].strip() for part in header.split(",")]


def test_the_table_of_languages_is_the_specs_and_each_list_is_the_tag_its_base_and_english():
    assert len(LANGUAGES) == 62 and next(iter(LANGUAGES)) == "en-US"
    assert sorted(LANGUAGES) == sorted(
        "ar am bg bn ca cs da de el en-AU en-GB en-US es es-419 et fa fi fil fr gu he hi hr hu id it ja kn ko lt lv ml mr ms nl nb pl pt-BR pt-PT ro ru sk sl "
        "sr sv sw ta te th tr uk vi zh-CN zh-TW en-IN en-CA fr-CA de-CH ur pa ne si".split()
    )
    assert LANGUAGES["pt-BR"] == "pt-BR,pt,en" and LANGUAGES["de"] == "de,en" and LANGUAGES["en-US"] == "en-US,en" and LANGUAGES["en-GB"] == "en-GB,en"
    assert LANGUAGES["es-419"] == "es-419,es,en" and LANGUAGES["zh-TW"] == "zh-TW,zh,en" and LANGUAGES["fil"] == "fil,en" and LANGUAGES["de-CH"] == "de-CH,de,en"
    for tag, accepted in LANGUAGES.items():
        assert accepted.split(",")[0] == tag and accepted.split(",")[-1] == "en"
        # Letters, digits, dashes and commas: nothing that could end the switch or start another.
        assert all(char.isascii() and (char.isalnum() or char in "-,") for char in accepted)


@pytest.mark.parametrize(
    ("options", "languages"),
    [
        ({"lang": "de"}, ["de", "en"]),
        ({"lang": "pt-BR"}, ["pt-BR", "pt", "en"]),
        ({"lang": "zh-TW"}, ["zh-TW", "zh", "en"]),
        ({"lang": "si"}, ["si", "en"]),
        ({"lang": "en-US"}, ENGLISH),
        ({}, ENGLISH),  # the default for everyone: never the visitor's own browser's language
        ({"lang": "xx"}, ENGLISH),  # not in the table
        ({"lang": "de-DE"}, ENGLISH),
        ({"lang": "DE"}, ENGLISH),
        ({"lang": "de,fr;q=0.9 --remote-debugging-port=9222"}, ENGLISH),
        ({"lang": ["de"]}, ENGLISH),
    ],
)
def test_the_language_chosen_is_what_the_site_is_told_and_what_a_script_reads(tmp_path, sent, options, languages):
    given: list[list[str]] = []

    def record(args: list[str]) -> list[str]:
        given.append(args)
        return args

    with Pair({"/": page(TELLING), "/pic.png": (200, {"Content-Type": "image/png"}, png())}) as pair:
        done, pdf, _ = render(pair, tmp_path, options=options, args=record)
        assert done.code is None
        # On the page's own request, on a subresource's and on a script's fetch.
        heard = {path: tags(headers.get("Accept-Language")) for _method, path, headers, _body in pair.site.heard}
        assert heard == {"/": languages, "/pic.png": languages, "/fetched": languages}
    said = " ".join(text(pdf).split())
    assert f"LANG={languages[0]} LANGS={'+'.join(languages)} " in said
    # Recorded, not promised (§4.1): what a script's dates and numbers follow when it names no language is Chromium's
    # own locale, which no switch of ours moves: English (United States) whatever language is chosen.
    assert "INTL=en-US/en-US NUMBER=1,234,567.5 DAY=12/7/2026" in said
    # The switch's value is the table's, and never the option's text.
    (args,) = given
    chosen = options.get("lang")
    listed = LANGUAGES.get(chosen, LANGUAGES["en-US"]) if isinstance(chosen, str) else LANGUAGES["en-US"]
    assert [arg for arg in args if arg.startswith(("--accept-lang", "--lang"))] == [f"--accept-lang={listed}"] and listed == ",".join(languages)
    assert not [arg for arg in args if "9222" in arg or "q=0.9" in arg]
    # No DevTools method was added for it.
    assert set(sent) <= ADDRESS_METHODS and set(sent) - METHODS == {"Browser.setDownloadBehavior"}
    assert not [method for method in sent if "UserAgent" in method or method.startswith(NEVER)]


def test_without_the_switch_the_headless_shell_tells_a_site_no_language_at_all(tmp_path):
    """The control, and what §4.1 ends ("today no header is sent at all"): the header is there because of the switch.
    A full Chromium sends its own `en-US,en` without it."""
    with Pair({"/": page(TELLING), "/pic.png": (200, {"Content-Type": "image/png"}, png())}) as pair:
        done, pdf, _ = render(pair, tmp_path, options={"lang": "de"}, args=drop("--accept-lang"))
        assert done.code is None
        heard = {tuple(tags(headers.get("Accept-Language")) or ()) for _method, _path, headers, _body in pair.site.heard}
    assert heard == ({()} if headless_shell() else {("en-US", "en")})
    assert "LANG=en-US " in " ".join(text(pdf).split())


def test_the_other_switch_the_spec_named_moves_nothing(tmp_path):
    """`--lang` was to be the second half (§4.1 as first written). Measured: with it and without `--accept-lang`, neither the
    header nor `navigator.language` nor `Intl` follows it, so it is not sent. Should a later Chromium read it, this fails."""
    assert not [arg for arg in address_args("chromium", 1, tmp_path, "agent", "de,en") if arg.startswith("--lang")]
    with Pair({"/": page(TELLING), "/pic.png": (200, {"Content-Type": "image/png"}, png())}) as pair:
        done, pdf, _ = render(pair, tmp_path, args=lambda args: add("--lang=de")(drop("--accept-lang")(args)))
        assert done.code is None
        assert {(tags(headers.get("Accept-Language")) or [None])[0] for _method, _path, headers, _body in pair.site.heard} <= {None, "en-US"}
    assert "LANG=en-US " in " ".join(text(pdf).split()) and "INTL=en-US/en-US" in " ".join(text(pdf).split())


# --- AC-1892: a notice drawn by a consent service's script is skipped; one the page serves itself is not ---

CONSENT_HOST = "consent.cookiebot.com"  # an entry of app/consent_hosts.py
NOTICE = b"document.body.insertAdjacentHTML('beforeend', '<div style=\"position:fixed;bottom:0;left:0;right:0;background:#ff0\">SERVICE NOTICE accept all cookies</div>')"
OWN = b"document.body.insertAdjacentHTML('beforeend', '<div style=\"background:#0ff\">OWN NOTICE we use cookies</div>')"
WITH_NOTICES = f"<h1>The article</h1><p>Its text.</p><script src='https://{CONSENT_HOST}/uc.js'></script><script src='/own-consent.js'></script>"
SCRIPT = {"Content-Type": "text/javascript"}


def consent_rule(host: str) -> Verdict:
    """`closed_rule`, in a world where the consent service is a public site like any other (as it is)."""
    return decide(host, resolver({**NAMES, f"{CONSENT_HOST}.": [PUBLIC], "www.cookiebot.com.": [PUBLIC]}), lambda ip: str(ip) == PUBLIC)


def notices(tmp_path, certificate, options, pages=None, path="/", address=None, secure_pages=None):
    pages = pages or {"/": page(WITH_NOTICES), "/own-consent.js": (200, SCRIPT, OWN)}
    with Pair(pages, tls=certificate, tls_pages={"/uc.js": (200, SCRIPT, NOTICE), **(secure_pages or {})}) as pair:
        done, pdf, _ = render(pair, tmp_path, path, address=address, options=options, rule=consent_rule, args=add("--ignore-certificate-errors"))
        time.sleep(0.2)
        return done, " ".join(text(pdf).split()), pair.tls_site.paths(), pair.site.paths()


@pytest.mark.parametrize("mode", [{}, {"styles": "screen", "pages": "long"}], ids=["paged", "screen-long"])
@pytest.mark.parametrize("skip", [{}, {"notices": "skip"}, {"notices": "no such"}], ids=["default", "skip", "unlisted"])
def test_a_notice_drawn_by_a_listed_services_script_is_not_in_the_pdf(tmp_path, certificate, sent, asked, mode, skip):
    done, said, service_heard, _site_heard = notices(tmp_path, certificate, {**mode, **skip})
    assert done.code is None and "The article" in said and "Its text." in said
    assert "SERVICE NOTICE" not in said and service_heard == []  # the script never arrived, so the notice was never drawn
    # The limit, held here so it is never claimed away: a notice the page serves from its own address is still there.
    assert "OWN NOTICE we use cookies" in said
    assert done.stats["skipped"] >= 1 and done.stats["refusals"] == 0
    assert f"CONNECT {CONSENT_HOST}:443" in asked  # it was asked for, at the door, and turned away there
    # Nothing of ours went into the page for it: the methods are those of every address job.
    assert set(sent) <= ADDRESS_METHODS and set(sent) - METHODS == {"Browser.setDownloadBehavior"}
    assert not [method for method in sent if method.startswith(NEVER)]


@pytest.mark.parametrize("mode", [{}, {"styles": "screen", "pages": "long"}], ids=["paged", "screen-long"])
def test_control_with_show_the_same_page_prints_with_the_notice(tmp_path, certificate, sent, mode):
    done, said, service_heard, _site_heard = notices(tmp_path, certificate, {**mode, "notices": "show"})
    assert done.code is None and "The article" in said
    assert "SERVICE NOTICE accept all cookies" in said and service_heard == ["/uc.js"]
    assert "OWN NOTICE we use cookies" in said
    assert done.stats["skipped"] == 0 and done.stats["refusals"] == 0
    assert set(sent) <= ADDRESS_METHODS


def test_a_first_load_that_ends_at_a_skipped_host_could_not_be_loaded_and_is_not_called_blocked(tmp_path, certificate):
    """Counted apart (§4.1): `blocked` says the page reached for something private, and this did not."""
    pages = {"/": (302, {"Location": f"https://{CONSENT_HOST}/uc.js"}, b""), "/plain": (302, {"Location": f"http://{CONSENT_HOST}/"}, b"")}
    for path in ("/", "/plain"):
        done, _said, service_heard, _ = notices(tmp_path, certificate, {}, pages, path)
        assert (done.code, done.pdf) == ("unreachable", None) and service_heard == []
        assert done.stats["skipped"] >= 1 and done.stats["refusals"] == 0
    # The control: sent on to something private instead, the same load is `blocked`.
    done, _said, _, _ = notices(tmp_path, certificate, {}, {"/": (302, {"Location": "http://127.0.0.1/"}, b"")})
    assert done.code == "blocked" and done.stats["refusals"] >= 1 and done.stats["skipped"] == 0


def test_a_consent_services_own_site_converts(tmp_path, certificate):
    """Never the page asked for: a listed name that the named address's host is (or is under) is not skipped for that job."""
    own = {"/": page(f"<h1>The service's own page</h1><script src='https://{CONSENT_HOST}/uc.js'></script>")}
    done, said, service_heard, _ = notices(tmp_path, certificate, {}, address=f"https://{CONSENT_HOST}/", secure_pages=own)
    assert done.code is None and "The service's own page" in said and "SERVICE NOTICE" in said
    assert service_heard == ["/", "/uc.js"] and done.stats["skipped"] == 0
    # A site above the entry is not the entry: its page converts, and the entry still holds for it.
    done, said, service_heard, _ = notices(tmp_path, certificate, {}, address="https://www.cookiebot.com/", secure_pages=own)
    assert done.code is None and "The service's own page" in said and "SERVICE NOTICE" not in said and service_heard == ["/"]
    assert done.stats["skipped"] >= 1


# --- AC-1893: the address and the date at the foot of every page ---

DAY = "2026-12-07"
TWO_PAGES = "<title>SECRET-TITLE</title><body style='margin:0'><p>First</p><p style='break-before:page'>Second</p>"


def squeezed(pdf: bytes) -> list[str]:
    """Each page's text without its white space (the reader used here breaks a footer's line in odd places)."""
    return ["".join(words.split()) for words in pdf_pages(pdf)]


def test_with_the_stamp_every_page_ends_with_the_address_the_page_ended_at_and_the_day(tmp_path, sent):
    hops = {"/start": (302, {"Location": "/moved?a=1"}, b""), "/moved": (301, {"Location": "http://site.test/final?q=1#part"}, b""), "/final": page(TWO_PAGES)}
    with Pair(hops) as pair:
        done, pdf, _ = render(pair, tmp_path, "/start", options={"stamp": "on", "day": DAY})
        assert done.code is None and page_sizes(pdf) == [A4, A4]
        first, second = squeezed(pdf)
        # The last address after the redirects, as Chromium has it, and never the one that was typed.
        assert first == f"Firsthttp://site.test/final?q=1#part{DAY}" and second == f"Secondhttp://site.test/final?q=1#part{DAY}"
        assert "/start" not in first and "SECRET-TITLE" not in "".join(squeezed(pdf))  # the title is in no footer (and no header)
    # The footer is two parameters of the print command: no method was added for it.
    assert set(sent) <= ADDRESS_METHODS and set(sent) - METHODS == {"Browser.setDownloadBehavior"}


def test_without_the_stamp_neither_the_address_nor_the_day_is_in_the_pdf(tmp_path):
    with Pair({"/": page(TWO_PAGES)}) as pair:
        for options in ({}, {"stamp": "off", "day": DAY}, {"day": DAY}, {"stamp": "yes", "day": DAY}):
            done, pdf, _ = render(pair, tmp_path, options=options)
            assert done.code is None and squeezed(pdf) == ["First", "Second"]


def footer_letters(pdf: bytes, page: int = 0) -> list[tuple[str, float, float, float, float]]:
    """Each letter of the page's last line: the character, and its box's left, bottom, right and top in points from the page's top left."""
    document = pypdfium2.PdfDocument(pdf)
    try:
        height = document[page].get_size()[1]
        words = document[page].get_textpage()
        letters = []
        for index in range(words.count_chars()):
            left, bottom, right, top = words.get_charbox(index)
            char = words.get_text_range(index, 1)
            if char.strip():
                letters.append((char, left, height - bottom, right, height - top))
        lowest = max(letter[2] for letter in letters)
        return [letter for letter in letters if lowest - letter[2] < 6]
    finally:
        document.close()


def test_a_long_address_is_cut_with_an_ellipsis_and_the_date_is_whole(tmp_path):
    long_query = "q=" + "x" * 400
    with Pair({"/": page(TWO_PAGES)}) as pair:
        done, pdf, _ = render(pair, tmp_path, f"/?{long_query}", options={"stamp": "on", "day": DAY})
        assert done.code is None
        for words in squeezed(pdf):
            assert words.endswith("…" + DAY) and "http://site.test/?q=xxxx" in words and long_query not in words
        letters = footer_letters(pdf)
        # One line: the address from the left margin, the date ending at the right one (10 mm is 28 pt), 8 pt high.
        assert 27 <= letters[0][1] <= 32 and A4[0] - 32 <= letters[-1][3] <= A4[0] - 27
        assert "".join(letter[0] for letter in letters[-10:]) == DAY
        assert A4[1] - 28 < letters[0][2] < A4[1] and 3.5 < letters[-1][2] - letters[-1][4] < 8.5  # in the bottom margin; a digit of 8 pt type


@pytest.mark.parametrize("mode", [{}, {"styles": "screen"}, {"width": "390"}, {"width": "1920", "orientation": "landscape"}], ids=["print", "screen", "narrow", "wide"])
def test_the_line_is_8_pt_whatever_scale_the_page_is_printed_at(tmp_path, mode):
    with Pair({"/": page(TWO_PAGES)}) as pair:
        done, pdf, _ = render(pair, tmp_path, options={"stamp": "on", "day": DAY, **mode})
        assert done.code is None and all(words.endswith("http://site.test/" + DAY) for words in squeezed(pdf))
        digit = footer_letters(pdf)[-1]
        assert digit[0] == "7" and 4.5 < digit[2] - digit[4] < 7.5  # a digit of 8 pt type is about 5.8 pt tall


def test_with_no_margin_the_stamp_keeps_10_mm_at_the_foot_and_nothing_at_the_other_sides(tmp_path):
    red = "<body style='margin:0;background:#fff'><div style='background:#f00;height:3000px;width:100%'></div>"
    with Pair({"/": page(red)}) as pair:
        done, pdf, _ = render(pair, tmp_path, options={"stamp": "on", "day": DAY, "margin": "none"})
        assert done.code is None
        document = pypdfium2.PdfDocument(pdf)
        try:
            picture = document[0].render(scale=1).to_pil().convert("RGB")
        finally:
            document.close()
        width, height = picture.size
        full, white = (255, 0, 0), (255, 255, 255)
        assert picture.getpixel((1, 1)) == full and picture.getpixel((width - 2, 1)) == full  # no margin at the top or the sides
        assert picture.getpixel((1, height - 32)) == full and picture.getpixel((width - 2, height - 32)) == full  # 10 mm is 28 pt
        assert picture.getpixel((1, height - 25)) == white and picture.getpixel((width // 2, height - 3)) == white
        assert squeezed(pdf)[0].endswith("http://site.test/" + DAY)
        # And with the large margin the foot is the margin chosen: the line stands in it.
        done, pdf, _ = render(pair, tmp_path, options={"stamp": "on", "day": DAY, "margin": "large"})
        assert footer_letters(pdf)[0][2] > A4[1] - 71 and squeezed(pdf)[0].endswith("http://site.test/" + DAY)


@pytest.mark.parametrize("styles", ["print", "screen"])
def test_one_long_page_carries_the_line_once_and_stays_one_page(tmp_path, styles):
    three = "<body style='margin:0'>" + "".join(f"<p style='height:250mm;margin:0'>Part {n}</p>" for n in (1, 2, 3))
    with Pair({"/": page(three)}) as pair:
        done, pdf, _ = render(pair, tmp_path, options={"stamp": "on", "day": DAY, "pages": "long", "styles": styles, "margin": "none"})
        assert done.code is None
        [(width, height)] = page_sizes(pdf)
        (words,) = squeezed(pdf)
        assert width in (595, 596) and words.count(DAY) == 1 and words.count("http://site.test/") == 1 and words.endswith(DAY)
        assert all(f"Part{n}" in words for n in (1, 2, 3))
        # Its height includes the line's room: 10 mm more than the same page without the stamp.
        _, plain, _ = render(pair, tmp_path, options={"pages": "long", "styles": styles, "margin": "none"})
        [(_, plain_height)] = page_sizes(plain)
        assert 26 <= height - plain_height <= 30


@pytest.mark.parametrize("day", ["<b>EVIL</b>", "07.12.2026", "2026-12-07<script>document.title='EVIL'</script>", "{side}", "2026-13-45", "", None])
def test_a_day_of_another_shape_is_never_printed_and_our_own_utc_day_is(tmp_path, monkeypatch, day):
    seen = {}
    real = html.Layout.paper
    monkeypatch.setattr(html.Layout, "paper", lambda self, *args, **kw: seen.setdefault("paper", real(self, *args, **kw)))
    today = time.strftime("%Y-%m-%d", time.gmtime())
    with Pair({"/": page("<p>Body</p>")}) as pair:
        done, pdf, _ = render(pair, tmp_path, options={"stamp": "on", "day": day})
        after = time.strftime("%Y-%m-%d", time.gmtime())
        assert done.code is None
        (words,) = squeezed(pdf)
        assert words in {f"Bodyhttp://site.test/{date}" for date in (today, after)}
    footer = seen["paper"]["footerTemplate"]
    assert "EVIL" not in footer and "script" not in footer and (not day or day not in footer)
    assert footer.count("<") == footer.count(">") == 6  # the template's own three elements and nothing else


def test_the_address_is_written_as_text_and_what_it_holds_is_never_markup(tmp_path):
    """The footer's address is Chromium's own `url` field. An address that spells markup is printed as its letters."""
    with Pair({"/": page("<p>Body</p>")}) as pair:
        done, pdf, _ = render(pair, tmp_path, "/?<b>bold</b>&x='\"><i>", options={"stamp": "on", "day": DAY})
        assert done.code is None
        (words,) = squeezed(pdf)
        assert words.startswith("Bodyhttp://site.test/?") and words.endswith(DAY) and "bold" in words
        assert "%3Cb%3E" in words or "<b>" in words  # as letters, in whichever spelling Chromium keeps the address


def test_site_is_used():
    assert Site
