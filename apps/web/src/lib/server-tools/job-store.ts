/**
 * Server jobs as stored (docs/specs/f14-word-to-pdf.md §3, "Job document"). The web service and the
 * worker share these documents, so field names here are a contract with `services/worker`.
 */
import { all, decodeFields, encodeFields, where, type Doc, type Firestore, type Plain } from "./firestore";

export type JobState = "uploading" | "queued" | "working" | "done" | "failed" | "cancelled";
/** `name` is absent only on an address job's result once the sweep has deleted the file (see `JobInput`). */
export type JobFile = { object: string; name: string; size: number };
/**
 * What a job is made from: an uploaded file, or a web address (docs/specs/f14-html-to-pdf.md §3), which
 * has no object and no size. `address` is there from Convert until the job ends, then removed. A file's
 * `name` stays for the record's life. An address job's name holds the site's host and the last part of
 * the path, so it goes when the job ends too; the result's name (made from it) goes with the result.
 * `kind` is the mark that stays after the address has gone: it names nothing, and lets a later answer
 * say "the address" where a file's job says "your file" (section 4.4).
 */
export type JobInput = { name?: string; object?: string; size?: number; address?: string; kind?: "address" };

/** Times are ISO text. */
export type Job = {
  id: string;
  tool: string;
  state: JobState;
  createdAt: string;
  queuedAt?: string;
  startedAt?: string;
  finishedAt?: string;
  input: JobInput;
  /** The tool's options as the visitor set them (checked against the tool's own list); the worker's converter reads them. */
  options?: Record<string, string>;
  output?: JobFile;
  error?: { code: string; message: string };
  /** The sweep deletes the job's objects after this. Removed once they are gone. */
  deleteAt?: string;
  /** Firestore's TTL deletes the document after this. */
  expireAt: string;
  /** The open upload session, while one exists: kept so Cancel and the sweep can end it. */
  upload?: string;
  /** The worker's mark on an address job whose one call to the renderer has begun (services/worker/app/jobs.py). */
  rendering?: boolean;
};

/** A field to delete: one of the job's own, or one inside `input` or `output` (a dotted path, as Firestore takes it). */
export type JobField = keyof Job | "input.address" | "input.name" | "output.name";

type Patch = Partial<Omit<Job, "id">>;

export interface JobStore {
  /** Fails if the id exists. */
  create(job: Job): Promise<void>;
  get(id: string): Promise<Job | null>;
  /**
   * Changes a job only while its state is one of `from`, as one guarded step: of two callers racing
   * (say Cancel and the worker), each sees the other's write. False when the state was not one of `from`.
   */
  move(id: string, from: readonly JobState[], patch: Patch, remove?: readonly JobField[]): Promise<boolean>;
  /** How many jobs were queued before this time, and after `since`, and are still waiting. */
  ahead(queuedAt: string, since: string): Promise<number>;
  /** Jobs whose objects are due for deletion. */
  due(now: Date, limit: number): Promise<Job[]>;
}

export const ANY_STATE: readonly JobState[] = ["uploading", "queued", "working", "done", "failed", "cancelled"];

const TIMES = new Set(["createdAt", "queuedAt", "startedAt", "finishedAt", "deleteAt", "expireAt"]);
/** Times go in as Firestore timestamps (the TTL and the queries need real ones). */
const toFields = (patch: Patch) => encodeFields(Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, TIMES.has(k) && typeof v === "string" ? new Date(v) : v])) as Record<string, Plain>);

function toJob(id: string, doc: Doc | null): Job | null {
  if (!doc?.fields) return null;
  const job = { ...decodeFields(doc.fields), id } as Job;
  // A document without the fields every job has is not a job (never trust a half-written one).
  // The input is a file's object and name, or (for a job made from a web address) a name, and nothing at all once that job is over.
  const input = job.input;
  const named = input && (typeof input.name === "string" || (input.name === undefined && input.object === undefined));
  return typeof job.state === "string" && typeof job.tool === "string" && named && (input.object === undefined || typeof input.object === "string") ? job : null;
}

const MOVE_TRIES = 4;
const COLLECTION = "jobs";

export function firestoreJobStore(db: Firestore): JobStore {
  return {
    async create(job) {
      const { id, ...rest } = job;
      const r = await db.commit([{ update: { name: await db.docName(`${COLLECTION}/${id}`), fields: toFields(rest) }, currentDocument: { exists: false } }]);
      if (!r.ok) throw new Error(`firestore create job: ${r.status}`);
    },

    async get(id) {
      return toJob(id, await db.get(`${COLLECTION}/${id}`));
    },

    async move(id, from, patch, remove = []) {
      for (let attempt = 0; attempt < MOVE_TRIES; attempt++) {
        const doc = await db.get(`${COLLECTION}/${id}`);
        const job = toJob(id, doc);
        if (!job || !from.includes(job.state)) return false;
        const r = await db.commit([
          {
            update: { name: await db.docName(`${COLLECTION}/${id}`), fields: toFields(patch) },
            // Fields in the mask but not in the update are deleted: that is how `remove` works (`input.address` is a path into the map).
            updateMask: { fieldPaths: [...Object.keys(patch), ...remove] },
            currentDocument: { updateTime: doc?.updateTime },
          },
        ]);
        if (r.ok) return true;
        // 400 FAILED_PRECONDITION / 409: someone wrote in between; read again and decide again.
        if (r.status !== 409 && r.status !== 400) throw new Error(`firestore move job: ${r.status}`);
      }
      throw new Error("firestore move job: kept losing to other writers");
    },

    async ahead(queuedAt, since) {
      return db.count(COLLECTION, all(where("state", "EQUAL", "queued"), where("queuedAt", "LESS_THAN", new Date(queuedAt)), where("queuedAt", "GREATER_THAN", new Date(since))));
    },

    async due(now, limit) {
      const docs = await db.query(COLLECTION, where("deleteAt", "LESS_THAN_OR_EQUAL", now), limit);
      return docs.flatMap((doc) => {
        const job = toJob(doc.name?.split("/").pop() ?? "", doc);
        return job ? [job] : [];
      });
    },
  };
}

/** For development and tests. */
export function memoryJobStore(): JobStore & { jobs: Map<string, Job> } {
  const jobs = new Map<string, Job>();
  return {
    jobs,
    async create(job) {
      if (jobs.has(job.id)) throw new Error("job exists");
      jobs.set(job.id, structuredClone(job));
    },
    async get(id) {
      const job = jobs.get(id);
      return job ? structuredClone(job) : null;
    },
    async move(id, from, patch, remove = []) {
      const job = jobs.get(id);
      if (!job || !from.includes(job.state)) return false;
      const next = { ...job, ...structuredClone(patch) } as Job;
      for (const key of remove) {
        const [map, field] = key.split(".") as ["input" | "output", "address" | "name" | undefined];
        if (field === undefined) delete next[key as keyof Job];
        else if (next[map]) {
          // A copy: the job a reader holds is not changed under it. A map that is not there is not made.
          const inside: { address?: string; name?: string } = { ...next[map] };
          delete inside[field];
          (next as Record<"input" | "output", object>)[map] = inside;
        }
      }
      jobs.set(id, next);
      return true;
    },
    async ahead(queuedAt, since) {
      return [...jobs.values()].filter((j) => j.state === "queued" && j.queuedAt !== undefined && j.queuedAt < queuedAt && j.queuedAt > since).length;
    },
    async due(now, limit) {
      return [...jobs.values()].filter((j) => j.deleteAt !== undefined && j.deleteAt <= now.toISOString()).slice(0, limit).map((j) => structuredClone(j));
    },
  };
}
