/**
 * Checks that a request to `/api/internal/budget` really is Pub/Sub delivering our budget topic. The
 * web service is public, so the push subscription signs each delivery as a service account that does
 * nothing else (infra/main.tf), and this verifies Google's signature, who signed, and for whom.
 */
import { createPublicKey, verify, type JsonWebKey, type KeyObject } from "node:crypto";

const CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);
const LEEWAY_S = 60;
const KEYS_TTL_MS = 60 * 60 * 1000;

export type KeySource = (kid: string) => Promise<KeyObject | undefined>;

/** An unknown key id makes us ask Google again, but at most this often: a forged token must not buy a fetch. */
const REFETCH_MS = 60 * 1000;

/** Google's signing keys, kept for an hour; an unknown key id fetches them again (they rotate), at most once a minute. */
export function googleKeys(fetcher: typeof fetch = fetch, clock: () => number = Date.now): KeySource {
  let keys = new Map<string, KeyObject>();
  let at = -Infinity;
  let loading: Promise<void> | undefined;
  /** One fetch at a time, shared by everyone waiting for it. */
  function load(): Promise<void> {
    loading ??= (async () => {
      // Stamped before the answer: a failing fetch is not tried again within the minute either.
      at = clock();
      const r = await fetcher(CERTS_URL, { signal: AbortSignal.timeout(4000) });
      if (!r.ok) throw new Error(`google certs: ${r.status}`);
      const { keys: jwks } = (await r.json()) as { keys: (JsonWebKey & { kid: string })[] };
      keys = new Map(jwks.map((k) => [k.kid, createPublicKey({ key: k, format: "jwk" })]));
    })().finally(() => (loading = undefined));
    return loading;
  }
  return async (kid) => {
    const age = clock() - at;
    if (age > KEYS_TTL_MS || (!keys.has(kid) && age > REFETCH_MS)) await load();
    else if (loading) await loading;
    return keys.get(kid);
  };
}

const decode = (part: string): unknown => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

export type PushExpectation = { audience: string; email: string };

/** True only for a token Google signed, for `audience`, as `email`, that has not expired. */
export async function verifyPushToken(authorization: string | null, expect: PushExpectation, keyFor: KeySource, now = new Date()): Promise<boolean> {
  const token = /^Bearer (\S+)$/.exec(authorization ?? "")?.[1];
  const parts = token?.split(".");
  if (!parts || parts.length !== 3) return false;
  let header: { alg?: unknown; kid?: unknown };
  let claims: { iss?: unknown; aud?: unknown; email?: unknown; email_verified?: unknown; exp?: unknown };
  try {
    header = decode(parts[0]) as typeof header;
    claims = decode(parts[1]) as typeof claims;
  } catch {
    return false;
  }
  if (!header || typeof header !== "object" || !claims || typeof claims !== "object") return false;
  if (header.alg !== "RS256" || typeof header.kid !== "string") return false;
  const seconds = now.getTime() / 1000;
  if (typeof claims.iss !== "string" || !ISSUERS.has(claims.iss)) return false;
  if (claims.aud !== expect.audience || claims.email !== expect.email || claims.email_verified !== true) return false;
  if (typeof claims.exp !== "number" || claims.exp + LEEWAY_S < seconds) return false;
  const key = await keyFor(header.kid);
  if (!key) return false;
  return verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], "base64url"));
}
