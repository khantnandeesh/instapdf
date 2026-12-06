import { describe, expect, it, vi } from "vitest";
import type { ReadyFile } from "@/components/tool-flow/types";
import type { JobApi, JobInput } from "./server-job";
import { ADDRESS_WORDS } from "@/lib/net/public-address";
import { USER_ERROR } from "@/lib/pdf/user-error";
import { addressFile } from "./address-file";
import { serverProcess } from "./server-process";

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

  it("an internet shortcut dropped on the page is sent as the address it holds, never uploaded", async () => {
    const shortcut = new File(["[InternetShortcut]\r\nURL=https://example.com/a\r\n"], "Example.url", { type: "" });
    const { created } = await run(shortcut);
    expect(created[0]).toMatchObject({ files: [], address: "https://example.com/a" });
  });

  it("what a shortcut holds is checked before it is sent: a private address, another scheme or no address at all makes no job and asks for another address", async () => {
    const holding = (text: string) => new File([text], "Router.url", { type: "" });
    for (const [text, words] of [
      ["[InternetShortcut]\r\nURL=http://192.168.1.1/admin\r\n", ADDRESS_WORDS.refused],
      ["[InternetShortcut]\r\nURL=file:///C:/Users/me/secret.html\r\n", ADDRESS_WORDS.invalid],
      ["<!doctype html><title>Not a shortcut</title>", ADDRESS_WORDS.invalid],
      ["", ADDRESS_WORDS.empty],
    ] as const) {
      const { created, api } = fakeApi();
      const error: unknown = await serverProcess("html-to-pdf", undefined, { api: () => api, pollMs: 0 })([loaded(holding(text))], new AbortController().signal, () => {}, { onPhase: () => {}, onCancel: () => {} }).catch((e: unknown) => e);
      expect(error, text).toMatchObject({ message: USER_ERROR + words, otherFile: true });
      expect(created, text).toEqual([]);
    }
  });

  it("an address is sent in its parsed form, and a large file that only has the name is never read whole", async () => {
    const { created } = await run(new File(["[InternetShortcut]\r\nURL=HTTPS://Example.COM/a b\r\n"], "Example.url", { type: "" })).catch(() => ({ created: [] as JobInput[] }));
    expect(created).toEqual([]);
    const tidy = await run(new File(["[InternetShortcut]\r\nURL=HTTPS://Example.COM:443/a\r\n"], "Example.url", { type: "" }));
    expect(tidy.created[0].address).toBe("https://example.com/a");
    const big = new File(["x".repeat(64 * 1024), "\nURL=https://example.com/late\n"], "big.url", { type: "" });
    const slice = vi.spyOn(big, "slice");
    await run(big).catch(() => undefined);
    expect(slice).toHaveBeenCalledWith(0, 16 * 1024);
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

  it("a shortcut refused before it was sent offers it too, and a part that does not arrive leaves the failure as it was", async () => {
    const refused = await attempt(new File(["URL=http://10.0.0.1/"], "x.url", { type: "" }), undefined);
    expect(refused.load).toHaveBeenCalledTimes(1);
    expect(refused.error).toMatchObject({ message: USER_ERROR + ADDRESS_WORDS.refused, otherFile: true });
    const lost = await attempt(
      address(),
      "blocked",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    expect(lost.error).toMatchObject({ message: USER_ERROR + "No.", otherFile: true });
  });
});
