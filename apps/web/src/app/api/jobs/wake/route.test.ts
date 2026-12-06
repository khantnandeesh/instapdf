import { describe, expect, it } from "vitest";
import { POST } from "./route";

const request = (headers: Record<string, string>, body?: string) => new Request("http://localhost:3000/api/jobs/wake", { method: "POST", headers, body });

describe("POST /api/jobs/wake (F14 AC-1862)", () => {
  it("is refused from another site before anything else", async () => {
    expect((await POST(request({ origin: "https://evil.example", host: "localhost:3000" }))).status).toBe(403);
    expect((await POST(request({ host: "localhost:3000" }))).status).toBe(403);
  });

  it("on a server with no worker (development, or infra not applied) nothing is woken, whatever is sent", async () => {
    const r = await POST(request({ origin: "http://localhost:3000", host: "localhost:3000", "x-browser-key": "a".repeat(32) }, "x".repeat(100_000)));
    expect(r.status).toBe(503);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(await r.json()).toEqual({ code: "off" });
  });
});
