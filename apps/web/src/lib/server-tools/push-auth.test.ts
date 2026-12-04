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
  it("fetches Google's keys once, and again for a key id it has not seen", async () => {
    const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
    const fetcher = vi.fn(async () => Response.json({ keys: [jwk] }));
    const source = googleKeys(fetcher as unknown as typeof fetch);
    expect(await verifyPushToken(token(good), expectation, source, now)).toBe(true);
    expect(await verifyPushToken(token(good), expectation, source, now)).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(await source("rotated")).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
