import { describe, expect, it } from "vitest";
import { cloudEnv, limitsFrom, refusalResponse } from "./index";
import { DEFAULT_LIMITS } from "./limits";

describe("limitsFrom (Q3 AC-1714)", () => {
  it("uses the defaults with nothing set", () => {
    expect(limitsFrom({})).toEqual({ ...DEFAULT_LIMITS, stopAt: 0.9, off: false });
  });

  it("reads each setting", () => {
    expect(limitsFrom({ SERVER_JOBS_PER_DAY: "40", SERVER_JOBS_PER_VISITOR_DAY: "8", SERVER_JOBS_PER_VISITOR_HOUR: "4", SERVER_TOOLS_STOP_AT: "0.75", SERVER_TOOLS: "off" })).toEqual({ perDay: 40, perVisitorDay: 8, perVisitorHour: 4, stopAt: 0.75, off: true });
  });

  it("a mistyped setting falls back to the default, never to no limit", () => {
    expect(limitsFrom({ SERVER_JOBS_PER_DAY: "lots", SERVER_JOBS_PER_VISITOR_DAY: "-1", SERVER_JOBS_PER_VISITOR_HOUR: "2.5", SERVER_TOOLS_STOP_AT: "90" })).toEqual({ ...DEFAULT_LIMITS, stopAt: 0.9, off: false });
    expect(limitsFrom({ SERVER_JOBS_PER_DAY: "Infinity", SERVER_JOBS_PER_VISITOR_DAY: "" })).toEqual({ ...DEFAULT_LIMITS, stopAt: 0.9, off: false });
  });
});

describe("cloudEnv", () => {
  it("is set only on our two Cloud Run services", () => {
    expect(cloudEnv({ APP_ENV: "staging" })).toBe("staging");
    expect(cloudEnv({ APP_ENV: "prod" })).toBe("prod");
    expect(cloudEnv({ APP_ENV: "production" })).toBeNull();
    expect(cloudEnv({})).toBeNull();
  });
});

describe("refusalResponse", () => {
  it("sends the code, our words, and Retry-After when the return time is known", async () => {
    const r = refusalResponse({ ok: false, status: 429, code: "visitor-hour", message: "Try again in 50 minutes.", retryAt: "2026-12-04T13:00:00.000Z" }, new Date("2026-12-04T12:10:00Z"));
    expect(r.status).toBe(429);
    expect(r.headers.get("Retry-After")).toBe("3000");
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(await r.json()).toEqual({ code: "visitor-hour", message: "Try again in 50 minutes.", retryAt: "2026-12-04T13:00:00.000Z" });
    const paused = refusalResponse({ ok: false, status: 503, code: "paused", message: "Paused." });
    expect(paused.status).toBe(503);
    expect(paused.headers.get("Retry-After")).toBeNull();
  });
});
