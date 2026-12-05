import { describe, expect, it, vi } from "vitest";
import type { BudgetReading } from "./budget";
import { createGate, DEFAULT_LIMITS, type Limits } from "./limits";
import { memoryStore } from "./store";

const now = new Date("2026-12-04T12:10:00Z");
const open: BudgetReading = { costAmount: 100, budgetAmount: 1000, currencyCode: "INR", costIntervalStart: "2026-12-01T08:00:00.000Z", publishTime: "2026-12-04T11:00:00.000Z", receivedAt: "2026-12-04T11:00:05.000Z" };
const limits: Limits = { perDay: 5, perVisitorDay: 3, perVisitorHour: 2, perNetworkDay: 99, perNetworkHour: 99 };
/** A visitor alone on their address, sending no browser key. */
const v = (network: string, browser: string | null = null) => ({ network, browser });
const quiet = () => {};

describe("people behind one shared address (Q3 AC-1719)", () => {
  const college = "203.0.113.7";
  const key = (n: number) => n.toString(16).padStart(32, "0");
  const shared: Limits = { perDay: 99, perVisitorDay: 3, perVisitorHour: 2, perNetworkDay: 7, perNetworkHour: 5 };

  it("each browser on the address has its own hourly and daily allowance", async () => {
    const gate = createGate(memoryStore(open), shared, quiet);
    for (let i = 0; i < 2; i++) expect(await gate.admit(v(college, key(1)), now)).toEqual({ ok: true });
    expect(await gate.admit(v(college, key(1)), now)).toMatchObject({ code: "visitor-hour", message: "You've used this hour's 2 free server jobs. Try again in 50 minutes." });
    // The next student is not held up by the first.
    for (let i = 0; i < 2; i++) expect(await gate.admit(v(college, key(2)), now)).toEqual({ ok: true });
    expect(await gate.admit(v(college, key(2)), now)).toMatchObject({ code: "visitor-hour" });
  });

  it("the same browser key on another address is another visitor (two phones of one model are not one person)", async () => {
    const gate = createGate(memoryStore(open), shared, quiet);
    for (let i = 0; i < 3; i++) await gate.admit(v(college, key(1)), now);
    expect(await gate.admit(v("198.51.100.9", key(1)), now)).toEqual({ ok: true });
  });

  it("browsers that send no key share one allowance on their address", async () => {
    const gate = createGate(memoryStore(open), shared, quiet);
    for (let i = 0; i < 2; i++) expect(await gate.admit(v(college), now)).toEqual({ ok: true });
    expect(await gate.admit(v(college), now)).toMatchObject({ code: "visitor-hour" });
    expect(await gate.admit(v(college, key(1)), now)).toEqual({ ok: true });
  });

  it("made-up keys stop at the network's hour, without another write, and other networks carry on", async () => {
    const store = memoryStore(open);
    const bump = vi.spyOn(store, "bump");
    const gate = createGate(store, shared, quiet);
    for (let i = 0; i < 5; i++) expect(await gate.admit(v(college, key(i)), now)).toEqual({ ok: true });
    expect(await gate.admit(v(college, key(5)), now)).toEqual({ ok: false, status: 429, code: "network-hour", retryAt: "2026-12-04T13:00:00.000Z", message: "Your network has used this hour's free server jobs. Try again in 50 minutes." });
    const writes = bump.mock.calls.length;
    for (let i = 6; i < 500; i++) expect(await gate.admit(v(college, key(i)), now)).toMatchObject({ code: "network-hour" });
    expect(bump.mock.calls.length).toBe(writes);
    expect(store.counters.get("site-2026-12-04")).toBe(5);
    expect(await gate.admit(v("198.51.100.9", key(1)), now)).toEqual({ ok: true });
    // The next clock hour starts a new count for the network.
    expect(await gate.admit(v(college, key(6)), new Date("2026-12-04T13:00:00Z"))).toEqual({ ok: true });
  });

  it("the network's day stops it until tomorrow", async () => {
    const gate = createGate(memoryStore(open), { ...shared, perNetworkHour: 99 }, quiet);
    for (let i = 0; i < 7; i++) expect(await gate.admit(v(college, key(i)), now)).toEqual({ ok: true });
    expect(await gate.admit(v(college, key(7)), now)).toEqual({
      ok: false,
      status: 429,
      code: "network-day",
      retryAt: "2026-12-05T00:00:00.000Z",
      message: "Your network has used today's free server jobs. They come back tomorrow. Tools that run in your browser still work.",
    });
    expect(await gate.admit(v(college, key(7)), new Date("2026-12-05T00:00:00Z"))).toEqual({ ok: true });
  });

  it("a browser past its own limit does not use up its network's allowance", async () => {
    const store = memoryStore(open);
    const gate = createGate(store, shared, quiet);
    for (let i = 0; i < 50; i++) await gate.admit(v(college, key(1)), now);
    expect([...store.counters].find(([id]) => id.startsWith("nethour-"))?.[1]).toBe(2);
    // Past its day too, in a new hour: still nothing more from the network's hour or day.
    await gate.admit(v(college, key(1)), new Date("2026-12-04T13:00:00Z"));
    for (let i = 0; i < 50; i++) expect(await gate.admit(v(college, key(1)), new Date("2026-12-04T14:00:00Z"))).toMatchObject({ code: "visitor-day" });
    expect([...store.counters].filter(([id]) => id.startsWith("nethour-")).map(([, n]) => n)).toEqual([2, 1]);
    expect([...store.counters].find(([id]) => id.startsWith("netday-"))?.[1]).toBe(3);
  });

  it("the defaults: a network gets several browsers' worth, and one network cannot take the site's whole day", () => {
    expect(DEFAULT_LIMITS.perNetworkHour).toBeGreaterThanOrEqual(DEFAULT_LIMITS.perVisitorHour * 5);
    expect(DEFAULT_LIMITS.perNetworkDay).toBeGreaterThanOrEqual(DEFAULT_LIMITS.perNetworkHour);
    expect(DEFAULT_LIMITS.perNetworkDay).toBeLessThanOrEqual(DEFAULT_LIMITS.perDay / 2);
  });
});

describe("the server job gate (Q3 AC-1705…1711)", () => {
  it("the defaults are more generous than the reference's 3 an hour", () => {
    expect(DEFAULT_LIMITS.perVisitorHour).toBeGreaterThan(3);
    expect(DEFAULT_LIMITS.perVisitorDay).toBeGreaterThanOrEqual(DEFAULT_LIMITS.perVisitorHour);
    expect(DEFAULT_LIMITS.perDay).toBeGreaterThan(DEFAULT_LIMITS.perVisitorDay);
  });

  it("admits up to the hourly limit, then says when to come back", async () => {
    const gate = createGate(memoryStore(open), limits, quiet);
    expect(await gate.admit(v("a"), now)).toEqual({ ok: true });
    expect(await gate.admit(v("a"), now)).toEqual({ ok: true });
    expect(await gate.admit(v("a"), now)).toEqual({ ok: false, status: 429, code: "visitor-hour", retryAt: "2026-12-04T13:00:00.000Z", message: "You've used this hour's 2 free server jobs. Try again in 50 minutes." });
    // The next clock hour starts a new count.
    expect(await gate.admit(v("a"), new Date("2026-12-04T13:00:00Z"))).toEqual({ ok: true });
  });

  it("admits up to the daily limit per visitor; another visitor is not affected", async () => {
    const gate = createGate(memoryStore(open), { ...limits, perVisitorHour: 99 }, quiet);
    for (let i = 0; i < 3; i++) expect(await gate.admit(v("a"), now)).toEqual({ ok: true });
    expect(await gate.admit(v("a"), now)).toMatchObject({ ok: false, status: 429, code: "visitor-day", retryAt: "2026-12-05T00:00:00.000Z", message: expect.stringContaining("today's 3 free server jobs") });
    expect(await gate.admit(v("b"), now)).toEqual({ ok: true });
    expect(await gate.admit(v("a"), new Date("2026-12-05T00:00:00Z"))).toEqual({ ok: true });
  });

  it("the site-wide daily cap stops everyone, then without writing again", async () => {
    const store = memoryStore(open);
    const bump = vi.spyOn(store, "bump");
    const gate = createGate(store, limits, quiet);
    for (let i = 0; i < 5; i++) expect(await gate.admit(v(`v${i}`), now)).toEqual({ ok: true });
    expect(await gate.admit(v("late"), now)).toMatchObject({ ok: false, status: 429, code: "site-day", retryAt: "2026-12-05T00:00:00.000Z" });
    const writes = bump.mock.calls.length;
    expect(await gate.admit(v("later"), now)).toMatchObject({ code: "site-day" });
    expect(bump.mock.calls.length).toBe(writes);
    // The next day starts a new count.
    expect(await gate.admit(v("later"), new Date("2026-12-05T00:00:01Z"))).toEqual({ ok: true });
  });

  it("a visitor past their own limit does not use up the site's day", async () => {
    const store = memoryStore(open);
    const gate = createGate(store, limits, quiet);
    for (let i = 0; i < 20; i++) await gate.admit(v("greedy"), now);
    expect(store.counters.get("site-2026-12-04")).toBe(2);
    // Attempts refused for the hour did not use up the visitor's day either: one job is left for it.
    expect(await gate.admit(v("greedy"), new Date("2026-12-04T13:00:00Z"))).toEqual({ ok: true });
    expect(await gate.admit(v("greedy"), new Date("2026-12-04T13:00:01Z"))).toMatchObject({ code: "visitor-day" });
    expect(store.counters.get("site-2026-12-04")).toBe(3);
    expect(await gate.admit(v("other"), now)).toEqual({ ok: true });
  });

  it("a refused visitor costs nothing more: no read and no write until their limit resets (review must-fix 2)", async () => {
    const store = memoryStore(open);
    const bump = vi.spyOn(store, "bump");
    const salt = vi.spyOn(store, "daySalt");
    const gate = createGate(store, limits, quiet);
    for (let i = 0; i < 3; i++) await gate.admit(v("greedy"), now);
    const writes = bump.mock.calls.length;
    for (let i = 0; i < 1000; i++) expect(await gate.admit(v("greedy"), new Date(now.getTime() + i * 1000))).toMatchObject({ code: "visitor-hour" });
    expect(bump.mock.calls.length).toBe(writes);
    // The day's key is asked for once a day, not once a request.
    expect(salt).toHaveBeenCalledTimes(1);
    // The minutes left are worked out afresh each time.
    expect(await gate.admit(v("greedy"), new Date("2026-12-04T12:59:30Z"))).toMatchObject({ message: expect.stringContaining("Try again in 1 minute.") });
    // When the hour turns they are counted again, and admitted.
    expect(await gate.admit(v("greedy"), new Date("2026-12-04T13:00:00Z"))).toEqual({ ok: true });
    expect(bump.mock.calls.length).toBeGreaterThan(writes);
  });

  it("a visitor past their day is remembered until the day ends, then the new day's key is fetched", async () => {
    const store = memoryStore(open);
    const bump = vi.spyOn(store, "bump");
    const salt = vi.spyOn(store, "daySalt");
    const gate = createGate(store, { ...limits, perVisitorHour: 99 }, quiet);
    for (let i = 0; i < 4; i++) await gate.admit(v("a"), now);
    const writes = bump.mock.calls.length;
    expect(await gate.admit(v("a"), new Date("2026-12-04T23:59:59Z"))).toMatchObject({ code: "visitor-day" });
    expect(bump.mock.calls.length).toBe(writes);
    expect(await gate.admit(v("a"), new Date("2026-12-05T00:00:00Z"))).toEqual({ ok: true });
    expect(salt).toHaveBeenCalledTimes(2);
  });

  it("a job counts as a whole number of jobs, at least one: anything else is a bug, not a free job", async () => {
    const store = memoryStore(open);
    const gate = createGate(store, limits, quiet);
    for (const bad of [0, -5, 1.5, NaN, Infinity, 11]) await expect(gate.admit(v("a"), now, bad)).rejects.toThrow(RangeError);
    expect(store.counters.size).toBe(0);
    // A site limit of 0 (server tools off by setting) refuses politely, it does not throw.
    expect(await createGate(memoryStore(open), { ...limits, perDay: 0 }, quiet).admit(v("a"), now)).toMatchObject({ ok: false, status: 429, code: "site-day" });
  });

  it("a heavy job counts as several against the site's day", async () => {
    const store = memoryStore(open);
    const gate = createGate(store, limits, quiet);
    expect(await gate.admit(v("a"), now, 4)).toEqual({ ok: true });
    expect(await gate.admit(v("b"), now, 2)).toMatchObject({ code: "site-day" });
  });

  it("visitors are stored as a keyed hash, never as their address", async () => {
    const store = memoryStore(open);
    await createGate(store, limits, quiet).admit(v("203.0.113.7"), now);
    const ids = [...store.counters.keys()];
    expect(ids).toHaveLength(5);
    expect(ids.join(" ")).not.toContain("203.0.113.7");
    expect(ids).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^day-2026-12-04-[0-9a-f]{32}$/),
        expect.stringMatching(/^hour-2026-12-04T12-[0-9a-f]{32}$/),
        expect.stringMatching(/^netday-2026-12-04-[0-9a-f]{32}$/),
        expect.stringMatching(/^nethour-2026-12-04T12-[0-9a-f]{32}$/),
        "site-2026-12-04",
      ]),
    );
  });

  it("the browser's key is stored only inside the keyed hash, and names a different counter each day", async () => {
    const store = memoryStore(open);
    const gate = createGate(store, limits, quiet);
    const key = "0123456789abcdef0123456789abcdef";
    await gate.admit(v("203.0.113.7", key), now);
    await gate.admit(v("203.0.113.7", key), new Date("2026-12-05T12:10:00Z"));
    const ids = [...store.counters.keys()];
    expect(ids.join(" ")).not.toContain(key);
    const [first, second] = ["2026-12-04", "2026-12-05"].map((day) => ids.find((id) => id.startsWith(`day-${day}-`))!.slice(-32));
    expect(first).not.toBe(second);
  });

  it("counters and the salt expire a day after their day ends", async () => {
    const store = memoryStore(open);
    const bump = vi.spyOn(store, "bump");
    const salt = vi.spyOn(store, "daySalt");
    await createGate(store, limits, quiet).admit(v("a"), now);
    const expires = [...bump.mock.calls.flatMap(([b]) => b.map((x) => x.expireAt.toISOString())), salt.mock.calls[0][1].toISOString()];
    expect(new Set(expires)).toEqual(new Set(["2026-12-06T00:00:00.000Z"]));
  });

  it("paused by the budget: no job, no counting, and the date it returns", async () => {
    const store = memoryStore({ ...open, costAmount: 950 });
    const gate = createGate(store, limits, quiet);
    expect(await gate.admit(v("a"), now)).toEqual({
      ok: false,
      status: 503,
      code: "budget",
      retryAt: "2027-01-01T00:00:00.000Z",
      message: "Server tools are paused until 1 January: this month's free server budget is used up. Tools that run in your browser still work.",
    });
    expect(store.counters.size).toBe(0);
  });

  it("no reading, the off switch, or a store that fails: paused, with no cause given away", async () => {
    const paused = { ok: false, status: 503, code: "paused", message: "Server tools are paused for now. Tools that run in your browser still work." };
    expect(await createGate(memoryStore(null), limits, quiet).admit(v("a"), now)).toEqual(paused);
    expect(await createGate(memoryStore(open), { ...limits, off: true }, quiet).admit(v("a"), now)).toEqual(paused);

    const broken = memoryStore(open);
    broken.readBudget = async () => {
      throw new Error("firestore down");
    };
    const log = vi.fn();
    expect(await createGate(broken, limits, log).admit(v("a"), now)).toEqual(paused);
    expect(log).toHaveBeenCalledTimes(1);

    const noWrites = memoryStore(open);
    noWrites.bump = async () => {
      throw new Error("firestore down");
    };
    expect(await createGate(noWrites, limits, quiet).admit(v("a"), now)).toEqual(paused);
  });

  it("reads the budget at most once in 30 seconds, and at once after forget()", async () => {
    const store = memoryStore(open);
    const read = vi.spyOn(store, "readBudget");
    const gate = createGate(store, limits, quiet);
    await gate.state(now);
    await gate.state(new Date(now.getTime() + 29_000));
    expect(read).toHaveBeenCalledTimes(1);
    await gate.state(new Date(now.getTime() + 31_000));
    expect(read).toHaveBeenCalledTimes(2);
    gate.forget();
    await gate.state(new Date(now.getTime() + 32_000));
    expect(read).toHaveBeenCalledTimes(3);
  });
});
