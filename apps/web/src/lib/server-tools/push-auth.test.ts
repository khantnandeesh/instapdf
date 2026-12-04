import { createSign, generateKeyPairSync, type KeyObject } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { googleKeys, verifyPushToken } from "./push-auth";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
const now = new Date("2026-12-04T12:00:00Z");
const expectation = { audience: "instapdf-budget-staging", email: "budget-push@p.iam.gserviceaccount.com" };
const good = { iss: "https://accounts.google.com", aud: expectation.audience, email: expectation.email, email_verified: true, exp: now.getTime() / 1000 + 3000 };

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(claims: object, header: object = { alg: "RS256", kid: "k1" }, key: KeyObject = privateKey) {
  const body = `${b64(header)}.${b64(claims)}`;
  return `Bearer ${body}.${createSign("RSA-SHA256").update(body).sign(key).toString("base64url")}`;
}
const keys = async (kid: string) => (kid === "k1" ? publicKey : undefined);

describe("verifyPushToken (Q3 AC-1712)", () => {
  it("accepts Pub/Sub's signed delivery for this environment", async () => {
    expect(await verifyPushToken(token(good), expectation, keys, now)).toBe(true);
    expect(await verifyPushToken(token({ ...good, iss: "accounts.google.com" }), expectation, keys, now)).toBe(true);
  });

  it.each([
    ["no header", null],
    ["not a bearer token", "Basic abc"],
    ["not three parts", "Bearer a.b"],
    ["parts that are not JSON", "Bearer a.b.c"],
    ["a header that is JSON null", `Bearer ${b64(null)}.${b64(good)}.x`],
    ["claims that are JSON null", `Bearer ${b64({ alg: "RS256", kid: "k1" })}.${b64(null)}.x`],
    ["claims that are a number", `Bearer ${b64({ alg: "RS256", kid: "k1" })}.${b64(7)}.x`],
    ["another audience (prod's token on staging)", token({ ...good, aud: "instapdf-budget-prod" })],
    ["another service account", token({ ...good, email: "someone@p.iam.gserviceaccount.com" })],
    ["an unverified email", token({ ...good, email_verified: false })],
    ["another issuer", token({ ...good, iss: "https://evil.example" })],
    ["an expired token", token({ ...good, exp: now.getTime() / 1000 - 61 })],
    ["no expiry", token({ ...good, exp: undefined })],
    ["a key Google does not list", token(good, { alg: "RS256", kid: "k2" })],
    ["a signature by another key", token(good, { alg: "RS256", kid: "k1" }, other.privateKey)],
    ["an unsigned token (alg none)", `Bearer ${b64({ alg: "none", kid: "k1" })}.${b64(good)}.`],
    ["an HMAC token", token(good, { alg: "HS256", kid: "k1" })],
  ])("refuses %s", async (_name, authorization) => {
    expect(await verifyPushToken(authorization, expectation, keys, now)).toBe(false);
  });

  it("refuses claims changed after signing", async () => {
    const [h, , sig] = token({ ...good, aud: "someone-else" }).slice(7).split(".");
    expect(await verifyPushToken(`Bearer ${h}.${b64(good)}.${sig}`, expectation, keys, now)).toBe(false);
  });
});

describe("googleKeys", () => {
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };

  it("fetches Google's keys once and reuses them", async () => {
    const fetcher = vi.fn(async () => Response.json({ keys: [jwk] }));
    const source = googleKeys(fetcher as unknown as typeof fetch);
    expect(await verifyPushToken(token(good), expectation, source, now)).toBe(true);
    expect(await verifyPushToken(token(good), expectation, source, now)).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("an unknown key id fetches again at most once a minute: a forged token cannot buy a fetch", async () => {
    let time = 1_000_000;
    const fetcher = vi.fn(async () => Response.json({ keys: [jwk] }));
    const source = googleKeys(fetcher as unknown as typeof fetch, () => time);
    await source("k1");
    for (let i = 0; i < 5; i++) expect(await source(`forged-${i}`)).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(1);
    time += 61_000;
    expect(await source("rotated")).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(2);
    // After an hour the keys are fetched again even for a known id.
    time += 61 * 60_000;
    await source("k1");
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("requests arriving together share one fetch", async () => {
    const fetcher = vi.fn(async () => Response.json({ keys: [jwk] }));
    const source = googleKeys(fetcher as unknown as typeof fetch);
    const found = await Promise.all([source("k1"), source("k1"), source("other")]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(found.map(Boolean)).toEqual([true, true, false]);
  });

  it("a failed fetch is not tried again within the minute", async () => {
    let time = 0;
    const fetcher = vi.fn(async () => new Response("", { status: 503 }));
    const source = googleKeys(fetcher as unknown as typeof fetch, () => time);
    await expect(source("k1")).rejects.toThrow("503");
    expect(await source("k1")).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(1);
    time += 61_000;
    await expect(source("k1")).rejects.toThrow("503");
  });
});
