import { describe, expect, it } from "vitest";
import { browserKeyOf, cloudEnv, limitsFrom, MAX_PER_DAY, modeOf, refusalResponse, visitorOf } from "./index";
import { DEFAULT_LIMITS } from "./limits";

describe("limitsFrom (Q3 AC-1714)", () => {
  it("uses the defaults with nothing set", () => {
    expect(limitsFrom({})).toEqual({ ...DEFAULT_LIMITS, stopAt: 0.9, off: false });
  });

  it("reads each setting", () => {
    expect(limitsFrom({ SERVER_JOBS_PER_DAY: "40", SERVER_JOBS_PER_VISITOR_DAY: "8", SERVER_JOBS_PER_VISITOR_HOUR: "4", SERVER_JOBS_PER_NETWORK_DAY: "30", SERVER_JOBS_PER_NETWORK_HOUR: "12", SERVER_TOOLS_STOP_AT: "0.75", SERVER_TOOLS: "off" })).toEqual({ perDay: 40, perVisitorDay: 8, perVisitorHour: 4, perNetworkDay: 30, perNetworkHour: 12, stopAt: 0.75, off: true });
  });

  it("a mistyped setting falls back to the default, never to no limit", () => {
    expect(limitsFrom({ SERVER_JOBS_PER_DAY: "lots", SERVER_JOBS_PER_VISITOR_DAY: "-1", SERVER_JOBS_PER_VISITOR_HOUR: "2.5", SERVER_JOBS_PER_NETWORK_DAY: "many", SERVER_JOBS_PER_NETWORK_HOUR: "-3", SERVER_TOOLS_STOP_AT: "90" })).toEqual({ ...DEFAULT_LIMITS, stopAt: 0.9, off: false });
    expect(limitsFrom({ SERVER_JOBS_PER_DAY: "Infinity", SERVER_JOBS_PER_VISITOR_DAY: "" })).toEqual({ ...DEFAULT_LIMITS, stopAt: 0.9, off: false });
  });

  it("a slipped extra zero is not taken: no setting raises a daily limit past the ceiling", () => {
    expect(limitsFrom({ SERVER_JOBS_PER_DAY: String(MAX_PER_DAY) }).perDay).toBe(MAX_PER_DAY);
    expect(limitsFrom({ SERVER_JOBS_PER_DAY: "1500", SERVER_JOBS_PER_VISITOR_DAY: "2000", SERVER_JOBS_PER_VISITOR_HOUR: "600", SERVER_JOBS_PER_NETWORK_DAY: "5000", SERVER_JOBS_PER_NETWORK_HOUR: "501" })).toMatchObject(DEFAULT_LIMITS);
  });
});

describe("visitorOf: who a job is counted against (Q3 AC-1720)", () => {
  const request = (headers: Record<string, string>) => new Request("https://berrypdf.test/api/jobs", { headers });
  const key = "0123456789abcdef0123456789abcdef";

  it("is the address Google saw and the key the page sent", () => {
    expect(visitorOf(request({ "x-forwarded-for": "9.9.9.9, 203.0.113.7", "x-browser-key": key }), {})).toEqual({ network: "203.0.113.7", browser: key });
    expect(visitorOf(request({ "x-forwarded-for": "203.0.113.7" }), {})).toEqual({ network: "203.0.113.7", browser: null });
  });

  it("a key of any other shape counts as no key: nothing a caller sends is stored or counted as it is", () => {
    for (const bad of ["", "abc", key.toUpperCase(), `${key}0`, key.slice(1), `${key.slice(0, 31)}g`, "x".repeat(5000)]) expect(browserKeyOf(request({ "x-browser-key": bad }))).toBeNull();
  });
});

describe("modeOf: only a known environment can admit jobs on Cloud Run (review must-fix 1)", () => {
  it("staging and prod use the cloud store", () => {
    expect(modeOf({ APP_ENV: "staging", K_SERVICE: "web-staging", NODE_ENV: "production" })).toEqual({ kind: "cloud", env: "staging" });
    expect(modeOf({ APP_ENV: "prod", K_SERVICE: "web-prod", NODE_ENV: "production" })).toEqual({ kind: "cloud", env: "prod" });
    expect(cloudEnv({ APP_ENV: "production" })).toBeNull();
  });

  it("on Cloud Run, a missing or mistyped APP_ENV is closed, whatever else is set", () => {
    expect(modeOf({ K_SERVICE: "web-prod", NODE_ENV: "production" })).toEqual({ kind: "closed" });
    expect(modeOf({ K_SERVICE: "web-prod", NODE_ENV: "production", APP_ENV: "production" })).toEqual({ kind: "closed" });
    expect(modeOf({ K_SERVICE: "web-prod", NODE_ENV: "development" })).toEqual({ kind: "closed" });
    expect(modeOf({ K_SERVICE: "web-prod", NODE_ENV: "production", IP_TEST_FIXTURES: "1" })).toEqual({ kind: "closed" });
  });

  it("a production build anywhere else is closed too, unless it is the e2e server", () => {
    expect(modeOf({ NODE_ENV: "production" })).toEqual({ kind: "closed" });
    expect(modeOf({ NODE_ENV: "production", IP_TEST_FIXTURES: "1" })).toEqual({ kind: "dev" });
  });

  it("development and tests are open in memory", () => {
    expect(modeOf({ NODE_ENV: "development" })).toEqual({ kind: "dev" });
    expect(modeOf({ NODE_ENV: "test" })).toEqual({ kind: "dev" });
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
