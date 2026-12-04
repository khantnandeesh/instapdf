import { describe, expect, it } from "vitest";
import { decide, isNewer, nextPeriodStart, parseBudgetMessage, STALE_MS, type BudgetReading } from "./budget";

const now = new Date("2026-12-04T12:00:00Z");
const message = (data: unknown, publishTime = "2026-12-04T11:00:00Z") => ({ data: Buffer.from(JSON.stringify(data)).toString("base64"), publishTime });
const notification = { budgetDisplayName: "instapdf-monthly-inr-1000", costAmount: 412.5, costIntervalStart: "2026-12-01T08:00:00Z", budgetAmount: 1000, budgetAmountType: "SPECIFIED_AMOUNT", currencyCode: "INR" };
const reading = (over: Partial<BudgetReading> = {}): BudgetReading => ({ ...parseBudgetMessage(message(notification), now)!, ...over });

describe("parseBudgetMessage (Q3 AC-1700)", () => {
  it("reads a schema 1.0 budget notification", () => {
    expect(parseBudgetMessage(message(notification), now)).toEqual({
      costAmount: 412.5,
      budgetAmount: 1000,
      currencyCode: "INR",
      costIntervalStart: "2026-12-01T08:00:00.000Z",
      publishTime: "2026-12-04T11:00:00.000Z",
      receivedAt: now.toISOString(),
    });
  });

  it.each([
    ["no message", undefined],
    ["data that is not base64 JSON", { data: "%%%", publishTime: "2026-12-04T11:00:00Z" }],
    ["no publish time", { data: message(notification).data }],
    ["a missing cost", message({ ...notification, costAmount: undefined })],
    ["a negative cost", message({ ...notification, costAmount: -1 })],
    ["a zero budget", message({ ...notification, budgetAmount: 0 })],
    ["a cost that is text", message({ ...notification, costAmount: "412" })],
    ["no period start", message({ ...notification, costIntervalStart: "soon" })],
  ])("drops %s", (_name, bad) => {
    expect(parseBudgetMessage(bad, now)).toBeNull();
  });
});

describe("isNewer", () => {
  it("only a reading published later replaces the stored one", () => {
    const stored = reading();
    expect(isNewer(reading(), null)).toBe(true);
    expect(isNewer(reading({ publishTime: "2026-12-04T11:00:01.000Z" }), stored)).toBe(true);
    expect(isNewer(reading(), stored)).toBe(false);
    expect(isNewer(reading({ publishTime: "2026-12-03T23:00:00.000Z" }), stored)).toBe(false);
  });
});

describe("decide: the hard stop fails closed (Q3 AC-1701…1704)", () => {
  it("is open below the stop share of the budget", () => {
    expect(decide(reading({ costAmount: 899.99 }), now)).toEqual({ available: true });
  });

  it("stops at 90% of the budget by default, until the next period", () => {
    expect(decide(reading({ costAmount: 900 }), now)).toEqual({ available: false, reason: "budget", resumesAt: "2027-01-01T00:00:00.000Z", detail: "budget" });
    expect(decide(reading({ costAmount: 5000 }), now)).toMatchObject({ available: false, reason: "budget" });
  });

  it("the stop share can be set", () => {
    expect(decide(reading({ costAmount: 500 }), now, { stopAt: 0.5 })).toMatchObject({ available: false, reason: "budget" });
    expect(decide(reading({ costAmount: 950 }), now, { stopAt: 1 })).toEqual({ available: true });
  });

  it("opens again by itself when the new month's reading arrives", () => {
    expect(decide(reading({ costAmount: 3, costIntervalStart: "2027-01-01T08:00:00.000Z" }), new Date("2027-01-01T10:00:00Z"))).toMatchObject({ available: false, detail: "stale" });
    expect(decide(reading({ costAmount: 3, costIntervalStart: "2027-01-01T08:00:00.000Z", receivedAt: "2027-01-01T09:00:00.000Z" }), new Date("2027-01-01T10:00:00Z"))).toEqual({ available: true });
  });

  it("is paused with no reading, a stale reading, a manual pause, or the off switch", () => {
    expect(decide(null, now)).toEqual({ available: false, reason: "paused", detail: "no-reading" });
    expect(decide(reading({ receivedAt: new Date(now.getTime() - STALE_MS - 1).toISOString() }), now)).toMatchObject({ reason: "paused", detail: "stale" });
    expect(decide(reading({ receivedAt: new Date(now.getTime() - STALE_MS).toISOString() }), now)).toEqual({ available: true });
    expect(decide(reading({ manualPause: true }), now)).toMatchObject({ reason: "paused", detail: "manual" });
    expect(decide(reading(), now, { off: true })).toMatchObject({ reason: "paused", detail: "off" });
  });
});

describe("nextPeriodStart", () => {
  it("is the first of the next month, across a year end", () => {
    expect(nextPeriodStart("2026-12-01T08:00:00Z")).toBe("2027-01-01T00:00:00.000Z");
    expect(nextPeriodStart("2026-02-01T08:00:00Z")).toBe("2026-03-01T00:00:00.000Z");
  });
});
