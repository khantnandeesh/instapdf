import { describe, expect, it } from "vitest";
import { POST as sweep } from "../internal/jobs/sweep/route";
import { DELETE, GET } from "./[id]/route";
import { GET as result } from "./[id]/result/route";
import { POST as start } from "./[id]/start/route";
import { POST } from "./route";

const ID = "abcdefghijklmnopqrstuv";
const own = { origin: "http://localhost:3000", host: "localhost:3000", "content-type": "application/json" };
const request = (path: string, method: string, headers: Record<string, string> = own) =>
  new Request(`http://localhost:3000${path}`, { method, headers, ...(method === "POST" ? { body: JSON.stringify({ tool: "word-to-pdf", files: [{ name: "a.docx", size: 1 }] }) } : {}) });
const params = { params: Promise.resolve({ id: ID }) };
const PAUSED = { code: "paused", message: "Server tools are paused for now. Tools that run in your browser still work." };

describe("job routes on a server with no worker (development, or infra not applied): nothing is accepted", () => {
  it("every job call answers with the gate's paused words", async () => {
    for (const response of [await POST(request("/api/jobs", "POST")), await start(request(`/api/jobs/${ID}/start`, "POST"), params), await GET(request(`/api/jobs/${ID}`, "GET"), params), await result(request(`/api/jobs/${ID}/result`, "GET"), params), await DELETE(request(`/api/jobs/${ID}`, "DELETE"), params)]) {
      expect(response.status).toBe(503);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toEqual(PAUSED);
    }
  });

  it("a call that changes something from another site is refused before anything else", async () => {
    const foreign = { origin: "https://evil.example", host: "localhost:3000" };
    for (const response of [await POST(request("/api/jobs", "POST", foreign)), await start(request(`/api/jobs/${ID}/start`, "POST", foreign), params), await DELETE(request(`/api/jobs/${ID}`, "DELETE", foreign), params)]) {
      expect(response.status).toBe(403);
    }
  });

  it("the sweep address does not exist outside staging and prod", async () => {
    expect((await sweep(request("/api/internal/jobs/sweep", "POST"))).status).toBe(404);
  });
});
