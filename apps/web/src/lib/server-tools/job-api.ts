/**
 * The job API as the routes use it: the real parts on Cloud Run, and one place that turns a request
 * into an answer. Without a worker to send jobs to (development, a production server that does not
 * know its environment, or infra not applied yet) every call that would start work answers "paused":
 * nothing is accepted that could not be converted.
 */
import { admitServerJob, serverTools, visitorKey } from "./index";
import { firestore, jobsDatabase } from "./firestore";
import { gcp } from "./gcp";
import { bucketFiles } from "./job-files";
import { taskQueue } from "./job-queue";
import { firestoreJobStore, type JobStore } from "./job-store";
import { serverToolSpec } from "./job-tools";
import { isJobId, jobService, type Answer, type JobService } from "./jobs";
import { refusalForState } from "./limits";
import { checkPublicAddress, hostList, type AddressCheck } from "../net/public-address";
import { SITE_HOST } from "../seo/site";

type Env = Record<string, string | undefined>;

/** The worker's address, only if it is one of ours: an https Cloud Run address, nothing else. */
export function workerUrlFrom(env: Env): string | null {
  const url = env.WORKER_URL?.replace(/\/+$/, "");
  return url && RUN_APP.test(url) ? url : null;
}

const RUN_APP = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.run\.app$/;

/** The renderer's address (the service that loads a web page for HTML to PDF), under the same rule. Null: this server takes no web address. */
export function renderUrlFrom(env: Env): string | null {
  const url = env.RENDER_URL?.replace(/\/+$/, "");
  return url && RUN_APP.test(url) ? url : null;
}

const hostOf = (url: string | null | undefined): string[] => {
  try {
    return url ? [new URL(url).host] : [];
  } catch {
    return [];
  }
};

/**
 * The check of a web address for this request (docs/specs/f14-html-to-pdf.md §3.5), or undefined when
 * there is no renderer to load one. Our own hosts are refused: the host this request came to, the
 * site's own name (with and without `www.`), and our services' addresses; and the hosts we were asked to leave alone
 * (`FETCH_BLOCKED_HOSTS`). It runs on the server whatever the page ran: the page's copy is a courtesy.
 */
export function addressCheckFor(request: Request, env: Env = process.env): ((text: string) => AddressCheck) | undefined {
  if (!renderUrlFrom(env)) return undefined;
  // The site's name without `www.` covers both spellings and every name under it.
  const ownHosts = [request.headers.get("host") ?? "", SITE_HOST.replace(/^www\./, ""), ...hostOf(workerUrlFrom(env)), ...hostOf(renderUrlFrom(env))].filter(Boolean);
  const blockedHosts = hostList(env.FETCH_BLOCKED_HOSTS);
  return (text) => checkPublicAddress(text, { ownHosts, blockedHosts });
}

/** The parts every request shares: the store, the bucket and the queue. Null when this server cannot run jobs. */
function backend(env: Env = process.env) {
  const { mode } = serverTools(env);
  const workerUrl = workerUrlFrom(env);
  const bucket = env.JOBS_BUCKET;
  if (mode.kind !== "cloud" || !workerUrl || !bucket) return null;
  const cloud = gcp();
  return { store: rememberMisses(firestoreJobStore(firestore(mode.env, cloud, jobsDatabase(mode.env)))), files: bucketFiles(bucket, cloud), queue: taskQueue({ env: mode.env, workerUrl }, cloud) };
}

/**
 * Ids that are not jobs, remembered for a short while, so asking again and again for a made-up id
 * costs one document read and then nothing. A real id is never here: it is random, and it is only
 * looked up after it was made.
 */
export function rememberMisses<S extends Pick<JobStore, "get">>(store: S, { ms = 60_000, max = 5000, now = Date.now }: { ms?: number; max?: number; now?: () => number } = {}): S {
  const missing = new Map<string, number>();
  return {
    ...store,
    async get(id: string) {
      const until = missing.get(id);
      if (until !== undefined && until > now()) return null;
      const job = await store.get(id);
      if (!job) {
        // Full: forget the oldest (a Map keeps the order things were added in).
        if (missing.size >= max) missing.delete(missing.keys().next().value!);
        missing.delete(id);
        missing.set(id, now() + ms);
      }
      return job;
    },
  };
}

/**
 * How many calls one visitor (address) may make to the job routes in a minute, on one instance,
 * leaving out "where is my job" (below). Our page makes four of these per job (create, start, result,
 * delete); the limit stops a script from running up document reads and writes, which the budget stop
 * cannot switch off.
 */
export const CALLS_PER_MINUTE = 240;
/**
 * The same for "where is my job" (`GET /api/jobs/{id}`), which a page following a job asks every
 * 1.5 s (40 a minute): room for a classroom on one address, each following a job. It can be this high
 * because the answer is kept (`statusKeeper`): for a second while the job is moving, so the store is
 * read at most 60 times a minute for one job however many ask, and for far longer once it is over. A
 * job is moving for 50 minutes at the very most (30 to start, 15 in line, 5 working), and how many
 * jobs an address has is what the gate limits. The job's document outlives the job by a day, so
 * without the long keep a finished job could be asked about, at a read a second, all that time.
 * Nothing a caller sends raises either number: the browser's key plays no part here.
 */
export const STATUS_CALLS_PER_MINUTE = 1200;
export const STATUS_KEEP_MS = 1000;
/** A finished job's answer changes only when the sweep takes its result (then the download says so). */
export const DONE_KEEP_MS = 60_000;
/** Gone and failed never change. */
export const OVER_KEEP_MS = 60 * 60_000;

/** How long an answer to "where is my job" stays true enough to give again. */
export function keepFor(answer: Answer): number {
  const state = answer.status === 200 ? (answer.body as { state?: unknown } | undefined)?.state : undefined;
  if (answer.status === 404 || state === "failed") return OVER_KEEP_MS;
  return state === "done" ? DONE_KEEP_MS : STATUS_KEEP_MS;
}

/**
 * How many ids that are not jobs one visitor may ask about in a minute. Our own page never asks for
 * one (at most once, for a job the sweep took); a script trying ids gets this many document reads a
 * minute and is then refused without one.
 */
export const MISSES_PER_MINUTE = 10;

/** Counts per key and minute, in memory, on this instance. */
export function minuteMeter(limit: number, now: () => number = Date.now) {
  const seen = new Map<string, { minute: number; count: number }>();
  const minute = () => Math.floor(now() / 60_000);
  const count = (key: string) => {
    const entry = seen.get(key);
    return entry && entry.minute === minute() ? entry.count : 0;
  };
  return {
    /** Counts one more for this key; true when that puts it over the limit for this minute. */
    add(key: string): boolean {
      const n = count(key) + 1;
      // A new minute for this key: drop everyone's older minutes when the map has grown.
      if (n === 1 && seen.size > 10_000) for (const [k, v] of seen) if (v.minute !== minute()) seen.delete(k);
      seen.set(key, { minute: minute(), count: n });
      return n > limit;
    },
    /** True when this key has reached the limit for this minute (nothing is counted). */
    full: (key: string): boolean => count(key) >= limit,
  };
}

const calls = minuteMeter(CALLS_PER_MINUTE);
const statusCalls = minuteMeter(STATUS_CALLS_PER_MINUTE);
const misses = minuteMeter(MISSES_PER_MINUTE);

/**
 * "Where is my job" answered from memory: asked again while the answer is kept (`keepFor`), a job's
 * answer is the one just given (or still being fetched), so reads grow with jobs that are moving,
 * never with callers or with time. At most `max` jobs are kept; past that the oldest is forgotten.
 */
export function statusKeeper({ max = 5000, now = Date.now }: { max?: number; now?: () => number } = {}) {
  const kept = new Map<string, { until: number; answer: Promise<Answer> }>();
  return (id: string, ask: () => Promise<Answer>): Promise<Answer> => {
    const known = kept.get(id);
    if (known && known.until > now()) return known.answer;
    kept.delete(id);
    if (kept.size >= max) kept.delete(kept.keys().next().value!);
    const answer = ask();
    const entry = { until: now() + STATUS_KEEP_MS, answer };
    kept.set(id, entry);
    answer.then(
      (a) => void (entry.until = now() + keepFor(a)),
      // A failed read is not an answer to keep.
      () => kept.get(id) === entry && kept.delete(id),
    );
    return answer;
  };
}

/** One kept answer per job for the whole instance, whoever asks. */
const keptStatus = statusKeeper();

const TOO_MANY = { code: "too-many", message: "Too many requests. Wait a minute, then try again." };

/** The store as one visitor sees it: every id of theirs that is not a job is counted against them. */
export function countingMisses<S extends Pick<JobStore, "get">>(store: S, visitor: string, meter: Pick<ReturnType<typeof minuteMeter>, "add"> = misses): S {
  return {
    ...store,
    async get(id: string) {
      const job = await store.get(id);
      if (!job) meter.add(visitor);
      return job;
    },
  };
}

let shared: ReturnType<typeof backend> | undefined;

/** The job service for one request (the gate counts against this request's visitor), or null when this server cannot run jobs. */
export function jobsFor(request: Request, env: Env = process.env): JobService | null {
  shared = shared === undefined ? backend(env) : shared;
  if (!shared) return null;
  const jobs = jobService({ ...shared, store: countingMisses(shared.store, visitorKey(request, env)), tool: serverToolSpec, admit: (units) => admitServerJob(request, units, env), address: addressCheckFor(request, env) });
  // Only something shaped like a job's id is kept: anything else is answered without a read anyway, and takes no place.
  return { ...jobs, status: (id) => (isJobId(id) ? keptStatus(id, () => jobs.status(id)) : jobs.status(id)) };
}

/**
 * Every job route starts here: the answer to give at once (paused, or too many calls from this
 * visitor), or the service to ask. `kind`: "status" for where-is-my-job, which has its own, higher limit.
 */
export function jobsOr(request: Request, env: Env = process.env, kind: "status" | "other" = "other"): JobService | Response {
  const jobs = jobsFor(request, env);
  if (!jobs) return pausedResponse();
  const visitor = visitorKey(request, env);
  if ((kind === "status" ? statusCalls : calls).add(visitor) || misses.full(visitor)) return Response.json(TOO_MANY, { status: 429, headers: { ...NO_STORE, "Retry-After": "60" } });
  return jobs;
}

const NO_STORE = { "Cache-Control": "no-store" };

export function respond(answer: Answer): Response {
  const headers = { ...NO_STORE, ...answer.headers };
  if (answer.stream) return new Response(answer.stream, { status: answer.status, headers });
  return answer.body === undefined ? new Response(null, { status: answer.status, headers }) : Response.json(answer.body, { status: answer.status, headers });
}

/** The answer when this server cannot run jobs: the gate's own "paused" words. */
export function pausedResponse(): Response {
  const refusal = refusalForState({ available: false, reason: "paused", detail: "off" });
  return Response.json({ code: refusal.code, message: refusal.message }, { status: refusal.status, headers: NO_STORE });
}

/**
 * A call that changes something must come from our own pages: the browser's `Origin` has to be this
 * host. Another site's page cannot then spend a visitor's free jobs or cancel their work.
 * Returns the origin, or null to refuse.
 */
export function ownOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) return null;
  try {
    const url = new URL(origin);
    return url.host === host && (url.protocol === "https:" || url.hostname === "localhost" || url.hostname === "127.0.0.1") ? url.origin : null;
  } catch {
    return null;
  }
}

export const forbidden = () => Response.json({ code: "forbidden", message: "This request didn't come from this site." }, { status: 403, headers: NO_STORE });

/** The request to make a job is a few names and numbers; anything larger is not ours. */
export const MAX_BODY = 4096;

/**
 * The body as JSON, or null. It is read as it arrives and dropped the moment it passes `max` bytes,
 * so a caller cannot make the server hold megabytes before being told no.
 */
export async function readSmallJson(request: Request, max = MAX_BODY): Promise<unknown> {
  if (Number(request.headers.get("content-length") ?? 0) > max || !request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}
