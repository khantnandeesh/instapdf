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
  files: [] as { pages: number; scanPages?: number; /** Pages whose backdrop the worker found missing, and pages it scaled to fit Word. */ lostBackdrops?: number; scaledPages?: number; check?: { ok: boolean; reason?: string }; openFails?: string; unopenable?: boolean; /** What pdf.js answers for a protected file it did not open. */ locked?: "needPassword" | "wrongPassword" }[],
  at: -1,
  onPage: null as null | (() => void),
  /** Pages the worker asks a backdrop for, and what happened while they were drawn, in order. */
  backdropPages: [] as number[],
  /** The PDF the backdrops are drawn from does not open. */
  strippedFails: false,
  log: [] as string[],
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
      if (call.op === "backdropPdf") return state.backdropPages.length ? { op: "backdropPdf", bytes: new Uint8Array([37, 80, 68, 70]), pages: state.backdropPages } : { op: "backdropPdf", bytes: null, pages: [] };
      if (call.op === "backdrop") state.log.push(`sent ${(call as unknown as { index: number }).index}`);
      if (call.op === "word") return { op: "word", bytes: new Uint8Array([80, 75, 3, 4, state.at]), pageCount: file.pages, scanPages: file.scanPages ?? 0, lostBackdrops: file.lostBackdrops ?? 0, scaledPages: file.scaledPages ?? 0, check: file.check ?? { ok: true } };
      return { op: call.op };
    },
  };
});
vi.mock("@/lib/pdf/pdfjs", () => ({
  warmPlainImages: () => {},
  loadPdfjs: async () => ({ OPS: {} }),
  openPdf: async (_bytes: Uint8Array, _password?: string, options?: object) => {
    // The second opening of a file is the PDF its backdrops are drawn from.
    if (!options && state.strippedFails) return { ok: false, reason: "corrupt" };
    if (!options) return { ok: true, pdf: { task: { destroy: async () => {} }, doc: { numPages: 9, getPage: async () => ({ cleanup: () => {} }) } } };
    state.at++;
    const file = state.files[state.at];
    if (file.unopenable) return { ok: false, reason: "corrupt" };
    if (file.locked) return { ok: false, reason: file.locked };
    return { ok: true, pdf: { task: { destroy: async () => {} }, doc: { numPages: file.pages, getPage: async () => ({ cleanup: () => {} }) } } };
  },
}));
vi.mock("@/lib/pdf/page-images", () => ({
  canvasBlob: async () => new Blob([new Uint8Array(4)], { type: "image/png" }),
  drawPage: async () => {
    state.log.push("draw");
    return { canvas: { width: 2, height: 2 }, blob: new Blob([new Uint8Array(4)], { type: "image/png" }) };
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
  state.backdropPages = [];
  state.strippedFails = false;
  state.log = [];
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
    // The worker is asked which pages need a backdrop in either layout (flowing text: the pages it keeps as they are).
    expect(state.calls.map((c) => c.op)).toEqual(["open", "page", "page", "page", "backdropPdf", "word", "close"]);
    expect(state.calls.find((c) => c.op === "backdropPdf")!.layout).toBe("flow");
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

  it("gives the page's thread back between two backdrops, so a click is not kept waiting for the whole file (AC-1926)", async () => {
    state.files = [{ pages: 3 }];
    state.backdropPages = [0, 1, 2];
    // A task of the page's own (a click handler, a frame) queued while the backdrops are drawn.
    const ticker = setInterval(() => state.log.push("page turn"), 0);
    try {
      await run(["drawn.pdf"], "exact");
    } finally {
      clearInterval(ticker);
    }
    const drawn = state.log.filter((x) => x !== "page turn");
    expect(drawn).toEqual(["draw", "sent 0", "draw", "sent 1", "draw", "sent 2"]);
    // Between the end of one page and the start of the next, the page's own tasks ran.
    for (const k of [0, 1]) {
      const between = state.log.slice(state.log.indexOf(`sent ${k}`), state.log.indexOf(`sent ${k + 1}`));
      expect(between.slice(0, between.lastIndexOf("draw"))).toContain("page turn");
    }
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

  it("says so when a page's drawings could not be kept: the PDF they are drawn from did not open, or could not be made (AC-1933)", async () => {
    // The worker made the PDF without text, and pdf.js does not open it: no backdrop is drawn or sent.
    state.files = [{ pages: 3, lostBackdrops: 2 }];
    state.backdropPages = [0, 2];
    state.strippedFails = true;
    const one = await run(["plan.pdf"], "exact");
    expect(state.log).toEqual([]);
    expect(one).toMatchObject({ name: "plan.docx", pageCount: 3 });
    expect(one.warnings).toEqual(["plan.docx: the lines, shapes and shading on 2 pages could not be kept. The text is all there."]);
    // The worker could not make that PDF at all (it answers with none), and says how many pages are without their drawing.
    state.at = -1;
    state.files = [{ pages: 1, lostBackdrops: 1 }, { pages: 4 }];
    state.backdropPages = [];
    state.strippedFails = false;
    const two = await run(["chart.pdf", "text.pdf"], "exact");
    expect(two.warnings).toEqual(["chart.docx: the lines, shapes and shading on 1 page could not be kept. The text is all there."]);
    // Nothing is said when every backdrop went in.
    state.at = -1;
    state.files = [{ pages: 2 }];
    state.backdropPages = [0, 1];
    expect((await run(["fine.pdf"], "exact")).warnings).toBeUndefined();
  });

  it("says so when a page was larger than Word allows and was made smaller (AC-1934)", async () => {
    state.files = [{ pages: 1, scaledPages: 1 }, { pages: 6, scaledPages: 4, scanPages: 6 }];
    const out = await run(["poster.pdf", "plans.pdf"], "exact");
    expect(out.warnings).toEqual([
      "plans.docx: the pages are scans, so they went in as pictures. Run OCR first to get text you can edit.",
      "poster.docx: 1 page is larger than Word allows (22 inches) and was made smaller to fit.",
      "plans.docx: 4 pages are larger than Word allows (22 inches) and were made smaller to fit.",
    ]);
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

  it("names the file that cannot be read (damaged)", async () => {
    for (const file of [{ pages: 1, unopenable: true }, { pages: 1, openFails: "parse" }]) {
      state.files = [file];
      state.at = -1;
      await expect(run(["broken.pdf"])).rejects.toThrow(`${USER_ERROR}broken.pdf could not be read.`);
    }
  });

  it("says that the password did not open the file, not that the file is broken (AC-1924)", async () => {
    const withPassword = (password?: string) => pdfsToWord([source("locked.pdf", password)], { layout: "flow" }, new AbortController().signal, () => {});
    // pdf.js is the one asked (the shared password dialog reads the same answer); the engine refuses the file too.
    state.files = [{ pages: 1, locked: "wrongPassword", openFails: "encrypted" }];
    await expect(withPassword("guess")).rejects.toThrow(`${USER_ERROR}The password did not open locked.pdf. Remove the file, add it again and enter its password.`);
    state.files = [{ pages: 1, locked: "needPassword", openFails: "encrypted" }];
    state.at = -1;
    await expect(withPassword()).rejects.toThrow(`${USER_ERROR}locked.pdf is protected with a password. Remove the file, add it again and enter its password.`);
    // pdf.js opened it and the engine did not: still a password matter, never "could not be read".
    state.files = [{ pages: 1, openFails: "encrypted" }];
    state.at = -1;
    await expect(withPassword("guess")).rejects.toThrow(`${USER_ERROR}The password did not open locked.pdf.`);
    expect(state.calls.some((c) => c.op === "page")).toBe(false);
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
