/**
 * PDF to Excel or CSV (spec docs/specs/f14-pdf-to-office.md §6): the tables of each PDF become a
 * workbook, in this tab. This file is the tool page's only way in; the conversion's page side is
 * office-run.ts, which PDF to Word and PDF to PowerPoint share. Only the result is this tool's own:
 * it counts tables and rows, and a CSV is a file for each sheet.
 */
import type { ToolOutput } from "@/components/tool-flow/types";
import { formatPages } from "@/lib/page-ranges";
import { derivedName, uniqueNames } from "@/lib/pdf/naming";
import { NOTHING_TO_DO, USER_ERROR } from "@/lib/pdf/user-error";
import { convertPdfs, warmConverter, type Converted, type OfficeSource } from "./office-run";
import type { ExcelContent, ExcelFormat, ExcelOptions, ExcelSheets } from "./sheets";
import { CSV_MIME, XLSX_MIME } from "./xlsx-mime";

export type { ExcelContent, ExcelFormat, ExcelOptions, ExcelSheets, OfficeSource };
export { CSV_MIME, XLSX_MIME };

/** Starts the worker ahead of the run (the tool page calls it when a file is picked). */
export const warmExcel = warmConverter;

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
/** "page 3", "pages 2, 5-7" (pages counted from 1). */
const pagesNamed = (pages: readonly number[]) => `${pages.length === 1 ? "page" : "pages"} ${formatPages(pages.map((p) => p - 1))}`;

/** What a workbook holds, for the result's meta line and a ZIP's entries: "4 tables, 212 rows". */
function found(o: Converted, options: ExcelOptions): string {
  const s = o.sheets!;
  return `${options.content === "page" ? count(o.pages, "page") : count(s.tables, "table")}, ${count(s.rows, "row")}`;
}

/** The notes on one PDF's result (spec §6): pages with no table, scans, what a sheet could not take. */
function warningsOf(o: Converted, options: ExcelOptions): string[] {
  const s = o.sheets!;
  const out: string[] = [];
  const scans = new Set(s.scanPages);
  if (s.scanPages.length) out.push(`${o.source}: ${pagesNamed(s.scanPages)} ${s.scanPages.length === 1 ? "is a scan" : "are scans"}, a picture with no text to read. Run OCR first to get ${s.scanPages.length === 1 ? "its" : "their"} tables.`);
  const empty = s.emptyPages.filter((p) => !scans.has(p));
  if (options.content === "tables" && empty.length && s.tables > 0) out.push(`${o.source}: no table was found on ${pagesNamed(empty)}. Whole page keeps ${empty.length === 1 ? "its" : "their"} text.`);
  if (s.clipped.cells) out.push(`${o.source}: ${count(s.clipped.cells, "cell")} held more text than a cell takes (32,767 characters) and ${s.clipped.cells === 1 ? "was" : "were"} cut short.`);
  if (s.clipped.sheets) out.push(`${o.source}: a sheet takes 1,048,576 rows, so the rows go on in ${count(s.clipped.sheets, "more sheet")}.`);
  if (s.clipped.columns) out.push(`${o.source}: ${count(s.clipped.columns, "cell")} beyond the last column a sheet takes (16,384) ${s.clipped.columns === 1 ? "was" : "were"} left out.`);
  if (s.clipped.formats) out.push(`${o.source}: ${count(s.clipped.formats, "number")} beyond the number formats a workbook takes ${s.clipped.formats === 1 ? "was" : "were"} kept as text.`);
  // One note a file, however many cells: which reading is meant is the reader's to say.
  if (s.unsure.cells) out.push(`${o.source}: some numbers were kept as text because ${s.unsure.mark === "." ? "1.234" : "1,234"} can be read two ways.`);
  return out;
}

async function result(outputs: readonly Converted[], options: ExcelOptions): Promise<ToolOutput> {
  const made = outputs.filter((o) => (o.sheets?.sheets ?? 0) > 0);
  if (!made.length) {
    const scans = outputs.every((o) => o.sheets && o.sheets.scanPages.length === o.pages && o.pages > 0);
    const these = outputs.length === 1 ? "This PDF is a scan: its pages are" : "These PDFs are scans: their pages are";
    throw new Error(
      `${USER_ERROR}${NOTHING_TO_DO}${scans ? `${these} pictures, with no text to read. Run OCR first.` : options.content === "tables" ? "No tables were found. Try Whole page." : `${outputs.length === 1 ? "This PDF has" : "These PDFs have"} no text to put on a sheet.`}`,
    );
  }
  const warnings = made.flatMap((o) => warningsOf(o, options));
  for (const o of outputs) if (!made.includes(o)) warnings.push(`${o.source}: ${options.content === "tables" ? "no tables were found, so it has no workbook." : "no text was found, so it has no workbook."}`);
  // The files: a workbook for each PDF, or the .csv of each of its sheets.
  const csv = options.format === "csv";
  const files = made.flatMap((o) => {
    const sheets = o.sheets!.files;
    if (!csv || !sheets) return [{ name: o.name, bytes: o.bytes, pages: o.pages, detail: found(o, options) }];
    return sheets.map((f) => ({ name: sheets.length === 1 ? o.name : derivedName(o.source, `-${f.sheet}.csv`), bytes: f.bytes, pages: o.pages, detail: count(f.rows, "row") }));
  });
  const mime = csv ? CSV_MIME : XLSX_MIME;
  const pages = made.reduce((n, o) => n + o.pages, 0);
  const lead = made.length === 1 ? found(made[0], options) : `${count(made.length, "workbook")}, ${count(made.reduce((n, o) => n + o.sheets!.rows, 0), "row")}`;
  if (files.length === 1) {
    const blob = new Blob([files[0].bytes as Uint8Array<ArrayBuffer>], { type: mime });
    return { name: files[0].name, type: mime, blob, size: blob.size, pageCount: pages, lead, wasEncrypted: false, warnings: warnings.length ? warnings : undefined };
  }
  const { createZipWriter } = await import("@/lib/pdf/zip");
  const zip = createZipWriter();
  const names = uniqueNames(files.map((f) => f.name));
  files.forEach((f, i) => zip.add(names[i], f.bytes));
  const blob = zip.finish();
  return {
    name: made.length === 1 ? derivedName(made[0].source, "-csv.zip") : "berrypdf-excel.zip",
    type: "application/zip",
    blob,
    size: blob.size,
    lead,
    entries: files.map((f, i) => ({ name: names[i], pageCount: f.pages, detail: f.detail })),
    wasEncrypted: false,
    warnings: warnings.length ? warnings : undefined,
  };
}

/**
 * One workbook per PDF (.xlsx), or one .csv per sheet; several files come as one ZIP. Throws the
 * shared USER_ERROR messages for files it cannot convert, and the NOTHING_TO_DO note when no PDF
 * has a table ("No tables were found. Try Whole page.").
 */
export function pdfsToExcel(sources: readonly OfficeSource[], options: ExcelOptions, signal: AbortSignal, onProgress: (fraction: number) => void): Promise<ToolOutput> {
  return convertPdfs(
    sources,
    {
      write: { op: "excel", options },
      kind: "excel",
      layout: "exact",
      extension: options.format === "csv" ? ".csv" : ".xlsx",
      mime: options.format === "csv" ? CSV_MIME : XLSX_MIME,
      zipName: "berrypdf-excel.zip",
      app: "Excel",
      maxInches: 0,
      noun: ["workbook", "workbooks"],
      retry: "Try the other content option.",
      textOnly: true,
      result: (outputs) => result(outputs, options),
    },
    signal,
    onProgress,
  );
}
