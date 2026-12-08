import { unzipSync } from "fflate";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { USER_ERROR } from "@/lib/pdf/user-error";

/**
 * The page side of the conversion, with the worker and pdf.js stood in for: what `pdfsToWord`
 * hands the tool page for one file, for several, for scans, and when something goes wrong.
 */
const state = vi.hoisted(() => ({
  calls: [] as { op: string; layout?: string; password?: string }[],
  disposed: 0,
  /** Per file, in order: what the worker's "word" call answers, or the failure "open" rejects with. */
  files: [] as { pages: number; scanPages?: number; check?: { ok: boolean; reason?: string }; openFails?: string; unopenable?: boolean }[],
  at: -1,
  onPage: null as null | (() => void),
}));

vi.mock("./office-client", () => {
  class OfficeError extends Error {
    constructor(readonly failure: { kind: string; message: string }) {
      super(failure.kind);
    }
  }
  return {
    OfficeError,
    warmOffice: () => {},
    disposeOffice: () => void state.disposed++,
    callOffice: async (call: { op: string; layout?: string; password?: string }) => {
      state.calls.push({ op: call.op, layout: call.layout, password: call.password });
      const file = state.files[state.at];
      if (call.op === "open") {
        if (file.openFails) throw new OfficeError({ kind: file.openFails, message: file.openFails });
        return { op: "open", pageCount: file.pages };
      }
      if (call.op === "page") return { op: "page", held: [] };
      if (call.op === "backdropPdf") return { op: "backdropPdf", bytes: null, pages: [] };
      if (call.op === "word") return { op: "word", bytes: new Uint8Array([80, 75, 3, 4, state.at]), pageCount: file.pages, scanPages: file.scanPages ?? 0, check: file.check ?? { ok: true } };
      return { op: call.op };
    },
  };
});
vi.mock("@/lib/pdf/pdfjs", () => ({
  warmPlainImages: () => {},
  loadPdfjs: async () => ({ OPS: {} }),
  openPdf: async () => {
    state.at++;
    const file = state.files[state.at];
    if (file.unopenable) return { ok: false, reason: "invalid" };
    return { ok: true, pdf: { task: { destroy: async () => {} }, doc: { numPages: file.pages, getPage: async () => ({ cleanup: () => {} }) } } };
  },
}));
vi.mock("./page-read", () => ({
  readPage: async (_page: unknown, _ops: unknown, index: number) => {
    state.onPage?.();
    return { index, width: 595, height: 842, graphics: { placements: [], rules: [], drawn: false }, links: [], images: [] };
  },
}));

import { DOCX_MIME, pdfsToWord } from "./word";

const source = (name: string, password?: string) => ({ name, source: new Blob([new Uint8Array([37, 80, 68, 70])]), password });
const run = (names: string[], layout: "exact" | "flow" = "flow", signal = new AbortController().signal, onProgress: (f: number) => void = () => {}) => pdfsToWord(names.map((n) => source(n)), { layout }, signal, onProgress);

beforeEach(() => {
  state.calls = [];
  state.disposed = 0;
  state.files = [];
  state.at = -1;
  state.onPage = null;
});

describe("pdfsToWord (spec f14-pdf-to-office.md §1; AC-1904)", () => {
  it("hands one PDF back as one .docx named after it, with its page count (AC-1904)", async () => {
    state.files = [{ pages: 3 }];
    const progress: number[] = [];
    const out = await run(["Annual report.pdf"], "flow", undefined, (f) => progress.push(f));
    expect(out).toMatchObject({ name: "Annual report.docx", type: DOCX_MIME, pageCount: 3, wasEncrypted: false });
    expect(out.type).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(out.blob.type).toBe(DOCX_MIME);
    expect(out.size).toBe(5);
    expect(out.warnings).toBeUndefined();
    expect(state.calls.map((c) => c.op)).toEqual(["open", "page", "page", "page", "word", "close"]);
    expect(state.calls.find((c) => c.op === "word")!.layout).toBe("flow");
    // Progress only climbs, and ends at 1.
    expect(progress.length).toBeGreaterThan(3);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress);
    expect(progress[progress.length - 1]).toBe(1);
  });

  it("passes the layout and the file's password on", async () => {
    state.files = [{ pages: 1 }];
    await pdfsToWord([source("locked.pdf", "pw")], { layout: "exact" }, new AbortController().signal, () => {});
    expect(state.calls.find((c) => c.op === "open")!.password).toBe("pw");
    expect(state.calls.find((c) => c.op === "word")!.layout).toBe("exact");
    expect(state.calls.map((c) => c.op)).toContain("backdropPdf");
  });

  it("hands several PDFs back as one ZIP of .docx files with names that do not clash (AC-1904)", async () => {
    state.files = [{ pages: 1 }, { pages: 4 }, { pages: 2 }];
    const out = await run(["a.pdf", "b.pdf", "a.pdf"]);
    expect(out).toMatchObject({ name: "berrypdf-word.zip", type: "application/zip", lead: "3 documents" });
    expect(out.entries).toEqual([
      { name: "a.docx", pageCount: 1, detail: "1 page" },
      { name: "b.docx", pageCount: 4, detail: "4 pages" },
      { name: expect.stringMatching(/^a.+\.docx$/), pageCount: 2, detail: "2 pages" },
    ]);
    const files = unzipSync(new Uint8Array(await out.blob.arrayBuffer()));
    expect(Object.keys(files)).toEqual(out.entries!.map((e) => e.name));
    expect([...files["b.docx"]]).toEqual([80, 75, 3, 4, 1]);
  });

  it("says which files were scans and went in as pictures (spec §1 Scanned pages)", async () => {
    state.files = [{ pages: 2, scanPages: 2 }, { pages: 5, scanPages: 1 }, { pages: 5, scanPages: 3 }, { pages: 1 }];
    const out = await run(["scan.pdf", "mixed.pdf", "more.pdf", "text.pdf"]);
    expect(out.warnings).toEqual([
      "scan.docx: the pages are scans, so they went in as pictures. Run OCR first to get text you can edit.",
      "mixed.docx: 1 page is a scan and went in as a picture.",
      "more.docx: 3 pages are scans and went in as pictures.",
    ]);
  });

  it("hands out nothing when the read-back check fails, and says the fault is ours (AC-1911)", async () => {
    state.files = [{ pages: 1 }, { pages: 1, check: { ok: false, reason: "text-differs" } }];
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(run(["good.pdf", "bad.pdf"])).rejects.toThrow(`${USER_ERROR}We could not make a sound Word file from bad.pdf. That is a fault on our side, not in your file. Try the other layout.`);
    expect(logged).toHaveBeenCalledWith("[office] read-back check failed: text-differs");
    logged.mockRestore();
  });

  it("names the file that cannot be read (damaged, or its password is missing)", async () => {
    for (const file of [{ pages: 1, unopenable: true }, { pages: 1, openFails: "parse" }, { pages: 1, openFails: "encrypted" }]) {
      state.files = [file];
      state.at = -1;
      await expect(run(["broken.pdf"])).rejects.toThrow(`${USER_ERROR}broken.pdf could not be read.`);
    }
  });

  it("says a file is too large for the device when memory runs out, and stops the worker", async () => {
    state.files = [{ pages: 1, openFails: "memory" }];
    await expect(run(["huge.pdf"])).rejects.toThrow(`${USER_ERROR}This file is too large to convert on this device. Split it and convert the parts.`);
    expect(state.disposed).toBe(1);
  });

  it("asks for a file when there is none", async () => {
    await expect(run([])).rejects.toThrow(`${USER_ERROR}Add a PDF to convert.`);
  });

  it("stops with an AbortError when cancelled, before and during the run", async () => {
    state.files = [{ pages: 5 }];
    const before = new AbortController();
    before.abort();
    await expect(run(["a.pdf"], "flow", before.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(state.calls).toEqual([]);

    state.at = -1;
    const during = new AbortController();
    let pages = 0;
    state.onPage = () => {
      if (++pages === 2) during.abort();
    };
    await expect(run(["a.pdf"], "flow", during.signal)).rejects.toMatchObject({ name: "AbortError" });
    // Cancelling terminates the worker; no document is written.
    expect(state.disposed).toBeGreaterThan(0);
    expect(state.calls.map((c) => c.op)).not.toContain("word");
  });
});
