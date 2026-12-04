import { describe, expect, it } from "vitest";
import { POST } from "../internal/budget/route";
import { GET } from "./route";

describe("server tools routes off Cloud Run (Q3 AC-1715)", () => {
  it("the status says only whether jobs are taken, and is never cached", async () => {
    const r = await GET();
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(await r.json()).toEqual({ available: true });
  });

  it("the budget delivery address does not exist outside staging and prod", async () => {
    const r = await POST(new Request("http://localhost/api/internal/budget", { method: "POST", body: "{}" }));
    expect(r.status).toBe(404);
  });
});
