import { createSign, generateKeyPairSync } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The sweep on a server that knows its environment (staging): only Cloud Scheduler's signed call gets in (AC-1807).
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const sweepJobs = vi.fn(async () => 3);

vi.mock("@/lib/server-tools", () => ({ serverTools: () => ({ mode: { kind: "cloud", env: "staging" } }) }));
vi.mock("@/lib/server-tools/gcp", () => ({ gcp: () => ({ project: async () => "p" }) }));
vi.mock("@/lib/server-tools/job-api", () => ({ jobsFor: () => ({ sweep: sweepJobs }) }));
vi.mock("@/lib/server-tools/push-auth", async (original) => ({
  ...(await original<typeof import("@/lib/server-tools/push-auth")>()),
  googleKeys: () => async (kid: string) => (kid === "k1" ? publicKey : undefined),
}));

const { POST } = await import("./route");

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const claims = { iss: "https://accounts.google.com", aud: "instapdf-jobs-staging", email: "jobs-invoker@p.iam.gserviceaccount.com", email_verified: true, exp: Date.now() / 1000 + 3000 };
function bearer(change: object = {}) {
  const body = `${b64({ alg: "RS256", kid: "k1" })}.${b64({ ...claims, ...change })}`;
  return `Bearer ${body}.${createSign("RSA-SHA256").update(body).sign(privateKey).toString("base64url")}`;
}
const call = (authorization?: string) => POST(new Request("https://web.example/api/internal/jobs/sweep", { method: "POST", headers: authorization ? { authorization } : {} }));

describe("POST /api/internal/jobs/sweep in staging (AC-1807)", () => {
  beforeEach(() => sweepJobs.mockClear());

  it("sweeps for Cloud Scheduler's signed call for this environment", async () => {
    const response = await call(bearer());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ swept: 3 });
    expect(sweepJobs).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an unsigned call", undefined],
    ["a token that is not one", "Bearer nonsense"],
    ["prod's token (another audience)", bearer({ aud: "instapdf-jobs-prod" })],
    ["the budget push's token (another audience, another account)", bearer({ aud: "instapdf-budget-staging", email: "budget-push@p.iam.gserviceaccount.com" })],
    ["another service account with the right audience", bearer({ email: "web-runtime-staging@p.iam.gserviceaccount.com" })],
    ["an expired token", bearer({ exp: Date.now() / 1000 - 600 })],
  ])("refuses %s with 403, and nothing is swept", async (_name, authorization) => {
    expect((await call(authorization)).status).toBe(403);
    expect(sweepJobs).not.toHaveBeenCalled();
  });
});
