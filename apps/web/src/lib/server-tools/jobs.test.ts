import { describe, expect, it, vi } from "vitest";
import type { JobFiles } from "./job-files";
import type { JobQueue } from "./job-queue";
import { memoryJobStore, type Job } from "./job-store";
import { serverToolSpec } from "./job-tools";
import { DELETE_AFTER_MS, jobService, LOST_MS, OUR_FAULT, queueEstimate, START_WITHIN_MS, STARTING_SECONDS, type ServerToolSpec } from "./jobs";
import type { Admission } from "./limits";

const MB = 1024 * 1024;
const word: ServerToolSpec = { name: "Word to PDF", extensions: [".docx", ".doc", ".odt", ".rtf"], maxBytes: 100 * MB, units: 1, secondsPerJob: 20 };
const html: ServerToolSpec = { name: "HTML to PDF", extensions: [".html", ".htm"], maxBytes: 10 * MB, units: 1, secondsPerJob: 10, options: { size: ["a4", "letter"], orientation: ["portrait", "landscape"] } };
const ORIGIN = "https://web.example";
const T0 = Date.parse("2026-12-04T12:00:00Z");

function setup(admission: Admission = { ok: true }, htmlSpec: ServerToolSpec = html) {
  let time = T0;
  let n = 0;
  const store = memoryJobStore();
  const objects = new Map<string, number>();
  const sessions = new Set<string>();
  const queued = new Set<string>();
  const files: JobFiles = {
    startUpload: vi.fn(async (object: string, size: number) => {
      const url = `https://storage.googleapis.com/upload/storage/v1/b/bucket/o?name=${object}&size=${size}`;
      sessions.add(url);
      return url;
    }),
    cancelUpload: vi.fn(async (url: string) => void sessions.delete(url)),
    size: vi.fn(async (object: string) => objects.get(object) ?? null),
    read: vi.fn(async (object: string) => (objects.has(object) ? new Response("%PDF-1.7").body : null)),
    remove: vi.fn(async (object: string) => void objects.delete(object)),
  };
  const queue: JobQueue = { add: vi.fn(async (id: string) => void queued.add(id)), remove: vi.fn(async (id: string) => void queued.delete(id)) };
  const admit = vi.fn(async () => admission);
  const log = vi.fn();
  const jobs = jobService({ store, files, queue, admit, log, tool: (slug) => ({ "word-to-pdf": word, "html-to-pdf": htmlSpec })[slug] ?? null, now: () => new Date(time), newId: () => `job${String(++n).padStart(19, "0")}` });
  const id = (k: number) => `job${String(k).padStart(19, "0")}`;
  const request = (name = "report.docx", size = 1000) => ({ tool: "word-to-pdf", options: {}, files: [{ name, size, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }] });
  /** A job created and uploaded. */
  async function uploaded(name?: string, size = 1000) {
    const { body } = (await jobs.create(request(name, size), ORIGIN)) as { body: { id: string; uploads: { url: string }[] } };
    // The browser sent the bytes: the object exists and the session is finished.
    objects.set(`jobs/${body.id}/in`, size);
    sessions.delete(body.uploads[0].url);
    return body.id;
  }
  const patch = (jobId: string, change: Partial<Job>) => store.jobs.set(jobId, { ...store.jobs.get(jobId)!, ...change });
  return { jobs, store, files, queue, admit, log, objects, sessions, queued, id, request, uploaded, patch, tick: (ms: number) => (time += ms) };
}

describe("create (AC-1800, AC-1801)", () => {
  it("past the gate: a job document, and an upload session for one object of the exact size", async () => {
    const s = setup();
    const answer = await s.jobs.create(s.request("Quarterly report.docx", 5 * MB), ORIGIN);
    const url = `https://storage.googleapis.com/upload/storage/v1/b/bucket/o?name=jobs/${s.id(1)}/in&size=${5 * MB}`;
    expect(answer).toEqual({ status: 201, body: { id: s.id(1), uploads: [{ url }] } });
    expect(s.files.startUpload).toHaveBeenCalledWith(`jobs/${s.id(1)}/in`, 5 * MB, ORIGIN);
    expect(s.store.jobs.get(s.id(1))).toEqual({
      id: s.id(1),
      tool: "word-to-pdf",
      state: "uploading",
      createdAt: "2026-12-04T12:00:00.000Z",
      input: { object: `jobs/${s.id(1)}/in`, name: "Quarterly report.docx", size: 5 * MB },
      deleteAt: "2026-12-04T13:45:00.000Z",
      expireAt: "2026-12-05T12:00:00.000Z",
      upload: url,
    });
    expect(s.admit).toHaveBeenCalledWith(1);
  });

  it("the default id is 128 random bits", async () => {
    const store = memoryJobStore();
    const s = setup();
    const jobs = jobService({ store, files: s.files, queue: s.queue, admit: async () => ({ ok: true }), tool: () => word });
    const a = (await jobs.create(s.request(), ORIGIN)).body as { id: string };
    const b = (await jobs.create(s.request(), ORIGIN)).body as { id: string };
    expect(a.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(a.id).not.toBe(b.id);
  });

  it("the upload is named by us: a path or control characters in the name never reach the bucket", async () => {
    const s = setup();
    await s.jobs.create(s.request("../../etc/pass\u0000wd\\evil\nname.DOCX"), ORIGIN);
    expect(s.store.jobs.get(s.id(1))!.input).toEqual({ object: `jobs/${s.id(1)}/in`, name: "evilname.DOCX", size: 1000 });
  });

  it.each([
    ["an unknown tool", { tool: "pdf-to-word", files: [{ name: "a.pdf", size: 1 }] }, 400, "invalid"],
    ["no body", null, 400, "invalid"],
    ["no files", { tool: "word-to-pdf", files: [] }, 400, "invalid"],
    ["two files", { tool: "word-to-pdf", files: [{ name: "a.docx", size: 1 }, { name: "b.docx", size: 1 }] }, 400, "invalid"],
    ["a size that is not a whole number", { tool: "word-to-pdf", files: [{ name: "a.docx", size: 1.5 }] }, 400, "invalid"],
    ["an empty file", { tool: "word-to-pdf", files: [{ name: "a.docx", size: 0 }] }, 400, "invalid"],
    ["a name that is only a path", { tool: "word-to-pdf", files: [{ name: "dir/", size: 1 }] }, 400, "invalid"],
    ["a wrong type", { tool: "word-to-pdf", files: [{ name: "photo.png", size: 1 }] }, 415, "type"],
    ["a file over the limit", { tool: "word-to-pdf", files: [{ name: "a.docx", size: 100 * MB + 1 }] }, 413, "too-large"],
  ])("refuses %s before the gate is asked, so it uses up nobody's jobs", async (_name, body, status, code) => {
    const s = setup();
    expect(await s.jobs.create(body, ORIGIN)).toMatchObject({ status, body: { code } });
    expect(s.admit).not.toHaveBeenCalled();
    expect(s.files.startUpload).not.toHaveBeenCalled();
    expect(s.store.jobs.size).toBe(0);
  });

  it("says what the tool takes, in words", async () => {
    const s = setup();
    expect((await s.jobs.create(s.request("a.png"), ORIGIN)).body).toEqual({ code: "type", message: "Word to PDF takes .docx, .doc, .odt and .rtf files." });
    expect((await s.jobs.create(s.request("a.docx", 100 * MB + 1), ORIGIN)).body).toEqual({ code: "too-large", message: "This file is larger than 100 MB." });
    expect(await s.jobs.create(s.request("a.docx", 100 * MB), ORIGIN)).toMatchObject({ status: 201 });
  });

  it("a refusal by the gate is passed on as it is, and nothing is opened or stored", async () => {
    const refusal = { ok: false as const, status: 429 as const, code: "visitor-hour" as const, message: "You've used this hour's 6 free server jobs. Try again in 50 minutes.", retryAt: "2026-12-04T13:00:00.000Z" };
    const s = setup(refusal);
    expect(await s.jobs.create(s.request(), ORIGIN)).toEqual({ status: 429, body: { code: refusal.code, message: refusal.message, retryAt: refusal.retryAt } });
    expect(s.files.startUpload).not.toHaveBeenCalled();
    expect(s.store.jobs.size).toBe(0);
  });

  it("if the document cannot be written, the upload session is ended: nothing is left that no sweep would find", async () => {
    const s = setup();
    s.store.create = async () => {
      throw new Error("firestore down");
    };
    await expect(s.jobs.create(s.request(), ORIGIN)).rejects.toThrow("firestore down");
    expect(s.sessions.size).toBe(0);
  });
});

describe("create: a tool's options (AC-1846)", () => {
  const page = (options: unknown) => ({ tool: "html-to-pdf", options, files: [{ name: "page.html", size: 10, type: "text/html" }] });

  it("keeps the tool's own options with a value the tool lists, and drops what the tool does not know", async () => {
    const s = setup();
    expect((await s.jobs.create(page({ size: "letter", orientation: "landscape", viewport: "1920", __proto__: { x: 1 } }), ORIGIN)).status).toBe(201);
    expect(s.store.jobs.get(s.id(1))?.options).toEqual({ size: "letter", orientation: "landscape" });
  });

  it("no options, or none of the tool's, stores none: the worker uses its defaults", async () => {
    const s = setup();
    for (const options of [undefined, null, {}, [], "a4", { other: "x" }]) expect((await s.jobs.create(page(options), ORIGIN)).status).toBe(201);
    expect([...s.store.jobs.values()].filter((job) => "options" in job)).toEqual([]);
  });

  it.each([{ size: "tabloid" }, { size: 4 }, { size: ["a4"] }, { size: "a4", orientation: "}body{" }, { size: null }])("refuses %j before the gate is asked, and nothing is opened or stored", async (options) => {
    const s = setup();
    expect(await s.jobs.create(page(options), ORIGIN)).toEqual({ status: 400, body: { code: "invalid", message: "These options couldn't be read. Reload the page and try again." } });
    expect(s.admit).not.toHaveBeenCalled();
    expect(s.files.startUpload).not.toHaveBeenCalled();
    expect(s.store.jobs.size).toBe(0);
  });

  it("a tool without options stores none, whatever is sent", async () => {
    const s = setup();
    await s.jobs.create({ ...s.request(), options: { size: "letter" } }, ORIGIN);
    expect(s.store.jobs.get(s.id(1))).not.toHaveProperty("options");
  });
});

describe("create: HTML to PDF's own list, as the page sends it (AC-1846, key checks run 1)", () => {
  const real = () => setup({ ok: true }, serverToolSpec("html-to-pdf")!);
  const page = (options: unknown) => ({ tool: "html-to-pdf", options, files: [{ name: "pasted.html", size: 10, type: "text/html" }] });
  const REFUSED = { status: 400, body: { code: "invalid", message: "These options couldn't be read. Reload the page and try again." } };

  it("keeps the options as chosen: a custom margin with its millimetres, screen styles, one long page", async () => {
    const s = real();
    const chosen = { size: "legal", orientation: "landscape", margin: "custom", marginMm: "37", styles: "screen", pages: "long" };
    expect((await s.jobs.create(page({ ...chosen, viewport: "1920" }), ORIGIN)).status).toBe(201);
    expect(s.store.jobs.get(s.id(1))?.options).toEqual(chosen);
    expect(s.store.jobs.get(s.id(1))?.input).toMatchObject({ name: "pasted.html" });
  });

  it("takes every whole millimetre from 0 to 50, as plain digits, as it did before a decimal was allowed (section 4.2)", async () => {
    const s = real();
    for (let mm = 0; mm <= 50; mm++) expect((await s.jobs.create(page({ margin: "custom", marginMm: String(mm) }), ORIGIN)).status, String(mm)).toBe(201);
    expect([...s.store.jobs.values()].map((job) => job.options?.marginMm)).toEqual(Array.from({ length: 51 }, (_, mm) => String(mm)));
  });

  it.each([
    { marginMm: "51" },
    { marginMm: "-1" },
    { marginMm: "05" },
    { marginMm: "10.55" },
    { marginMm: "10,5" },
    { marginMm: "1e1" },
    { marginMm: " 10" },
    { marginMm: "" },
    { marginMm: 10 },
    { marginMm: "10mm}@page{margin:0" },
    { margin: "12" },
    { styles: "dark" },
    { styles: "print", pages: "scroll" },
    { pages: ["long"] },
  ])("refuses %j before the gate is asked, and nothing is opened or stored", async (options) => {
    const s = real();
    expect(await s.jobs.create(page(options), ORIGIN)).toEqual(REFUSED);
    expect(s.admit).not.toHaveBeenCalled();
    expect(s.files.startUpload).not.toHaveBeenCalled();
    expect(s.store.jobs.size).toBe(0);
  });
});

describe("start (AC-1802)", () => {
  it("with the bytes in place: queued, exactly one task, and the session address forgotten", async () => {
    const s = setup();
    const id = await s.uploaded();
    s.tick(4000);
    expect(await s.jobs.start(id)).toEqual({ status: 204 });
    expect(s.store.jobs.get(id)).toMatchObject({ state: "queued", queuedAt: "2026-12-04T12:00:04.000Z" });
    expect(s.store.jobs.get(id)!.upload).toBeUndefined();
    // A second start (a retry, a double click) queues nothing more.
    expect(await s.jobs.start(id)).toEqual({ status: 204 });
    expect(s.queue.add).toHaveBeenCalledTimes(1);
    expect(s.queue.add).toHaveBeenCalledWith(id);
  });

  it("refuses when the bytes are missing or not the promised size", async () => {
    const s = setup();
    const { id } = (await s.jobs.create(s.request(), ORIGIN)).body as { id: string };
    expect(await s.jobs.start(id)).toMatchObject({ status: 409, body: { code: "upload" } });
    s.objects.set(`jobs/${id}/in`, 999);
    expect(await s.jobs.start(id)).toMatchObject({ status: 409, body: { code: "upload" } });
    expect(s.queue.add).not.toHaveBeenCalled();
    expect(s.store.jobs.get(id)!.state).toBe("uploading");
  });

  it("if the task cannot be queued, the job fails and its upload is deleted: nothing waits for a task that is not there", async () => {
    const s = setup();
    const id = await s.uploaded();
    s.queue.add = async () => {
      throw new Error("tasks down");
    };
    expect(await s.jobs.start(id)).toEqual({ status: 503, body: { code: "failed", message: OUR_FAULT } });
    expect(s.store.jobs.get(id)).toMatchObject({ state: "failed", error: { message: OUR_FAULT } });
    expect(s.objects.size).toBe(0);
    expect(s.log).toHaveBeenCalledTimes(1);
  });

  it("an upload held back for over 30 minutes is not started: it would still be converting when the sweep comes", async () => {
    const s = setup();
    const id = await s.uploaded();
    s.tick(START_WITHIN_MS + 1);
    const answer = await s.jobs.start(id);
    expect(answer).toMatchObject({ status: 410, body: { code: "expired" } });
    expect(s.queue.add).not.toHaveBeenCalled();
    expect(s.objects.has(`jobs/${id}/in`)).toBe(false);
    expect(s.store.jobs.get(id)!.state).toBe("cancelled");
  });

  it("asked about after those 30 minutes, a job never started is ended and its upload deleted (Q3 AC-1721)", async () => {
    const s = setup();
    const id = await s.uploaded();
    s.tick(START_WITHIN_MS);
    expect(await s.jobs.status(id)).toMatchObject({ status: 200, body: { state: "queued", position: 1 } });
    s.tick(1);
    expect((await s.jobs.status(id)).status).toBe(404);
    expect(s.objects.has(`jobs/${id}/in`)).toBe(false);
    expect(s.store.jobs.get(id)!.state).toBe("cancelled");
  });

  it("an unknown, malformed or cancelled id is 404", async () => {
    const s = setup();
    const id = await s.uploaded();
    await s.jobs.cancel(id);
    for (const bad of [id, s.id(99), "short", "../../ops/budget", "a".repeat(23)]) expect((await s.jobs.start(bad)).status).toBe(404);
  });
});

describe("status (AC-1803)", () => {
  it("in the queue: the live position and an estimate from the pool of 2 and 20 s a job", async () => {
    const s = setup();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      ids.push(await s.uploaded());
      s.tick(1000);
      await s.jobs.start(ids[i]);
    }
    expect((await s.jobs.status(ids[0])).body).toEqual({ state: "queued", position: 1, etaSeconds: 20 });
    expect((await s.jobs.status(ids[2])).body).toEqual({ state: "queued", position: 3, etaSeconds: 40 });
    expect((await s.jobs.status(ids[4])).body).toEqual({ state: "queued", position: 5, etaSeconds: 60 });
    // The line moves: the first two are taken by the worker, one ahead leaves.
    s.patch(ids[0], { state: "working", startedAt: new Date(T0 + 6000).toISOString() });
    s.patch(ids[1], { state: "working", startedAt: new Date(T0 + 6000).toISOString() });
    await s.jobs.cancel(ids[2]);
    expect((await s.jobs.status(ids[4])).body).toEqual({ state: "queued", position: 2, etaSeconds: 20 });
  });

  it("a job that has waited past its estimate is told a container is starting, not the first figure again", async () => {
    // HTML to PDF's key checks, run 3: "1st in line, about 10 seconds" for 80 s, while the worker it was handed to started.
    const s = setup();
    const id = await s.uploaded();
    await s.jobs.start(id);
    const eta = async () => ((await s.jobs.status(id)).body as { position: number; etaSeconds: number }).etaSeconds;
    expect(await eta()).toBe(20);
    s.tick(20_000);
    expect(await eta()).toBe(20); // the line may still be moving: the estimate stands until it has passed
    s.tick(1000);
    expect(await eta()).toBe(30); // 21 s: past it. 30 s more for a start, counted down in tens
    s.tick(14_000);
    expect(await eta()).toBe(20); // 35 s
    s.tick(14_000);
    expect(await eta()).toBe(20); // 49 s: 10 s of the start are left, and never less than the first figure
    s.tick(2000);
    expect(await eta()).toBe(60); // 51 s: past that too. 60 s more
    s.tick(45_000);
    expect(await eta()).toBe(20); // 96 s
    expect((await s.jobs.status(id)).body).toMatchObject({ state: "queued", position: 1 });
  });

  it("the estimate: the place and the pool while the line moves, then a starting container, never under 10 s", () => {
    expect([1, 2, 3, 4, 5].map((position) => queueEstimate(position, 10, 0))).toEqual([10, 10, 20, 20, 30]);
    expect(queueEstimate(1, 10, 10)).toBe(10);
    // What run 3 measured for an address job: 33 s and 84 s in line. Said along the way, every 10 s from the start:
    const said = (seconds: number[]) => seconds.map((waited) => queueEstimate(1, 10, waited));
    expect(said([0, 10, 11, 20, 30, 39])).toEqual([10, 10, 30, 20, 10, 10]);
    expect(said([40, 50, 70, 90, 99])).toEqual([60, 50, 30, 10, 10]);
    expect(said([100, 150, 219])).toEqual([120, 70, 10]);
    // It stops doubling: past all of that, four minutes more each time, and never a figure under 10 s or a negative one.
    expect(said([220, 459, 460, 100_000]).every((eta) => eta >= 10 && eta <= 240)).toBe(true);
    expect(STARTING_SECONDS).toBe(30);
  });

  it("the estimate of a late job still counts the jobs ahead of it, and is never under the plain figure for its place", () => {
    // Place 5 at 20 s a job: 60 s while the line moves. At 61 s the old late figure forgot the two turns ahead and said 30.
    expect(queueEstimate(5, 20, 60)).toBe(60);
    expect(queueEstimate(5, 20, 61)).toBe(70); // two turns ahead (40 s) and 30 s for a start
    expect(queueEstimate(5, 20, 85)).toBe(60); // 40 s and 10 s of the start left: not under the plain 60
    expect(queueEstimate(5, 20, 91)).toBe(100); // past that too: 40 s and 60 s more
    // Place 9: 100 s.
    expect(queueEstimate(9, 20, 100)).toBe(100);
    expect(queueEstimate(9, 20, 101)).toBe(110); // four turns ahead (80 s) and 30 s
    expect(queueEstimate(9, 20, 125)).toBe(100);
    for (const secondsPerJob of [10, 20])
      for (let position = 1; position <= 12; position++)
        for (let waited = 0; waited <= 900; waited += 7)
          expect(queueEstimate(position, secondsPerJob, waited)).toBeGreaterThanOrEqual(Math.ceil(position / 2) * secondsPerJob);
  });

  it("working, done and failed map to the client's states", async () => {
    const s = setup();
    const id = await s.uploaded();
    await s.jobs.start(id);
    s.patch(id, { state: "working", startedAt: new Date(T0).toISOString() });
    expect((await s.jobs.status(id)).body).toEqual({ state: "working" });
    s.patch(id, { state: "done", output: { object: `jobs/${id}/out`, name: "report.pdf", size: 8 } });
    expect((await s.jobs.status(id)).body).toEqual({ state: "done", url: `/api/jobs/${id}/result`, name: "report.pdf" });
    s.patch(id, { state: "failed", error: { code: "password", message: "This document is password-protected. Remove the password in Word, then try again." } });
    expect((await s.jobs.status(id)).body).toEqual({ state: "failed", message: "This document is password-protected. Remove the password in Word, then try again.", code: "password" });
    s.patch(id, { state: "failed", error: undefined });
    expect((await s.jobs.status(id)).body).toEqual({ state: "failed", message: OUR_FAULT });
  });

  it("a job working for over 5 minutes has lost its worker and reads as failed", async () => {
    const s = setup();
    const id = await s.uploaded();
    await s.jobs.start(id);
    s.patch(id, { state: "working", startedAt: new Date(T0).toISOString() });
    s.tick(5 * 60_000);
    expect((await s.jobs.status(id)).body).toEqual({ state: "working" });
    s.tick(1);
    expect((await s.jobs.status(id)).body).toEqual({ state: "failed", message: OUR_FAULT, code: "internal" });
    // The words say the file was deleted, so it is, now and not at the sweep; and the job stays failed.
    expect(s.objects.has(`jobs/${id}/in`)).toBe(false);
    expect(s.store.jobs.get(id)).toMatchObject({ state: "failed", error: { code: "internal", message: OUR_FAULT } });
    expect((await s.jobs.status(id)).body).toEqual({ state: "failed", message: OUR_FAULT, code: "internal" });
  });

  it("if the worker finishes in the instant a job is being given up on, the page hears what the job really is", async () => {
    const s = setup();
    const id = await s.uploaded();
    await s.jobs.start(id);
    s.patch(id, { state: "working", startedAt: new Date(T0).toISOString() });
    s.tick(5 * 60_000 + 1);
    const move = s.store.move.bind(s.store);
    s.store.move = async (...args) => {
      // The worker's own write lands first: done, with a result.
      s.patch(id, { state: "done", output: { object: `jobs/${id}/out`, name: "report.pdf", size: 9 } });
      s.objects.set(`jobs/${id}/out`, 9);
      return move(...args);
    };
    expect((await s.jobs.status(id)).body).toEqual({ state: "done", url: `/api/jobs/${id}/result`, name: "report.pdf" });
    expect(s.objects.has(`jobs/${id}/out`)).toBe(true);
  });

  it("a job queued for over 15 minutes has lost its task: it fails, its upload is deleted, and it holds nobody's place", async () => {
    const s = setup();
    const lost = await s.uploaded();
    await s.jobs.start(lost);
    s.tick(LOST_MS - 1);
    const next = await s.uploaded();
    await s.jobs.start(next);
    // Still within its time: it is ahead of the newer job.
    expect((await s.jobs.status(next)).body).toMatchObject({ state: "queued", position: 2 });
    s.tick(2);
    // Past it: nobody waits behind it, even before its own page asks again.
    expect((await s.jobs.status(next)).body).toMatchObject({ state: "queued", position: 1 });
    expect((await s.jobs.status(lost)).body).toEqual({ state: "failed", message: OUR_FAULT, code: "internal" });
    expect(s.objects.has(`jobs/${lost}/in`)).toBe(false);
    expect(s.queue.remove).toHaveBeenCalledWith(lost);
  });

  it("an unknown or cancelled job, or a result the sweep deleted, is 404", async () => {
    const s = setup();
    expect((await s.jobs.status(s.id(42))).status).toBe(404);
    const id = await s.uploaded();
    s.patch(id, { state: "done", output: { object: `jobs/${id}/out`, name: "a.pdf", size: 8 }, deleteAt: undefined });
    expect((await s.jobs.status(id)).status).toBe(404);
  });
});

describe("result (AC-1804)", () => {
  it("streams the finished file under its own name, as a download", async () => {
    const s = setup();
    const id = await s.uploaded();
    s.patch(id, { state: "done", output: { object: `jobs/${id}/out`, name: 'Отчёт "final".pdf', size: 8 } });
    s.objects.set(`jobs/${id}/out`, 8);
    const answer = await s.jobs.result(id);
    expect(answer.status).toBe(200);
    expect(await new Response(answer.stream).text()).toBe("%PDF-1.7");
    expect(answer.headers).toEqual({
      "Content-Type": "application/pdf",
      "Content-Length": "8",
      "Content-Disposition": `attachment; filename="_____ _final_.pdf"; filename*=UTF-8''${encodeURIComponent('Отчёт "final".pdf')}`,
      "X-Content-Type-Options": "nosniff",
    });
  });

  it("only a done job has a result: 404 while queued, after Cancel, once swept, or when the object is gone", async () => {
    const s = setup();
    const id = await s.uploaded();
    await s.jobs.start(id);
    expect((await s.jobs.result(id)).status).toBe(404);
    s.patch(id, { state: "done", output: { object: `jobs/${id}/out`, name: "a.pdf", size: 8 } });
    expect((await s.jobs.result(id)).status).toBe(404); // no object
    s.objects.set(`jobs/${id}/out`, 8);
    s.patch(id, { deleteAt: undefined });
    expect((await s.jobs.result(id)).status).toBe(404);
    expect((await s.jobs.result("nope")).status).toBe(404);
  });
});

describe("cancel (AC-1805)", () => {
  it("in the queue: out of the line, the upload deleted, and the job gone for the client", async () => {
    const s = setup();
    const id = await s.uploaded();
    await s.jobs.start(id);
    expect(await s.jobs.cancel(id)).toEqual({ status: 204 });
    expect(s.queued.has(id)).toBe(false);
    expect(s.objects.size).toBe(0);
    expect(s.store.jobs.get(id)).toMatchObject({ state: "cancelled", deleteAt: "2026-12-04T13:45:00.000Z" });
    expect((await s.jobs.status(id)).status).toBe(404);
  });

  it("during the upload: the session is ended too, so the bytes sent so far are discarded", async () => {
    const s = setup();
    const { id } = (await s.jobs.create(s.request(), ORIGIN)).body as { id: string };
    expect(s.sessions.size).toBe(1);
    await s.jobs.cancel(id);
    expect(s.sessions.size).toBe(0);
    expect(s.store.jobs.get(id)!.upload).toBeUndefined();
  });

  it("if the upload session cannot be ended, its address stays on the job so the sweep ends it later, and the answer is 202, not 'deleted'", async () => {
    const s = setup();
    const { id, uploads } = (await s.jobs.create(s.request(), ORIGIN)).body as { id: string; uploads: { url: string }[] };
    vi.mocked(s.files.cancelUpload).mockRejectedValueOnce(new Error("storage is down"));
    // Not 204: the page says "Your upload was deleted." only for that, and bytes could still land in this session.
    expect(await s.jobs.cancel(id)).toEqual({ status: 202 });
    expect(s.store.jobs.get(id)).toMatchObject({ state: "cancelled", upload: uploads[0].url });
    expect(s.sessions.size).toBe(1);
    s.tick(DELETE_AFTER_MS);
    expect(await s.jobs.sweep()).toBe(1);
    expect(s.sessions.size).toBe(0);
    expect(s.store.jobs.get(id)!.upload).toBeUndefined();
  });

  it("after it finished: the result is deleted as well", async () => {
    const s = setup();
    const id = await s.uploaded();
    s.patch(id, { state: "done", output: { object: `jobs/${id}/out`, name: "a.pdf", size: 8 } });
    s.objects.set(`jobs/${id}/out`, 8);
    await s.jobs.cancel(id);
    expect(s.objects.size).toBe(0);
    expect((await s.jobs.result(id)).status).toBe(404);
  });

  it("answers 204 for a job that is not there, and twice in a row", async () => {
    const s = setup();
    expect(await s.jobs.cancel(s.id(7))).toEqual({ status: 204 });
    expect(await s.jobs.cancel("not-an-id")).toEqual({ status: 204 });
    const id = await s.uploaded();
    await s.jobs.cancel(id);
    expect(await s.jobs.cancel(id)).toEqual({ status: 204 });
  });
});

describe("sweep (AC-1807): nothing lives past 2 hours", () => {
  it("deletes the files of jobs past 1 h 45 min and nothing younger", async () => {
    const s = setup();
    const old = await s.uploaded("old.docx");
    s.patch(old, { state: "done", output: { object: `jobs/${old}/out`, name: "old.pdf", size: 8 } });
    s.objects.set(`jobs/${old}/out`, 8);
    s.tick(DELETE_AFTER_MS - 60_000);
    const young = await s.uploaded("young.docx");
    s.tick(59_999);
    expect(await s.jobs.sweep()).toBe(0);
    s.tick(1);
    expect(await s.jobs.sweep()).toBe(1);
    expect([...s.objects.keys()]).toEqual([`jobs/${young}/in`]);
    // The finished job keeps its state but has no result any more; it is not swept twice.
    expect(s.store.jobs.get(old)).toMatchObject({ state: "done" });
    expect(s.store.jobs.get(old)!.deleteAt).toBeUndefined();
    expect((await s.jobs.status(old)).status).toBe(404);
    expect(await s.jobs.sweep()).toBe(0);
  });

  it("a job still uploading, queued or working by then is over: files, session and task all removed", async () => {
    const s = setup();
    const abandoned = ((await s.jobs.create(s.request(), ORIGIN)).body as { id: string }).id;
    const waiting = await s.uploaded();
    await s.jobs.start(waiting);
    s.tick(DELETE_AFTER_MS + 1000);
    expect(await s.jobs.sweep()).toBe(2);
    expect(s.objects.size).toBe(0);
    expect(s.sessions.size).toBe(0);
    expect(s.queued.size).toBe(0);
    expect(s.store.jobs.get(abandoned)!.state).toBe("cancelled");
    expect(s.store.jobs.get(waiting)!.state).toBe("cancelled");
  });

  it("a job in flight is stopped before its files go, and leaves the list only after: a late result is never left without a deletion time", async () => {
    const s = setup();
    const id = await s.uploaded();
    await s.jobs.start(id);
    s.patch(id, { state: "working", startedAt: new Date(T0).toISOString() });
    s.tick(DELETE_AFTER_MS);
    const order: string[] = [];
    const move = s.store.move.bind(s.store);
    s.store.move = async (...args) => {
      order.push(args[3]?.includes("deleteAt") ? "off the list" : `to ${String(args[2].state)}`);
      return move(...args);
    };
    vi.mocked(s.files.remove).mockImplementation(async (object) => {
      order.push(`remove ${object.split("/").pop()}`);
      s.objects.delete(object);
    });
    expect(await s.jobs.sweep()).toBe(1);
    expect(order[0]).toBe("to cancelled");
    expect(order.at(-1)).toBe("off the list");
    expect(order).toContain("remove out");
  });

  it("a cancelled job is swept again at its time, in case the worker wrote after the Cancel", async () => {
    const s = setup();
    const id = await s.uploaded();
    await s.jobs.start(id);
    await s.jobs.cancel(id);
    s.objects.set(`jobs/${id}/out`, 8); // the worker finished a moment too late
    s.tick(DELETE_AFTER_MS);
    expect(await s.jobs.sweep()).toBe(1);
    expect(s.objects.size).toBe(0);
  });

  it("one job that cannot be deleted does not stop the others, and stays due", async () => {
    const s = setup();
    const a = await s.uploaded();
    const b = await s.uploaded();
    const remove = s.files.remove;
    s.files.remove = async (object) => {
      if (object.includes(a)) throw new Error("storage down");
      return remove(object);
    };
    s.tick(DELETE_AFTER_MS);
    expect(await s.jobs.sweep()).toBe(1);
    expect(s.store.jobs.get(a)!.deleteAt).toBeDefined();
    expect(s.store.jobs.get(b)!.deleteAt).toBeUndefined();
    expect(s.log).toHaveBeenCalledTimes(1);
  });
});
