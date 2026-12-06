import { describe, expect, it, vi } from "vitest";
import type { ReadyFile } from "@/components/tool-flow/types";
import type { JobApi, JobInput } from "./server-job";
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
});
