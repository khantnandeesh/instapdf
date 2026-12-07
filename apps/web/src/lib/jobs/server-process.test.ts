import { describe, expect, it, vi } from "vitest";
import type { ReadyFile } from "@/components/tool-flow/types";
import type { JobApi, JobInput } from "./server-job";
import { USER_ERROR } from "@/lib/pdf/user-error";
import { addressFile } from "./address-file";
import { filesComing, serverProcess } from "./server-process";

// The page count is pdf.js's work in a browser; here the result is counted as unknown.
vi.mock("@/lib/pdf/pdfjs", () => ({ openPdf: async () => ({ ok: false }) }));

/** A job API that takes one job, keeps what it was asked and hands back a PDF. */
function fakeApi() {
  const created: JobInput[] = [];
  const api: JobApi = {
    async create(input) {
      created.push(input);
      return { id: "j1" };
    },
    status: async () => ({ state: "done", url: "/r", name: "out.pdf" }),
    result: async () => new Blob(["%PDF"], { type: "application/pdf" }),
    cancel: async () => true,
  };
  return { created, api };
}

const loaded = (file: File) => ({ id: "f1", name: file.name, size: file.size, source: file }) as unknown as ReadyFile;
const run = (file: File, options?: () => Record<string, unknown>) => {
  const { created, api } = fakeApi();
  const job = { onPhase: () => {}, onCancel: () => {} };
  return serverProcess("html-to-pdf", options, { api: () => api, pollMs: 0, wrongType: (name) => `${name} isn't an HTML file.` })([loaded(file)], new AbortController().signal, () => {}, job).then((out) => ({ out, created }));
};

describe("serverProcess: what a server tool's run sends (F14, f14-html-to-pdf §3.5)", () => {
  it("a picked or pasted file is the job's one file, with the options as they stand", async () => {
    const file = new File(["<p>x</p>"], "pasted.html", { type: "text/html" });
    const { out, created } = await run(file, () => ({ size: "a3" }));
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ tool: "html-to-pdf", options: { size: "a3" }, files: [{ name: "pasted.html", blob: file }] });
    expect(created[0].address).toBeUndefined();
    expect(out).toMatchObject({ name: "out.pdf", type: "application/pdf", lead: "PDF" });
  });

  it("a web address in the flow is sent as the job's `address`, with the same options and no file", async () => {
    const file = addressFile("https://www.example.com/docs/pricing?x=1", "berrypdf.test") as File;
    const { created } = await run(file, () => ({ size: "letter" }));
    expect(created[0]).toEqual({ tool: "html-to-pdf", options: { size: "letter" }, files: [], address: "https://www.example.com/docs/pricing?x=1" });
  });

  it("a file that only looks like an address (a shortcut from a desktop, a file with the address type) is refused before any call, whether or not the page took it out first", async () => {
    // The ordering where `filesComing` never ran (its part was held, or failed to load) and Convert is pressed:
    // nothing is created, not even with the file's name and size, and the failure offers another file.
    const wrongType = (name: string) => `${name} isn't an HTML file.`;
    for (const file of [new File(["[InternetShortcut]\r\nURL=https://example.com/a\r\n"], "Example.URL", { type: "" }), new File(["https://example.com/a"], "example.com-a.url", { type: "text/uri-list" })]) {
      const { created, api } = fakeApi();
      const calls = vi.fn();
      const watched: JobApi = { create: (...a) => (calls(), api.create(...a)), status: (...a) => (calls(), api.status(...a)), result: (...a) => (calls(), api.result(...a)), cancel: (...a) => (calls(), api.cancel(...a)) };
      const load = vi.fn(async () => ({ offerChange: vi.fn(async () => {}) }));
      const error: unknown = await serverProcess("html-to-pdf", undefined, { api: () => watched, pollMs: 0, wrongType, change: { load, flow: { current: null }, show: vi.fn() } })([loaded(file)], new AbortController().signal, () => {}, { onPhase: () => {}, onCancel: () => {} }).catch((e: unknown) => e);
      expect(error, file.type).toMatchObject({ message: `${USER_ERROR}${file.name} isn't an HTML file.`, otherFile: true });
      expect(created, file.type).toEqual([]);
      expect(calls, file.type).not.toHaveBeenCalled();
      // It is a file's failure ("Replace file"), not an address's: the dialog is not offered.
      expect(load).not.toHaveBeenCalled();
    }
    // The dialog's own file and an ordinary file go through with the same words set.
    expect((await run(new File(["<p>x</p>"], "page.html", { type: "text/html" }))).created).toHaveLength(1);
  });

  it("a cancel before the job client has made its first call says nothing was sent", async () => {
    const hooks: (() => Promise<string>)[] = [];
    const { api } = fakeApi();
    await serverProcess("html-to-pdf", undefined, { api: () => api, pollMs: 0 })([loaded(addressFile("https://example.com/", "berrypdf.test") as File)], new AbortController().signal, () => {}, { onPhase: () => {}, onCancel: (hook) => void hooks.push(hook) });
    // The run's own hook first, then the job client's in its place.
    expect(hooks).toHaveLength(2);
    expect(await hooks[0]()).toBe("Cancelled. Nothing was sent.");
    expect(await hooks[1]()).toBe("Cancelled. The address was deleted.");
  });

  it("an address is sent as the dialog made it, in its parsed form", async () => {
    const { created } = await run(addressFile("HTTPS://Example.COM:443/a", "berrypdf.test") as File);
    expect(created[0]).toMatchObject({ files: [], address: "https://example.com/a" });
  });
});

describe("serverProcess: after a failure the same address would meet again, the source offers its own way out (§3.5 Change address)", () => {
  const failing = (code?: string): JobApi => ({ ...fakeApi().api, status: async () => ({ state: "failed", message: "No.", ...(code ? { code } : {}) }) });
  const attempt = async (file: File, code: string | undefined, load = vi.fn(async () => ({ offerChange })), withChange = true) => {
    offerChange.mockClear();
    const flow = { current: null };
    const show = vi.fn();
    const error: unknown = await serverProcess("html-to-pdf", undefined, { api: () => failing(code), pollMs: 0, change: withChange ? { load, flow, show } : undefined })([loaded(file)], new AbortController().signal, () => {}, { onPhase: () => {}, onCancel: () => {} }).catch((e: unknown) => e);
    return { error, load, flow, show };
  };
  const offerChange = vi.fn(async () => {});
  const address = () => addressFile("https://example.com/", "berrypdf.test") as File;
  const page = () => new File(["<p>x</p>"], "page.html", { type: "text/html" });

  it("asks the source's part for it, with the failure, the file, the flow and where to show the dialog", async () => {
    for (const code of ["blocked", "unreachable", "too-large"]) {
      const { error, load, flow, show } = await attempt(address(), code);
      expect(load, code).toHaveBeenCalledTimes(1);
      expect(offerChange, code).toHaveBeenCalledTimes(1);
      expect(offerChange.mock.calls[0]).toEqual([error, [expect.objectContaining({ name: "example.com.url" })], flow.current, show]);
      expect(error, code).toMatchObject({ message: USER_ERROR + "No.", otherFile: true });
    }
  });

  it("does not for a failure a second try may get past, for a file, or for a tool without such a source", async () => {
    for (const code of ["timeout", "internal", undefined]) expect((await attempt(address(), code)).load, String(code)).not.toHaveBeenCalled();
    // A file's own failure keeps "Replace file".
    const file = await attempt(page(), "unreadable");
    expect(file.load).not.toHaveBeenCalled();
    expect(file.error).toMatchObject({ otherFile: true });
    expect((await attempt(address(), "blocked", undefined, false)).error).toMatchObject({ otherFile: true });
  });

  it("a part that does not arrive leaves the failure as it was, and a file that is no address of ours never asks for it", async () => {
    const lost = await attempt(
      address(),
      "blocked",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    expect(lost.error).toMatchObject({ message: USER_ERROR + "No.", otherFile: true });
    const shortcut = await attempt(new File(["URL=http://10.0.0.1/"], "x.url", { type: "" }), "blocked");
    expect(shortcut.load).not.toHaveBeenCalled();
  });
});

describe("filesComing: the page's sign that a file is on its way, or in (F14 §4, f14-html-to-pdf §3.5)", () => {
  const wrongType = (name: string) => `${name} isn't an HTML file.`;
  const flow = () => ({ removeFiles: vi.fn(), pushNotice: vi.fn(() => "n1") });
  /** A fetch that counts the wakes sent. */
  const waking = () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetcher);
    return fetcher;
  };
  const entry = (file: File, id = "f1") => ({ id, name: file.name, source: file });

  it("a `.url` shortcut that was picked or dropped is taken out again and told as a wrong type, and nobody is woken for it", () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-06T10:00:00Z") });
    const fetcher = waking();
    for (const [i, file] of [new File(["[InternetShortcut]\r\nURL=https://example.com/a\r\n"], "Example site.url", { type: "" }), new File(["https://example.com/a"], "TYPED.URL", { type: "text/uri-list" })].entries()) {
      const f = flow();
      filesComing(() => true, [entry(file, `f${i}`)], f, wrongType);
      // A task later, so a run that is due at the same moment refuses it first (below).
      expect(f.removeFiles).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(f.removeFiles).toHaveBeenCalledWith([`f${i}`]);
      expect(f.pushNotice).toHaveBeenCalledWith({ tone: "danger", title: `${file.name} isn't an HTML file.` });
    }
    expect(fetcher).not.toHaveBeenCalled();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("this part arriving with Convert already pressed: the run refuses the file in words, and it is not taken out from under that failure", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-06T10:30:00Z") });
    const fetcher = waking();
    const file = new File(["[InternetShortcut]\r\nURL=https://example.com/a\r\n"], "Example site.url", { type: "" });
    const f = flow();
    const { created, api } = fakeApi();
    // Both were waiting for the part: the page's sign is answered first, the run right after it.
    filesComing(() => true, [entry(file)], f, wrongType);
    const error: unknown = await serverProcess("html-to-pdf", undefined, { api: () => api, pollMs: 0, wrongType })([loaded(file)], new AbortController().signal, () => {}, { onPhase: () => {}, onCancel: () => {} }).catch((e: unknown) => e);
    expect(error).toMatchObject({ message: `${USER_ERROR}Example site.url isn't an HTML file.`, otherFile: true });
    vi.runAllTimers();
    expect(f.removeFiles).not.toHaveBeenCalled();
    expect(f.pushNotice).not.toHaveBeenCalled();
    expect(created).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("the address dialog's own file and an ordinary file stay, and the worker is woken unless server tools are paused", () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-06T11:00:00Z") });
    const fetcher = waking();
    const f = flow();
    filesComing(() => "Server tools are paused", [entry(addressFile("https://example.com/", "berrypdf.test") as File)], f, wrongType);
    expect(fetcher).not.toHaveBeenCalled();
    filesComing(() => true, [entry(addressFile("https://example.com/", "berrypdf.test") as File)], f, wrongType);
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.parse("2026-12-06T11:05:00Z"));
    filesComing(() => true, [entry(new File(["<p>x</p>"], "page.html", { type: "text/html" }))], f, wrongType);
    expect(fetcher).toHaveBeenCalledTimes(2);
    // A sign alone (a chooser opened, a drag came in): a wake and nothing else.
    vi.setSystemTime(Date.parse("2026-12-06T11:10:00Z"));
    filesComing(() => true);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(f.removeFiles).not.toHaveBeenCalled();
    expect(f.pushNotice).not.toHaveBeenCalled();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});
