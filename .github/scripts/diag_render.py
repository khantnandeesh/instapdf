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


def address(body, extra=(), visit=None, time_limit=30.0, pages=None, logging=False):
    doors.clear()
    trace.clear()
    seen.clear()
    flags = list(extra) + (["--enable-logging=stderr", "--v=0"] if logging else [])
    with Pair({"/": PAGE.format(body).encode(), **(pages or {})}) as pair, tempfile.TemporaryDirectory() as t:
        t0 = time.monotonic()
        done = R.AddressToPdf(rule=closed_rule, ports=pair.ports, visit=visit or {}, time_limit=time_limit, args=lambda args: [*args[:-1], *flags, args[-1]]).render(
            "http://site.test/", {}, Path(t), lambda: None
        )
        door = doors[0]
        print("  code", done.code, "after", round(time.monotonic() - t0, 2), "stats", done.stats, "over", door.over, "heads read", len(door.lines), "icons", pair.site.icons)
        for at, line in door.lines[:60]:
            print("    door", at, line)
        return done


CANDIDATES = [
    "--disable-features=OptimizationHints,OptimizationHintsFetching,OptimizationGuideModelDownloading,OptimizationTargetPrediction",
    "--disable-features=MediaRouter,DialMediaRouteProvider",
    "--disable-features=Translate",
    "--disable-features=AutofillServerCommunication",
    "--disable-features=CertificateTransparencyComponentUpdater",
    "--disable-domain-reliability",
    "--no-pings",
    "--metrics-recording-only",
    "--no-default-browser-check",
    "--disable-client-side-phishing-detection",
    "--safebrowsing-disable-auto-update",
    "--disable-search-engine-choice-screen",
    "--disable-features=SafeBrowsingHashPrefixRealTimeLookups",
    "--no-proxy-server-preconnect",
]
ALL_FEATURES = ",".join(c.split("=", 1)[1] for c in CANDIDATES if c.startswith("--disable-features="))
TOGETHER = [f"--disable-features={ALL_FEATURES}"] + [c for c in CANDIDATES if not c.startswith("--disable-features=")]

if __name__ == "__main__":
    binary = html.find_chromium()
    print("browser", binary, subprocess.run([binary, "--version"], capture_output=True, text=True).stdout.strip())
    which = sys.argv[1:] or ["1", "2", "5"]
    if "1" in which:
        print("== 1. no page named on the command line")
        no_first_page()
    if "2" in which:
        quiet = {"settle_seconds": 8.0, "quiet_seconds": 8.0}
        print("== 2. a plain page, as shipped, watched for 8 s")
        address("<h1>Hello</h1>", visit=quiet)
        print("== 2b. the same with every candidate flag")
        address("<h1>Hello</h1>", TOGETHER, visit=quiet)
        for flag in CANDIDATES:
            print("== 2c. only", flag)
            address("<h1>Hello</h1>", [flag], visit={"settle_seconds": 4.0, "quiet_seconds": 4.0})
    if "5" in which:
        never = lambda handler: time.sleep(5)  # noqa: E731
        for extra in ([], TOGETHER):
            for i in range(3):
                print("== 5. the frames flood, load 2 s, limit 4 s; extra flags:", len(extra), "run", i)
                address(f"<p>Shown</p><script>{FLOOD}</script>", extra, visit={"load_seconds": 2.0}, time_limit=4.0, pages={"/never": never}, logging=True)
                crashes = [line for line in trace if line[0] == "<" and devtools.CRASHED in line[2]]
                print("   crashed:", [(round(c[1] - trace[0][1], 2), c[2][:200]) for c in crashes], "events", sum(seen.values()), seen.most_common(6))
                chrome_said()
