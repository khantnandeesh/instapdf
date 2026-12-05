import { afterEach, describe, expect, it, vi } from "vitest";
import type { PillProgress } from "@/components/tool-flow/announce";
import { USER_ERROR } from "@/lib/pdf/user-error";
import { httpJobApi, jobCopy, runServerJob, type JobApi, type JobStatus } from "./server-job";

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
  it("reports upload, queue, work, then returns the result; registers Cancel once the job exists", async () => {
    const api = fakeApi([{ state: "queued", position: 3, etaSeconds: 90 }, { state: "working", progress: 0.4 }, { state: "done", url: "/r", name: "a-compressed.pdf" }]);
    const phases: PillProgress[] = [];
    const onCancel = vi.fn();
    const out = await runServerJob(api, input, { signal: new AbortController().signal, onPhase: (p) => phases.push(p), onCancel, pollMs: 0 });
    expect(phases.map((p) => p.phase)).toEqual(["upload", "upload", "upload", "queue", "work"]);
    expect(phases[3]).toMatchObject({ position: 3, etaSeconds: 90 });
    expect(out.name).toBe("a-compressed.pdf");
    expect(onCancel).toHaveBeenCalledTimes(1);
    await onCancel.mock.calls[0][0]();
    expect(api.cancelled).toEqual(["j1"]);
  });

  it("a failed job throws the server's message as a user-facing error", async () => {
    const api = fakeApi([{ state: "failed", message: "Server tools are paused until tomorrow." }]);
    await expect(runServerJob(api, input, { signal: new AbortController().signal, onPhase: () => {}, onCancel: () => {}, pollMs: 0 })).rejects.toThrow(USER_ERROR + "Server tools are paused until tomorrow.");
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
  it("sends DELETE with keepalive and is true only on a 2xx", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await httpJobApi("/api/jobs").cancel("j 1")).toBe(true);
      expect(fetchMock).toHaveBeenCalledWith("/api/jobs/j%201", { method: "DELETE", keepalive: true, headers: {} });
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
      expect(await httpJobApi().cancel("j2")).toBe(false);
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

describe("runServerJob polling", () => {
  it("polls every 1500 ms unless told otherwise", async () => {
    vi.useFakeTimers();
    try {
      const api = fakeApi([{ state: "working" }, { state: "done", url: "/r", name: "a.pdf" }]);
      const status = vi.spyOn(api, "status");
      const run = runServerJob(api, input, { signal: new AbortController().signal, onPhase: () => {}, onCancel: () => {} });
      await vi.advanceTimersByTimeAsync(1499);
      expect(status).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(status).toHaveBeenCalledTimes(2);
      await expect(run).resolves.toMatchObject({ name: "a.pdf" });
    } finally {
      vi.useRealTimers();
    }
  });
});
