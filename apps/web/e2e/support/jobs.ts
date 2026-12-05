/**
 * Playwright mocks of what a server tool's page talks to (F14 §3, `src/lib/jobs/server-job.ts`): the job
 * API on our own origin, the upload address and `GET /api/server-tools`. No e2e run reaches a real
 * worker or bucket.
 */
import { readFile } from "node:fs/promises";
import type { Page, Route } from "@playwright/test";
import { fx } from "./flow";

/** The upload address a real job gets: the jobs bucket, which only a server tool's page may reach (CSP, AC-1808). */
export const BUCKET_UPLOAD = "https://storage.googleapis.com/upload/storage/v1/b/test/o?upload_id=x";

export type MockJobOpts = {
  /** Queue positions the status steps through before "working" (default 25, 3, 1). */
  queue?: number[];
  eta?: number;
  /** Stays at the first queue position until `release()`. */
  hold?: "queue";
  deleteStatus?: number;
  /** The job ends `failed` with this message. */
  fail?: string;
  /** POST /api/jobs answers this refusal instead of a job. */
  refuse?: { status: number; body: { code: string; message: string; retryAt?: string } };
  /** Keep the POST, the PUT or the DELETE reply back until the promise resolves. */
  holdCreate?: Promise<void>;
  holdUpload?: Promise<void>;
  holdDelete?: Promise<void>;
  /** Where the bytes go: our own origin by default (the test fixture's page), or `BUCKET_UPLOAD`. */
  uploadUrl?: string;
  /** The result: its name and the fixture PDF served as its bytes. */
  name?: string;
  result?: string;
};

/**
 * Mocks the job API: POST answers `201 { id, uploads }`, the PUT takes the bytes, start answers 204, each
 * GET steps through the queue positions, then working, then done with a result URL that serves a fixture
 * PDF. DELETE answers `deleteStatus` (default 204). Every call is counted, and the job request kept.
 */
export async function mockJobs(page: Page, { queue = [25, 3, 1], eta, hold, deleteStatus = 204, fail, refuse, holdCreate, holdUpload, holdDelete, uploadUrl = "/api/jobs/j1/upload", name = "three-pages-compressed.pdf", result = "three-pages.pdf" }: MockJobOpts = {}) {
  const pdf = await readFile(fx(result));
  /** `keys`: the `X-Browser-Key` header of each call to the job API, in order ("" when there is none); `putKey`: the same for the upload. */
  const calls = { post: 0, put: 0, start: 0, get: 0, del: 0, result: 0, created: null as unknown, putType: "", keys: [] as string[], putKey: "" };
  let step = 0;
  let held = !!hold;
  const steps = [...queue.map((position) => ({ state: "queued", position, ...(eta ? { etaSeconds: eta } : {}) })), { state: "working" }, fail ? { state: "failed", message: fail } : { state: "done", url: "/api/jobs/j1/result", name }];
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }).catch(() => undefined);
  const upload = async (route: Route) => {
    const req = route.request();
    if (req.method() !== "PUT") return route.fallback();
    calls.put++;
    // (A Blob body is not handed to the interceptor, so its bytes are checked in server-job.test.ts.)
    calls.putType = req.headers()["content-type"] ?? "";
    calls.putKey = req.headers()["x-browser-key"] ?? "";
    if (holdUpload) await holdUpload;
    // The page may have aborted the upload meanwhile (Cancel): the request is gone then.
    return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, body: "" }).catch(() => undefined);
  };
  const upstream = new URL(uploadUrl, "http://localhost");
  if (/^https?:/.test(uploadUrl)) await page.route(`${upstream.origin}/**`, upload);
  await page.route("**/api/jobs**", async (route: Route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === "POST" && path === "/api/jobs") {
      calls.post++;
      calls.keys.push(req.headers()["x-browser-key"] ?? "");
      calls.created = req.postDataJSON();
      if (holdCreate) await holdCreate;
      return refuse ? json(route, refuse.status, refuse.body) : json(route, 201, { id: "j1", uploads: [{ url: uploadUrl }] });
    }
    if (path === upstream.pathname) return upload(route);
    calls.keys.push(req.headers()["x-browser-key"] ?? "");
    if (req.method() === "POST" && path === "/api/jobs/j1/start") {
      calls.start++;
      return route.fulfill({ status: 204, body: "" }).catch(() => undefined);
    }
    if (req.method() === "DELETE" && path === "/api/jobs/j1") {
      calls.del++;
      if (holdDelete) await holdDelete;
      return route.fulfill({ status: deleteStatus, body: "" }).catch(() => undefined);
    }
    if (path === "/api/jobs/j1/result") {
      calls.result++;
      return route.fulfill({ status: 200, contentType: "application/pdf", headers: { "content-disposition": `attachment; filename="${name}"` }, body: pdf });
    }
    if (req.method() === "GET" && path === "/api/jobs/j1") {
      calls.get++;
      const s = steps[Math.min(step, steps.length - 1)];
      if (!held) step++;
      return json(route, 200, s);
    }
    return route.fallback();
  });
  return {
    calls,
    release() {
      held = false;
      step = Math.max(step, queue.length);
    },
  };
}

/** `GET /api/server-tools`: open by default, or the pause given. Returns how often it was asked. */
export async function mockServerTools(page: Page, state: { available: true } | { available: false; reason?: string; resumesAt?: string } = { available: true }) {
  const calls = { get: 0 };
  await page.route("**/api/server-tools", (route) => {
    calls.get++;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(state) });
  });
  return calls;
}

/**
 * For the guards that run every registry tool: a server tool gets an open gate and a job that goes
 * straight through (no queue) to a small PDF; a browser tool gets nothing.
 */
export async function mockServerRun(page: Page, tool: { runtime: "client" | "server" }) {
  if (tool.runtime !== "server") return;
  await mockServerTools(page);
  await mockJobs(page, { queue: [], uploadUrl: BUCKET_UPLOAD, name: "letter.pdf" });
}
