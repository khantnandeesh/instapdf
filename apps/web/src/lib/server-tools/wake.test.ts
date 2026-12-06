import { describe, expect, it, vi } from "vitest";
import type { BudgetReading } from "./budget";
import { gcpClient } from "./gcp";
import { createGate, type Limits } from "./limits";
import { memoryStore } from "./store";
import { PING_TIMEOUT_MS, WAKE_GAP_MS, WAKE_WAIT_MS, WAKES_PER_ADDRESS_HOUR, WAKES_PER_DAY, WAKES_PER_MINUTE, waker, wakeResponse, workerPing } from "./wake";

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
