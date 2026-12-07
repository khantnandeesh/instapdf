/**
 * The client side of a server tool's job (F25 §6 "Server phases", F14 §3 "Job API"):
 *
 * - `POST   {base}`             JSON `{ tool, options, files: [{ name, size, type }] }` → `201 { id, uploads: [{ url }] }`,
 *                               one upload address per file, in order. A job made from a web address
 *                               (f14-html-to-pdf.md §3.5) is `{ tool, options, address }` → `201 { id, uploads: [] }`:
 *                               no `files`, no upload, and the address travels in this body only, never in a URL
 * - `PUT    {uploads[i].url}`   the file's bytes, straight to the bucket, upload progress reported through XHR
 * - `POST   {base}/{id}/start`  → `204`: the bytes are there and the job is in the queue
 * - `GET    {base}/{id}`        → `{ state: "queued", position, etaSeconds? }` | `{ state: "working", progress? }`
 *                               | `{ state: "done", url, name }` | `{ state: "failed", message, code? }`; `404` once the job is gone
 * - `GET    {url}`              the result's bytes
 * - `DELETE {base}/{id}`        out of the queue, the work stopped and every object deleted (204 = deleted; 202 = cancelled, an upload still open for up to 2 hours)
 *
 * A refusal answers `{ code, message, retryAt? }`; its `message` is in our words and shown as it is.
 * A `code` that the same file would meet again (`SAME_FILE`) marks the error, so the flow offers
 * another file where "Try again" would only upload this one to fail the same way.
 * The flow sees only phases (`onPhase`) and a cancel hook (`onCancel`), so the action pill is the same
 * for browser and server tools. The job calls go to our own origin; only the upload goes to the bucket,
 * which a server tool's page alone may reach (lib/security/csp.ts). Every call to our origin carries
 * the browser's key for the limits (browser-key.ts); the upload does not.
 */
import type { PillProgress } from "@/components/tool-flow/announce";
import type { ProcessError } from "@/components/tool-flow/types";
import { USER_ERROR } from "@/lib/pdf/user-error";
import { browserKey, browserKeyHeader } from "./browser-key";

export type JobStatus =
  | { state: "queued"; position: number; etaSeconds?: number }
  | { state: "working"; progress?: number }
  | { state: "done"; url: string; name: string }
  | { state: "failed"; message: string; code?: string };

/** What the pill needs from a server job; a fake one in tests. */
export interface JobApi {
  create(input: JobInput, onUpload: (fraction: number) => void, signal: AbortSignal): Promise<{ id: string }>;
  status(id: string, signal: AbortSignal): Promise<JobStatus>;
  result(url: string, signal: AbortSignal): Promise<Blob>;
  /** True when the server confirmed the job and its upload are gone. */
  cancel(id: string): Promise<boolean>;
}

/** `address`: the job's source is a web address, fetched by our server; it takes the place of `files`, and nothing is uploaded. */
export type JobInput = { tool: string; files: { name: string; blob: Blob }[]; options: Record<string, unknown>; address?: string };

export type JobHooks = {
  signal: AbortSignal;
  onPhase: (p: PillProgress) => void;
  /** Registers what Cancel must do once the job exists (send DELETE); resolves true when deleted. */
  /** Given what Cancel does: it resolves to the words to show for it (one of `jobCopy`'s `cancelled…`). */
  onCancel: (cancel: () => Promise<string>) => void;
  /** The longest time between two status calls (1500 ms by default); `pollDelay` says when they come sooner. */
  pollMs?: number;
};

const abortError = () => new DOMException("Aborted", "AbortError");

/** Our words for a failure the server did not word itself. */
export const jobCopy = {
  upload: "The upload didn't finish. Check your connection, then try again.",
  /**
   * What the flow says after Cancel (F25 §6), here so no page carries it in its first load. Each names what
   * was deleted and no more: a file's job keeps the file's name and size on its record for about a day, and
   * an address job keeps no name once it is cancelled, as the privacy page says. In order: the run had sent nothing yet; the job was deleted, with the upload
   * or the web address it was made from; there was no job yet, or the delete did not get through, and what
   * was sent goes by the 2-hour rule.
   */
  cancelledUnsent: "Cancelled. Nothing was sent.",
  cancelledUpload: "Cancelled. Your upload was deleted.",
  cancelledAddress: "Cancelled. The address was deleted.",
  cancelledLater: "Cancelled. Anything sent is deleted within 2 hours.",
  gone: "This task is no longer on our server, so there is no file to fetch. Please try again.",
};

/**
 * Failure codes that are about the file itself (F14 §3: the worker's `password`, `unreadable` and
 * `timeout`, the job API's `type` and `too-large`): sending the same file again fails the same way and
 * spends one of the visitor's jobs for the hour (key checks G-6).
 */
export const SAME_FILE: readonly unknown[] = ["password", "unreadable", "timeout", "type", "too-large"];
/**
 * The same for a job made from a web address (f14-html-to-pdf.md §3.5): the job API's `address`, the
 * renderer's `blocked` and `unreachable`, and `too-large` come back for the same address however often
 * it is sent. `timeout` does not: a page that was slow to load may load in time on a second try.
 */
export const SAME_ADDRESS: readonly unknown[] = ["address", "blocked", "unreachable", "too-large"];
/** The codes that sending this same job again would meet again. */
const sameAgain = (input: Pick<JobInput, "address">) => (input.address === undefined ? SAME_FILE : SAME_ADDRESS);

/** A failure in our words; with a code in `same` it tells the flow that only another file (or address) can help (`ProcessError`). */
function userError(message: string, code?: unknown, same = SAME_FILE): ProcessError {
  const error: ProcessError = new Error(USER_ERROR + message);
  if (same.includes(code)) error.otherFile = true;
  return error;
}

/** A refusal's own `message` as a user-facing error; `fallback` when the body carries none. */
async function refusal(r: Response, fallback: Error, same = SAME_FILE): Promise<Error> {
  const body: unknown = await r.json().catch(() => null);
  const { message, code } = body && typeof body === "object" ? (body as { message?: unknown; code?: unknown }) : ({} as { message?: unknown; code?: unknown });
  return typeof message === "string" && message ? userError(message, code, same) : fallback;
}

/** One file's bytes to its upload address. XHR, because fetch reports no upload progress. Abort stops it at once. */
function putBytes(url: string, blob: Blob, onLoaded: (bytes: number) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(abortError());
    const xhr = new XMLHttpRequest();
    const stop = () => {
      xhr.abort();
      reject(abortError());
    };
    // The abort listener lives only as long as the upload.
    const done = () => signal.removeEventListener("abort", stop);
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (e) => onLoaded(e.loaded);
    xhr.onload = () => {
      done();
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(userError(jobCopy.upload));
    };
    xhr.onerror = () => {
      done();
      reject(userError(jobCopy.upload));
    };
    signal.addEventListener("abort", stop, { once: true });
    xhr.send(blob);
  });
}

export function httpJobApi(base = "/api/jobs", key: () => Promise<string | null> = browserKey): JobApi {
  const at = (id: string) => `${base}/${encodeURIComponent(id)}`;
  /** The browser's key as a header: asked for once, so one job is one visitor from its first call to its last. */
  let keyHeader: Record<string, string> | undefined;
  /** A call to our own job routes, with the browser's key. */
  const call = async (url: string, init: RequestInit = {}) => fetch(url, { ...init, headers: { ...init.headers, ...(keyHeader ??= await browserKeyHeader(key)) } });
  const cancel = async (id: string) => {
    try {
      // keepalive: the DELETE still goes out when Cancel is the page closing or the visitor leaving.
      // Sent without waiting for anything (the key is there from the job's first call): a closing page gets no second turn.
      const r = await fetch(at(id), { method: "DELETE", keepalive: true, headers: keyHeader ?? {} });
      // Only 204 is "deleted": a 202 is a cancelled job whose upload session the server could not end yet.
      return r.status === 204;
    } catch {
      return false;
    }
  };
  return {
    async create(input, onUpload, signal) {
      const r = await call(base, {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        // An address is the whole source: no `files` beside it (the job API refuses the two together).
        body: JSON.stringify({ tool: input.tool, options: input.options, ...(input.address === undefined ? { files: input.files.map((f) => ({ name: f.name, size: f.blob.size, type: f.blob.type })) } : { address: input.address }) }),
      });
      if (!r.ok) throw await refusal(r, new Error(`Job refused (${r.status})`), sameAgain(input));
      const job = (await r.json().catch(() => null)) as { id?: unknown; uploads?: { url?: unknown }[] } | null;
      if (typeof job?.id !== "string" || !job.id) throw new Error("Job answer has no id");
      const id = job.id;
      try {
        // Nothing is uploaded for an address, whatever the answer lists.
        const files = input.address === undefined ? input.files : [];
        const urls = files.map((_, i) => job.uploads?.[i]?.url);
        if (!urls.every((u): u is string => typeof u === "string" && !!u)) throw new Error("Job answer has no upload address");
        // One fraction across every file, by bytes.
        const total = files.reduce((n, f) => n + f.blob.size, 0);
        let sent = 0;
        for (const [i, f] of files.entries()) {
          await putBytes(urls[i], f.blob, (bytes) => onUpload(total ? Math.min(1, (sent + bytes) / total) : 1), signal);
          sent += f.blob.size;
        }
        const started = await call(`${at(id)}/start`, { method: "POST", signal });
        if (!started.ok) throw await refusal(started, new Error(`Start failed (${started.status})`));
      } catch (error) {
        // The job exists but will never run (the upload or the start failed, or Cancel came mid-upload):
        // delete it now, so the bytes that did arrive do not wait for the 2-hour sweep.
        void cancel(id);
        throw error;
      }
      return { id };
    },
    async status(id, signal) {
      const r = await call(at(id), { signal, cache: "no-store" });
      // Cancelled elsewhere, or past its 2 hours: the job and its files are gone.
      if (r.status === 404) throw userError(jobCopy.gone);
      if (!r.ok) throw new Error(`Status failed (${r.status})`);
      return (await r.json()) as JobStatus;
    },
    async result(url, signal) {
      const r = await call(url, { signal });
      if (r.status === 404) throw userError(jobCopy.gone);
      if (!r.ok) throw new Error(`Download failed (${r.status})`);
      return r.blob();
    },
    cancel,
  };
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(abortError());
    const onAbort = () => {
      clearTimeout(t);
      reject(abortError());
    };
    // One listener per wait, removed when the wait ends: polling never piles listeners on the signal.
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });

/** How many times in a row a question to the server may fail before the run gives up (waits of 1, 2 and 4 polls between them). */
const TRIES = 4;

/**
 * How long to wait before asking again (key checks G-4: a 2.5 s conversion used to be seen up to 1.5 s late).
 * With others ahead in line nothing ends soon: the full interval. First in line, or being converted, the
 * end may be moments away: a quarter of the interval at first, then an eighth of the time spent in that
 * step so far (so the answer is never seen later than that), up to the full interval from 8 intervals on.
 * A long wait behind others costs no more calls than before; each of the two quick steps costs at most
 * about a dozen more than before, however long it lasts.
 */
export function pollDelay(status: JobStatus, sinceMs: number, pollMs: number): number {
  if (status.state === "queued" && status.position > 1) return pollMs;
  return Math.min(pollMs, Math.max(pollMs / 4, sinceMs / 8));
}

/** Upload, wait in the queue, work, done: each step reported as a pill phase. Polling stops at once on abort. */
export async function runServerJob(api: JobApi, input: JobInput, { signal, onPhase, onCancel, pollMs = 1500 }: JobHooks): Promise<{ blob: Blob; name: string }> {
  // Nothing is uploaded for a web address: the pill says the tool's own verb ("Converting…") until the queue answers.
  onPhase(input.address === undefined ? { phase: "upload", fraction: 0 } : { phase: "work" });
  // From the first moment, so the flow has the words for a cancel at any point. Before the job exists there is
  // nothing to delete: an upload under way may still land. "Deleted" only once DELETE answered 204, and of what
  // this job was made from: a file's upload, or a web address.
  const made: { id?: string } = {};
  const deleted = input.address === undefined ? jobCopy.cancelledUpload : jobCopy.cancelledAddress;
  onCancel(async () => (made.id !== undefined && (await api.cancel(made.id)) ? deleted : jobCopy.cancelledLater));
  const { id } = await api.create(input, (fraction) => onPhase({ phase: "upload", fraction }), signal);
  made.id = id;
  if (signal.aborted) throw abortError();
  /**
   * One dropped connection or one bad answer must not end a run that is going well on the server: ask
   * again, a little later each time. What the server said in words (gone, failed) is final. On giving
   * up, the job is deleted: left alone it would run on and keep its files for up to 2 hours.
   */
  async function asking<T>(ask: () => Promise<T>): Promise<T> {
    for (let failed = 1; ; failed++) {
      try {
        return await ask();
      } catch (error) {
        if (signal.aborted) throw abortError();
        if (error instanceof Error && error.message.startsWith(USER_ERROR)) throw error;
        if (failed === TRIES) {
          void api.cancel(id);
          throw error;
        }
        await wait(pollMs * 2 ** (failed - 1), signal);
      }
    }
  }
  // The step the job is in (behind others, first in line, being converted) and the time waited in it so far.
  let step = "";
  let since = 0;
  for (;;) {
    const s = await asking(() => api.status(id, signal));
    if (signal.aborted) throw abortError();
    if (s.state === "queued") onPhase({ phase: "queue", position: s.position, etaSeconds: s.etaSeconds });
    else if (s.state === "working") onPhase({ phase: "work", fraction: s.progress });
    // The server says what to do ("Server tools are paused until tomorrow…"): shown as is.
    else if (s.state === "failed") throw userError(s.message, s.code, sameAgain(input));
    else return { blob: await asking(() => api.result(s.url, signal)), name: s.name };
    const now = s.state === "queued" && s.position > 1 ? "behind" : s.state;
    if (now !== step) since = 0;
    step = now;
    const delay = pollDelay(s, since, pollMs);
    since += delay;
    await wait(delay, signal);
  }
}
