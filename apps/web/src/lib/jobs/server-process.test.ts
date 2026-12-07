import { describe, expect, it, vi } from "vitest";
import { sourceFiles } from "@/components/tool-flow/source-file";
import type { ReadyFile } from "@/components/tool-flow/types";
import type { JobApi, JobInput } from "./server-job";
import { USER_ERROR } from "@/lib/pdf/user-error";
import { hasAcceptedType } from "@/lib/pdf/validation";
import { flowTool } from "@/tools/registry";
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
const run = (file: File, options?: Parameters<typeof serverProcess>[1]) => {
  const { created, api } = fakeApi();
  const job = { onPhase: () => {}, onCancel: () => {} };
  return serverProcess("html-to-pdf", options, { api: () => api, pollMs: 0 })([loaded(file)], new AbortController().signal, () => {}, job).then((out) => ({ out, created }));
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

  it("a file that only looks like an address (a shortcut from a desktop, a file with the address type) is never the job's `address`", async () => {
    // Section 4.4: such a file is a wrong type at the flow's intake, like any file the tool does not take,
    // so it never gets here. If one did, it would go up as a file, which the job API refuses by its type:
    // its text is never sent as an address.
    for (const file of [new File(["[InternetShortcut]\r\nURL=https://example.com/a\r\n"], "Example.URL", { type: "" }), new File(["https://example.com/a"], "example.com-a.url", { type: "text/uri-list" }), new File(["https://example.com/a"], "example.com-a", { type: "text/uri-list" })]) {
      expect(hasAcceptedType(file, flowTool("html-to-pdf").flow.accept), file.name).toBe(false);
      const { created } = await run(file);
      expect(created[0].address, file.name).toBeUndefined();
      expect(created[0].files, file.name).toEqual([{ name: file.name, blob: file }]);
    }
    // The dialog's own file is taken by the flow, whatever it is called: the dialog marks it as it makes it (source-file.ts).
    const own = addressFile("https://example.com/a", "berrypdf.test") as File;
    sourceFiles.set(own, { meta: "Web address", badge: "Web" });
    expect(hasAcceptedType(own, flowTool("html-to-pdf").flow.accept)).toBe(true);
  });

  it("the options are asked for with the source, and may be a lazy part's work (section 4.5)", async () => {
    const options = vi.fn(async ({ address }: { address: boolean }) => ({ from: address ? "address" : "file" }));
    expect((await run(addressFile("https://example.com/", "berrypdf.test") as File, options)).created[0].options).toEqual({ from: "address" });
    expect((await run(new File(["<p>x</p>"], "page.html", { type: "text/html" }), options)).created[0].options).toEqual({ from: "file" });
    expect(options.mock.calls).toEqual([[{ address: true }], [{ address: false }]]);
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
  const attempt = async (file: File, code: string | undefined, load = vi.fn(async () => ({ offerChange, replaceButton: () => null })), withChange = true) => {
    offerChange.mockClear();
    const flow = { current: null };
    const show = vi.fn();
    const error: unknown = await serverProcess("html-to-pdf", undefined, { api: () => failing(code), pollMs: 0, change: withChange ? { load, flow, show } : undefined })([loaded(file)], new AbortController().signal, () => {}, { onPhase: () => {}, onCancel: () => {} }).catch((e: unknown) => e);
    return { error, load, flow, show };
  };
  const way = { label: "Change address", open: () => {} };
  const offerChange = vi.fn<(...asked: unknown[]) => typeof way | undefined>(() => way);
  const address = () => addressFile("https://example.com/", "berrypdf.test") as File;
  const page = () => new File(["<p>x</p>"], "page.html", { type: "text/html" });

  it("asks the source's part for it, with the file, the flow and where to show the dialog, and the failure carries what it gave", async () => {
    for (const code of ["blocked", "unreachable", "too-large"]) {
      const { error, load, flow, show } = await attempt(address(), code);
      expect(load, code).toHaveBeenCalledTimes(1);
      expect(offerChange, code).toHaveBeenCalledTimes(1);
      expect(offerChange.mock.calls[0]).toEqual([[expect.objectContaining({ name: "example.com" })], flow.current, show]);
      expect(error, code).toMatchObject({ message: USER_ERROR + "No.", otherFile: way });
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
    // A part that has no way out for this file leaves "Replace file".
    offerChange.mockReturnValueOnce(undefined);
    expect((await attempt(address(), "blocked")).error).toMatchObject({ otherFile: true });
  });
});

describe("filesComing: the page's sign that a file is on its way, or in (F14 §4)", () => {
  it("wakes the worker, unless server tools are paused; it takes no file and turns none away (section 4.4: a wrong type is the flow's intake's to refuse)", () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-06T11:00:00Z") });
    const fetcher = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetcher);
    filesComing(() => "Server tools are paused");
    expect(fetcher).not.toHaveBeenCalled();
    filesComing(() => true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.parse("2026-12-06T11:05:00Z"));
    filesComing(() => true);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(filesComing.length).toBe(1);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});
