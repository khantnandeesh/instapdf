/**
 * The job API as the routes use it: the real parts on Cloud Run, and one place that turns a request
 * into an answer. Without a worker to send jobs to (development, a production server that does not
 * know its environment, or infra not applied yet) every call that would start work answers "paused":
 * nothing is accepted that could not be converted.
 */
import { admitServerJob, serverTools } from "./index";
import { firestore } from "./firestore";
import { gcp } from "./gcp";
import { bucketFiles } from "./job-files";
import { taskQueue } from "./job-queue";
import { firestoreJobStore } from "./job-store";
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
  return { store: firestoreJobStore(firestore(mode.env, cloud)), files: bucketFiles(bucket, cloud), queue: taskQueue({ env: mode.env, workerUrl }, cloud) };
}

let shared: ReturnType<typeof backend> | undefined;

/** The job service for one request (the gate counts against this request's visitor), or null. */
export function jobsFor(request: Request, env: Env = process.env): JobService | null {
  shared = shared === undefined ? backend(env) : shared;
  return shared && jobService({ ...shared, tool: serverToolSpec, admit: (units) => admitServerJob(request, units, env) });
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
