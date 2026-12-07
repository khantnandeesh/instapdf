/**
 * The job API's logic (docs/specs/f14-word-to-pdf.md §3). Routes under `app/api/jobs` only pass the
 * request in and the answer out; everything that decides is here, on interfaces, so it is tested
 * without a cloud. One job is one file through one server tool:
 *
 *   create (gate, upload session) → start (bytes checked, queued) → worker → done | failed
 *   Cancel at any point; the sweep deletes what is left after 1 h 45 min.
 *
 * A job made from a web address (docs/specs/f14-html-to-pdf.md §3) is the same job without the file:
 * `create` checks the address and stores it (`input.address`), nothing is uploaded, and `start` puts
 * it in line. The address is in the job's document and in request bodies only: never in a URL, never
 * in a log line, and it is taken off the document whenever the job ends here (Cancel, a lost job, the sweep).
 */
import { randomBytes } from "node:crypto";
import { ADDRESS_FILE_EXTENSION, type AddressCheck } from "../net/public-address";
import type { JobFiles } from "./job-files";
import type { JobQueue } from "./job-queue";
import { ANY_STATE, type Job, type JobField, type JobStore } from "./job-store";
import { refusalForState, type Admission } from "./limits";
import { listed } from "../text/listed";

/** What the job API needs to know about a server tool; read from the registry (`job-tools.ts`). */
export type ServerToolSpec = {
  name: string;
  /** Lower-case, with the dot. */
  extensions: readonly string[];
  maxBytes: number;
  /** How many jobs one run counts as against the site's day (limits.ts). */
  units: number;
  /** A fair guess at one job's time, for the estimate shown in the queue. */
  secondsPerJob: number;
  /** The tool's options and the values each may take. A tool without options has none. */
  options?: Readonly<Record<string, readonly string[]>>;
  /** True for a tool whose source may be a web address in place of a file. */
  address?: boolean;
  /** The names among `options`, and `day`'s, that only a job made from a web address has: left off a file's job, whatever was sent for them, without a refusal. */
  addressOptions?: readonly string[];
  /** An option that is a calendar day (`YYYY-MM-DD`) and no listed value: its name, and the option and value it goes with (`dayFor`). */
  day?: { name: string; with: readonly [string, string] };
};

export type JobDeps = {
  store: JobStore;
  files: JobFiles;
  queue: JobQueue;
  tool: (slug: string) => ServerToolSpec | null;
  /** The Q3 gate, asked once per job, after the request is known to be valid. */
  admit: (units: number) => Promise<Admission>;
  /**
   * The check of a web address, with this site's own hosts already in it (lib/net/public-address.ts).
   * Left out on a server with no renderer to load a page: an address job is then answered "paused".
   */
  address?: (text: string) => AddressCheck;
  now?: () => Date;
  newId?: () => string;
  log?: (line: string, error?: unknown) => void;
};

/** How many jobs run at once (infra/main.tf: the queue's width and the worker's instances). */
export const POOL = 2;
/**
 * How long a container that has to start keeps a job waiting, as a first guess: the worker's start and warm-up
 * took 24 to 49 s on staging (7 Dec 2026). No instance is kept running (the budget), so a job can meet one.
 */
export const STARTING_SECONDS = 30;

/**
 * The estimate shown to a job in line, in seconds: its place, the pool's width and a fair time a job.
 *
 * That figure is true while the line moves. A job that has already waited longer than it is waiting on a
 * container that is starting (the queue has handed a job to a worker that is not up yet), and saying the first
 * figure again would be untrue: run 3 of HTML to PDF's key checks read "1st in line, about 10 seconds" for
 * 80 s. So from then on the estimate is the jobs still ahead of it, as before, and in place of its own turn
 * what is left of `STARTING_SECONDS` more, then of twice that, and so on up to eight times, counted down in
 * tens. It is never less than the first figure for the same place, so it errs long, never short: a job that
 * reached the front from deep in a line has waited its turn too, and is told a little more than it will need.
 */
export function queueEstimate(position: number, secondsPerJob: number, waitedSeconds: number): number {
  const turns = Math.ceil(position / POOL);
  const moving = turns * secondsPerJob;
  if (!(waitedSeconds > moving)) return moving;
  let more = STARTING_SECONDS;
  let until = moving + more;
  while (waitedSeconds >= until) {
    more = Math.min(more * 2, 8 * STARTING_SECONDS);
    until += more;
  }
  const starting = Math.max(10, Math.ceil((until - waitedSeconds) / 10) * 10);
  return Math.max(moving, (turns - 1) * secondsPerJob + starting);
}

/** Objects are deleted from this age; with the sweep every 15 minutes nothing lives past 2 hours. */
export const DELETE_AFTER_MS = 105 * 60 * 1000;
const DOC_TTL_MS = 24 * 60 * 60 * 1000;
/** A job `working` this long has lost its worker (the worker's own limit is 120 s). */
const STUCK_MS = 5 * 60 * 1000;
/**
 * A job `queued` this long has lost its task (the line is two wide and a job takes about 20 s, so a
 * real wait is far shorter). It fails, and it stops counting in everyone else's place in line.
 */
export const LOST_MS = 15 * 60 * 1000;
/**
 * A job must be started this soon after it was made. An upload held back for longer would still be
 * converting when the sweep comes for it at `deleteAt`.
 */
export const START_WITHIN_MS = 30 * 60 * 1000;
export const OUR_FAULT = "The conversion failed on our side and your file was deleted. Please try again.";
/** The same for a job made from a web address (docs/specs/f14-html-to-pdf.md §4.4): there is no file to speak of. */
export const OUR_FAULT_ADDRESS = "The conversion failed on our side and the address was deleted. Try again.";
/** Our words for a fault of ours on this job. An address job is known by its mark (`input.kind`), which stays when the address itself has been removed. */
const ourFault = (job: Pick<Job, "input">) => (job.input.kind === "address" ? OUR_FAULT_ADDRESS : OUR_FAULT);

export type Answer = { status: number; body?: unknown; headers?: Record<string, string>; stream?: ReadableStream<Uint8Array> };
const refuse = (status: number, code: string, message: string): Answer => ({ status, body: { code, message } });
/**
 * What a job made from a web address must not keep once it is over: the address, the worker's mark of its
 * one call, and its name, which is made from the address (the site's host and the last part of the path).
 * The result's name is made from that one: it goes when the result does (Cancel, the sweep; `result`). It is
 * named there whether or not the copy we read had a result: the worker's final write may land between our
 * read and our write, and deleting a path that is not there changes nothing. A file's job has no address
 * and keeps its name, as the privacy page says. The worker's final write removes the same
 * (services/worker/app/jobs.py `ended_without`).
 */
const ADDRESS_ENDED_WITHOUT: readonly JobField[] = ["input.address", "rendering", "input.name"];
const endedWithout = (job: Job, result = false): readonly JobField[] =>
  job.input.object !== undefined ? [] : result ? [...ADDRESS_ENDED_WITHOUT, "output.name"] : ADDRESS_ENDED_WITHOUT;
const GONE: Answer = refuse(404, "gone", "This job no longer exists. Its files were deleted.");

/** The answer when this server cannot run a job: the gate's own "paused" words. One for the job API's routes (job-api.ts `pausedResponse`) and for an address job on a server with no renderer. */
export const PAUSED: Answer = (({ status, code, message }) => ({ status, body: { code, message } }))(refusalForState({ available: false, reason: "paused", detail: "off" }));

export const isJobId = (id: string) => /^[A-Za-z0-9_-]{22}$/.test(id);
const objects = (id: string) => ({ input: `jobs/${id}/in`, output: `jobs/${id}/out` });

/** A file name as we keep it: no path, no control characters, not empty. */
function cleanName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const base = (name.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return base.length > 0 && base.length <= 255 ? base : null;
}

/** A day as the page sends it: `YYYY-MM-DD`, digits and dashes only. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * The calendar day a job carries (HTML to PDF's `day`, printed beside the address): the visitor's own
 * day as their page sent it, kept only when it has the shape and is our UTC day or the one before or
 * after it (every time zone's today is one of the three); otherwise our UTC day. Never a refusal:
 * nobody typed it.
 */
export function dayFor(sent: unknown, now: Date): string {
  const days = [-1, 0, 1].map((shift) => new Date(now.getTime() + shift * DAY_MS).toISOString().slice(0, 10));
  return typeof sent === "string" && DAY.test(sent) && days.includes(sent) ? sent : days[1];
}

/**
 * A job's options as we keep them: only the tool's own, only with a value the tool lists. Null when
 * one of the tool's options carries anything else. What the tool does not know is dropped, and so are
 * the options only a web address has (`addressOptions`) when the job is made from a file. The tool's
 * calendar day (`day`) is kept, by `dayFor`, when the option it goes with has the value it goes with.
 */
function cleanOptions(sent: unknown, spec: Pick<ServerToolSpec, "options" | "addressOptions" | "day">, fromAddress: boolean, now: Date): Record<string, string> | null {
  const given = sent && typeof sent === "object" && !Array.isArray(sent) ? (sent as Record<string, unknown>) : {};
  const reads = (key: string) => fromAddress || !spec.addressOptions?.includes(key);
  const kept: Record<string, string> = {};
  for (const [key, values] of Object.entries(spec.options ?? {})) {
    const value = given[key];
    if (value === undefined || !reads(key)) continue;
    if (typeof value !== "string" || !values.includes(value)) return null;
    kept[key] = value;
  }
  const { day } = spec;
  if (day && reads(day.name) && kept[day.with[0]] === day.with[1]) kept[day.name] = dayFor(given[day.name], now);
  return kept;
}

const megabytes = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

export function jobService({ store, files, queue, tool, admit, address: checkAddress, now = () => new Date(), newId = () => randomBytes(16).toString("base64url"), log = console.error }: JobDeps) {
  /** Deletes everything a job has in the bucket, and its place in line. Safe to run twice. */
  async function purge(job: Job) {
    const { input, output } = objects(job.id);
    await Promise.all([queue.remove(job.id), files.remove(input), files.remove(output), job.upload ? files.cancelUpload(job.upload) : undefined]);
  }

  /** A job that lost its worker or its task: failed in our words, and its files deleted now, as those words say. */
  async function fail(job: Job, from: Job["state"]): Promise<Answer> {
    // Lost to another writer (a worker took the job in this instant): answer from what the job is now.
    if (!(await store.move(job.id, [from], { state: "failed", finishedAt: now().toISOString(), error: { code: "internal", message: ourFault(job) } }, endedWithout(job)))) return service.status(job.id);
    await purge(job).catch((error) => log("jobs: a failed job's files could not be deleted; the sweep will", error));
    return { status: 200, body: { state: "failed", message: ourFault(job), code: "internal" } };
  }
  const olderThan = (time: string | undefined, ms: number) => time !== undefined && now().getTime() - Date.parse(time) > ms;

  /**
   * The end of every `create`, for a file and for a web address alike: the options, the gate, then the job's
   * record. `source` is asked only for a request the gate let through, with the new job's id: it gives the
   * record's `input` and, for a file, the upload session it opened.
   */
  async function admitAndWrite(spec: ServerToolSpec, slug: string, sent: unknown, fromAddress: boolean, source: (id: string) => Promise<{ input: Job["input"]; upload?: string }>): Promise<Answer> {
    const options = cleanOptions(sent, spec, fromAddress, now());
    if (!options) return refuse(400, "invalid", "These options couldn't be read. Reload the page and try again.");

    // Only a request that could run is counted against the visitor's and the site's limits.
    const admission = await admit(spec.units);
    if (!admission.ok) return { status: admission.status, body: { code: admission.code, message: admission.message, retryAt: admission.retryAt } };

    const id = newId();
    const at = now();
    const { input, upload } = await source(id);
    try {
      await store.create({
        id,
        tool: slug,
        state: "uploading",
        createdAt: at.toISOString(),
        input,
        ...(Object.keys(options).length > 0 ? { options } : {}),
        deleteAt: new Date(at.getTime() + DELETE_AFTER_MS).toISOString(),
        expireAt: new Date(at.getTime() + DOC_TTL_MS).toISOString(),
        ...(upload === undefined ? {} : { upload }),
      });
    } catch (error) {
      // No document means no sweep would ever find this session: end it now.
      if (upload !== undefined) await files.cancelUpload(upload).catch(() => {});
      throw error;
    }
    return { status: 201, body: { id, uploads: upload === undefined ? [] : [{ url: upload }] } };
  }

  /**
   * `POST /api/jobs { tool, options, address }`: a job whose source is a web address. No file, no upload
   * session. The address is checked here whatever the page checked (it is the same function, and the
   * page is not trusted to have run it), before the gate: a refused address is no job and counts nothing.
   */
  async function createFromAddress(spec: ServerToolSpec, slug: string, input: { files?: unknown; options?: unknown; address?: unknown }): Promise<Answer> {
    // Only a tool that takes addresses, and never a file beside one: the source is one thing.
    if (!spec.address) return refuse(400, "invalid", `${spec.name} takes a file, not a web address.`);
    if (input.files !== undefined) return refuse(400, "invalid", `${spec.name} takes a file or a web address, not both.`);
    if (typeof input.address !== "string") return refuse(400, "invalid", "This address couldn't be read. Type it again.");
    if (!checkAddress) return PAUSED;
    const checked = checkAddress(input.address);
    if (!checked.ok) return refuse(400, "address", checked.message);
    // The name is ours, made from the address (§3.1); one sent by the page is not read. The worker names the result after it.
    // `kind` says only that this was an address job: it stays on the record when the address and the name are removed, for the words of a fault of ours.
    return admitAndWrite(spec, slug, input.options, true, async () => ({ input: { name: `${checked.name}${ADDRESS_FILE_EXTENSION}`, address: checked.address, kind: "address" } }));
  }

  const service = {
    /** `POST /api/jobs`: the gate, a job document and an upload session for the one file. */
    async create(body: unknown, origin: string): Promise<Answer> {
      const input = body as { tool?: unknown; files?: unknown; options?: unknown; address?: unknown } | null;
      const spec = input && typeof input === "object" && typeof input.tool === "string" ? tool(input.tool) : null;
      if (!spec) return refuse(400, "invalid", "This tool is not available.");
      if (input?.address !== undefined) return createFromAddress(spec, input.tool as string, input);
      const list = Array.isArray(input?.files) ? (input.files as { name?: unknown; size?: unknown }[]) : [];
      if (list.length !== 1) return refuse(400, "invalid", `${spec.name} takes one file at a time.`);
      const name = cleanName(list[0]?.name);
      const size = list[0]?.size;
      if (!name || typeof size !== "number" || !Number.isInteger(size) || size < 1) return refuse(400, "invalid", "This file couldn't be read. Pick it again.");
      if (!spec.extensions.some((ext) => name.toLowerCase().endsWith(ext))) return refuse(415, "type", `${spec.name} takes ${listed(spec.extensions)} files.`);
      if (size > spec.maxBytes) return refuse(413, "too-large", `This file is larger than ${megabytes(spec.maxBytes)}.`);
      return admitAndWrite(spec, input!.tool as string, input?.options, false, async (id) => ({ input: { object: objects(id).input, name, size }, upload: await files.startUpload(objects(id).input, size, origin) }));
    },

    /** `POST /api/jobs/{id}/start`: the bytes are there, so the job joins the line. */
    async start(id: string): Promise<Answer> {
      const job = isJobId(id) ? await store.get(id) : null;
      if (!job || job.state === "cancelled") return GONE;
      if (job.state !== "uploading") return { status: 204 };
      if (olderThan(job.createdAt, START_WITHIN_MS)) {
        await service.cancel(id);
        return refuse(410, "expired", "This upload waited too long and was deleted. Add the file again.");
      }
      // A job made from a web address has no upload to wait for.
      if (job.input.object !== undefined && (await files.size(job.input.object)) !== job.input.size) return refuse(409, "upload", "The upload didn't finish. Try again.");
      if (!(await store.move(id, ["uploading"], { state: "queued", queuedAt: now().toISOString() }, ["upload"]))) return (await store.get(id))?.state === "cancelled" ? GONE : { status: 204 };
      try {
        await queue.add(id);
      } catch (error) {
        // Never leave a job waiting for a task that does not exist.
        log("jobs: the task could not be queued; the job is failed and its upload deleted", error);
        await store.move(id, ["queued"], { state: "failed", finishedAt: now().toISOString(), error: { code: "failed", message: ourFault(job) } }, endedWithout(job));
        if (job.input.object !== undefined) await files.remove(job.input.object);
        return refuse(503, "failed", ourFault(job));
      }
      return { status: 204 };
    },

    /** `GET /api/jobs/{id}`: where the job is, in the client's terms (lib/jobs/server-job.ts `JobStatus`). */
    async status(id: string): Promise<Answer> {
      const job = isJobId(id) ? await store.get(id) : null;
      if (!job || job.state === "cancelled") return GONE;
      const spec = tool(job.tool);
      // How long it has been in line: nothing yet for a job whose upload is still going.
      const waited = job.state === "queued" && job.queuedAt ? Math.max(0, (now().getTime() - Date.parse(job.queuedAt)) / 1000) : 0;
      const queued = (position: number): Answer => ({ status: 200, body: { state: "queued", position, etaSeconds: queueEstimate(position, spec?.secondsPerJob ?? 20, waited) } });
      switch (job.state) {
        case "uploading":
          // Made and never started: over, as `start` would say. Left as it is, asking about it would cost a read a second for 2 hours.
          if (olderThan(job.createdAt, START_WITHIN_MS)) {
            await service.cancel(id);
            return GONE;
          }
          return queued(1);
        case "queued":
          if (olderThan(job.queuedAt, LOST_MS)) return fail(job, "queued");
          return queued((await store.ahead(job.queuedAt ?? job.createdAt, new Date(now().getTime() - LOST_MS).toISOString())) + 1);
        case "working":
          if (olderThan(job.startedAt, STUCK_MS)) return fail(job, "working");
          return { status: 200, body: { state: "working" } };
        case "failed":
          // `code` (the worker's `password`, `unreadable`, `timeout` or `internal`): the page offers another file where this one would fail again.
          // A fault of ours (`internal`: the worker's, or a job that lost its task or its worker) is said in the job's own words, a file's or an address's.
          return { status: 200, body: { state: "failed", message: (!(job.input.kind && job.error?.code === "internal") && job.error?.message) || ourFault(job), ...(job.error?.code ? { code: job.error.code } : {}) } };
        case "done":
          // No `deleteAt`: the sweep has deleted the result.
          if (!job.output || !job.deleteAt) return GONE;
          return { status: 200, body: { state: "done", url: `/api/jobs/${id}/result`, name: job.output.name } };
      }
    },

    /** `GET /api/jobs/{id}/result`: the finished file, streamed from the bucket. */
    async result(id: string): Promise<Answer> {
      const job = isJobId(id) ? await store.get(id) : null;
      if (!job || job.state !== "done" || !job.output || !job.deleteAt) return GONE;
      const stream = await files.read(job.output.object);
      if (!stream) return GONE;
      // ASCII fallback plus the real name (RFC 6266), so any name downloads under itself.
      const ascii = job.output.name.replace(/[^\x20-\x7e]|["\\]/g, "_");
      return {
        status: 200,
        stream,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Length": String(job.output.size),
          "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(job.output.name)}`,
          "X-Content-Type-Options": "nosniff",
        },
      };
    },

    /**
     * `DELETE /api/jobs/{id}`: out of the line, stopped, every file deleted. Answers 204 even when there was
     * nothing left, and 202 when the upload session could not be ended: the job is cancelled, but bytes could
     * still land until the sweep ends it, so the page must not say "deleted" (lib/jobs/server-job.ts `cancel`).
     */
    async cancel(id: string): Promise<Answer> {
      const job = isJobId(id) ? await store.get(id) : null;
      if (!job) return { status: 204 };
      // End the upload session before forgetting its address: if that fails the address stays on the
      // job, and the sweep tries again. Until it is ended, whoever holds it could still send bytes.
      let ended = true;
      if (job.upload) {
        try {
          await files.cancelUpload(job.upload);
        } catch (error) {
          ended = false;
          log("jobs: an upload session could not be ended on cancel; the sweep will try again", error);
        }
      }
      // The worker watches for this state and stops; `deleteAt` stays, so the sweep deletes anything it still wrote.
      await store.move(id, ANY_STATE, { state: "cancelled", finishedAt: now().toISOString() }, [...endedWithout(job, true), ...(ended ? (["upload"] as const) : [])]);
      await purge({ ...job, upload: undefined });
      return { status: ended ? 204 : 202 };
    },

    /** The 15-minute sweep: deletes the files of every job past its `deleteAt`. Returns how many. */
    async sweep(limit = 200): Promise<number> {
      const due = await store.due(now(), limit);
      let swept = 0;
      for (const job of due) {
        try {
          // A job still on its way after 1 h 45 min is over; a finished one keeps its state. It is stopped
          // first, so a worker still on it writes nothing more, then its files go, and only then is it
          // taken off the sweep's list: a file that slipped in between is found by the next sweep.
          const over = job.state === "uploading" || job.state === "queued" || job.state === "working";
          if (over) await store.move(job.id, ["uploading", "queued", "working"], { state: "cancelled", finishedAt: now().toISOString() }, endedWithout(job));
          await purge(job);
          // Whatever state it is in, no address outlives `deleteAt` (the worker removes it when its job ends; this is for the one
          // it never ended), and neither does a name made from one: the result is gone, so its name goes too.
          await store.move(job.id, ANY_STATE, {}, ["deleteAt", "upload", ...endedWithout(job, true)]);
          swept++;
        } catch (error) {
          // One job that cannot be deleted must not stop the others; it stays due and is tried again in 15 minutes.
          log("jobs: a job's files could not be deleted in this sweep", error);
        }
      }
      return swept;
    },
  };
  return service;
}

export type JobService = ReturnType<typeof jobService>;
