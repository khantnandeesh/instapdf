/**
 * Server tools' gate, as the routes use it. On Cloud Run (`APP_ENV` staging or prod) it reads and
 * counts in Firestore. Anywhere else (development, tests, CI) it keeps everything in memory and starts
 * open, so a server tool can be worked on without a cloud project.
 *
 * Settings, all optional: `SERVER_TOOLS=off` (stop at once, needs a deploy; for a stop without one set
 * `manualPause` on the budget document), `SERVER_TOOLS_STOP_AT` (share of the budget, default 0.9),
 * `SERVER_JOBS_PER_DAY`, `SERVER_JOBS_PER_VISITOR_DAY`, `SERVER_JOBS_PER_VISITOR_HOUR`, and
 * `TRUSTED_PROXY_HOPS` (see client-ip.ts).
 */
import { DEFAULT_STOP_AT } from "./budget";
import { clientKey } from "./client-ip";
import { firestoreStore } from "./firestore-store";
import { createGate, DEFAULT_LIMITS, type Admission, type Gate, type Limits } from "./limits";
import { memoryStore, type ServerToolsStore } from "./store";

type Env = Record<string, string | undefined>;

/** A whole number at or above `min`, or the default: a typo in a setting never loosens a limit to "none". */
function setting(value: string | undefined, fallback: number, min: number, max: number, whole = true): number {
  const n = Number(value);
  return value !== undefined && value !== "" && Number.isFinite(n) && n >= min && n <= max && (!whole || Number.isInteger(n)) ? n : fallback;
}

export function limitsFrom(env: Env): Limits {
  return {
    perDay: setting(env.SERVER_JOBS_PER_DAY, DEFAULT_LIMITS.perDay, 0, 100_000),
    perVisitorDay: setting(env.SERVER_JOBS_PER_VISITOR_DAY, DEFAULT_LIMITS.perVisitorDay, 0, 100_000),
    perVisitorHour: setting(env.SERVER_JOBS_PER_VISITOR_HOUR, DEFAULT_LIMITS.perVisitorHour, 0, 100_000),
    stopAt: setting(env.SERVER_TOOLS_STOP_AT, DEFAULT_STOP_AT, 0, 1, false),
    off: env.SERVER_TOOLS === "off",
  };
}

/** `staging` or `prod` on Cloud Run, otherwise null. */
export const cloudEnv = (env: Env = process.env): "staging" | "prod" | null => (env.APP_ENV === "staging" || env.APP_ENV === "prod" ? env.APP_ENV : null);

const openReading = () => {
  const now = new Date();
  // Development only: a reading that never goes stale within a session and is far from the budget.
  return { costAmount: 0, budgetAmount: 1, currencyCode: "INR", costIntervalStart: now.toISOString(), publishTime: now.toISOString(), receivedAt: new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString() };
};

let shared: { store: ServerToolsStore; gate: Gate } | undefined;

export function serverTools(env: Env = process.env) {
  if (!shared) {
    const cloud = cloudEnv(env);
    const store = cloud ? firestoreStore(cloud) : memoryStore(openReading());
    shared = { store, gate: createGate(store, limitsFrom(env)) };
  }
  return shared;
}

/** Call before accepting a server job's upload. A refusal carries the status and the words to show. */
export function admitServerJob(request: Request, units = 1, env: Env = process.env): Promise<Admission> {
  const hops = setting(env.TRUSTED_PROXY_HOPS, 0, 0, 5);
  return serverTools(env).gate.admit(clientKey(request.headers.get("x-forwarded-for"), hops), new Date(), units);
}

/** A refusal as the response the job API sends (`{ code, message, retryAt }`, with Retry-After when known). */
export function refusalResponse(refusal: Extract<Admission, { ok: false }>, now = new Date()): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (refusal.retryAt) headers["Retry-After"] = String(Math.max(1, Math.ceil((Date.parse(refusal.retryAt) - now.getTime()) / 1000)));
  return Response.json({ code: refusal.code, message: refusal.message, retryAt: refusal.retryAt }, { status: refusal.status, headers });
}
