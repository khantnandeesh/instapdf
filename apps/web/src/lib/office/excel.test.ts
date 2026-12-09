import { strFromU8, unzipSync } from "fflate";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NOTHING_TO_DO, USER_ERROR } from "@/lib/pdf/user-error";
import type { SheetsResult } from "./workbook";

/**
 * The page side of PDF to Excel, with the worker and pdf.js stood in for (as in word.test.ts): what
 * `pdfsToExcel` hands the tool page for one file, for several, as CSV, for scans and for a PDF with
 * no table; and that this text-only conversion asks the shared runner for no pictures and no backdrops.
 */
type File = { pages: number; tables?: number; rows?: number; emptyPages?: number[]; scanPages?: number[]; clipped?: Partial<SheetsResult["clipped"]>; unsure?: SheetsResult["unsure"]; csv?: { sheet: string; rows: number; text: string }[]; check?: { ok: boolean; reason?: string } };
const state = vi.hoisted(() => ({
  calls: [] as { op: string; options?: unknown; kind?: string }[],
  files: [] as unknown[],
  at: -1,
  pictures: [] as boolean[],
  drawn: 0,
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
    disposeOffice: () => {},
    callOffice: async (call: { op: string; options?: unknown; kind?: string }) => {
      state.calls.push({ op: call.op, options: call.options, kind: call.kind });
      const file = state.files[state.at] as File;
      if (call.op === "open") return { op: "open", pageCount: file.pages };
      if (call.op === "page") return { op: "page", held: [] };
      if (call.op === "excel") {
        const tables = file.tables ?? 0;
        const files = file.csv?.map((f) => ({ sheet: f.sheet, rows: f.rows, bytes: new TextEncoder().encode(f.text) }));
        const sheets: SheetsResult = { tables, rows: file.rows ?? 0, emptyPages: file.emptyPages ?? [], scanPages: file.scanPages ?? [], clipped: { cells: 0, sheets: 0, columns: 0, formats: 0, ...file.clipped }, unsure: file.unsure ?? { cells: 0, mark: "" }, sheets: files?.length ?? (tables ? tables : 0), files };
        return { op: "excel", bytes: files?.[0]?.bytes ?? (tables ? new Uint8Array([80, 75, 3, 4, state.at]) : new Uint8Array(0)), pageCount: file.pages, scanPages: sheets.scanPages.length, check: file.check ?? { ok: true }, sheets };
      }
      return { op: call.op };
    },
  };
});
vi.mock("@/lib/pdf/pdfjs", () => ({
  warmPlainImages: () => {},
  loadPdfjs: async () => ({ OPS: {} }),
  openPdf: async () => {
    state.at++;
    const file = state.files[state.at] as File;
    return { ok: true, pdf: { task: { destroy: async () => {} }, doc: { numPages: file.pages, getPage: async () => ({ cleanup: () => {} }) } } };
  },
}));
vi.mock("@/lib/pdf/page-images", () => ({
  canvasBlob: async () => new Blob([new Uint8Array(4)], { type: "image/png" }),
  drawPage: async () => {
    state.drawn++;
    return { canvas: { width: 2, height: 2 }, blob: new Blob([new Uint8Array(4)], { type: "image/png" }) };
  },
}));
vi.mock("./page-read", () => ({
  readPage: async (_page: unknown, _ops: unknown, index: number, _signal: unknown, _known: unknown, pictures?: boolean) => {
    state.pictures.push(pictures !== false);
    return { index, width: 595, height: 842, graphics: { placements: [], rules: [], drawn: false }, links: [], images: [] };
  },
}));

import { CSV_MIME, pdfsToExcel, XLSX_MIME, type ExcelOptions } from "./excel";

const source = (name: string) => ({ name, source: new Blob([new Uint8Array([37, 80, 68, 70])]) });
const TABLES: ExcelOptions = { content: "tables", sheets: "per-table", format: "xlsx" };
const run = (names: string[], options: Partial<ExcelOptions> = {}, onProgress: (f: number) => void = () => {}) => pdfsToExcel(names.map(source), { ...TABLES, ...options }, new AbortController().signal, onProgress);
const fails = async (p: Promise<unknown>) => p.then(() => "", (e: Error) => e.message);

beforeEach(() => {
  state.calls = [];
  state.files = [];
  state.at = -1;
  state.pictures = [];
  state.drawn = 0;
});

describe("pdfsToExcel (spec f14-pdf-to-office.md §6; AC-1966)", () => {
  it("hands one PDF back as one .xlsx named after it, and says what it found", async () => {
    state.files = [{ pages: 6, tables: 4, rows: 212 }];
    const progress: number[] = [];
    const out = await run(["Annual report.pdf"], {}, (f) => progress.push(f));
    expect(out).toMatchObject({ name: "Annual report.xlsx", type: XLSX_MIME, pageCount: 6, lead: "4 tables, 212 rows", wasEncrypted: false });
    expect(out.type).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(out.blob.type).toBe(XLSX_MIME);
    expect(out.size).toBe(5);
    expect(out.warnings).toBeUndefined();
    expect(progress[progress.length - 1]).toBe(1);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress);
    // The options reach the worker as chosen.
    expect(state.calls.find((c) => c.op === "excel")!.options).toEqual(TABLES);
    expect(state.calls.find((c) => c.op === "open")!.kind).toBe("excel");
  });

  it("counts in words: one table, one row, thousands with a comma, pages for Whole page", async () => {
    state.files = [{ pages: 1, tables: 1, rows: 1 }];
    expect((await run(["a.pdf"])).lead).toBe("1 table, 1 row");
    state.files = [{ pages: 40, tables: 12, rows: 4310 }];
    state.at = -1;
    expect((await run(["a.pdf"])).lead).toBe("12 tables, 4,310 rows");
    state.files = [{ pages: 3, tables: 3, rows: 120 }];
    state.at = -1;
    expect((await run(["a.pdf"], { content: "page", sheets: "per-page" })).lead).toBe("3 pages, 120 rows");
  });

  it("asks the shared runner for text only: no pictures are decoded and no backdrop is drawn (AC-1968)", async () => {
    state.files = [{ pages: 3, tables: 1, rows: 9 }];
    await run(["a.pdf"]);
    expect(state.pictures).toEqual([false, false, false]);
    expect(state.calls.map((c) => c.op)).toEqual(["open", "page", "page", "page", "excel", "close"]);
    expect(state.drawn).toBe(0);
  });

  it("names the pages where no table was found, and the pages that are scans", async () => {
    state.files = [{ pages: 9, tables: 2, rows: 30, emptyPages: [2, 5, 6, 7, 9], scanPages: [9] }];
    const out = await run(["Report.pdf"]);
    expect(out.warnings).toEqual(["Report.pdf: page 9 is a scan, a picture with no text to read. Run OCR first to get its tables.", "Report.pdf: no table was found on pages 2, 5-7. Whole page keeps their text."]);
    state.files = [{ pages: 4, tables: 1, rows: 3, emptyPages: [3] }];
    state.at = -1;
    expect((await run(["Report.pdf"])).warnings).toEqual(["Report.pdf: no table was found on page 3. Whole page keeps its text."]);
    // Whole page has no page "without a table".
    state.files = [{ pages: 4, tables: 4, rows: 80, emptyPages: [] }];
    state.at = -1;
    expect((await run(["Report.pdf"], { content: "page", sheets: "per-page" })).warnings).toBeUndefined();
  });

  it("says what a sheet could not take", async () => {
    state.files = [{ pages: 1, tables: 1, rows: 3, clipped: { cells: 2, sheets: 1, columns: 1, formats: 3 } }];
    const out = await run(["Big.pdf"]);
    expect(out.warnings).toEqual([
      "Big.pdf: 2 cells held more text than a cell takes (32,767 characters) and were cut short.",
      "Big.pdf: a sheet takes 1,048,576 rows, so the rows go on in 1 more sheet.",
      "Big.pdf: 1 cell beyond the last column a sheet takes (16,384) was left out.",
      "Big.pdf: 3 numbers beyond the number formats a workbook takes were kept as text.",
    ]);
  });

  it("says once a file that some numbers were kept as text because they read two ways (AC-1984)", async () => {
    // However many cells: one note for the file, through the result's warnings like every other.
    state.files = [{ pages: 2, tables: 1, rows: 40, unsure: { cells: 37, mark: "," } }];
    expect((await run(["Sales.pdf"])).warnings).toEqual(["Sales.pdf: some numbers were kept as text because 1,234 can be read two ways."]);
    // The example is written the way the file's own numbers are.
    state.files = [{ pages: 1, tables: 1, rows: 4, unsure: { cells: 1, mark: "." } }];
    state.at = -1;
    expect((await run(["Ventas.pdf"])).warnings).toEqual(["Ventas.pdf: some numbers were kept as text because 1.234 can be read two ways."]);
    // Each file of several says it for itself, once; a file with none says nothing.
    state.files = [{ pages: 1, tables: 1, rows: 4, unsure: { cells: 9, mark: "," } }, { pages: 1, tables: 1, rows: 4 }, { pages: 1, tables: 2, rows: 8, unsure: { cells: 2, mark: "," } }];
    state.at = -1;
    expect((await run(["a.pdf", "b.pdf", "c.pdf"])).warnings).toEqual(["a.pdf: some numbers were kept as text because 1,234 can be read two ways.", "c.pdf: some numbers were kept as text because 1,234 can be read two ways."]);
    // CSV says the same.
    state.files = [{ pages: 1, tables: 1, rows: 2, unsure: { cells: 2, mark: "," }, csv: [{ sheet: "Table 1", rows: 2, text: "a,b\r\n" }] }];
    state.at = -1;
    expect((await run(["a.pdf"], { format: "csv" })).warnings).toEqual(["a.pdf: some numbers were kept as text because 1,234 can be read two ways."]);
  });

  it("makes no file where there is no table, and says so as a note, not a failure", async () => {
    state.files = [{ pages: 3, tables: 0, emptyPages: [1, 2, 3] }];
    expect(await fails(run(["Letter.pdf"]))).toBe(`${USER_ERROR}${NOTHING_TO_DO}No tables were found. Try Whole page.`);
    // All scans: nothing to read, in either mode.
    state.files = [{ pages: 2, tables: 0, emptyPages: [1, 2], scanPages: [1, 2] }];
    state.at = -1;
    expect(await fails(run(["Scan.pdf"]))).toBe(`${USER_ERROR}${NOTHING_TO_DO}This PDF is a scan: its pages are pictures, with no text to read. Run OCR first.`);
    state.files = [{ pages: 2, tables: 0 }];
    state.at = -1;
    expect(await fails(run(["Empty.pdf"], { content: "page" }))).toBe(`${USER_ERROR}${NOTHING_TO_DO}This PDF has no text to put on a sheet.`);
  });

  it("puts several PDFs' workbooks in one ZIP, and names a PDF that had no table", async () => {
    state.files = [{ pages: 2, tables: 3, rows: 40 }, { pages: 1, tables: 0, emptyPages: [1] }, { pages: 5, tables: 1, rows: 100 }];
    const out = await run(["January.pdf", "Cover letter.pdf", "March.pdf"]);
    expect(out).toMatchObject({ name: "berrypdf-excel.zip", type: "application/zip", lead: "2 workbooks, 140 rows" });
    expect(out.entries).toEqual([{ name: "January.xlsx", pageCount: 2, detail: "3 tables, 40 rows" }, { name: "March.xlsx", pageCount: 5, detail: "1 table, 100 rows" }]);
    expect(out.warnings).toEqual(["Cover letter.pdf: no tables were found, so it has no workbook."]);
    const zip = unzipSync(new Uint8Array(await out.blob.arrayBuffer()));
    expect(Object.keys(zip).sort()).toEqual(["January.xlsx", "March.xlsx"]);
    expect([...zip["March.xlsx"]]).toEqual([80, 75, 3, 4, 2]);
    // Two PDFs of one name do not overwrite each other.
    state.files = [{ pages: 1, tables: 1, rows: 2 }, { pages: 1, tables: 1, rows: 2 }];
    state.at = -1;
    const twice = await run(["Report.pdf", "Report.pdf"]);
    expect(new Set(twice.entries!.map((e) => e.name)).size).toBe(2);
  });

  it("CSV: one sheet is one .csv; several sheets are a ZIP with a .csv for each, named by its sheet", async () => {
    state.files = [{ pages: 1, tables: 1, rows: 2, csv: [{ sheet: "Table 1", rows: 2, text: "a,b\r\n1,2\r\n" }] }];
    const one = await run(["Prices.pdf"], { format: "csv" });
    expect(one).toMatchObject({ name: "Prices.csv", type: CSV_MIME, lead: "1 table, 2 rows" });
    expect(one.type).toBe("text/csv");
    expect(await one.blob.text()).toBe("a,b\r\n1,2\r\n");
    state.files = [{ pages: 2, tables: 2, rows: 5, csv: [{ sheet: "Table 1", rows: 2, text: "a\r\n" }, { sheet: "Table 2", rows: 3, text: "b\r\n" }] }];
    state.at = -1;
    const two = await run(["Prices.pdf"], { format: "csv" });
    expect(two).toMatchObject({ name: "Prices-csv.zip", type: "application/zip", lead: "2 tables, 5 rows" });
    expect(two.entries).toEqual([{ name: "Prices-Table 1.csv", pageCount: 2, detail: "2 rows" }, { name: "Prices-Table 2.csv", pageCount: 2, detail: "3 rows" }]);
    const zip = unzipSync(new Uint8Array(await two.blob.arrayBuffer()));
    expect(strFromU8(zip["Prices-Table 2.csv"])).toBe("b\r\n");
  });

  it("hands out nothing when the read-back check fails, and says the fault is ours", async () => {
    state.files = [{ pages: 1, tables: 1, rows: 2, check: { ok: false, reason: "cell-differs" } }];
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const message = await fails(run(["Report.pdf"]));
    spy.mockRestore();
    expect(message).toBe(`${USER_ERROR}We could not make a sound Excel file from Report.pdf. That is a fault on our side, not in your file. Try the other content option.`);
  });
});

describe("the MIME types (spec §6; AC-1966)", () => {
  it("live in a module that imports nothing, so the tool page can name them without the converter", async () => {
    const { readFileSync } = await import("node:fs");
    const text = readFileSync(new URL("./xlsx-mime.ts", import.meta.url), "utf8");
    expect(text).not.toMatch(/\bimport\b/);
    expect(text).toContain("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(text).toContain("text/csv");
  });
});
