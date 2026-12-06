/**
 * Waking the worker ahead of a job (docs/specs/f14-word-to-pdf.md §4, key checks G-3). The worker
 * scales to zero, so the first job after a quiet spell used to wait for a container and for
 * LibreOffice's first start. A server tool's page says "a file is on its way" when the file chooser
 * opens or a file is accepted, and this turns that into one small call to the worker, made as this
 * service (the worker stays private). A container that starts warms itself before it takes a job.
 *
 * The call carries nothing of the visitor's: no file, no name, no options, no browser key.
 *
 * It can start a container, which costs money, so every bound here holds whatever a caller sends:
 * - no wake while server tools are paused (the budget stop, the switches, a store that cannot be read);
 * - none for a network this instance knows is past its job limit, or once the site's day is spent;
 * - a few a minute per address (the address Google's front end saw; the browser's key plays no part);
 * - one call to the worker per instance per `WAKE_GAP_MS`, however many ask, and `WAKES_PER_ADDRESS_HOUR`
 *   an hour from one address, which slows one source down (it does not stop a patient one: what is at
 *   stake there is other visitors' head start, not money);
 * - `WAKES_PER_DAY` calls to the worker a day for the whole site, counted in the store.
 * The worker's pool (`var.worker_pool` in infra/main.tf) bounds the containers as before.
 */
import { gcp, type Gcp } from "./gcp";
import { serverTools, visitorKey } from "./index";
import { minuteMeter, workerUrlFrom } from "./job-api";
import type { Gate } from "./limits";
import type { ServerToolsStore } from "./store";

/** One page asks at most once a minute (lib/jobs/wake.ts); this leaves room for a few people on one address. */
export const WAKES_PER_MINUTE = 6;
/** A container that was started or answered stays for minutes; asking again sooner than this buys nothing. */
export const WAKE_GAP_MS = 20_000;
/** The site makes 150 jobs a day at most (Q3 §2): one wake a job. The spec's worst-case cost is this number times one cold start. */
export const WAKES_PER_DAY = 150;
/** Calls to the worker one address may cause in an hour (per instance, from memory): a job limit's worth. */
export const WAKES_PER_ADDRESS_HOUR = 6;
/** How long the page's call waits for the worker: long enough for the call to have left, no longer. */
export const WAKE_WAIT_MS = 1000;
/**
 * The call is given up this soon after it has left. Its arrival is what starts a container; its answer
 * is worth nothing. Held open through the start, it filled the new container's one request slot, and
 * the job that followed was sent to a second container that started later (measured on staging,
 * 6 Dec 2026: 16.5 s instead of about 8). Given up, the starting container is free for the job.
 * Shorter than `WAKE_WAIT_MS`, so it is given up while the page's call is still open: this service
 * has CPU only during requests, and a timer due after the answer would wait for the next one.
 */
export const PING_TIMEOUT_MS = 800;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * What became of a wake: `sent` (the worker was called), `recent` (it was called moments ago),
 * `paused`, `limit` (a job from here would be refused, or the day's wakes are used), `too-many`
 * (this address, this minute or this hour), `off` (this server has no worker).
 */
export type WakeOutcome = "sent" | "recent" | "paused" | "limit" | "too-many" | "off";

type Parts = {
  gate: Pick<Gate, "state" | "spent">;
  store: Pick<ServerToolsStore, "bump">;
  /** Calls the worker; resolves when it has answered. */
  ping: () => Promise<unknown>;
  perDay?: number;
  waitMs?: number;
  now?: () => number;
  log?: (line: string, error?: unknown) => void;
};

export function waker({ gate, store, ping, perDay = WAKES_PER_DAY, waitMs = WAKE_WAIT_MS, now = Date.now, log = console.error }: Parts) {
  const meter = minuteMeter(WAKES_PER_MINUTE, now);
  let last = -Infinity;
  // Calls to the worker by address, for the hour in `hour`; emptied when the hour turns, so it stays small.
  let hour = "";
  const caused = new Map<string, number>();
  let daySpent: string | undefined;

  return async function wake(network: string): Promise<WakeOutcome> {
    // First, and from memory: a flood from one address is answered without a read.
    if (meter.add(network)) return "too-many";
    const at = new Date(now());
    if (!(await gate.state(at)).available) return "paused";
    const day = at.toISOString().slice(0, 10);
    if (daySpent === day || gate.spent(network, at)) return "limit";
    // No await between this check and the line after it: two calls arriving together make one ping.
    if (now() - last < WAKE_GAP_MS) return "recent";
    const thisHour = at.toISOString().slice(0, 13);
    if (thisHour !== hour) {
      hour = thisHour;
      caused.clear();
    }
    const before = caused.get(network) ?? 0;
    if (before >= WAKES_PER_ADDRESS_HOUR) return "too-many";
    caused.set(network, before + 1);
    // Set before the count is written: a write that fails also keeps this instance quiet for the gap.
    last = now();
    try {
      const [total] = await store.bump([{ id: `wake-${day}`, by: 1, expireAt: new Date(Date.parse(`${day}T00:00:00Z`) + 2 * DAY_MS) }]);
      if (total > perDay) {
        daySpent = day;
        return "limit";
      }
    } catch (error) {
      log("server-tools: the wake counter could not be written; the worker is not woken", error);
      return "paused";
    }
    // The answer only matters to the worker. A failure changes nothing: the job starts it, as before.
    const answered = ping().then(
      () => undefined,
      () => undefined,
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([answered, new Promise<void>((resolve) => (timer = setTimeout(resolve, waitMs)))]);
    clearTimeout(timer);
    return "sent";
  };
}

/** One GET to the worker's `/health`, signed as this service. Nothing else is sent: no body, no visitor's header. */
export function workerPing(workerUrl: string, gcp: Pick<Gcp, "identity">, fetcher: typeof fetch = fetch): () => Promise<void> {
  return async () => {
    const r = await fetcher(`${workerUrl}/health`, { headers: { Authorization: `Bearer ${await gcp.identity(workerUrl)}` }, signal: AbortSignal.timeout(PING_TIMEOUT_MS), redirect: "manual" });
    await r.body?.cancel();
  };
}

type Env = Record<string, string | undefined>;

let shared: ReturnType<typeof waker> | null | undefined;

/** The route's whole work: who asks is the address Google's front end saw, and nothing else of the request is read. */
export function wakeFor(request: Request, env: Env = process.env): Promise<WakeOutcome> {
  if (shared === undefined) {
    const { gate, store, mode } = serverTools(env);
    const workerUrl = workerUrlFrom(env);
    shared = mode.kind === "cloud" && workerUrl ? waker({ gate, store, ping: workerPing(workerUrl, gcp()) }) : null;
  }
  return shared ? shared(visitorKey(request, env)) : Promise.resolve("off");
}

/** 204 when the worker was called or was called moments ago; otherwise the reason as a code. The page shows none of it. */
export function wakeResponse(outcome: WakeOutcome): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (outcome === "sent" || outcome === "recent") return new Response(null, { status: 204, headers });
  if (outcome === "too-many") headers["Retry-After"] = "60";
  return Response.json({ code: outcome }, { status: outcome === "paused" || outcome === "off" ? 503 : 429, headers });
}
