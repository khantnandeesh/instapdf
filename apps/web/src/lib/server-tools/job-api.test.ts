import { describe, expect, it, vi } from "vitest";
import { CALLS_PER_MINUTE, callMeter, countingMisses, minuteMeter, NETWORK_CALLS_PER_MINUTE, ownOrigin, pausedResponse, readSmallJson, rememberMisses, respond, workerUrlFrom } from "./job-api";

const request = (headers: Record<string, string>) => new Request("https://web.example/api/jobs", { method: "POST", headers });

describe("ownOrigin: a call that changes something must come from our own pages", () => {
  it("accepts this host over https, and localhost in development", () => {
    expect(ownOrigin(request({ origin: "https://web.example", host: "web.example" }))).toBe("https://web.example");
    expect(ownOrigin(request({ origin: "http://localhost:3000", host: "localhost:3000" }))).toBe("http://localhost:3000");
  });

  it.each([
    ["another site", { origin: "https://evil.example", host: "web.example" }],
    ["no Origin header", { host: "web.example" }],
    ["our host over plain http", { origin: "http://web.example", host: "web.example" }],
    ["a look-alike host", { origin: "https://web.example.evil.example", host: "web.example" }],
    ["an Origin that is not a URL", { origin: "null", host: "web.example" }],
  ])("refuses %s", (_name, headers) => {
    expect(ownOrigin(request(headers as Record<string, string>))).toBeNull();
  });
});

describe("workerUrlFrom: jobs are only ever sent to a Cloud Run address", () => {
  it("takes an https run.app address, without a trailing slash", () => {
    expect(workerUrlFrom({ WORKER_URL: "https://worker-staging-qzq5fa2g7q-uc.a.run.app/" })).toBe("https://worker-staging-qzq5fa2g7q-uc.a.run.app");
    expect(workerUrlFrom({ WORKER_URL: "https://worker-prod-867143078204.us-central1.run.app" })).toBe("https://worker-prod-867143078204.us-central1.run.app");
  });

  it.each([undefined, "", "http://worker-staging-x.a.run.app", "https://evil.example", "https://worker.run.app.evil.example", "https://worker.run.app/path", "https://user@worker.run.app"])("refuses %s", (value) => {
    expect(workerUrlFrom({ WORKER_URL: value })).toBeNull();
  });
});

describe("respond", () => {
  it("never lets an answer be cached, and streams a file with its headers", async () => {
    const json = respond({ status: 429, body: { code: "x" } });
    expect(json.status).toBe(429);
    expect(json.headers.get("Cache-Control")).toBe("no-store");
    expect(await json.json()).toEqual({ code: "x" });
    expect(respond({ status: 204 }).body).toBeNull();
    const file = respond({ status: 200, stream: new Response("%PDF").body!, headers: { "Content-Type": "application/pdf" } });
    expect(file.headers.get("Content-Type")).toBe("application/pdf");
    expect(file.headers.get("Cache-Control")).toBe("no-store");
    expect(await file.text()).toBe("%PDF");
  });

  it("a server that cannot run jobs answers with the gate's paused words", async () => {
    const r = pausedResponse();
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ code: "paused", message: "Server tools are paused for now. Tools that run in your browser still work." });
  });
});

describe("rememberMisses: a made-up id costs one document read, then nothing for a minute", () => {
  it("asks the store once for an id that is not a job, and again after the minute", async () => {
    let time = 0;
    const get = vi.fn(async (id: string) => (id === "real" ? ({ id } as never) : null));
    const store = rememberMisses({ get }, { ms: 60_000, now: () => time });
    expect(await store.get("nope")).toBeNull();
    expect(await store.get("nope")).toBeNull();
    expect(get).toHaveBeenCalledTimes(1);
    time = 60_000;
    expect(await store.get("nope")).toBeNull();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("never remembers a job that exists, and keeps at most `max` ids", async () => {
    const get = vi.fn(async (id: string) => (id === "real" ? ({ id } as never) : null));
    const store = rememberMisses({ get }, { max: 2, now: () => 0 });
    await store.get("real");
    await store.get("real");
    expect(get).toHaveBeenCalledTimes(2);
    for (const id of ["a", "b", "c"]) await store.get(id);
    get.mockClear();
    // "a" was the oldest and made room for "c".
    await store.get("a");
    await store.get("c");
    expect(get.mock.calls).toEqual([["a"]]);
  });
});

describe("minuteMeter: one visitor's calls to the job routes in a minute", () => {
  it("lets the limit through, refuses the rest of that minute, and starts again the next", () => {
    let time = 0;
    const meter = minuteMeter(3, () => time);
    expect([meter.add("a"), meter.add("a"), meter.add("a"), meter.add("a"), meter.add("a")]).toEqual([false, false, false, true, true]);
    // Another visitor is not held back by this one.
    expect(meter.add("b")).toBe(false);
    time = 60_000;
    expect(meter.add("a")).toBe(false);
  });

  it("`full` says when the limit is reached without counting", () => {
    let time = 0;
    const meter = minuteMeter(2, () => time);
    meter.add("a");
    expect([meter.full("a"), meter.full("a")]).toEqual([false, false]);
    meter.add("a");
    expect(meter.full("a")).toBe(true);
    time = 60_000;
    expect(meter.full("a")).toBe(false);
  });
});

describe("callMeter: calls are counted per browser and per network (Q3 AC-1721)", () => {
  it("a browser that fills its minute is refused; the next browser on the same address is not", () => {
    const tooMany = callMeter(() => 0);
    for (let i = 0; i < CALLS_PER_MINUTE; i++) expect(tooMany("1.1.1.1", "a".repeat(32))).toBe(false);
    expect(tooMany("1.1.1.1", "a".repeat(32))).toBe(true);
    expect(tooMany("1.1.1.1", "b".repeat(32))).toBe(false);
    // Browsers that send no key share one count on their address, and only there.
    for (let i = 0; i < CALLS_PER_MINUTE; i++) expect(tooMany("1.1.1.1", null)).toBe(false);
    expect(tooMany("1.1.1.1", null)).toBe(true);
    expect(tooMany("2.2.2.2", null)).toBe(false);
  });

  it("made-up keys do not get past the address's own limit", () => {
    let t = 0;
    const tooMany = callMeter(() => t);
    for (let i = 0; i < NETWORK_CALLS_PER_MINUTE; i++) expect(tooMany("1.1.1.1", i.toString(16).padStart(32, "0"))).toBe(false);
    expect(tooMany("1.1.1.1", "f".repeat(32))).toBe(true);
    expect(tooMany("2.2.2.2", "f".repeat(32))).toBe(false);
    t = 60_000;
    expect(tooMany("1.1.1.1", "f".repeat(32))).toBe(false);
  });
});

describe("countingMisses: a script trying ids runs out of document reads (10 a minute)", () => {
  it("counts each id that is not a job against the visitor who asked, and never a job that exists", async () => {
    const meter = minuteMeter(2, () => 0);
    const get = vi.fn(async (id: string) => (id === "real" ? ({ id } as never) : null));
    const mine = countingMisses({ get }, "1.2.3.4", meter);
    await mine.get("real");
    await mine.get("real");
    await mine.get("real");
    expect(meter.full("1.2.3.4")).toBe(false);
    await mine.get("made-up-1");
    await mine.get("made-up-2");
    // The limit is reached: `jobsOr` now refuses this visitor before any read. Others are untouched.
    expect(meter.full("1.2.3.4")).toBe(true);
    expect(meter.full("5.6.7.8")).toBe(false);
  });
});

describe("readSmallJson: the body of a job request is read with a cap", () => {
  const post = (body: BodyInit, headers: Record<string, string> = {}) => new Request("https://web.example/api/jobs", { method: "POST", body, headers, duplex: "half" } as RequestInit);

  it("reads a small JSON body", async () => {
    expect(await readSmallJson(post(JSON.stringify({ tool: "word-to-pdf" })))).toEqual({ tool: "word-to-pdf" });
  });

  it("is null for a body that says it is too large, without reading it", async () => {
    const request = post("{}", { "content-length": "5000" });
    expect(await readSmallJson(request)).toBeNull();
    expect(request.bodyUsed).toBe(false);
  });

  it("stops reading a stream the moment it passes the cap", async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent++;
        controller.enqueue(new Uint8Array(1024).fill(32));
      },
    });
    expect(await readSmallJson(post(endless))).toBeNull();
    expect(sent).toBeLessThan(10);
  });

  it("is null for a body that is not JSON, or no body", async () => {
    expect(await readSmallJson(post("not json"))).toBeNull();
    expect(await readSmallJson(new Request("https://web.example/api/jobs", { method: "POST" }))).toBeNull();
  });
});
