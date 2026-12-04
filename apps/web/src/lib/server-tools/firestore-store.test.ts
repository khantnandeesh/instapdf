import { describe, expect, it } from "vitest";
import { firestoreStore } from "./firestore-store";
import { gcpClient } from "./gcp";

type Call = { method: string; url: string; body?: { writes: Record<string, unknown>[] }; auth?: string };
const DB = "https://firestore.googleapis.com/v1/projects/p/databases/(default)";
const DOCS = "projects/p/databases/(default)/documents/env/staging";

/** A fetch that plays the metadata server and records what Firestore is asked. */
function fake(answer: (call: Call) => Response) {
  const calls: Call[] = [];
  let tokens = 0;
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("http://metadata.google.internal/")) {
      expect((init?.headers as Record<string, string>)["Metadata-Flavor"]).toBe("Google");
      tokens++;
      return Response.json({ access_token: "tok", expires_in: 3600 });
    }
    const call = { method: init?.method ?? "GET", url, body: init?.body ? JSON.parse(String(init.body)) : undefined, auth: (init?.headers as Record<string, string>).Authorization };
    calls.push(call);
    return answer(call);
  }) as typeof fetch;
  return { calls, fetcher, tokens: () => tokens, store: firestoreStore("staging", gcpClient(fetcher, async () => "p")) };
}

const reading = { costAmount: 412.5, budgetAmount: 1000, currencyCode: "INR", costIntervalStart: "2026-12-01T08:00:00.000Z", publishTime: "2026-12-04T11:00:00.000Z", receivedAt: "2026-12-04T11:00:05.000Z" };
const stored = {
  costAmount: { doubleValue: 412.5 },
  budgetAmount: { integerValue: "1000" },
  currencyCode: { stringValue: "INR" },
  costIntervalStart: { timestampValue: reading.costIntervalStart },
  publishTime: { timestampValue: reading.publishTime },
  receivedAt: { timestampValue: reading.receivedAt },
};

describe("firestoreStore (Q3 AC-1713)", () => {
  it("reads the budget reading from this environment's document, signed as the service", async () => {
    const f = fake(() => Response.json({ fields: stored }));
    expect(await f.store.readBudget()).toEqual(reading);
    expect(f.calls).toEqual([{ method: "GET", url: `${DB}/documents/env/staging/ops/budget`, body: undefined, auth: "Bearer tok" }]);
  });

  it("no document, or an empty one, is no reading", async () => {
    expect(await fake(() => new Response("{}", { status: 404 })).store.readBudget()).toBeNull();
    expect(await fake(() => Response.json({ fields: {} })).store.readBudget()).toBeNull();
  });

  it("manualPause pauses however it was typed in the console; only false does not", async () => {
    const read = (manualPause: object) => fake(() => Response.json({ fields: { ...stored, manualPause } })).store.readBudget();
    for (const typed of [{ booleanValue: true }, { stringValue: "true" }, { integerValue: "1" }, { stringValue: "" }, { nullValue: null }]) expect(await read(typed)).toEqual({ ...reading, manualPause: true });
    expect(await read({ booleanValue: false })).toEqual(reading);
    // A document holding nothing but the switch still pauses.
    expect(await fake(() => Response.json({ fields: { manualPause: { booleanValue: true } } })).store.readBudget()).toMatchObject({ manualPause: true });
  });

  it("a failed read throws, so the gate stays closed", async () => {
    await expect(fake(() => new Response("", { status: 503 })).store.readBudget()).rejects.toThrow("503");
  });

  it("the first reading is written only if no document exists yet", async () => {
    const f = fake((c) => (c.method === "GET" ? new Response("{}", { status: 404 }) : Response.json({ writeResults: [{}] })));
    expect(await f.store.writeBudgetIfNewer(reading)).toBe(true);
    expect(f.calls[1].url).toBe(`${DB}/documents:commit`);
    const [write] = f.calls[1].body!.writes;
    expect(write.currentDocument).toEqual({ exists: false });
    expect(write.update).toMatchObject({ name: `${DOCS}/ops/budget`, fields: { costAmount: { doubleValue: 412.5 }, receivedAt: { timestampValue: reading.receivedAt } } });
    // Only the reading's fields are named, so a hand-set manualPause survives.
    expect((write.updateMask as { fieldPaths: string[] }).fieldPaths.sort()).toEqual(["budgetAmount", "costAmount", "costIntervalStart", "currencyCode", "publishTime", "receivedAt"]);
  });

  it("a newer reading replaces the stored one only if it has not changed since it was read", async () => {
    const f = fake((c) => (c.method === "GET" ? Response.json({ fields: stored, updateTime: "2026-12-04T11:00:06.000000Z" }) : Response.json({ writeResults: [{}] })));
    expect(await f.store.writeBudgetIfNewer({ ...reading, publishTime: "2026-12-04T15:00:00.000Z" })).toBe(true);
    expect(f.calls[1].body!.writes[0].currentDocument).toEqual({ updateTime: "2026-12-04T11:00:06.000000Z" });
  });

  it("an older or repeated reading is not written", async () => {
    const f = fake(() => Response.json({ fields: stored, updateTime: "t" }));
    expect(await f.store.writeBudgetIfNewer(reading)).toBe(false);
    expect(await f.store.writeBudgetIfNewer({ ...reading, publishTime: "2026-12-01T00:00:00.000Z" })).toBe(false);
    expect(f.calls.every((c) => c.method === "GET")).toBe(true);
  });

  it("two deliveries at once: the older one loses the write, reads again and gives way (review: atomic write)", async () => {
    // The older reading (13:00) reads the 11:00 document; before it writes, a 15:00 reading lands.
    const newer = { ...stored, publishTime: { timestampValue: "2026-12-04T15:00:00.000Z" } };
    let gets = 0;
    const f = fake((c) => {
      if (c.method === "GET") return gets++ === 0 ? Response.json({ fields: stored, updateTime: "t1" }) : Response.json({ fields: newer, updateTime: "t2" });
      return new Response("{}", { status: 400 });
    });
    expect(await f.store.writeBudgetIfNewer({ ...reading, publishTime: "2026-12-04T13:00:00.000Z" })).toBe(false);
    expect(f.calls.map((c) => c.method)).toEqual(["GET", "POST", "GET"]);
  });

  it("a write that keeps losing, or fails outright, throws so Pub/Sub delivers again", async () => {
    const losing = fake((c) => (c.method === "GET" ? new Response("{}", { status: 404 }) : new Response("{}", { status: 409 })));
    await expect(losing.store.writeBudgetIfNewer(reading)).rejects.toThrow("kept losing");
    const broken = fake((c) => (c.method === "GET" ? new Response("{}", { status: 404 }) : new Response("", { status: 500 })));
    await expect(broken.store.writeBudgetIfNewer(reading)).rejects.toThrow("500");
  });

  it("adds to several counters in one commit and returns the new totals in order", async () => {
    const f = fake(() => Response.json({ writeResults: [{ transformResults: [{ integerValue: "7" }] }, { transformResults: [{ integerValue: "1" }] }] }));
    const expireAt = new Date("2026-12-06T00:00:00Z");
    expect(await f.store.bump([{ id: "site-2026-12-04", by: 2, expireAt }, { id: "day-2026-12-04-abc", by: 1, expireAt }])).toEqual([7, 1]);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].body!.writes).toEqual([
      { update: { name: `${DOCS}/limits/site-2026-12-04`, fields: { expireAt: { timestampValue: "2026-12-06T00:00:00.000Z" } } }, updateMask: { fieldPaths: ["expireAt"] }, updateTransforms: [{ fieldPath: "n", increment: { integerValue: "2" } }] },
      { update: { name: `${DOCS}/limits/day-2026-12-04-abc`, fields: { expireAt: { timestampValue: "2026-12-06T00:00:00.000Z" } } }, updateMask: { fieldPaths: ["expireAt"] }, updateTransforms: [{ fieldPath: "n", increment: { integerValue: "1" } }] },
    ]);
  });

  it("a failed add, or an answer without totals, throws", async () => {
    const expireAt = new Date();
    await expect(fake(() => new Response("", { status: 429 })).store.bump([{ id: "x", by: 1, expireAt }])).rejects.toThrow("429");
    await expect(fake(() => Response.json({ writeResults: [{}] })).store.bump([{ id: "x", by: 1, expireAt }])).rejects.toThrow("no totals");
  });

  it("the day's salt: read when it exists, created only if absent, and the first writer wins", async () => {
    const expireAt = new Date("2026-12-06T00:00:00Z");
    const existing = fake(() => Response.json({ fields: { salt: { stringValue: "s1" } } }));
    expect(await existing.store.daySalt("2026-12-04", expireAt)).toBe("s1");
    expect(existing.calls).toHaveLength(1);

    const fresh = fake((c) => (c.method === "GET" ? new Response("{}", { status: 404 }) : Response.json({ writeResults: [{}] })));
    const made = await fresh.store.daySalt("2026-12-04", expireAt);
    expect(made).toMatch(/^[0-9a-f]{64}$/);
    const [write] = fresh.calls[1].body!.writes;
    expect(write).toMatchObject({ currentDocument: { exists: false }, update: { name: `${DOCS}/limits/salt-2026-12-04`, fields: { salt: { stringValue: made }, expireAt: { timestampValue: "2026-12-06T00:00:00.000Z" } } } });

    let gets = 0;
    const raced = fake((c) => {
      if (c.method !== "GET") return new Response("{}", { status: 409 });
      return gets++ === 0 ? new Response("{}", { status: 404 }) : Response.json({ fields: { salt: { stringValue: "theirs" } } });
    });
    expect(await raced.store.daySalt("2026-12-04", expireAt)).toBe("theirs");
  });

  it("asks for an access token once and reuses it", async () => {
    const f = fake(() => Response.json({ fields: stored }));
    await f.store.readBudget();
    await f.store.readBudget();
    expect(f.tokens()).toBe(1);
  });
});
