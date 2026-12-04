import { afterEach, describe, expect, it, vi } from "vitest";
import { refusalForState } from "@/lib/server-tools/limits";
import { fetchServerToolsStatus, pausedMessage } from "./server-tools-status";

describe("pausedMessage", () => {
  it("names the day server tools come back when the month's budget is used up", () => {
    expect(pausedMessage({ available: false, reason: "budget", resumesAt: "2027-01-01T00:00:00.000Z" })).toBe(
      "Server tools are paused until 1 January: this month's free server budget is used up. Tools that run in your browser still work.",
    );
  });
  it("says only that they are paused otherwise (no day, a bad day, another reason)", () => {
    const plain = "Server tools are paused for now. Tools that run in your browser still work.";
    expect(pausedMessage({ available: false })).toBe(plain);
    expect(pausedMessage({ available: false, reason: "paused", resumesAt: "2027-01-01T00:00:00.000Z" })).toBe(plain);
    expect(pausedMessage({ available: false, reason: "budget", resumesAt: "soon" })).toBe(plain);
  });
  it("uses the gate's own words, so the page and a refused job never disagree", () => {
    for (const state of [{ available: false, reason: "budget", detail: "budget", resumesAt: "2027-02-01T00:00:00.000Z" }, { available: false, reason: "paused", detail: "manual" }] as const)
      expect(pausedMessage(state)).toBe(refusalForState(state).message);
  });
});

describe("fetchServerToolsStatus", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

  it("passes a pause on with its reason and day", async () => {
    answer({ available: false, reason: "budget", resumesAt: "2027-01-01T00:00:00.000Z" });
    expect(await fetchServerToolsStatus()).toEqual({ available: false, reason: "budget", resumesAt: "2027-01-01T00:00:00.000Z" });
  });
  it("reads anything else as available: an open gate, a failed call, a body it cannot read", async () => {
    answer({ available: true });
    expect(await fetchServerToolsStatus()).toEqual({ available: true });
    answer({ available: false }, 500);
    expect(await fetchServerToolsStatus()).toEqual({ available: true });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>")));
    expect(await fetchServerToolsStatus()).toEqual({ available: true });
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    expect(await fetchServerToolsStatus()).toEqual({ available: true });
  });
});
