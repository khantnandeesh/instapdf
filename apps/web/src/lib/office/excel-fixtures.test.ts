/**
 * PDF to Excel on printed PDFs (spec f14-pdf-to-office.md §6; AC-1965): each fixture is a table
 * LibreOffice printed from the HTML in fixtures/src, so what the workbook must hold is known cell by
 * cell. The whole path runs: pdf.js reads the page, the tables are found, the values typed, the
 * workbook written and read back.
 */
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { pdfToExcel, readPdf } from "./node-read";
import { mergesOf, planWorkbook, type ExcelOptions, type Sheet } from "./sheets";
import { fixture } from "./test-model";

const TABLES: ExcelOptions = { content: "tables", sheets: "per-table", format: "xlsx" };
const plan = async (name: string, options: Partial<ExcelOptions> = {}) => planWorkbook((await readPdf(fixture(name), { kind: "excel" })).model, { ...TABLES, ...options });
/** A sheet in short: each row's cells as text, a number as #n, a date as @iso; empty cells left out. */
const rowsOf = (sheet: Sheet) => sheet.rows.map((r) => r.filter((c) => c.value.text).map((c) => (c.value.kind === "number" ? `#${c.value.value}` : c.value.kind === "date" ? `@${c.value.iso}` : c.value.text)));
/** The rows of a fixture's source: the text of every cell of every table row of the HTML. */
function sourceRows(name: string): string[][] {
  const html = readFileSync(new URL(`./fixtures/src/${name}.html`, import.meta.url), "utf8");
  const unescape = (s: string) => s.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  return [...html.matchAll(/<tr[\s\S]*?<\/tr>/g)].map((tr) => [...tr[0].matchAll(/<t[dh][\s\S]*?<\/t[dh]>/g)].map((c) => unescape(c[0])));
}
/** An amount as the statement prints it ("12,44,959.80"). */
const amount = (s: string) => Number(s.replace(/,/g, ""));

describe("PDF to Excel on the fixtures (spec §6; AC-1965)", () => {
  it("a scanned page is counted as a scan though no picture is read for a workbook (spec §6 Nothing found, scans; AC-1976)", async () => {
    // The browser's run for Excel reads text only (office-run `textOnly`, as node-read does for this kind):
    // the page must still be told from a page of text that has no table, or the hint would be "Try Whole page".
    const out = await pdfToExcel(fixture("tests/parity/forms/scan-form.pdf"), TABLES);
    expect(out.pageCount).toBe(1);
    expect(out.scanPages).toBe(1);
    expect(out.sheets).toMatchObject({ tables: 0, sheets: 0, scanPages: [1] });
    // A page of text with no table is not a scan.
    expect((await pdfToExcel(fixture("article"), TABLES)).sheets).toMatchObject({ tables: 0, scanPages: [] });
  });
  it("statement: one table over three pages, 70 rows under one header, every cell as printed", async () => {
    const book = await plan("statement");
    expect([book.pages, book.tables, book.sheets.length, book.emptyPages]).toEqual([3, 1, 1, []]);
    const sheet = book.sheets[0];
    const source = sourceRows("statement");
    // The source prints its header on every page: the header row and 70 rows of entries.
    expect(source).toHaveLength(71);
    expect(sheet.rows).toHaveLength(71);
    expect(sheet.frozen).toBe(1);
    expect(sheet.widths).toHaveLength(6);
    expect(sheet.rows[0].map((c) => c.value.text)).toEqual(["Date", "Particulars", "Reference", "Withdrawal", "Deposit", "Balance"]);
    expect(sheet.rows.filter((r) => r[0]?.value.text === "Date")).toHaveLength(1);
    source.slice(1).forEach((want, i) => {
      const at = (col: number) => sheet.rows[i + 1].find((c) => c.col === col)?.value;
      const [d, m, y] = want[0].split("/");
      expect(at(0), `row ${i + 2} date`).toMatchObject({ kind: "date", iso: `${y}-${m}-${d}` });
      // A long description is printed on two lines: one cell, its words all there.
      expect(at(1)?.text.replace(/\s+/g, " "), `row ${i + 2} particulars`).toBe(want[1]);
      // Twelve digits with leading zeros: an identifier, kept as text.
      expect(at(2), `row ${i + 2} reference`).toEqual({ kind: "text", text: want[2] });
      for (const col of [3, 4, 5]) {
        if (want[col]) expect(at(col), `row ${i + 2} column ${col + 1}`).toMatchObject({ kind: "number", value: amount(want[col]) });
        else expect(at(col)?.text ?? "", `row ${i + 2} column ${col + 1}`).toBe("");
      }
    });
    // The amounts are grouped the Indian way in the sheet too.
    const balance = sheet.rows[1].find((c) => c.col === 5)!.value;
    expect(balance.kind === "number" && balance.style.grouping).toBe("indian");
    // The running balance adds up from the sheet's own numbers.
    const num = (r: number, col: number) => {
      const value = sheet.rows[r].find((c) => c.col === col)?.value;
      return value?.kind === "number" ? value.value : 0;
    };
    for (let r = 2; r < sheet.rows.length; r++) expect(num(r, 5)).toBeCloseTo(num(r - 1, 5) - num(r, 3) + num(r, 4), 2);
  });

  it("statement: a sheet for each page shows each page's part with its own header", async () => {
    const book = await plan("statement", { sheets: "per-page" });
    expect(book.sheets.map((s) => s.name)).toEqual(["Page 1", "Page 2", "Page 3"]);
    expect(book.sheets.reduce((n, s) => n + s.rows.length, 0)).toBe(70 + 3);
    for (const s of book.sheets) expect(s.rows[0][0].value.text).toBe("Date");
  });

  it("ledger: a drawn table with merged cells, a header of two rows, negatives and percentages", async () => {
    const sheet = (await plan("ledger")).sheets[0];
    expect(sheet.frozen).toBe(2);
    expect(mergesOf(sheet)).toEqual([{ row: 0, col: 0, rowSpan: 2, colSpan: 1 }, { row: 0, col: 1, rowSpan: 1, colSpan: 2 }, { row: 0, col: 3, rowSpan: 1, colSpan: 3 }, { row: 6, col: 0, rowSpan: 1, colSpan: 3 }]);
    expect(rowsOf(sheet)).toEqual([
      ["Orchard", "Crop", "Money"],
      ["Trees", "Tonnes", "Sales", "Profit", "Margin"],
      ["Brook Field", "#1240", "#38.5", "#46200", "#9702", "#0.21"],
      ["High Acre", "#860", "#22.75", "#27300", "#-1365", "#-0.05"],
      ["Mill Close", "#2015", "#61.2", "#73440", "#16524", "#0.225"],
      ["Old Paddock", "#410", "#9.8", "#11760", "#-588", "#-0.05"],
      ["All orchards", "#158700", "#24273", "#0.153"],
    ]);
    expect(sheet.rows[0].every((c) => c.border)).toBe(true);
    expect(sheet.rows[6].find((c) => c.col === 3)!.bold).toBe(true);
  });

  it("totals: an invoice's items and its totals block are two tables; codes with leading zeros stay text", async () => {
    const book = await plan("totals");
    expect(book.tables).toBe(2);
    expect(book.sheets.map((s) => s.name)).toEqual(["Page 1 table 1", "Page 1 table 2"]);
    expect(rowsOf(book.sheets[0])).toEqual([
      ["Item", "HSN", "Qty", "Rate", "Amount"],
      ["Steel mixing bowl, 5 litre", "07323", "#24", "#485", "#11640"],
      ["Chef's knife, 20 cm, forged", "08211", "#12", "#1250", "#15000"],
      ["Gas burner, two ring, with regulator and hose", "07321", "#3", "#38500", "#115500"],
      ["Delivery and fitting", "09965", "#1", "#2400", "#2400"],
    ]);
    // The totals have no header: the first row is a row of the table.
    expect(book.sheets[1].frozen).toBe(0);
    expect(rowsOf(book.sheets[1])).toEqual([["Subtotal", "#144540"], ["GST at 18%", "#26017.2"], ["Rounding", "#-0.2"], ["Total due", "#170557"]]);
    // On one sheet: both tables, an empty row between them.
    const one = await plan("totals", { sheets: "one" });
    expect(one.sheets.map((s) => [s.name, s.rows.length])).toEqual([["All tables", 5 + 1 + 4]]);
  });

  it("side-by-side: two tables next to each other are two tables, left then right", async () => {
    const book = await plan("side-by-side");
    expect(book.tables).toBe(2);
    expect(rowsOf(book.sheets[0])).toEqual([["Date", "Hosts", "For", "Against"], ["@2026-03-14", "Fenwick", "#1", "#1"], ["@2026-03-28", "Garth", "#2", "#0"], ["@2026-04-11", "Holt Athletic", "#0", "#3"]]);
    expect(rowsOf(book.sheets[1])).toEqual([["Date", "Visitors", "For", "Against"], ["@2026-03-07", "Ashby", "#3", "#1"], ["@2026-03-21", "Corby Town", "#0", "#0"], ["@2026-04-04", "Dunmore", "#2", "#4"], ["@2026-04-18", "Eastfield", "#5", "#2"]]);
  });

  it("prices-eu: a European price list reads 1.234,50 as 1234.5 and 12.400 as 12400, by its columns", async () => {
    const sheet = (await plan("prices-eu")).sheets[0];
    expect(rowsOf(sheet)).toEqual([
      ["Artikel", "Nr.", "Menge", "Preis", "MwSt.", "Lieferbar ab"],
      ["Kaffeemaschine Typ B", "0041", "#1250", "#1234.5", "#0.19", "@2026-03-15"],
      ["Wasserkocher", "0107", "#12400", "#24.9", "#0.19", "@2026-03-28"],
      ["Handmixer", "0113", "#3075", "#39", "#0.19", "@2026-04-02"],
      ["Kochbuch „Brot“", "0260", "#980", "#12.9", "#0.07", "@2026-04-19"],
      ["Großküchenherd", "0302", "#14", "#12480", "#0.19", "@2026-05-30"],
    ]);
  });

  it("writes each as a workbook that reads back, and as CSV with the same values", async () => {
    for (const name of ["ledger", "statement", "totals", "side-by-side", "prices-eu"]) {
      const out = await pdfToExcel(fixture(name), TABLES);
      expect(out.check, name).toEqual({ ok: true });
      expect(Object.keys(unzipSync(out.bytes)), name).toContain("xl/workbook.xml");
      const csv = await pdfToExcel(fixture(name), { ...TABLES, format: "csv" });
      expect(csv.check, name).toEqual({ ok: true });
      expect(csv.sheets!.files!.length, name).toBe(out.sheets!.sheets);
    }
    const csv = await pdfToExcel(fixture("prices-eu"), { ...TABLES, format: "csv" });
    expect(parseCsv(csv.bytes)![1]).toEqual(["Kaffeemaschine Typ B", "0041", "1250", "1234.50", "19%", "2026-03-15"]);
  });

  it("Whole page keeps the lines around the tables, each in its row", async () => {
    const book = await plan("totals", { content: "page" });
    expect(book.sheets.map((s) => s.name)).toEqual(["Page 1"]);
    const texts = book.sheets[0].rows.flatMap((r) => r.map((c) => c.value.text));
    for (const want of ["Item", "Steel mixing bowl, 5 litre", "Subtotal", "Total due"]) expect(texts).toContain(want);
    // More than the tables hold: the invoice's heading and its lines of address.
    const tables = await plan("totals");
    expect(texts.filter(Boolean).length).toBeGreaterThan(tables.sheets.reduce((n, s) => n + s.rows.flat().filter((c) => c.value.text).length, 0));
    // The amounts are still numbers.
    expect(book.sheets[0].rows.flat().filter((c) => c.value.kind === "number").length).toBeGreaterThanOrEqual(16);
  });
});
