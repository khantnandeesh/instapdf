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
import { jobService, type Answer, type JobService } from "./jobs";
import { refusalForState } from "./limits";

type Env = Record<string, string | undefined>;

/** The worker's address, only if it is one of ours: an https Cloud Run address, nothing else. */
export function workerUrlFrom(env: Env): string | null {
  const url = env.WORKER_URL?.replace(/\/+$/, "");
  return url && /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.run\.app$/.test(url) ? url : null;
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
 * How many calls one visitor may make to the job routes in a minute, on one instance. A page that is
 * following a job asks every 1.5 s (40 a minute); this leaves room for a few tabs and stops a script
 * from running up document reads, which the budget stop cannot switch off.
 */
export const CALLS_PER_MINUTE = 240;

export function callMeter(limit = CALLS_PER_MINUTE, now: () => number = Date.now) {
  const calls = new Map<string, { minute: number; count: number }>();
  /** True when this caller is over the limit for the current minute. */
  return (key: string): boolean => {
    const minute = Math.floor(now() / 60_000);
    const seen = calls.get(key);
    if (!seen || seen.minute !== minute) {
      // A new minute for this caller; drop everyone's older minutes when the map has grown.
      if (calls.size > 10_000) for (const [k, v] of calls) if (v.minute !== minute) calls.delete(k);
      calls.set(key, { minute, count: 1 });
      return false;
    }
    return ++seen.count > limit;
  };
}

const over = callMeter();
const TOO_MANY = { code: "too-many", message: "Too many requests. Wait a minute, then try again." };

let shared: ReturnType<typeof backend> | undefined;

/** The job service for one request (the gate counts against this request's visitor), or null when this server cannot run jobs. */
export function jobsFor(request: Request, env: Env = process.env): JobService | null {
  shared = shared === undefined ? backend(env) : shared;
  return shared && jobService({ ...shared, tool: serverToolSpec, admit: (units) => admitServerJob(request, units, env) });
}

/**
 * Every job route starts here: the answer to give at once (paused, or too many calls from this
 * visitor), or the service to ask.
 */
export function jobsOr(request: Request, env: Env = process.env): JobService | Response {
  const jobs = jobsFor(request, env);
  if (!jobs) return pausedResponse();
  if (over(visitorKey(request, env))) return Response.json(TOO_MANY, { status: 429, headers: { ...NO_STORE, "Retry-After": "60" } });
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
