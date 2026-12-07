import { afterEach, describe, expect, it, vi } from "vitest";
import type { PillProgress } from "@/components/tool-flow/announce";
import { USER_ERROR } from "@/lib/pdf/user-error";
import { httpJobApi, jobCopy, pollDelay, runServerJob, SAME_ADDRESS, SAME_FILE, type JobApi, type JobStatus } from "./server-job";

function fakeApi(statuses: JobStatus[]): JobApi & { cancelled: string[] } {
  const cancelled: string[] = [];
  return {
    cancelled,
    async create(_input, onUpload) {
      onUpload(0.5);
      onUpload(1);
      return { id: "j1" };
    },
    async status() {
      return statuses.shift() ?? { state: "working" };
    },
    async result() {
      return new Blob(["%PDF"]);
    },
    async cancel(id) {
      cancelled.push(id);
      return true;
    },
  };
}

const input = { tool: "compress-pdf", files: [{ name: "a.pdf", blob: new Blob(["x"]) }], options: {} };

describe("runServerJob (F25 §6 server phases)", () => {
  it("reports upload, queue, work, then returns the result; registers Cancel once", async () => {
    const api = fakeApi([{ state: "queued", position: 3, etaSeconds: 90 }, { state: "working", progress: 0.4 }, { state: "done", url: "/r", name: "a-compressed.pdf" }]);
    const phases: PillProgress[] = [];
    const onCancel = vi.fn();
    const out = await runServerJob(api, input, { signal: new AbortController().signal, onPhase: (p) => phases.push(p), onCancel, pollMs: 0 });
    expect(phases.map((p) => p.phase)).toEqual(["upload", "upload", "upload", "queue", "work"]);
    expect(phases[3]).toMatchObject({ position: 3, etaSeconds: 90 });
    expect(out.name).toBe("a-compressed.pdf");
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(await onCancel.mock.calls[0][0]()).toBe("Cancelled. Your upload was deleted.");
    expect(api.cancelled).toEqual(["j1"]);
  });

  it("Cancel is registered before the first call and answers in the words to show: deleted only once the job is, and named as what it was (an upload, an address)", async () => {
    // Before the job exists there is nothing to delete, and what is on its way may still land.
    let made!: (job: { id: string }) => void;
    const slow = { ...fakeApi([{ state: "done", url: "/r", name: "a.pdf" }]), cancelled: [] as string[], create: () => new Promise<{ id: string }>((done) => (made = done)) };
    slow.cancel = async (id) => (slow.cancelled.push(id), true);
    const onCancel = vi.fn<(cancel: () => Promise<string>) => void>();
    const run = runServerJob(slow, input, { signal: new AbortController().signal, onPhase: () => {}, onCancel, pollMs: 0 });
    expect(onCancel).toHaveBeenCalledTimes(1);
    const cancel = onCancel.mock.calls[0][0];
    expect(await cancel()).toBe("Cancelled. Anything sent is deleted within 2 hours.");
    expect(slow.cancelled).toEqual([]);
    // Once it exists, the same hook deletes it.
    made({ id: "j9" });
    await run;
    expect(await cancel()).toBe(jobCopy.cancelledUpload);
    expect(slow.cancelled).toEqual(["j9"]);
    // A delete that did not get through: the 2-hour rule, said so.
    const failing = { ...fakeApi([{ state: "done", url: "/r", name: "a.pdf" }]), cancel: async () => false };
    const hook = vi.fn<(cancel: () => Promise<string>) => void>();
    await runServerJob(failing, input, { signal: new AbortController().signal, onPhase: () => {}, onCancel: hook, pollMs: 0 });
    expect(await hook.mock.calls[0][0]()).toBe(jobCopy.cancelledLater);
    // A job made from a web address uploaded nothing: its words name the address.
    const fromAddress = vi.fn<(cancel: () => Promise<string>) => void>();
    const address = fakeApi([{ state: "done", url: "/r", name: "a.pdf" }]);
    await runServerJob(address, { tool: "html-to-pdf", files: [], options: {}, address: "https://example.com/" }, { signal: new AbortController().signal, onPhase: () => {}, onCancel: fromAddress, pollMs: 0 });
    expect(await fromAddress.mock.calls[0][0]()).toBe("Cancelled. The address was deleted.");
    expect(address.cancelled).toEqual(["j1"]);
    // None of them says that nothing is kept: the job's record holds the result's name for a day.
    expect([jobCopy.cancelledUnsent, jobCopy.cancelledUpload, jobCopy.cancelledAddress, jobCopy.cancelledLater]).toEqual([
      "Cancelled. Nothing was sent.",
      "Cancelled. Your upload was deleted.",
      "Cancelled. The address was deleted.",
      "Cancelled. Anything sent is deleted within 2 hours.",
    ]);
  });

  it("a failed job throws the server's message as a user-facing error", async () => {
    const api = fakeApi([{ state: "failed", message: "Server tools are paused until tomorrow." }]);
    await expect(runServerJob(api, input, { signal: new AbortController().signal, onPhase: () => {}, onCancel: () => {}, pollMs: 0 })).rejects.toThrow(USER_ERROR + "Server tools are paused until tomorrow.");
  });

  it("G-6: a failure the same file would meet again says so, and any other does not", async () => {
    const run = (code?: string) =>
      runServerJob(fakeApi([{ state: "failed", message: "No.", ...(code ? { code } : {}) }]), input, { signal: new AbortController().signal, onPhase: () => {}, onCancel: () => {}, pollMs: 0 }).catch((error: unknown) => error);
    for (const code of ["password", "unreadable", "timeout"]) expect(await run(code), code).toMatchObject({ message: USER_ERROR + "No.", otherFile: true });
    for (const code of ["internal", "failed", undefined]) expect(await run(code), String(code)).not.toHaveProperty("otherFile");
    expect(SAME_FILE).toEqual(["password", "unreadable", "timeout", "type", "too-large"]);
  });

  it("f14-html-to-pdf §3.5: a web address that was refused, did not load or is too large asks for another address; one that was slow may be tried again", async () => {
    const fromAddress = { tool: "html-to-pdf", files: [], options: {}, address: "https://example.com/" };
    const run = (code?: string) =>
      runServerJob(fakeApi([{ state: "failed", message: "No.", ...(code ? { code } : {}) }]), fromAddress, { signal: new AbortController().signal, onPhase: () => {}, onCancel: () => {}, pollMs: 0 }).catch((error: unknown) => error);
    for (const code of ["blocked", "unreachable", "too-large"]) expect(await run(code), code).toMatchObject({ message: USER_ERROR + "No.", otherFile: true });
    // `timeout` is a file's own fault (the same file is as slow again) but not an address's; a file's codes mean nothing here.
    for (const code of ["timeout", "internal", "password", "unreadable", undefined]) expect(await run(code), String(code)).not.toHaveProperty("otherFile");
    expect(SAME_ADDRESS).toEqual(["address", "blocked", "unreachable", "too-large"]);
  });

  it("f14-html-to-pdf §3.5: a job from a web address never shows an upload: the tool's own verb until the queue answers", async () => {
    const api: JobApi = { ...fakeApi([{ state: "queued", position: 2 }, { state: "working" }, { state: "done", url: "/r", name: "example.com.pdf" }]), create: async () => ({ id: "j1" }) };
    const phases: PillProgress[] = [];
    const out = await runServerJob(api, { tool: "html-to-pdf", files: [], options: {}, address: "https://example.com/" }, { signal: new AbortController().signal, onPhase: (p) => phases.push(p), onCancel: () => {}, pollMs: 0 });
    expect(phases).toEqual([{ phase: "work" }, { phase: "queue", position: 2, etaSeconds: undefined }, { phase: "work", fraction: undefined }]);
    expect(out.name).toBe("example.com.pdf");
  });

  it("stops polling at once on abort", async () => {
    const api = fakeApi([{ state: "queued", position: 9 }]);
    const ac = new AbortController();
    const run = runServerJob(api, input, { signal: ac.signal, onPhase: (p) => p.phase === "queue" && ac.abort(), onCancel: () => {}, pollMs: 60_000 });
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
  });

  it("polling leaves no abort listener behind on the signal", async () => {
    const api = fakeApi([{ state: "working" }, { state: "working" }, { state: "working" }, { state: "done", url: "/r", name: "a.pdf" }]);
    const ac = new AbortController();
    const add = vi.spyOn(ac.signal, "addEventListener");
    const remove = vi.spyOn(ac.signal, "removeEventListener");
    await runServerJob(api, input, { signal: ac.signal, onPhase: () => {}, onCancel: () => {}, pollMs: 0 });
    expect(add.mock.calls.length).toBe(3);
    expect(remove.mock.calls.length).toBe(add.mock.calls.length);
  });
});

describe("runServerJob when a question to the server fails", () => {
  const done: JobStatus = { state: "done", url: "/r", name: "a.pdf" };
  const run = (api: JobApi) => runServerJob(api, input, { signal: new AbortController().signal, onPhase: () => {}, onCancel: () => {}, pollMs: 0 });

  it("asks again after a dropped connection or a bad answer, and the run goes on", async () => {
    const api = fakeApi([{ state: "working" }, done]);
    const status = api.status.bind(api);
    let n = 0;
    api.status = async (...args) => {
      if (++n === 1) throw new TypeError("Failed to fetch");
      if (n === 3) throw new Error("Status failed (503)");
      return status(...args);
    };
    expect((await run(api)).name).toBe("a.pdf");
    expect(api.cancelled).toEqual([]);
  });

  it("gives up after four failures in a row and deletes the job, so it does not run on with its files kept", async () => {
    const api = fakeApi([done]);
    const status = vi.fn(async () => {
      throw new Error("Status failed (503)");
    });
    api.status = status;
    await expect(run(api)).rejects.toThrow("Status failed (503)");
    expect(status).toHaveBeenCalledTimes(4);
    expect(api.cancelled).toEqual(["j1"]);
  });

  it("what the server said in words is final: no second question, and nothing to delete", async () => {
    const api = fakeApi([done]);
    const status = vi.fn(async () => {
      throw new Error(USER_ERROR + jobCopy.gone);
    });
    api.status = status;
    await expect(run(api)).rejects.toThrow(jobCopy.gone);
    expect(status).toHaveBeenCalledTimes(1);
    expect(api.cancelled).toEqual([]);
  });

  it("a download that fails once is fetched again", async () => {
    const api = fakeApi([done]);
    const result = api.result.bind(api);
    let n = 0;
    api.result = async (...args) => {
      if (++n === 1) throw new Error("Download failed (502)");
      return result(...args);
    };
    expect((await run(api)).name).toBe("a.pdf");
  });
});

describe("httpJobApi.cancel", () => {
  it("sends DELETE with keepalive and is true only on a 204", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await httpJobApi("/api/jobs").cancel("j 1")).toBe(true);
      expect(fetchMock).toHaveBeenCalledWith("/api/jobs/j%201", { method: "DELETE", keepalive: true, headers: {} });
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
      expect(await httpJobApi().cancel("j2")).toBe(false);
      // 202: cancelled, but the server could not end the upload session, so nothing may say "deleted".
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 202 }));
      expect(await httpJobApi().cancel("j4")).toBe(false);
      fetchMock.mockRejectedValueOnce(new TypeError("offline"));
      expect(await httpJobApi().cancel("j3")).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

/** A stand-in for XMLHttpRequest (the unit tests run in Node): records each upload and lets the test end it. */
class FakeXhr {
  static sent: FakeXhr[] = [];
  /** What each new upload does by itself: "ok" answers 200 after two progress events, "hold" waits for the test. */
  static mode: "ok" | "hold" | "fail" | number = "ok";
  method = "";
  url = "";
  status = 0;
  headers: Record<string, string> = {};
  body: Blob | null = null;
  aborted = false;
  upload: { onprogress: ((e: { loaded: number }) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  abort() {
    this.aborted = true;
  }
  send(body: Blob) {
    this.body = body;
    FakeXhr.sent.push(this);
    const mode = FakeXhr.mode;
    if (mode === "hold") return;
    queueMicrotask(() => {
      if (mode === "fail") return this.onerror?.();
      this.upload.onprogress?.({ loaded: body.size / 2 });
      this.upload.onprogress?.({ loaded: body.size });
      this.status = mode === "ok" ? 200 : mode;
      this.onload?.();
    });
  }
}

type Call = { url: string; method: string; body?: unknown; keepalive?: boolean };

/** `fetch` for the job routes: POST /api/jobs answers `created`, start answers `start`, everything is recorded. */
function stubJobRoutes({ created = new Response(JSON.stringify({ id: "j1", uploads: [{ url: "https://bucket.test/u1" }, { url: "https://bucket.test/u2" }] }), { status: 201 }), start = new Response(null, { status: 204 }) } = {}) {
  const calls: Call[] = [];
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      calls.push({ url, method, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined, keepalive: init.keepalive });
      if (init.signal?.aborted) throw new DOMException("Aborted", "AbortError");
      if (method === "POST" && url === "/api/jobs") return created;
      if (method === "POST" && url.endsWith("/start")) return start;
      return new Response(null, { status: 204 });
    }),
  );
  return calls;
}

const twoFiles = {
  tool: "word-to-pdf",
  options: { a: 1 },
  files: [
    { name: "a.docx", blob: new Blob(["x".repeat(30)], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }) },
    { name: "b.rtf", blob: new Blob(["y".repeat(10)]) },
  ],
};
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("httpJobApi.create (F14 §3: create, upload to the bucket, start)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeXhr.sent = [];
    FakeXhr.mode = "ok";
  });

  it("posts the job as JSON, puts each file to its own address as octet-stream, then starts the job", async () => {
    const calls = stubJobRoutes();
    const fractions: number[] = [];
    const out = await httpJobApi().create(twoFiles, (f) => fractions.push(f), new AbortController().signal);
    expect(out).toEqual({ id: "j1" });
    expect(calls[0]).toMatchObject({
      url: "/api/jobs",
      method: "POST",
      body: { tool: "word-to-pdf", options: { a: 1 }, files: [{ name: "a.docx", size: 30, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }, { name: "b.rtf", size: 10, type: "" }] },
    });
    expect(FakeXhr.sent.map((x) => [x.method, x.url, x.headers["Content-Type"], x.body?.size])).toEqual([
      ["PUT", "https://bucket.test/u1", "application/octet-stream", 30],
      ["PUT", "https://bucket.test/u2", "application/octet-stream", 10],
    ]);
    // One fraction across both files, by bytes: 15, 30, 35 and 40 of 40.
    expect(fractions).toEqual([0.375, 0.75, 0.875, 1]);
    expect(calls.slice(1)).toEqual([{ url: "/api/jobs/j1/start", method: "POST", body: undefined, keepalive: undefined }]);
  });

  it("a refusal's message is shown as it is, and nothing is uploaded", async () => {
    const message = "You've reached 6 conversions this hour. Try again at 14:05.";
    stubJobRoutes({ created: new Response(JSON.stringify({ code: "visitor-hour", message, retryAt: "2026-12-04T14:05:00Z" }), { status: 429 }) });
    await expect(httpJobApi().create(twoFiles, () => {}, new AbortController().signal)).rejects.toThrow(USER_ERROR + message);
    expect(FakeXhr.sent).toHaveLength(0);
  });

  it("G-6: a refusal about the file itself (its type, its size) asks for another file; a limit does not", async () => {
    const refused = (code: string, status: number) => {
      stubJobRoutes({ created: new Response(JSON.stringify({ code, message: "No." }), { status }) });
      return httpJobApi().create(twoFiles, () => {}, new AbortController().signal).catch((e: unknown) => e);
    };
    expect(await refused("type", 415)).toMatchObject({ message: USER_ERROR + "No.", otherFile: true });
    expect(await refused("too-large", 413)).toMatchObject({ otherFile: true });
    for (const [code, status] of [["visitor-hour", 429], ["paused", 503], ["invalid", 400]] as const) expect(await refused(code, status), code).not.toHaveProperty("otherFile");
  });

  it("f14-html-to-pdf §3.5: a job from a web address carries `address` in place of `files`, uploads nothing, and is started", async () => {
    const calls = stubJobRoutes({ created: new Response(JSON.stringify({ id: "j1", uploads: [] }), { status: 201 }) });
    const fractions: number[] = [];
    const address = "https://www.example.com/docs/pricing?x=1";
    const out = await httpJobApi().create({ tool: "html-to-pdf", options: { size: "a4" }, files: [], address }, (f) => fractions.push(f), new AbortController().signal);
    expect(out).toEqual({ id: "j1" });
    // Exactly these three: no `files` beside the address.
    expect(calls[0]).toEqual({ url: "/api/jobs", method: "POST", body: { tool: "html-to-pdf", options: { size: "a4" }, address }, keepalive: undefined });
    expect(FakeXhr.sent).toHaveLength(0);
    expect(fractions).toEqual([]);
    expect(calls.slice(1)).toEqual([{ url: "/api/jobs/j1/start", method: "POST", body: undefined, keepalive: undefined }]);
    // The address is in the body of the one call and in no URL of ours.
    for (const call of calls) expect(call.url).not.toContain("example.com");
  });

  it("a file that came along with an address is not sent, even where the answer lists an upload", async () => {
    const calls = stubJobRoutes();
    await httpJobApi().create({ ...twoFiles, address: "https://example.com/" }, () => {}, new AbortController().signal);
    expect(calls[0].body).toEqual({ tool: "word-to-pdf", options: { a: 1 }, address: "https://example.com/" });
    expect(FakeXhr.sent).toHaveLength(0);
  });

  it("an address the job API refuses (`400 address`) asks for another address, in the server's words; a limit does not", async () => {
    const refused = (code: string, status: number) => {
      stubJobRoutes({ created: new Response(JSON.stringify({ code, message: "No." }), { status }) });
      return httpJobApi().create({ tool: "html-to-pdf", options: {}, files: [], address: "https://intranet.example/" }, () => {}, new AbortController().signal).catch((e: unknown) => e);
    };
    expect(await refused("address", 400)).toMatchObject({ message: USER_ERROR + "No.", otherFile: true });
    for (const [code, status] of [["visitor-hour", 429], ["paused", 503], ["invalid", 400], ["type", 415]] as const) expect(await refused(code, status), code).not.toHaveProperty("otherFile");
  });

  it("a refusal with no message is a plain error (the flow shows its own words)", async () => {
    stubJobRoutes({ created: new Response("oops", { status: 500 }) });
    const error = await httpJobApi().create(twoFiles, () => {}, new AbortController().signal).catch((e: Error) => e);
    expect((error as Error).message.startsWith(USER_ERROR)).toBe(false);
  });

  it.each([
    ["the network drops", "fail" as const],
    ["the bucket refuses the bytes", 403],
  ])("when %s mid-upload the job is deleted and the error says what to do", async (_name, mode) => {
    const calls = stubJobRoutes();
    FakeXhr.mode = mode;
    await expect(httpJobApi().create(twoFiles, () => {}, new AbortController().signal)).rejects.toThrow(USER_ERROR + jobCopy.upload);
    await settle();
    expect(calls.filter((c) => c.method === "DELETE")).toEqual([{ url: "/api/jobs/j1", method: "DELETE", body: undefined, keepalive: true }]);
    expect(calls.some((c) => c.url.endsWith("/start"))).toBe(false);
  });

  it("when start is refused the job is deleted and the server's words are shown", async () => {
    const calls = stubJobRoutes({ start: new Response(JSON.stringify({ code: "upload", message: "The upload did not arrive whole. Please try again." }), { status: 409 }) });
    await expect(httpJobApi().create(twoFiles, () => {}, new AbortController().signal)).rejects.toThrow(USER_ERROR + "The upload did not arrive whole. Please try again.");
    await settle();
    expect(calls.filter((c) => c.method === "DELETE").map((c) => c.url)).toEqual(["/api/jobs/j1"]);
  });

  it("abort stops the upload at once, sends nothing more and deletes the job", async () => {
    const calls = stubJobRoutes();
    FakeXhr.mode = "hold";
    const ac = new AbortController();
    const add = vi.spyOn(ac.signal, "addEventListener");
    const remove = vi.spyOn(ac.signal, "removeEventListener");
    const run = httpJobApi().create(twoFiles, () => {}, ac.signal);
    await settle();
    expect(FakeXhr.sent).toHaveLength(1);
    ac.abort();
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
    expect(FakeXhr.sent[0].aborted).toBe(true);
    await settle();
    expect(FakeXhr.sent).toHaveLength(1);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(["POST /api/jobs", "DELETE /api/jobs/j1"]);
    // A finished upload leaves no listener behind either.
    FakeXhr.mode = "ok";
    await httpJobApi().create(twoFiles, () => {}, ac.signal).catch(() => {});
    expect(remove.mock.calls.length).toBeLessThanOrEqual(add.mock.calls.length);
  });

  it("an answer without an upload address for every file deletes the job", async () => {
    const calls = stubJobRoutes({ created: new Response(JSON.stringify({ id: "j1", uploads: [{ url: "https://bucket.test/u1" }] }), { status: 201 }) });
    await expect(httpJobApi().create(twoFiles, () => {}, new AbortController().signal)).rejects.toThrow();
    await settle();
    expect(FakeXhr.sent).toHaveLength(0);
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(1);
  });
});

describe("the browser's key on job calls (Q3 AC-1722)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeXhr.sent = [];
  });

  it("every call to our own routes carries the key, asked for once; the upload to the bucket does not", async () => {
    const seen: [string, string | undefined][] = [];
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit = {}) => {
        seen.push([`${init.method ?? "GET"} ${url}`, (init.headers as Record<string, string>)["X-Browser-Key"]]);
        if (url === "/api/jobs") return new Response(JSON.stringify({ id: "j1", uploads: [{ url: "https://bucket.test/u1" }] }), { status: 201 });
        return url.endsWith("/j1") && !init.method ? new Response(JSON.stringify({ state: "working" })) : new Response(null, { status: 204 });
      }),
    );
    const key = vi.fn(async () => "0123456789abcdef0123456789abcdef");
    const api = httpJobApi("/api/jobs", key);
    const signal = new AbortController().signal;
    await api.create({ ...twoFiles, files: twoFiles.files.slice(0, 1) }, () => {}, signal);
    await api.status("j1", signal);
    await api.result("/api/jobs/j1/result", signal);
    await api.cancel("j1");
    expect(seen).toEqual(["POST /api/jobs", "POST /api/jobs/j1/start", "GET /api/jobs/j1", "GET /api/jobs/j1/result", "DELETE /api/jobs/j1"].map((call) => [call, "0123456789abcdef0123456789abcdef"]));
    expect(key).toHaveBeenCalledTimes(1);
    expect(FakeXhr.sent[0].headers).toEqual({ "Content-Type": "application/octet-stream" });
  });

  it("without a key (it could not be made, or making it failed) the job goes on, with no header", async () => {
    for (const key of [async () => null, async () => Promise.reject(new Error("blocked"))]) {
      const fetchMock = vi.fn(async (...[]: [string, RequestInit?]) => new Response(JSON.stringify({ state: "working" })));
      vi.stubGlobal("fetch", fetchMock);
      expect(await httpJobApi("/api/jobs", key).status("j1", new AbortController().signal)).toEqual({ state: "working" });
      expect(fetchMock.mock.calls[0][1]?.headers).toEqual({});
    }
  });
});

describe("httpJobApi.status and result", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("404 means the job is gone: a clear user-facing error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    await expect(httpJobApi().status("j1", new AbortController().signal)).rejects.toThrow(USER_ERROR + jobCopy.gone);
    await expect(httpJobApi().result("/api/jobs/j1/result", new AbortController().signal)).rejects.toThrow(USER_ERROR + jobCopy.gone);
  });

  it("any other failure is a plain error, and a good answer is passed on", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    const error = await httpJobApi().status("j1", new AbortController().signal).catch((e: Error) => e);
    expect((error as Error).message).toBe("Status failed (500)");
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ state: "queued", position: 3, etaSeconds: 60 })));
    expect(await httpJobApi().status("j 1", new AbortController().signal)).toEqual({ state: "queued", position: 3, etaSeconds: 60 });
    expect(fetchMock.mock.lastCall).toEqual(["/api/jobs/j%201", expect.objectContaining({ cache: "no-store" })]);
  });
});

describe("runServerJob polling (key checks G-4)", () => {
  const timed = async (statuses: JobStatus[], until: number, pollMs?: number) => {
    vi.useFakeTimers();
    try {
      const api = fakeApi(statuses);
      const at: number[] = [];
      const start = Date.now();
      vi.spyOn(api, "status").mockImplementation(async () => (at.push(Date.now() - start), statuses.shift() ?? { state: "working" }));
      const ac = new AbortController();
      const run = runServerJob(api, input, { signal: ac.signal, onPhase: () => {}, onCancel: () => {}, pollMs }).catch(() => {});
      await vi.advanceTimersByTimeAsync(until);
      ac.abort();
      await run;
      return at;
    } finally {
      vi.useRealTimers();
    }
  };

  it("the delay: the full interval behind others; first in line or working, a quarter of it, then an eighth of the time so far, never more than the interval", () => {
    expect(pollDelay({ state: "queued", position: 2 }, 0, 1500)).toBe(1500);
    expect(pollDelay({ state: "queued", position: 40 }, 90_000, 1500)).toBe(1500);
    for (const s of [{ state: "queued", position: 1 }, { state: "working" }] as JobStatus[]) {
      expect(pollDelay(s, 0, 1500)).toBe(375);
      expect(pollDelay(s, 3000, 1500)).toBe(375);
      expect(pollDelay(s, 6000, 1500)).toBe(750);
      expect(pollDelay(s, 12_000, 1500)).toBe(1500);
      expect(pollDelay(s, 600_000, 1500)).toBe(1500);
    }
  });

  it("a conversion is asked about every 375 ms at first, so its end is seen within that, not within 1500 ms", async () => {
    const at = await timed([{ state: "working" }], 3000);
    expect(at).toEqual([0, 375, 750, 1125, 1500, 1875, 2250, 2625, 3000]);
  });

  it("the quick calls back off to one every 1500 ms: a 2 minute conversion costs 11 more calls than before, not 240", async () => {
    const at = await timed([{ state: "working" }], 120_000);
    const gaps = at.slice(1).map((t, i) => t - at[i]);
    expect(gaps.every((gap, i) => i === 0 || gap >= gaps[i - 1])).toBe(true);
    expect(gaps.at(-1)).toBe(1500);
    expect(at.length - (1 + 120_000 / 1500)).toBe(11);
  });

  it("waiting behind others is asked about every 1500 ms, as before; reaching the front, and then the worker, each start the quick calls afresh", async () => {
    const behind = Array.from({ length: 5 }, (): JobStatus => ({ state: "queued", position: 3 }));
    const front = Array.from({ length: 3 }, (): JobStatus => ({ state: "queued", position: 1 }));
    const at = await timed([...behind, ...front, { state: "working" }, { state: "working" }], 7500 + 375 * 4);
    expect(at).toEqual([0, 1500, 3000, 4500, 6000, 7500, 7875, 8250, 8625, 9000]);
  });

  it("a caller's own interval scales the quick calls with it", async () => {
    expect(await timed([{ state: "working" }], 400, 400)).toEqual([0, 100, 200, 300, 400]);
  });
});
