"""Temporary: what the runner's Chrome does in the five tests that failed on it. Removed once read."""

import collections
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, "services/worker")
from app import devtools, render as R  # noqa: E402
from app.converters import html  # noqa: E402
from tests.sites import Pair, closed_rule  # noqa: E402

PAGE = "<!doctype html><html><head><meta charset='utf-8'><title>t</title></head><body>{}</body></html>"
FLOOD = "setInterval(() => { for (let i = 0; i < 50; i++) { const f = document.createElement('iframe'); document.body.append(f); f.remove() } }, 0); new Promise(() => {}); document.write('<img src=/never>')"
trace: list = []
seen: collections.Counter = collections.Counter()
doors: list = []
errlog = Path(tempfile.mkdtemp()) / "chrome.log"
real_popen = subprocess.Popen


def popen(*a, **kw):
    if kw.get("stderr") == subprocess.DEVNULL:
        kw["stderr"] = errlog.open("ab")
    return real_popen(*a, **kw)


subprocess.Popen = popen


class Tools(devtools.DevTools):
    def _next(self, until=None):
        m = super()._next(until)
        seen[m.get("method", "answer")] += 1
        if len(trace) < 400 or m.get("method") == devtools.CRASHED:
            trace.append(("<", time.monotonic(), json.dumps(m)[:330]))
        return m

    def _send(self, method, params, session):
        trace.append((">", time.monotonic(), method, json.dumps(params)[:120]))
        return super()._send(method, params, session)


class Door(R.Door):
    def __init__(self, **kw):
        super().__init__(**kw)
        doors.append(self)
        self.lines, self.began = [], time.monotonic()

    def _read_head(self, source, limit):
        head, rest = super()._read_head(source, limit)
        self.lines.append((round(time.monotonic() - self.began, 2), head.split(b"\r\n")[0].decode("latin-1")))
        return head, rest


R.DevTools = Tools
R.Door = Door
html.DevTools = Tools


def show(limit=80):
    t0 = trace[0][1] if trace else 0
    for line in trace[:limit]:
        print("   ", round(line[1] - t0, 3), line[0], *line[2:])


def chrome_said(pattern=("crash", "FATAL", "Check failed", "kill", "bad_message", "bad message", "memory", "OOM")):
    if errlog.exists():
        lines = [line for line in errlog.read_text(errors="replace").splitlines() if "dbus" not in line and "D-Bus" not in line]
        hits = [line[:300] for line in lines if any(p.lower() in line.lower() for p in pattern)]
        print("   chrome stderr:", len(lines), "lines; matching:", len(hits))
        for line in hits[:25]:
            print("     |", line)
        for line in lines[-12:]:
            print("     .", line[:300])
        errlog.unlink()


def no_first_page(extra=()):
    real = html.chromium_args
    html.chromium_args = lambda *a: [x for x in real(*a) if x != "about:blank"] + list(extra)
    try:
        for i in range(4):
            trace.clear()
            with tempfile.TemporaryDirectory() as t:
                t = Path(t)
                (t / "input").write_bytes(b"<!doctype html><p>Made</p>")
                try:
                    html.HtmlToPdf().convert(t / "input", t, lambda: None, {})
                    print("  run", i, "ok")
                    if i == 0:
                        show(30)
                except Exception as e:  # noqa: BLE001
                    print("  run", i, "FAIL", repr(e))
                    show(60)
    finally:
        html.chromium_args = real


netlog = Path(tempfile.mkdtemp()) / "net.json"


def net_summary():
    if not netlog.exists():
        print("   no netlog")
        return
    text = netlog.read_text(errors="replace")
    netlog.unlink()
    types = {}
    found = text.find('"logEventTypes":')
    if found >= 0:
        try:
            types = {v: k for k, v in json.JSONDecoder().raw_decode(text[found + len('"logEventTypes":'):])[0].items()}
        except ValueError:
            pass
    counts, sample = collections.Counter(), {}
    for line in text.splitlines():
        if "google.com" not in line and "gstatic.com" not in line:
            continue
        try:
            event = json.loads(line.rstrip(","))
        except ValueError:
            continue
        params = event.get("params", {})
        key = (types.get(event.get("type"), event.get("type")), str(params.get("url") or params.get("host") or params.get("group_id") or params.get("destination") or "")[:150])
        counts[key] += 1
        sample.setdefault(key, json.dumps(params)[:600])
    print("   netlog: events naming a Google host:", sum(counts.values()))
    for key, n in counts.most_common(40):
        print("     #", n, key[0], key[1])
        print("        ", sample[key])


def address(body, extra=(), visit=None, time_limit=30.0, pages=None, logging=False, prefs=None, net=False):
    doors.clear()
    trace.clear()
    seen.clear()
    flags = list(extra) + (["--enable-logging=stderr", "--v=0"] if logging else []) + ([f"--log-net-log={netlog}"] if net else [])
    if prefs:
        def with_prefs(args, flags=flags):
            profile = Path(next(a for a in args if a.startswith("--user-data-dir=")).split("=", 1)[1])
            (profile / "Default").mkdir(exist_ok=True)
            (profile / "Default" / "Preferences").write_text(json.dumps(prefs))
            return [*args[:-1], *flags, args[-1]]
    else:
        with_prefs = lambda args, flags=flags: [*args[:-1], *flags, args[-1]]  # noqa: E731
    with Pair({"/": PAGE.format(body).encode(), **(pages or {})}) as pair, tempfile.TemporaryDirectory() as t:
        t0 = time.monotonic()
        done = R.AddressToPdf(rule=closed_rule, ports=pair.ports, visit=visit or {}, time_limit=time_limit, args=with_prefs).render(
            "http://site.test/", {}, Path(t), lambda: None
        )
        door = doors[0]
        print("  code", done.code, "after", round(time.monotonic() - t0, 2), "stats", done.stats, "over", door.over, "heads read", len(door.lines), "icons", pair.site.icons)
        for at, line in door.lines[:25]:
            print("    door", at, line)
        return done



P_PREDICT = {"net": {"network_prediction_options": 2}}
P_SAFE = {"safebrowsing": {"enabled": False, "enhanced": False}}
P_SIGNIN = {"signin": {"allowed": False, "allowed_on_next_startup": False}}
P_SEARCH = {"search": {"suggest_enabled": False}, "alternate_error_pages": {"enabled": False}, "translate": {"enabled": False}}
P_ALL = {**P_PREDICT, **P_SAFE, **P_SIGNIN, **P_SEARCH}
F_TIME = "--disable-features=NetworkTimeServiceQuerying"
F_OHTTP = "--disable-features=SafeBrowsingHashPrefixRealTimeLookups"
F_SEARCH = "--disable-features=SearchEnginePreconnect2,SearchEnginePreconnectInterval,PreconnectToSearch"
F_ALL = ["--disable-features=NetworkTimeServiceQuerying,SafeBrowsingHashPrefixRealTimeLookups,SearchEnginePreconnect2,SearchEnginePreconnectInterval,PreconnectToSearch", "--allow-browser-signin=false"]
BODY = "<h1>Hello</h1><iframe></iframe><iframe></iframe>"
never = lambda handler: time.sleep(5)  # noqa: E731
FLOODED = dict(visit={"load_seconds": 2.0}, time_limit=4.0, pages={"/never": never})

if __name__ == "__main__":
    binary = html.find_chromium()
    print("browser", binary, subprocess.run([binary, "--version"], capture_output=True, text=True).stdout.strip())
    quiet = {"settle_seconds": 5.0, "quiet_seconds": 5.0}
    print("== A. a plain page with two empty frames, as shipped, with Chrome's own network log")
    address(BODY, visit=quiet, net=True)
    net_summary()
    print("== B. the frames flood, as shipped, with the network log")
    address(f"<p>Shown</p><script>{FLOOD}</script>", net=True, **FLOODED)
    net_summary()
    for name, flags, prefs in (
        ("time", [F_TIME], None), ("ohttp", [F_OHTTP], None), ("search features", [F_SEARCH], None), ("no signin flag", ["--allow-browser-signin=false"], None),
        ("pref prediction off", [], P_PREDICT), ("pref safe browsing off", [], P_SAFE), ("pref signin off", [], P_SIGNIN), ("pref search", [], P_SEARCH),
        ("every flag", F_ALL, None), ("every pref", [], P_ALL), ("every flag and pref", F_ALL, P_ALL),
    ):
        print("== C. only:", name)
        address(BODY, flags, visit=quiet, prefs=prefs)
    print("== D. the frames flood with every flag and pref")
    address(f"<p>Shown</p><script>{FLOOD}</script>", F_ALL, prefs=P_ALL, net=True, **FLOODED)
    net_summary()
    print("== E. the frames flood with every pref")
    address(f"<p>Shown</p><script>{FLOOD}</script>", prefs=P_ALL, **FLOODED)
