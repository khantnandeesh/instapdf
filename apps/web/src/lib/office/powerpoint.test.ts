import { unzipSync } from "fflate";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { USER_ERROR } from "@/lib/pdf/user-error";

/**
 * PDF to PowerPoint's way in (spec f14-pdf-to-office.md §5), with the worker and pdf.js stood in
 * for: what `pdfsToPowerPoint` asks of the worker and hands the tool page. What it shares with
 * PDF to Word (passwords, cancelling, memory, the page's thread) is tested once, in word.test.ts.
 */
const state = vi.hoisted(() => ({
  calls: [] as { op: string; layout?: string; kind?: string }[],
  /** Per file, in order: what the worker's "powerpoint" call answers. */
  files: [] as { pages: number; scanPages?: number; lostBackdrops?: number; scaledPages?: number; fittedPages?: number; check?: { ok: boolean; reason?: string } }[],
  at: -1,
  warmed: [] as string[],
}));

vi.mock("./office-client", () => ({
  OfficeError: class OfficeError extends Error {},
  warmOffice: () => void state.warmed.push("office"),
  disposeOffice: () => {},
  callOffice: async (call: { op: string; layout?: string; kind?: string }) => {
    state.calls.push({ op: call.op, layout: call.layout, kind: call.kind });
    const file = state.files[state.at];
    if (call.op === "open") return { op: "open", pageCount: file.pages };
    if (call.op === "page") return { op: "page", held: [] };
    if (call.op === "backdropPdf") return { op: "backdropPdf", bytes: null, pages: [] };
    if (call.op === "powerpoint") return { op: "powerpoint", bytes: new Uint8Array([80, 75, 3, 4, state.at]), pageCount: file.pages, scanPages: file.scanPages ?? 0, lostBackdrops: file.lostBackdrops ?? 0, scaledPages: file.scaledPages ?? 0, fittedPages: file.fittedPages ?? 0, check: file.check ?? { ok: true } };
    return { op: call.op };
  },
}));
vi.mock("@/lib/pdf/pdfjs", () => ({
  warmPlainImages: () => void state.warmed.push("images"),
  loadPdfjs: async () => ({ OPS: {} }),
  openPdf: async () => {
    state.at++;
    return { ok: true, pdf: { task: { destroy: async () => {} }, doc: { numPages: state.files[state.at].pages, getPage: async () => ({ cleanup: () => {} }) } } };
  },
}));
vi.mock("./page-read", () => ({
  readPage: async (_page: unknown, _ops: unknown, index: number) => ({ index, width: 720, height: 405, graphics: { placements: [], rules: [], drawn: false }, links: [], images: [] }),
}));

import { pdfsToPowerPoint, PPTX_MIME, warmPowerPoint } from "./powerpoint";

const run = (names: string[]) => pdfsToPowerPoint(names.map((name) => ({ name, source: new Blob([new Uint8Array([37, 80, 68, 70])]) })), {}, new AbortController().signal, () => {});

beforeEach(() => {
  state.calls = [];
  state.files = [];
  state.at = -1;
  state.warmed = [];
});

describe("pdfsToPowerPoint (spec f14-pdf-to-office.md §5; AC-1947)", () => {
  it("hands one PDF back as one .pptx named after it, with its page count (AC-1947)", async () => {
    state.files = [{ pages: 3 }];
    const out = await run(["Quarterly deck.pdf"]);
    expect(out).toMatchObject({ name: "Quarterly deck.pptx", type: PPTX_MIME, pageCount: 3, wasEncrypted: false });
    expect(out.type).toBe("application/vnd.openxmlformats-officedocument.presentationml.presentation");
    expect(out.blob.type).toBe(PPTX_MIME);
    expect(out.size).toBe(5);
    expect(out.warnings).toBeUndefined();
    // The file is opened for a presentation (a slide takes a page of up to 56 inches), its backdrops are those of the page as it looked, and the slide writer runs.
    expect(state.calls.map((c) => c.op)).toEqual(["open", "page", "page", "page", "backdropPdf", "powerpoint", "close"]);
    expect(state.calls[0].kind).toBe("powerpoint");
    expect(state.calls.find((c) => c.op === "backdropPdf")!.layout).toBe("exact");
  });

  it("hands several PDFs back as one ZIP of .pptx files with names that do not clash (AC-1947)", async () => {
    state.files = [{ pages: 1 }, { pages: 4 }, { pages: 2 }];
    const out = await run(["a.pdf", "b.pdf", "a.pdf"]);
    expect(out).toMatchObject({ name: "berrypdf-powerpoint.zip", type: "application/zip", lead: "3 presentations" });
    expect(out.entries).toEqual([
      { name: "a.pptx", pageCount: 1, detail: "1 page" },
      { name: "b.pptx", pageCount: 4, detail: "4 pages" },
      { name: expect.stringMatching(/^a.+\.pptx$/), pageCount: 2, detail: "2 pages" },
    ]);
    const files = unzipSync(new Uint8Array(await out.blob.arrayBuffer()));
    expect(Object.keys(files)).toEqual(out.entries!.map((e) => e.name));
    expect([...files["b.pptx"]]).toEqual([80, 75, 3, 4, 1]);
  });

  it("says which pages were scans, which had another size than the slide, and which were larger than PowerPoint allows (AC-1947)", async () => {
    state.files = [{ pages: 2, scanPages: 2 }, { pages: 9, fittedPages: 1 }, { pages: 9, fittedPages: 4, scaledPages: 1 }, { pages: 5, scaledPages: 2, lostBackdrops: 1 }];
    const out = await run(["scan.pdf", "mixed.pdf", "plans.pdf", "posters.pdf"]);
    expect(out.warnings).toEqual([
      "scan.pptx: the pages are scans, so they went in as pictures. Run OCR first to get text you can edit.",
      "posters.pptx: the lines, shapes and shading on 1 page could not be kept. The text is all there.",
      "plans.pptx: 1 page is larger than PowerPoint allows (56 inches) and was made smaller to fit.",
      "posters.pptx: 2 pages are larger than PowerPoint allows (56 inches) and were made smaller to fit.",
      "mixed.pptx: 1 page has another size than the first page and was scaled to fit the slide.",
      "plans.pptx: 4 pages have another size than the first page and were scaled to fit the slide.",
    ]);
  });

  it("hands out nothing when the read-back check fails, and says the fault is ours (AC-1947)", async () => {
    state.files = [{ pages: 1 }, { pages: 1, check: { ok: false, reason: "text-differs" } }];
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    // (There is no other layout to try: the message ends there.)
    await expect(run(["good.pdf", "bad.pdf"])).rejects.toThrow(new Error(`${USER_ERROR}We could not make a sound PowerPoint file from bad.pdf. That is a fault on our side, not in your file.`));
    expect(logged).toHaveBeenCalledWith("[office] read-back check failed: text-differs");
    logged.mockRestore();
  });

  it("asks for a file when there is none, and warms the worker and the picture decoder when asked (AC-1947)", async () => {
    await expect(run([])).rejects.toThrow(`${USER_ERROR}Add a PDF to convert.`);
    warmPowerPoint();
    expect(state.warmed).toEqual(["office", "images"]);
  });
});
