import { describe, expect, it, vi } from "vitest";
import type { BudgetReading } from "./budget";
import { gcpClient } from "./gcp";
import { createGate, type Limits } from "./limits";
import { memoryStore } from "./store";
import { PING_TIMEOUT_MS, servicePings, WAKE_GAP_MS, WAKE_WAIT_MS, WAKES_PER_ADDRESS_HOUR, WAKES_PER_DAY, WAKES_PER_MINUTE, waker, wakeResponse, wakeTarget, workerPing } from "./wake";

const start = Date.parse("2026-12-06T12:10:00Z");
const open: BudgetReading = { costAmount: 100, budgetAmount: 1000, currencyCode: "INR", costIntervalStart: "2026-12-01T08:00:00.000Z", publishTime: "2026-12-06T11:00:00.000Z", receivedAt: "2026-12-06T11:00:05.000Z" };
const spentBudget: BudgetReading = { ...open, costAmount: 950 };
const limits: Limits = { perDay: 99, perVisitorDay: 99, perVisitorHour: 99, perNetworkDay: 99, perNetworkHour: 2 };
const quiet = () => {};
const A = "203.0.113.7";

/** A waker on a clock the test moves, with a ping that answers at once and counts its calls. */
function setup({ reading = open, perDay = 150, ping = vi.fn(async () => {}) }: { reading?: BudgetReading | null; perDay?: number; ping?: () => Promise<unknown> } = {}) {
  let time = start;
  const store = memoryStore(reading);
  const bump = vi.spyOn(store, "bump");
  const gate = createGate(store, limits, quiet);
  const wake = waker({ gate, store, ping, perDay, waitMs: 20, now: () => time, log: quiet });
  return { wake, ping, store, bump, gate, pass: (ms: number) => void (time += ms), at: () => new Date(time) };
}

describe("the wake (F14 AC-1862): a file is on its way, so the worker is called ahead of the job", () => {
  it("calls the worker once, and counts it against the site's day of wakes and against no job", async () => {
    const t = setup();
    expect(await t.wake(A)).toBe("sent");
    expect(t.ping).toHaveBeenCalledTimes(1);
    expect([...t.store.counters]).toEqual([["wake-2026-12-06", 1]]);
  });

  it("a wake moments after another calls nobody and writes nothing: one call per gap, whoever asks", async () => {
    const t = setup();
    expect(await t.wake(A)).toBe("sent");
    expect(await t.wake("198.51.100.9")).toBe("recent");
    t.pass(WAKE_GAP_MS - 1);
    expect(await t.wake("198.51.100.10")).toBe("recent");
    expect(t.ping).toHaveBeenCalledTimes(1);
    expect(t.bump).toHaveBeenCalledTimes(1);
    t.pass(1);
    expect(await t.wake("198.51.100.11")).toBe("sent");
    expect(t.ping).toHaveBeenCalledTimes(2);
  });

  it("two wakes arriving together make one call", async () => {
    const t = setup();
    expect((await Promise.all([t.wake(A), t.wake("198.51.100.9")])).sort()).toEqual(["recent", "sent"]);
    expect(t.ping).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the budget is used", spentBudget],
    ["there is no reading", null],
  ])("while server tools are paused (%s) nothing is called and nothing is written", async (_name, reading) => {
    const t = setup({ reading });
    expect(await t.wake(A)).toBe("paused");
    expect(t.ping).not.toHaveBeenCalled();
    expect(t.bump).not.toHaveBeenCalled();
  });

  it("a network past its job limit is not woken for, from memory; another network still is", async () => {
    const t = setup();
    for (let i = 0; i < 3; i++) await t.gate.admit({ network: A, browser: null }, t.at());
    const writes = t.bump.mock.calls.length;
    expect(await t.wake(A)).toBe("limit");
    expect(t.ping).not.toHaveBeenCalled();
    expect(t.bump).toHaveBeenCalledTimes(writes);
    expect(await t.wake("198.51.100.9")).toBe("sent");
  });

  it("once the site's day of jobs is spent nobody is woken for", async () => {
    const time = start;
    const store = memoryStore(open);
    const gate = createGate(store, { ...limits, perDay: 1 }, quiet);
    const ping = vi.fn(async () => {});
    const wake = waker({ gate, store, ping, now: () => time, log: quiet });
    for (const network of ["198.51.100.1", "198.51.100.2"]) await gate.admit({ network, browser: null }, new Date(time));
    expect(await wake("198.51.100.3")).toBe("limit");
    expect(ping).not.toHaveBeenCalled();
    expect([...store.counters.keys()].some((id) => id.startsWith("wake-"))).toBe(false);
  });

  it("a made-up browser key changes nothing: the wake knows only the address", async () => {
    const t = setup();
    // Three browsers' worth of jobs from one address reach the network's hour (2).
    for (const browser of ["a".repeat(32), "b".repeat(32), "c".repeat(32)]) await t.gate.admit({ network: A, browser }, t.at());
    expect(await t.wake(A)).toBe("limit");
  });

  it(`one address gets ${WAKES_PER_MINUTE} a minute; past that it is answered without a read or a write, and others are not held up`, async () => {
    const t = setup();
    const state = vi.spyOn(t.gate, "state");
    for (let i = 0; i < WAKES_PER_MINUTE; i++) expect(await t.wake(A)).not.toBe("too-many");
    const reads = state.mock.calls.length;
    for (let i = 0; i < 50; i++) expect(await t.wake(A)).toBe("too-many");
    expect(state).toHaveBeenCalledTimes(reads);
    expect(t.ping).toHaveBeenCalledTimes(1);
    expect(await t.wake("198.51.100.9")).toBe("recent");
    t.pass(60_000);
    expect(await t.wake(A)).toBe("sent");
  });

  it("the site's day of wakes is a hard number: past it nothing is called, and nothing more is written that day", async () => {
    const t = setup({ perDay: 2 });
    for (let i = 0; i < 2; i++) {
      expect(await t.wake(`198.51.100.${i}`)).toBe("sent");
      t.pass(WAKE_GAP_MS);
    }
    expect(await t.wake("198.51.100.3")).toBe("limit");
    expect(t.ping).toHaveBeenCalledTimes(2);
    const writes = t.bump.mock.calls.length;
    t.pass(WAKE_GAP_MS);
    expect(await t.wake("198.51.100.4")).toBe("limit");
    expect(t.bump).toHaveBeenCalledTimes(writes);
    // The next day starts a new count.
    t.pass(12 * 60 * 60 * 1000);
    expect(await t.wake("198.51.100.5")).toBe("sent");
    expect(t.store.counters.get("wake-2026-12-07")).toBe(1);
  });

  it("one address causes only a few calls to the worker an hour, and others still get theirs", async () => {
    const t = setup();
    for (let i = 0; i < WAKES_PER_ADDRESS_HOUR; i++) {
      expect(await t.wake("198.51.100.20")).toBe("sent");
      t.pass(60_000);
    }
    const writes = t.bump.mock.calls.length;
    expect(await t.wake("198.51.100.20")).toBe("too-many");
    expect(t.ping).toHaveBeenCalledTimes(WAKES_PER_ADDRESS_HOUR);
    expect(t.bump).toHaveBeenCalledTimes(writes);
    expect(await t.wake("198.51.100.21")).toBe("sent");
    // The next hour it may again.
    t.pass(60 * 60 * 1000);
    expect(await t.wake("198.51.100.20")).toBe("sent");
  });

  it("the numbers the spec's worst-case cost is worked out from", () => {
    expect([WAKES_PER_DAY, WAKES_PER_ADDRESS_HOUR, WAKES_PER_MINUTE, WAKE_GAP_MS]).toEqual([150, 6, 6, 20_000]);
  });

  it("a counter that cannot be written means no call", async () => {
    const t = setup();
    t.bump.mockRejectedValueOnce(new Error("firestore down"));
    expect(await t.wake(A)).toBe("paused");
    expect(t.ping).not.toHaveBeenCalled();
  });

  it("a worker that fails, or is slow to start, holds the page's call for the wait and no longer", async () => {
    const failing = setup({ ping: vi.fn(async () => Promise.reject(new Error("403"))) });
    expect(await failing.wake(A)).toBe("sent");
    const never = setup({ ping: vi.fn(() => new Promise(() => {})) });
    const began = Date.now();
    expect(await never.wake(A)).toBe("sent");
    expect(Date.now() - began).toBeLessThan(1000);
  });
});

describe("the call to the worker (F14 AC-1863)", () => {
  const WORKER = "https://worker-staging-qzq5fa2g7q-uc.a.run.app";
  const jwt = (exp: number) => `h.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.s`;

  function cloud(exp = Math.floor(Date.now() / 1000) + 3600) {
    const token = jwt(exp);
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
      calls.push({ url: String(input), init });
      return String(input).startsWith("http://metadata.google.internal/") ? new Response(token) : new Response('{"ok":true}');
    }) as typeof fetch;
    return { token, calls, fetcher, gcp: gcpClient(fetcher, async () => "p") };
  }

  it("is one GET to the worker's /health, signed with this service's identity for that worker, and carries nothing else", async () => {
    const { token, calls, fetcher, gcp } = cloud();
    await workerPing(WORKER, gcp, fetcher)();
    expect(calls.map((c) => c.url)).toEqual([`http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${encodeURIComponent(WORKER)}`, `${WORKER}/health`]);
    const { init } = calls[1];
    expect(init.method ?? "GET").toBe("GET");
    expect(init.body).toBeUndefined();
    expect(init.headers).toEqual({ Authorization: `Bearer ${token}` });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.redirect).toBe("manual"); // the token never follows a redirect
    expect(PING_TIMEOUT_MS).toBeLessThan(WAKE_WAIT_MS); // given up while the page's call still has this service's CPU
  });

  it("asks for the identity once and uses it until it is about to run out", async () => {
    const fresh = cloud();
    await workerPing(WORKER, fresh.gcp, fresh.fetcher)();
    await workerPing(WORKER, fresh.gcp, fresh.fetcher)();
    expect(fresh.calls.filter((c) => c.url.includes("/identity")).length).toBe(1);
    const ending = cloud(Math.floor(Date.now() / 1000) + 30);
    await workerPing(WORKER, ending.gcp, ending.fetcher)();
    await workerPing(WORKER, ending.gcp, ending.fetcher)();
    expect(ending.calls.filter((c) => c.url.includes("/identity")).length).toBe(2);
  });
});

describe("what the page's call is answered", () => {
  it.each([
    ["sent", 204],
    ["recent", 204],
    ["too-many", 429],
    ["limit", 429],
    ["paused", 503],
    ["off", 503],
  ] as const)("%s is %i, never cached", async (outcome, status) => {
    const r = wakeResponse(outcome);
    expect(r.status).toBe(status);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    if (status === 204) expect(r.body).toBeNull();
    else expect(await r.json()).toEqual({ code: outcome });
  });
});

describe("the renderer's wake (f14-html-to-pdf §3.2): the address dialog opened", () => {
  const WORKER = "https://worker-staging-qzq5fa2g7q-uc.a.run.app";
  const RENDER = "https://render-staging-qzq5fa2g7q-uc.a.run.app";
  const post = (body?: string) => new Request("https://web.example/api/jobs/wake", { method: "POST", ...(body === undefined ? {} : { body, headers: { "Content-Type": "application/json" } }) });

  it("calls the worker and the renderer, and counts two against the day: one for each service it can start", async () => {
    const t = setup();
    expect(await t.wake(A, "render")).toBe("sent");
    expect((t.ping as ReturnType<typeof vi.fn>).mock.calls).toEqual([["worker"], ["render"]]);
    expect([...t.store.counters]).toEqual([["wake-2026-12-06", 2]]);
    // Moments after a file's wake only the renderer is called: that is one.
    const after = setup();
    await after.wake(A);
    expect(await after.wake(A, "render")).toBe("sent");
    expect([...after.store.counters]).toEqual([["wake-2026-12-06", 2]]);
  });

  it("the day's count bounds the containers started, not the wakes: with one call left a wake for two services calls nobody", async () => {
    // Four calls a day: two wakes for the renderer use them all, and each started at most two containers.
    const t = setup({ perDay: 4 });
    expect(await t.wake(A, "render")).toBe("sent");
    t.pass(WAKE_GAP_MS);
    expect(await t.wake("198.51.100.9", "render")).toBe("sent");
    expect(t.ping).toHaveBeenCalledTimes(4);
    t.pass(WAKE_GAP_MS);
    expect(await t.wake("198.51.100.10")).toBe("limit");
    expect(t.ping).toHaveBeenCalledTimes(4);

    // Three calls a day: after one wake for the renderer one call is left, and the next such wake is refused
    // as a spent day is. Neither service is called, and nothing more is woken that day.
    const odd = setup({ perDay: 3 });
    expect(await odd.wake(A, "render")).toBe("sent");
    odd.pass(WAKE_GAP_MS);
    expect(await odd.wake("198.51.100.9", "render")).toBe("limit");
    expect(odd.ping).toHaveBeenCalledTimes(2);
    odd.pass(WAKE_GAP_MS);
    expect(await odd.wake("198.51.100.10")).toBe("limit");
    expect(await odd.wake("198.51.100.11", "render")).toBe("limit");
    expect(odd.ping).toHaveBeenCalledTimes(2);
    // The whole day at its real size: never more calls than the day's count, however the wakes are mixed.
    const day = setup();
    for (let i = 0; i < WAKES_PER_DAY; i++) {
      await day.wake(`198.51.${Math.floor(i / 200)}.${i % 200}`, i % 3 ? "render" : "worker");
      day.pass(WAKE_GAP_MS);
    }
    expect((day.ping as ReturnType<typeof vi.fn>).mock.calls.length).toBeLessThanOrEqual(WAKES_PER_DAY);
    expect((day.ping as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(WAKES_PER_DAY - 2);
  });

  it("a file's wake still calls the worker alone", async () => {
    const t = setup();
    expect(await t.wake(A)).toBe("sent");
    expect((t.ping as ReturnType<typeof vi.fn>).mock.calls).toEqual([["worker"]]);
  });

  it("each service is called once per gap: after a file's wake the dialog's calls only the renderer, and then nobody", async () => {
    const t = setup();
    await t.wake(A);
    expect(await t.wake(A, "render")).toBe("sent");
    expect((t.ping as ReturnType<typeof vi.fn>).mock.calls).toEqual([["worker"], ["render"]]);
    expect(await t.wake(A, "render")).toBe("recent");
    expect(await t.wake("198.51.100.9")).toBe("recent");
    expect(t.ping).toHaveBeenCalledTimes(2);
    t.pass(WAKE_GAP_MS);
    expect(await t.wake(A, "render")).toBe("sent");
    expect(t.ping).toHaveBeenCalledTimes(4);
  });

  it("is inside every ceiling of the wake: paused, the day's count, the address's hour", async () => {
    const paused = setup({ reading: spentBudget });
    expect(await paused.wake(A, "render")).toBe("paused");
    expect(paused.ping).not.toHaveBeenCalled();
    const day = setup({ perDay: 2 });
    expect(await day.wake(A, "render")).toBe("sent");
    day.pass(WAKE_GAP_MS);
    expect(await day.wake("198.51.100.9", "render")).toBe("limit");
    expect(day.ping).toHaveBeenCalledTimes(2);
    const hour = setup();
    for (let i = 0; i < WAKES_PER_ADDRESS_HOUR; i++) {
      expect(await hour.wake(A, "render")).toBe("sent");
      hour.pass(WAKE_GAP_MS);
    }
    expect(await hour.wake(A, "render")).toBe("too-many");
    expect(hour.ping).toHaveBeenCalledTimes(2 * WAKES_PER_ADDRESS_HOUR);
  });

  it("one word of the body is read, and anything else is the worker's wake", async () => {
    expect(await wakeTarget(post('{"target":"render"}'))).toBe("render");
    for (const body of [undefined, "", "{}", '{"target":"worker"}', '{"target":["render"]}', '"render"', "not json", "null", `{"target":"render","address":"${"a".repeat(100)}"}`]) expect(await wakeTarget(post(body))).toBe("worker");
  });

  it("the body is read only after the address's meter and the limits that need no body let the call through", async () => {
    const reading = () => vi.fn(async () => "render" as const);
    // Past the minute's meter: answered from memory, the body unread.
    const flood = setup();
    for (let i = 0; i < WAKES_PER_MINUTE; i++) await flood.wake(A);
    const unread = reading();
    expect(await flood.wake(A, unread)).toBe("too-many");
    expect(unread).not.toHaveBeenCalled();
    // Paused, and a network past its job limit: the same.
    const paused = reading();
    expect(await setup({ reading: spentBudget }).wake(A, paused)).toBe("paused");
    expect(paused).not.toHaveBeenCalled();
    const spent = setup();
    for (let i = 0; i < 3; i++) await spent.gate.admit({ network: A, browser: null }, spent.at());
    const refused = reading();
    expect(await spent.wake(A, refused)).toBe("limit");
    expect(refused).not.toHaveBeenCalled();
    // Let through: read once, after the meter counted the call, and both services are called.
    const t = setup();
    const order: string[] = [];
    const state = t.gate.state.bind(t.gate);
    vi.spyOn(t.gate, "state").mockImplementation(async (at) => (order.push("limits"), state(at)));
    const read = vi.fn(async () => (order.push("body"), "render" as const));
    expect(await t.wake(A, read)).toBe("sent");
    expect(order).toEqual(["limits", "body"]);
    expect(read).toHaveBeenCalledTimes(1);
    expect((t.ping as ReturnType<typeof vi.fn>).mock.calls).toEqual([["worker"], ["render"]]);
  });

  it("the renderer's call is the same one GET to /health, signed for the renderer, and a server without one calls the worker alone", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
      calls.push({ url: String(input), init });
      return String(input).startsWith("http://metadata.google.internal/") ? new Response(`h.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.s`) : new Response('{"ok":true}');
    }) as typeof fetch;
    const ping = servicePings(WORKER, RENDER, gcpClient(fetcher, async () => "p"), fetcher);
    await ping("render");
    expect(calls.map((c) => c.url)).toEqual([`http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${encodeURIComponent(RENDER)}`, `${RENDER}/health`]);
    expect(calls[1].init.body).toBeUndefined();
    expect(Object.keys(calls[1].init.headers as object)).toEqual(["Authorization"]);
    calls.length = 0;
    await servicePings(WORKER, null, gcpClient(fetcher, async () => "p"), fetcher)("render");
    expect(calls).toEqual([]);
  });
});
