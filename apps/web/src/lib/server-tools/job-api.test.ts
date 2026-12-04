import { describe, expect, it } from "vitest";
import { ownOrigin, pausedResponse, respond, workerUrlFrom } from "./job-api";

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
