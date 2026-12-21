/**
 * Playwright mocks of what a server tool's page talks to (F14 §3, `src/lib/jobs/server-job.ts`): the job
 * API on our own origin, the upload address and `GET /api/server-tools`. No e2e run reaches a real
 * worker or bucket.
 */
import { readFile } from "node:fs/promises";
import { expect, type Page, type Route } from "@playwright/test";
import { tools } from "../../src/tools/registry";
import { BACK, flow, fx, toolFixtures } from "./flow";

/** The upload address a real job gets: the jobs bucket, which only a server tool's page may reach (CSP, AC-1808). */
export const BUCKET_UPLOAD = "https://storage.googleapis.com/upload/storage/v1/b/test/o?upload_id=x";

export type MockJobOpts = {
  /** Queue positions the status steps through before "working" (default 25, 3, 1). */
  queue?: number[];
  eta?: number;
  /** Stays at the first queue position until `release()`. */
  hold?: "queue";
  deleteStatus?: number;
  /** The job ends `failed` with this message, and with this code when one is given (F14 §3: `password`, `unreadable`…). */
  fail?: string;
  failCode?: string;
  /** What the wake call (`POST /api/jobs/wake`, F14 §4) is answered: a status (204 by default), or "drop" for a connection that fails. */
  wake?: number | "drop";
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
 * Mocks the job API: POST answers `201 { id, uploads }` (no upload for a job made from a web address,
 * f14-html-to-pdf.md §3.5), the PUT takes the bytes, start answers 204, each
 * GET steps through the queue positions, then working, then done with a result URL that serves a fixture
 * PDF. DELETE answers `deleteStatus` (default 204). Every call is counted, and the job request kept. The wake call
 * is answered here too (`wake`), and kept apart from the job calls.
 */
export async function mockJobs(page: Page, { queue = [25, 3, 1], eta, hold, deleteStatus = 204, fail, failCode, wake = 204, refuse, holdCreate, holdUpload, holdDelete, uploadUrl = "/api/jobs/j1/upload", name = "three-pages-compressed.pdf", result = "three-pages.pdf" }: MockJobOpts = {}) {
  const pdf = await readFile(fx(result));
  /** `keys`: the `X-Browser-Key` header of each call to the job API, in order ("" when there is none); `putKey`: the same for the upload. */
  /** `wakes`: each wake call as it was sent (its body, its browser key header and how many job requests had been made by then). The wake is not a job call, so it is not in `keys`. */
  const calls = { post: 0, put: 0, start: 0, get: 0, del: 0, result: 0, created: null as unknown, putType: "", keys: [] as string[], putKey: "", wakes: [] as { method: string; body: string | null; key: string; postsBefore: number }[] };
  let step = 0;
  let held = !!hold;
  const steps = [...queue.map((position) => ({ state: "queued", position, ...(eta ? { etaSeconds: eta } : {}) })), { state: "working" }, fail ? { state: "failed", message: fail, ...(failCode ? { code: failCode } : {}) } : { state: "done", url: "/api/jobs/j1/result", name }];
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
      const fromAddress = (calls.created as { address?: unknown } | null)?.address !== undefined;
      return refuse ? json(route, refuse.status, refuse.body) : json(route, 201, { id: "j1", uploads: fromAddress ? [] : [{ url: uploadUrl }] });
    }
    if (path === upstream.pathname) return upload(route);
    if (path === "/api/jobs/wake") {
      calls.wakes.push({ method: req.method(), body: req.postData(), key: req.headers()["x-browser-key"] ?? "", postsBefore: calls.post });
      return (wake === "drop" ? route.abort("connectionfailed") : route.fulfill({ status: wake, body: "" })).catch(() => undefined);
    }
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
    /** Moves on to "working" and stays there, for a test that looks at the working state for longer than one poll. */
    work() {
      held = true;
      step = queue.length;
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

/**
 * For the guards that run every registry tool: the tool's fixtures are added and the tool is left in its
 * loaded state at rest ("ready"), the main button waiting. A server tool with no options starts on the
 * file (F14 §1, Word to PDF): its mocked run goes through, and the way back ("Back to file") brings the loaded state
 * back with the file still in. Every other tool is at rest as soon as its files are read.
 */
export async function loadTool(page: Page, slug: string, pdf?: string) {
  const tool = tools.find((t) => t.slug === slug);
  await mockServerRun(page, tool ?? { runtime: "client" });
  await page.getByTestId("file-input").setInputFiles(toolFixtures(slug, pdf));
  if (tool?.flow?.autoStart) {
    await expect(flow(page), slug).toHaveAttribute("data-state", "done", { timeout: 30_000 });
    // Once the result has come in (a click on a card still moving makes Playwright scroll to reach it).
    await page.getByTestId("result").evaluate((r) => Promise.all(r.getAnimations({ subtree: true }).map((a) => a.finished)));
    await page.getByRole("button", { name: BACK }).click();
    // The loaded state as a first pick shows it: from the top of the page.
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  }
  await expect(flow(page), slug).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
}
