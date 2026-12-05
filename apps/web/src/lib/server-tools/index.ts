/**
 * Server tools' gate, as the routes use it. Three modes, and only the first can ever admit a job on
 * Cloud Run:
 *
 * - **cloud**: `APP_ENV` is staging or prod. Reads and counts in Firestore.
 * - **closed**: anything else on Cloud Run or in a production build (a missing or mistyped `APP_ENV`,
 *   say after `gcloud run services update --set-env-vars` wiped it). Every job is refused.
 * - **dev**: not on Cloud Run, and either not a production build or the e2e server
 *   (`IP_TEST_FIXTURES=1`). Everything in memory, starting open, so a server tool can be worked on
 *   without a cloud project.
 *
 * Settings, all optional: `SERVER_TOOLS=off` (stop at once, needs a deploy; for a stop without one set
 * `manualPause` on the budget document), `SERVER_TOOLS_STOP_AT` (share of the budget, default 0.9),
 * `SERVER_JOBS_PER_DAY`, `SERVER_JOBS_PER_VISITOR_DAY`, `SERVER_JOBS_PER_VISITOR_HOUR`,
 * `SERVER_JOBS_PER_NETWORK_DAY`, `SERVER_JOBS_PER_NETWORK_HOUR`, and `TRUSTED_PROXY_HOPS` (see client-ip.ts).
 */
import { DEFAULT_STOP_AT } from "./budget";
import { BROWSER_KEY_HEADER } from "@/lib/jobs/browser-key-header";
import { clientKey } from "./client-ip";
import { firestoreStore } from "./firestore-store";
import { gcp } from "./gcp";
import { createGate, DEFAULT_LIMITS, type Admission, type Gate, type Limits, type Visitor } from "./limits";
import { memoryStore, type ServerToolsStore } from "./store";

type Env = Record<string, string | undefined>;

/** A whole number at or above `min`, or the default: a typo in a setting never loosens a limit to "none". */
function setting(value: string | undefined, fallback: number, min: number, max: number, whole = true): number {
  const n = Number(value);
  return value !== undefined && value !== "" && Number.isFinite(n) && n >= min && n <= max && (!whole || Number.isInteger(n)) ? n : fallback;
}

/** No setting may raise a daily limit past this; a larger day is a decision for the spec, not a variable. */
export const MAX_PER_DAY = 500;

export function limitsFrom(env: Env): Limits {
  return {
    // Ceilings keep a slipped extra zero from undoing the spec's "a full day costs at most about ₹45".
    perDay: setting(env.SERVER_JOBS_PER_DAY, DEFAULT_LIMITS.perDay, 0, MAX_PER_DAY),
    perVisitorDay: setting(env.SERVER_JOBS_PER_VISITOR_DAY, DEFAULT_LIMITS.perVisitorDay, 0, MAX_PER_DAY),
    perVisitorHour: setting(env.SERVER_JOBS_PER_VISITOR_HOUR, DEFAULT_LIMITS.perVisitorHour, 0, MAX_PER_DAY),
    perNetworkDay: setting(env.SERVER_JOBS_PER_NETWORK_DAY, DEFAULT_LIMITS.perNetworkDay, 0, MAX_PER_DAY),
    perNetworkHour: setting(env.SERVER_JOBS_PER_NETWORK_HOUR, DEFAULT_LIMITS.perNetworkHour, 0, MAX_PER_DAY),
    stopAt: setting(env.SERVER_TOOLS_STOP_AT, DEFAULT_STOP_AT, 0, 1, false),
    off: env.SERVER_TOOLS === "off",
  };
}

/** `staging` or `prod` on Cloud Run, otherwise null. */
export const cloudEnv = (env: Env = process.env): "staging" | "prod" | null => (env.APP_ENV === "staging" || env.APP_ENV === "prod" ? env.APP_ENV : null);

export type Mode = { kind: "cloud"; env: "staging" | "prod" } | { kind: "closed" } | { kind: "dev" };

export function modeOf(env: Env = process.env): Mode {
  const cloud = cloudEnv(env);
  if (cloud) return { kind: "cloud", env: cloud };
  // K_SERVICE is set by Cloud Run itself: on it, anything but a known environment is closed.
  if (env.K_SERVICE) return { kind: "closed" };
  return env.NODE_ENV !== "production" || env.IP_TEST_FIXTURES === "1" ? { kind: "dev" } : { kind: "closed" };
}

/** Development only: always a fresh reading far from the budget. */
function devStore(): ServerToolsStore {
  const store = memoryStore();
  return {
    ...store,
    async readBudget() {
      const now = new Date().toISOString();
      return (await store.readBudget()) ?? { costAmount: 0, budgetAmount: 1, currencyCode: "INR", costIntervalStart: now, publishTime: now, receivedAt: now };
    },
  };
}

let shared: { store: ServerToolsStore; gate: Gate; mode: Mode } | undefined;

export function serverTools(env: Env = process.env) {
  if (!shared) {
    const mode = modeOf(env);
    // Closed: an empty store has no reading, and no reading means paused.
    const store = mode.kind === "cloud" ? firestoreStore(mode.env, gcp()) : mode.kind === "dev" ? devStore() : memoryStore();
    if (mode.kind === "closed") console.error("server-tools: APP_ENV is not staging or prod on a production server; server tools are off");
    shared = { store, gate: createGate(store, limitsFrom(env)), mode };
  }
  return shared;
}

/** The address a request came from, as Cloud Run reports it (client-ip.ts): the network the limits count. */
export function visitorKey(request: Request, env: Env = process.env): string {
  return clientKey(request.headers.get("x-forwarded-for"), setting(env.TRUSTED_PROXY_HOPS, 0, 0, 5));
}

/** The browser's key as our pages send it with every job call, only if it has the shape ours has; anything else counts as no key. */
export function browserKeyOf(request: Request): string | null {
  const key = request.headers.get(BROWSER_KEY_HEADER);
  return key && /^[0-9a-f]{32}$/.test(key) ? key : null;
}

/** Who is asking, as the limits count them: the network, and the browser on it. */
export const visitorOf = (request: Request, env: Env = process.env): Visitor => ({ network: visitorKey(request, env), browser: browserKeyOf(request) });

/** Call before accepting a server job's upload. A refusal carries the status and the words to show. */
export function admitServerJob(request: Request, units = 1, env: Env = process.env): Promise<Admission> {
  return serverTools(env).gate.admit(visitorOf(request, env), new Date(), units);
}

/** A refusal as the response the job API sends (`{ code, message, retryAt }`, with Retry-After when known). */
export function refusalResponse(refusal: Extract<Admission, { ok: false }>, now = new Date()): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (refusal.retryAt) headers["Retry-After"] = String(Math.max(1, Math.ceil((Date.parse(refusal.retryAt) - now.getTime()) / 1000)));
  return Response.json({ code: refusal.code, message: refusal.message, retryAt: refusal.retryAt }, { status: refusal.status, headers });
}
