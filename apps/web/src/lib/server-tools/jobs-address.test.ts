/** A job made from a web address (docs/specs/f14-html-to-pdf.md §3, AC-1868): no upload, the same gate, and an address that is kept nowhere it should not be. */
import { describe, expect, it, vi } from "vitest";
import { ADDRESS_WORDS } from "../net/public-address";
import { addressCheckFor, renderUrlFrom } from "./job-api";
import type { JobFiles } from "./job-files";
import type { JobQueue } from "./job-queue";
import { firestoreJobStore, memoryJobStore, type Job } from "./job-store";
import { serverToolSpec } from "./job-tools";
import { DELETE_AFTER_MS, jobService, LOST_MS, OUR_FAULT, type ServerToolSpec } from "./jobs";
import type { Admission } from "./limits";
import type { Doc, Firestore } from "./firestore";

const MB = 1024 * 1024;
const word: ServerToolSpec = { name: "Word to PDF", extensions: [".docx"], maxBytes: 100 * MB, units: 1, secondsPerJob: 20 };
const html: ServerToolSpec = { name: "HTML to PDF", extensions: [".html", ".htm"], maxBytes: 10 * MB, units: 1, secondsPerJob: 10, options: { size: ["a4", "letter"] }, address: true };
const ORIGIN = "https://web.example";
const T0 = Date.parse("2026-12-06T12:00:00Z");
const ADDRESS = "https://www.example.com/docs/pricing?token=secret-query";
const RENDER = "https://render-staging-qzq5fa2g7q-uc.a.run.app";
const WORKER = "https://worker-staging-qzq5fa2g7q-uc.a.run.app";
const env = { RENDER_URL: RENDER, WORKER_URL: WORKER, FETCH_BLOCKED_HOSTS: "leave-us-alone.example, other.example" };
const request = new Request("https://web.example/api/jobs", { method: "POST", headers: { host: "web.example", origin: ORIGIN } });

function setup({ admission = { ok: true } as Admission, renderer = true } = {}) {
  const address = renderer ? addressCheckFor(request, env) : undefined;
  let time = T0;
  let n = 0;
  const store = memoryJobStore();
  const files: JobFiles = {
    startUpload: vi.fn(async () => "https://storage.googleapis.com/upload/x"),
    cancelUpload: vi.fn(async () => {}),
    size: vi.fn(async () => null),
    read: vi.fn(async () => new Response("%PDF-1.7").body),
    remove: vi.fn(async () => {}),
  };
  const queue: JobQueue = { add: vi.fn(async () => {}), remove: vi.fn(async () => {}) };
  const admit = vi.fn(async () => admission);
  const log = vi.fn();
  const jobs = jobService({ store, files, queue, admit, log, address, tool: (slug) => ({ "word-to-pdf": word, "html-to-pdf": html })[slug] ?? null, now: () => new Date(time), newId: () => `job${String(++n).padStart(19, "0")}` });
  const id = `job${"1".padStart(19, "0")}`;
  const create = (body: Record<string, unknown> = {}) => jobs.create({ tool: "html-to-pdf", options: { size: "letter" }, address: ADDRESS, ...body }, ORIGIN);
  const patch = (change: Partial<Job>) => store.jobs.set(id, { ...store.jobs.get(id)!, ...change });
  /** Everything this side said or wrote outside the job's own document. */
  const said = () => JSON.stringify([log.mock.calls, (queue.add as ReturnType<typeof vi.fn>).mock.calls, (queue.remove as ReturnType<typeof vi.fn>).mock.calls, (files.remove as ReturnType<typeof vi.fn>).mock.calls]);
  return { jobs, store, files, queue, admit, log, id, create, patch, said, tick: (ms: number) => (time += ms) };
}

describe("create from a web address (AC-1868)", () => {
  it("makes a job with no upload: the address and our own name for it on the document, and nothing opened in the bucket", async () => {
    const s = setup();
    const answer = await s.create();
    expect(answer).toEqual({ status: 201, body: { id: s.id, uploads: [] } });
    expect(s.files.startUpload).not.toHaveBeenCalled();
    expect(s.store.jobs.get(s.id)).toEqual({
      id: s.id,
      tool: "html-to-pdf",
      state: "uploading",
      createdAt: "2026-12-06T12:00:00.000Z",
      input: { name: "example.com-pricing.url", address: ADDRESS },
      options: { size: "letter" },
      deleteAt: "2026-12-06T13:45:00.000Z",
      expireAt: "2026-12-07T12:00:00.000Z",
    });
  });

  it("counts as one job, like a file", async () => {
    const s = setup();
    await s.create();
    expect(s.admit).toHaveBeenCalledTimes(1);
    expect(s.admit).toHaveBeenCalledWith(1);
  });

  it("an address typed without a scheme is stored with https://, in its parsed form", async () => {
    const s = setup();
    await s.create({ address: "  Example.com/a b  ".trim().replace(" ", "%20") });
    expect(s.store.jobs.get(s.id)!.input).toEqual({ name: "example.com-a-b.url", address: "https://example.com/a%20b" });
  });

  it("the name is ours, from the address: one sent by the page is not read", async () => {
    const s = setup();
    await s.create({ name: "../../evil.exe", input: { name: "evil" } });
    expect(s.store.jobs.get(s.id)!.input.name).toBe("example.com-pricing.url");
  });

  it.each([
    ["a loopback literal", "http://127.0.0.1/"],
    ["the same in decimal", "http://2130706433/"],
    ["in hex and short", "http://0x7f.1/"],
    ["in octal", "http://0177.0.0.1/"],
    ["with full-width digits", "http://１２７.０.０.１/"],
    ["with a closing dot", "http://127.0.0.1./"],
    ["the metadata address", "http://169.254.169.254/computeMetadata/v1/"],
    ["the metadata name", "http://metadata.google.internal/"],
    ["a private network", "https://10.1.2.3/"],
    ["another", "https://192.168.1.1/admin"],
    ["CGNAT", "http://100.64.0.1/"],
    ["localhost", "http://localhost/"],
    ["a .local name", "https://printer.local/"],
    ["IPv6", "http://[::1]/"],
    ["IPv6 holding an IPv4 address", "http://[::ffff:169.254.169.254]/"],
    ["another port", "https://example.com:8443/"],
    ["a user name", "https://user:pass@example.com/"],
    ["a public name before an @", "https://example.com@127.0.0.1/"],
    ["this request's host", "https://web.example/html-to-pdf"],
    ["the site's own name", "https://www.berrypdf.com/"],
    ["the renderer itself", `${RENDER}/render`],
    ["the worker", `${WORKER}/run`],
    ["a host we were asked to leave alone", "https://leave-us-alone.example/page"],
    ["a name under one", "https://shop.other.example/"],
    ["over 2,048 characters", `https://example.com/${"a".repeat(2050)}`],
  ])("%s is refused as 400 `address`, in our words, before the gate: no job, nothing counted", async (_name, address) => {
    const s = setup();
    expect(await s.create({ address })).toEqual({ status: 400, body: { code: "address", message: ADDRESS_WORDS.refused } });
    expect(s.admit).not.toHaveBeenCalled();
    expect(s.store.jobs.size).toBe(0);
    expect(s.queue.add).not.toHaveBeenCalled();
  });

  it.each([
    ["a file", "file:///etc/passwd"],
    ["a script", "javascript:alert(1)"],
    ["data", "data:text/html,<p>x"],
    ["a blob", "blob:https://example.com/1-2"],
    ["ftp", "ftp://example.com/x"],
    ["a browser page", "chrome://version"],
    ["view-source", "view-source:https://example.com/"],
    ["about", "about:blank"],
    ["white space inside", "https://exa mple.com/"],
    ["a line break", "https://example.com/\nHost: evil"],
    ["one label", "intranet"],
  ])("%s is not an address: 400 `address`, before the gate", async (_name, address) => {
    const s = setup();
    expect(await s.create({ address })).toEqual({ status: 400, body: { code: "address", message: ADDRESS_WORDS.invalid } });
    expect(s.admit).not.toHaveBeenCalled();
    expect(s.store.jobs.size).toBe(0);
  });

  it("an empty address has its own words", async () => {
    const s = setup();
    expect(await s.create({ address: "   " })).toEqual({ status: 400, body: { code: "address", message: ADDRESS_WORDS.empty } });
  });

  it("control: a public address under the same check is a job, so a refusal above is the check and nothing else", async () => {
    for (const address of ["http://example.com/", "https://8.8.8.8/", "https://example.com:443/x", "http://example.com:80/", "https://sub.example.org/a/b.html", "https://example.internal.example.com/"]) {
      const s = setup();
      expect((await s.create({ address })).status).toBe(201);
      expect(s.admit).toHaveBeenCalledTimes(1);
    }
  });

  it.each([
    ["a file beside the address", { files: [{ name: "page.html", size: 10 }] }, "HTML to PDF takes a file or a web address, not both."],
    ["an empty list of files beside it", { files: [] }, "HTML to PDF takes a file or a web address, not both."],
    ["a tool that takes no address", { tool: "word-to-pdf", options: {} }, "Word to PDF takes a file, not a web address."],
    ["an address that is not text", { address: ["https://example.com/"] }, "This address couldn't be read. Type it again."],
    ["an address that is a number", { address: 7 }, "This address couldn't be read. Type it again."],
    ["an option the tool does not list", { options: { size: "poster" } }, "These options couldn't be read. Reload the page and try again."],
  ])("%s is refused before the gate, and nothing is stored", async (_name, body, message) => {
    const s = setup();
    expect(await s.create(body)).toEqual({ status: 400, body: { code: "invalid", message } });
    expect(s.admit).not.toHaveBeenCalled();
    expect(s.store.jobs.size).toBe(0);
  });

  it("an unknown tool is refused as before, address or not", async () => {
    const s = setup();
    expect((await s.create({ tool: "pdf-to-word" })).status).toBe(400);
  });

  it("the gate's refusal is passed on as it is, and no job is made", async () => {
    const refusal: Admission = { ok: false, status: 429, code: "visitor-hour", message: "You've used your 6 free server jobs this hour. Try again in 12 minutes.", retryAt: "2026-12-06T13:00:00.000Z" };
    const s = setup({ admission: refusal });
    expect(await s.create()).toEqual({ status: 429, body: { code: "visitor-hour", message: refusal.message, retryAt: refusal.retryAt } });
    expect(s.store.jobs.size).toBe(0);
  });

  it("a server with no renderer takes no address: paused, nothing counted (a file still works)", async () => {
    expect(addressCheckFor(request, { WORKER_URL: WORKER })).toBeUndefined();
    const s = setup({ renderer: false });
    const answer = await s.create();
    expect(answer.status).toBe(503);
    expect((answer.body as { code: string }).code).toBe("paused");
    expect(s.admit).not.toHaveBeenCalled();
    expect((await s.jobs.create({ tool: "html-to-pdf", files: [{ name: "page.html", size: 10 }] }, ORIGIN)).status).toBe(201);
  });

  it("only HTML to PDF takes an address, in the registry the job API reads", () => {
    expect(serverToolSpec("html-to-pdf")?.address).toBe(true);
    expect(serverToolSpec("word-to-pdf")?.address).toBeUndefined();
  });
});

describe("the renderer's address and our own hosts", () => {
  it("RENDER_URL is taken only as an https Cloud Run address", () => {
    expect(renderUrlFrom({ RENDER_URL: `${RENDER}/` })).toBe(RENDER);
    for (const value of [undefined, "", "http://render-staging-x.a.run.app", "https://evil.example", "https://render.run.app.evil.example", "https://render.run.app/path", "https://user@render.run.app"]) expect(renderUrlFrom({ RENDER_URL: value })).toBeNull();
  });

  it("the check is the server's own: it knows this request's host, the site, our services and FETCH_BLOCKED_HOSTS, whatever the page knew", () => {
    const check = addressCheckFor(request, env)!;
    expect(check("https://example.com/")).toMatchObject({ ok: true, address: "https://example.com/", name: "example.com" });
    for (const own of ["https://web.example/", "https://WEB.example./x", "https://berrypdf.com/", "https://www.berrypdf.com/x", RENDER, WORKER, "https://other.example/"]) expect(check(own)).toMatchObject({ ok: false, reason: "refused" });
    // A request that came to another of our names: that name is refused too.
    const elsewhere = addressCheckFor(new Request("https://web-staging-abc.a.run.app/api/jobs", { headers: { host: "web-staging-abc.a.run.app" } }), env)!;
    expect(elsewhere("https://web-staging-abc.a.run.app/html-to-pdf")).toMatchObject({ ok: false, reason: "refused" });
  });
});

describe("start, status and the end of an address job (AC-1868)", () => {
  it("is started without an object: no size is asked of the bucket, and exactly one task carries the id alone", async () => {
    const s = setup();
    await s.create();
    expect(await s.jobs.start(s.id)).toEqual({ status: 204 });
    expect(s.files.size).not.toHaveBeenCalled();
    expect(s.queue.add).toHaveBeenCalledTimes(1);
    expect(s.queue.add).toHaveBeenCalledWith(s.id);
    expect(s.store.jobs.get(s.id)).toMatchObject({ state: "queued", queuedAt: "2026-12-06T12:00:00.000Z", input: { name: "example.com-pricing.url", address: ADDRESS } });
    expect(await s.jobs.start(s.id)).toEqual({ status: 204 }); // a second start queues nothing more
    expect(s.queue.add).toHaveBeenCalledTimes(1);
    expect(await s.jobs.status(s.id)).toEqual({ status: 200, body: { state: "queued", position: 1, etaSeconds: 10 } });
  });

  it("the address is in no answer, no URL and no log line of ours", async () => {
    const s = setup();
    const answers = [await s.create(), await s.jobs.start(s.id), await s.jobs.status(s.id)];
    s.patch({ state: "working", startedAt: new Date(T0).toISOString() });
    answers.push(await s.jobs.status(s.id));
    s.patch({ state: "done", input: { name: "example.com-pricing.url" }, output: { object: `jobs/${s.id}/out`, name: "example.com-pricing.pdf", size: 8 } });
    answers.push(await s.jobs.status(s.id), await s.jobs.result(s.id));
    const all = JSON.stringify(answers.map(({ status, body, headers }) => ({ status, body, headers }))) + s.said();
    for (const secret of ["secret-query", "docs/pricing", "https://www.example.com"]) expect(all).not.toContain(secret);
    // What the page does get: the result under the name made from the address.
    expect(answers[4]).toEqual({ status: 200, body: { state: "done", url: `/api/jobs/${s.id}/result`, name: "example.com-pricing.pdf" } });
    expect(answers[5].headers?.["Content-Disposition"]).toContain('filename="example.com-pricing.pdf"');
  });

  it.each(["blocked", "unreachable", "timeout", "too-large", "internal"])("a job the worker failed as `%s` reads as failed with that code and the worker's words", async (code) => {
    const s = setup();
    await s.create();
    s.patch({ state: "failed", input: { name: "example.com-pricing.url" }, error: { code, message: `words for ${code}` } });
    expect(await s.jobs.status(s.id)).toEqual({ status: 200, body: { state: "failed", message: `words for ${code}`, code } });
  });

  it("Cancel takes the address off the document at once, with the name made from it and the worker's mark", async () => {
    const s = setup();
    await s.create();
    await s.jobs.start(s.id);
    s.patch({ state: "working", rendering: true });
    expect(await s.jobs.cancel(s.id)).toEqual({ status: 204 });
    const job = s.store.jobs.get(s.id)!;
    expect(job.state).toBe("cancelled");
    // "The address was deleted": nothing of it is left, not the host and path part its name was made from either.
    expect(job.input).toEqual({});
    expect(job.rendering).toBeUndefined();
    expect(JSON.stringify(job)).not.toMatch(/example\.com|pricing|secret-query/);
    expect(s.queue.remove).toHaveBeenCalledWith(s.id);
    expect(s.said()).not.toContain("secret-query");
    // Still a job to the API: asked about, it is gone, as any cancelled job.
    expect((await s.jobs.status(s.id)).status).toBe(404);
  });

  it("Cancel after the PDF is ready deletes the result and its name, which was made from the address", async () => {
    const s = setup();
    await s.create();
    await s.jobs.start(s.id);
    // As the worker leaves a finished job: no address, no input name, and the result under the site's name.
    s.patch({ state: "done", input: {}, output: { object: `jobs/${s.id}/out`, name: "example.com-pricing.pdf", size: 8 } });
    expect((await s.jobs.status(s.id)).body).toMatchObject({ state: "done", name: "example.com-pricing.pdf" });
    expect(await s.jobs.cancel(s.id)).toEqual({ status: 204 });
    expect(s.files.remove).toHaveBeenCalledWith(`jobs/${s.id}/out`);
    expect(JSON.stringify(s.store.jobs.get(s.id))).not.toMatch(/example\.com|pricing/);
    expect(s.store.jobs.get(s.id)!.output).toEqual({ object: `jobs/${s.id}/out`, size: 8 });
  });

  it("Cancel that read the job as working, with the worker's final write landing before its own, still leaves no name", async () => {
    const s = setup();
    await s.create();
    await s.jobs.start(s.id);
    s.patch({ state: "working", rendering: true });
    // The worker finishes between Cancel's read and Cancel's write: the copy Cancel holds has no `output`.
    const move = s.store.move.bind(s.store);
    vi.spyOn(s.store, "move").mockImplementationOnce(async (...args) => {
      s.patch({ state: "done", input: {}, rendering: undefined, output: { object: `jobs/${s.id}/out`, name: "example.com-pricing.pdf", size: 8 } });
      return move(...args);
    });
    expect(await s.jobs.cancel(s.id)).toEqual({ status: 204 });
    const job = s.store.jobs.get(s.id)!;
    expect(job.state).toBe("cancelled");
    expect(job.output).toEqual({ object: `jobs/${s.id}/out`, size: 8 });
    expect(JSON.stringify(job)).not.toMatch(/example\.com|pricing/);
    expect(s.files.remove).toHaveBeenCalledWith(`jobs/${s.id}/out`);
  });

  it("naming the result's name on a job that has no result makes no empty `output`", async () => {
    const s = setup();
    await s.create();
    await s.jobs.cancel(s.id);
    expect("output" in s.store.jobs.get(s.id)!).toBe(false);
    s.tick(DELETE_AFTER_MS);
    expect(await s.jobs.sweep()).toBe(1);
    expect("output" in s.store.jobs.get(s.id)!).toBe(false);
  });

  it("a job that lost its task or its worker fails in our words and keeps no address and no name made from one", async () => {
    const queued = setup();
    await queued.create();
    await queued.jobs.start(queued.id);
    queued.tick(LOST_MS + 1);
    expect(await queued.jobs.status(queued.id)).toEqual({ status: 200, body: { state: "failed", message: OUR_FAULT, code: "internal" } });
    expect(queued.store.jobs.get(queued.id)!.input).toEqual({});
    // Asked again, the failed job still answers (a job with nothing left in `input` is a job).
    expect((await queued.jobs.status(queued.id)).body).toMatchObject({ state: "failed", message: OUR_FAULT });

    const working = setup();
    await working.create();
    await working.jobs.start(working.id);
    working.patch({ state: "working", startedAt: new Date(T0).toISOString(), rendering: true });
    working.tick(5 * 60_000 + 1);
    expect((await working.jobs.status(working.id)).body).toMatchObject({ state: "failed" });
    expect(working.store.jobs.get(working.id)!.state).toBe("failed");
    expect(working.store.jobs.get(working.id)!.input).toEqual({});
    expect(working.store.jobs.get(working.id)!.rendering).toBeUndefined();
  });

  it("if the task cannot be queued the job fails and the address and its name go with it", async () => {
    const s = setup();
    await s.create();
    (s.queue.add as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("tasks: 503"));
    expect((await s.jobs.start(s.id)).status).toBe(503);
    expect(s.store.jobs.get(s.id)!.state).toBe("failed");
    expect(s.store.jobs.get(s.id)!.input).toEqual({});
    expect(s.files.remove).not.toHaveBeenCalledWith(undefined);
    expect(s.said()).not.toContain("secret-query");
  });

  it.each(["uploading", "queued", "working", "done", "failed", "cancelled"] as const)("the sweep removes the address and every name made from it from a job past deleteAt, whatever state it was left in (%s)", async (state) => {
    const s = setup();
    await s.create();
    // A finished job has its result under the site's name; the name lives as long as the result, no longer.
    const output = { object: `jobs/${s.id}/out`, name: "example.com-pricing.pdf", size: 8 };
    s.patch({ state, rendering: true, ...(state === "done" ? { output } : {}) });
    s.tick(DELETE_AFTER_MS - 1);
    expect(await s.jobs.sweep()).toBe(0);
    expect(s.store.jobs.get(s.id)!.input.address).toBe(ADDRESS); // not yet due: this sweep leaves it
    if (state === "done") expect((await s.jobs.status(s.id)).body).toMatchObject({ state: "done", name: "example.com-pricing.pdf" });
    s.tick(1);
    expect(await s.jobs.sweep()).toBe(1);
    const job = s.store.jobs.get(s.id)!;
    expect(job.input).toEqual({});
    expect(job.output).toEqual(state === "done" ? { object: output.object, size: 8 } : undefined);
    expect(job.rendering).toBeUndefined();
    expect(job.deleteAt).toBeUndefined();
    expect(JSON.stringify(job)).not.toMatch(/example\.com|pricing|secret-query/);
  });

  it("a file's job is swept and cancelled as before: its input is untouched, and so is its result's name", async () => {
    const s = setup();
    await s.jobs.create({ tool: "html-to-pdf", files: [{ name: "page.html", size: 10 }] }, ORIGIN);
    const output = { object: `jobs/${s.id}/out`, name: "page.pdf", size: 8 };
    s.patch({ state: "done", output });
    s.tick(DELETE_AFTER_MS);
    expect(await s.jobs.sweep()).toBe(1);
    expect(s.store.jobs.get(s.id)).toMatchObject({ input: { object: `jobs/${s.id}/in`, name: "page.html", size: 10 }, output });

    const cancelled = setup();
    await cancelled.jobs.create({ tool: "html-to-pdf", files: [{ name: "page.html", size: 10 }] }, ORIGIN);
    await cancelled.jobs.cancel(cancelled.id);
    expect(cancelled.store.jobs.get(cancelled.id)!.input).toEqual({ object: `jobs/${cancelled.id}/in`, name: "page.html", size: 10 });
  });
});

describe("the address in Firestore", () => {
  const NAME = "projects/p/databases/jobs-staging/documents/env/staging/jobs/job1";
  const fields = (address?: string, input?: Record<string, { stringValue: string }>): Doc["fields"] => ({
    tool: { stringValue: "html-to-pdf" },
    state: { stringValue: "working" },
    createdAt: { timestampValue: "2026-12-06T12:00:00.000Z" },
    expireAt: { timestampValue: "2026-12-07T12:00:00.000Z" },
    input: { mapValue: { fields: input ?? { name: { stringValue: "example.com-pricing.url" }, ...(address ? { address: { stringValue: address } } : {}) } } },
  });

  function db(doc: Doc) {
    const commits: { update: { fields: Record<string, unknown> }; updateMask?: { fieldPaths: string[] } }[] = [];
    const fake = {
      get: async () => doc,
      docName: async (path: string) => `projects/p/databases/jobs-staging/documents/env/staging/${path}`,
      commit: async (writes: (typeof commits)[number][]) => {
        commits.push(...writes);
        return { ok: true, status: 200 };
      },
    } as unknown as Firestore;
    return { store: firestoreJobStore(fake), commits };
  }

  it("a job made from an address is a job with and without its address (it has no object)", async () => {
    expect(await db({ name: NAME, fields: fields(ADDRESS), updateTime: "t" }).store.get("job1")).toMatchObject({ id: "job1", input: { name: "example.com-pricing.url", address: ADDRESS } });
    expect((await db({ name: NAME, fields: fields(), updateTime: "t" }).store.get("job1"))?.input).toEqual({ name: "example.com-pricing.url" });
  });

  it("an ended address job, with nothing left in `input`, is still a job; a file's job without its name is not one", async () => {
    expect(await db({ name: NAME, fields: fields(undefined, {}), updateTime: "t" }).store.get("job1")).toMatchObject({ id: "job1", state: "working", input: {} });
    expect(await db({ name: NAME, fields: fields(undefined, { object: { stringValue: "jobs/job1/in" } }), updateTime: "t" }).store.get("job1")).toBeNull();
  });

  it("removing the name deletes that path too, and the result's name by its own path", async () => {
    const { store, commits } = db({ name: NAME, fields: fields(ADDRESS), updateTime: "t" });
    expect(await store.move("job1", ["working"], { state: "cancelled" }, ["input.address", "rendering", "input.name", "output.name"])).toBe(true);
    expect(commits[0].updateMask?.fieldPaths).toEqual(["state", "input.address", "rendering", "input.name", "output.name"]);
    expect(Object.keys(commits[0].update.fields)).toEqual(["state"]);
  });

  it("removing it deletes the one field inside `input` and leaves the name", async () => {
    const { store, commits } = db({ name: NAME, fields: fields(ADDRESS), updateTime: "t" });
    expect(await store.move("job1", ["working"], { state: "cancelled" }, ["input.address", "rendering"])).toBe(true);
    // In the mask and not in the update: Firestore deletes exactly these paths.
    expect(commits[0].updateMask?.fieldPaths).toEqual(["state", "input.address", "rendering"]);
    expect(Object.keys(commits[0].update.fields)).toEqual(["state"]);
  });
});
