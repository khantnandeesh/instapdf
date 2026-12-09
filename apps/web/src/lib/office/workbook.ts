/**
 * A PDF's pages as a workbook file (spec docs/specs/f14-pdf-to-office.md §6): the sheets are
 * planned (sheets.ts), written as one .xlsx or as a .csv for each sheet, and read back before
 * anything is handed out. What `Conversion.write` runs for the kind "excel".
 */
import { checkCsv, checkXlsx, type CheckResult } from "./check";
import { writeCsv } from "./csv";
import type { DocModel } from "./page-model";
import { planWorkbook, type ExcelOptions, type Workbook } from "./sheets";
import { writeXlsx } from "./xlsx";

/** What was found and written, for the result's words. */
export type SheetsResult = Pick<Workbook, "tables" | "rows" | "emptyPages" | "scanPages" | "clipped" | "unsure"> & {
  /** Sheets written; none when the document has no table (or, for "Whole page", no text). */
  sheets: number;
  /** CSV: a file for each sheet, named by its sheet. */
  files?: { sheet: string; rows: number; bytes: Uint8Array }[];
};

export const DEFAULT_EXCEL: ExcelOptions = { content: "tables", sheets: "per-table", format: "xlsx" };

export function writeWorkbook(doc: DocModel, options: ExcelOptions = DEFAULT_EXCEL): { bytes: Uint8Array; check: CheckResult; documentBytes: number; sheets: SheetsResult } {
  const book = planWorkbook(doc, options);
  const found: SheetsResult = { tables: book.tables, rows: book.rows, emptyPages: book.emptyPages, scanPages: book.scanPages, clipped: book.clipped, unsure: book.unsure, sheets: book.sheets.length };
  // Nothing to write: the caller says so in the user's words. No file is made.
  if (!book.sheets.length) return { bytes: new Uint8Array(0), check: { ok: true }, documentBytes: 0, sheets: found };
  if (options.format === "csv") {
    const files = book.sheets.map((sheet) => ({ sheet: sheet.name, rows: sheet.rows.length, bytes: writeCsv(sheet) }));
    return { bytes: files[0].bytes, check: checkCsv(files.map((f) => f.bytes), book), documentBytes: files.reduce((n, f) => n + f.bytes.length, 0), sheets: { ...found, files } };
  }
  const out = writeXlsx(book);
  return { bytes: out.bytes, check: checkXlsx(out.bytes, book), documentBytes: out.documentBytes, sheets: found };
}
