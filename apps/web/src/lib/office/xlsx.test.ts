/**
 * The .xlsx writer and its read-back check (spec f14-pdf-to-office.md §6 "A valid minimal
 * workbook"): the parts Excel asks for, every element in the schema's order, text as strings and
 * never formulas, numbers and dates as numbers under the format the PDF showed, and a workbook
 * that is refused when what was written is not what was planned.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import { typeColumn, noEvidence } from "./cell-values";
import { checkCsv, checkXlsx } from "./check";
import { writeCsv } from "./csv";
import { findAll, OfficePackage, parseXml, readPackage, type XmlNode } from "./package";
import { MAX_COLUMNS, MAX_FORMATS, MAX_ROWS, planWorkbook, withinLimits, type Sheet, type SheetCell, type Workbook } from "./sheets";
import type { TextLine } from "./page-model";
import { child, h, line, model, orderErrors, page, v } from "./test-model";
import { writeWorkbook } from "./workbook";
import { columnName, dimensionOf, writeXlsx, XLSX_PARTS } from "./xlsx";

const cell = (text: string, x: number, y: number, side: "l" | "r" = "l", o: { bold?: boolean; italic?: boolean } = {}): TextLine => line(text, side === "r" ? x - 5 * text.length : x, y, { advance: 0.5, ...o });
const text = (col: number, value: string, more: Partial<SheetCell> = {}): SheetCell => ({ col, colSpan: 1, rowSpan: 1, value: { kind: "text", text: value }, bold: false, italic: false, wrap: false, border: false, ...more });
const typed = (col: number, shown: string, more: Partial<SheetCell> = {}): SheetCell => ({ ...text(col, shown, more), value: typeColumn([shown], [noEvidence()])[0] });
const book = (sheets: Sheet[]): Workbook => ({ sheets, tables: sheets.length, rows: sheets.reduce((n, s) => n + s.rows.length, 0), pages: 1, emptyPages: [], scanPages: [], clipped: { cells: 0, sheets: 0, columns: 0, formats: 0 }, unsure: { cells: 0, mark: "" } });
const sheet = (rows: SheetCell[][], more: Partial<Sheet> = {}): Sheet => ({ name: "Table 1", rows, widths: [12, 12, 12], frozen: 0, ...more });

function open(bytes: Uint8Array) {
  const parts = readPackage(bytes);
  const xml = (path: string): XmlNode => parseXml(strFromU8(parts[path]));
  const strings = findAll(xml(XLSX_PARTS.strings), "si").map((si) => findAll(si, "t").map((t) => t.children.join("")).join(""));
  const xfs = findAll(child(xml(XLSX_PARTS.styles), "cellXfs")!, "xf");
  const formats = new Map(findAll(xml(XLSX_PARTS.styles), "numFmt").map((f) => [f.attrs.numFmtId, f.attrs.formatCode]));
  /** The cells of a sheet by their place: what each holds and how it is shown. */
  const cells = (n = 1) =>
    new Map(
      findAll(xml(XLSX_PARTS.sheet(n)), "c").map((c) => {
        const value = child(c, "v")?.children.join("");
        const xf = xfs[Number(c.attrs.s ?? 0)];
        return [c.attrs.r, { type: c.attrs.t ?? "n", value: c.attrs.t === "s" ? strings[Number(value)] : value, format: formats.get(xf.attrs.numFmtId) ?? xf.attrs.numFmtId, xf }] as const;
      }),
    );
  return { parts, xml, strings, cells, raw: (path: string) => strFromU8(parts[path]) };
}

/**
 * The order ECMA-376 Part 1 (sml.xsd) gives the children of the elements the writer fills in. Excel
 * refuses a workbook ("We found a problem with some content") where LibreOffice reads the elements
 * in any order, and Excel cannot be run here.
 */
const SML_ORDER: Record<string, readonly string[]> = {
  workbook: ["fileVersion", "fileSharing", "workbookPr", "workbookProtection", "bookViews", "sheets", "functionGroups", "externalReferences", "definedNames", "calcPr", "oleSize", "customWorkbookViews", "pivotCaches", "smartTagPr", "smartTagTypes", "webPublishing", "fileRecoveryPr", "webPublishObjects", "extLst"],
  bookViews: ["workbookView"],
  sheets: ["sheet"],
  worksheet: ["sheetPr", "dimension", "sheetViews", "sheetFormatPr", "cols", "sheetData", "sheetCalcPr", "sheetProtection", "protectedRanges", "scenarios", "autoFilter", "sortState", "dataConsolidate", "customSheetViews", "mergeCells", "phoneticPr", "conditionalFormatting", "dataValidations", "hyperlinks", "printOptions", "pageMargins", "pageSetup", "headerFooter", "rowBreaks", "colBreaks", "customProperties", "cellWatches", "ignoredErrors", "smartTags", "drawing", "legacyDrawing", "legacyDrawingHF", "picture", "oleObjects", "controls", "webPublishItems", "tableParts", "extLst"],
  sheetViews: ["sheetView", "extLst"],
  sheetView: ["pane", "selection", "pivotSelection", "extLst"],
  cols: ["col"],
  sheetData: ["row"],
  row: ["c", "extLst"],
  c: ["f", "v", "is", "extLst"],
  mergeCells: ["mergeCell"],
  styleSheet: ["numFmts", "fonts", "fills", "borders", "cellStyleXfs", "cellXfs", "cellStyles", "dxfs", "tableStyles", "colors", "extLst"],
  numFmts: ["numFmt"],
  fonts: ["font"],
  // (The schema lets a font's children stand in any order; this is the order Excel writes and some readers expect.)
  font: ["b", "i", "strike", "condense", "extend", "outline", "shadow", "u", "vertAlign", "sz", "color", "name", "family", "charset", "scheme"],
  fills: ["fill"],
  fill: ["patternFill|gradientFill"],
  borders: ["border"],
  border: ["start", "end", "left", "right", "top", "bottom", "diagonal", "vertical", "horizontal"],
  left: ["color"],
  right: ["color"],
  top: ["color"],
  bottom: ["color"],
  cellStyleXfs: ["xf"],
  cellXfs: ["xf"],
  xf: ["alignment", "protection", "extLst"],
  cellStyles: ["cellStyle"],
  sst: ["si", "extLst"],
  si: ["t", "r", "rPh", "phoneticPr"],
};
const SML_REPEATED = new Set(["workbookView", "sheet", "sheetView", "col", "row", "c", "mergeCell", "numFmt", "font", "fill", "border", "xf", "cellStyle", "si"]);
const smlErrors = (bytes: Uint8Array): string[] => {
  const d = open(bytes);
  return Object.keys(d.parts).filter((p) => /^xl\/.*\.xml$/.test(p)).flatMap((p) => orderErrors(d.xml(p), p, SML_ORDER, SML_REPEATED));
};

/** A page with a drawn table: merged header, numbers, a date, bold and italic cells, an empty cell. */
function drawn(): Workbook {
  const rules = [h(100, 100, 500), h(130, 100, 500), h(160, 100, 500), h(190, 100, 500), v(100, 100, 190), v(300, 100, 190), v(400, 100, 190), v(500, 100, 190)];
  const lines = [
    cell("Item", 104, 120, "l", { bold: true }), cell("Due", 396, 120, "r", { bold: true }), cell("Amount", 496, 120, "r", { bold: true }),
    cell("Flour & <salt>", 104, 150), cell("12 Mar 2024", 396, 150, "r"), cell("1,234.50", 496, 150, "r"),
    cell("Butter", 104, 180, "l", { italic: true }), cell("(187.20)", 496, 180, "r"),
  ];
  return planWorkbook(model([page(lines, { rules })]), { content: "tables", sheets: "per-table" });
}

describe("the .xlsx package (spec f14-pdf-to-office.md §6 \"A valid minimal workbook\"; AC-1961)", () => {
  it("holds the parts Excel asks for, each named in the content types and reached by a relationship", () => {
    const d = open(writeXlsx(book([sheet([[text(0, "a")]]), sheet([[text(0, "b")]], { name: "Table 2" })])).bytes);
    expect(Object.keys(d.parts).sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/sharedStrings.xml", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]);
    const types = d.raw("[Content_Types].xml");
    for (const part of ["/xl/workbook.xml", "/xl/styles.xml", "/xl/sharedStrings.xml", "/xl/worksheets/sheet1.xml", "/xl/worksheets/sheet2.xml"]) expect(types).toContain(`PartName="${part}"`);
    expect(types).toContain("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml");
    expect(d.raw("_rels/.rels")).toContain('Target="xl/workbook.xml"');
    const rels = findAll(d.xml("xl/_rels/workbook.xml.rels"), "Relationship");
    expect(rels.map((r) => r.attrs.Target).sort()).toEqual(["sharedStrings.xml", "styles.xml", "worksheets/sheet1.xml", "worksheets/sheet2.xml"]);
    // Each sheet of the workbook names the relationship of its own part.
    const sheets = findAll(d.xml(XLSX_PARTS.workbook), "sheet");
    expect(sheets.map((s) => [s.attrs.name, s.attrs.sheetId])).toEqual([["Table 1", "1"], ["Table 2", "2"]]);
    expect(sheets.map((s) => rels.find((r) => r.attrs.Id === s.attrs["r:id"])!.attrs.Target)).toEqual(["worksheets/sheet1.xml", "worksheets/sheet2.xml"]);
  });

  it("writes text as a string cell, never as a formula, whatever the text is", () => {
    const risky = ["=1+1", "+44 20 7946 0000", "-SUM(A1:A9)", "@import", '=HYPERLINK("http://x","y")', "=cmd|' /C calc'!A0", "\t=1"];
    const d = open(writeXlsx(book([sheet(risky.map((t) => [text(0, t)]))])).bytes);
    const cells = d.cells();
    risky.forEach((t, r) => expect(cells.get(`A${r + 1}`)).toMatchObject({ type: "s", value: t }));
    for (const path of Object.keys(d.parts)) expect(d.raw(path)).not.toMatch(/<f[\s>/]/);
    // No inline strings either: every text is in the shared strings, each once.
    expect(d.raw(XLSX_PARTS.sheet(1))).not.toContain("inlineStr");
    const twice = open(writeXlsx(book([sheet([[text(0, "same"), text(1, "same")], [text(0, "same"), text(1, "other")]])])).bytes);
    expect(twice.strings).toEqual(["same", "other"]);
    expect(twice.xml(XLSX_PARTS.strings).attrs).toMatchObject({ count: "4", uniqueCount: "2" });
  });

  it("keeps the characters of a text: markup characters, spaces at its ends, a line break, other scripts", () => {
    const texts = ["Flour & <salt> \"fine\"", "  two spaces before", "line one\nline two", "नमस्ते दुनिया", "€ 12 – ½ kg", "a\u0001b"];
    const d = open(writeXlsx(book([sheet(texts.map((t) => [text(0, t)]))])).bytes);
    // (A control character XML cannot hold is left out; everything else is as it was.)
    expect(d.strings).toEqual([...texts.slice(0, 5), "ab"]);
    expect(d.raw(XLSX_PARTS.strings)).toContain('<t xml:space="preserve">  two spaces before</t>');
    // A cell with a line break wraps, or Excel shows it on one line.
    expect(child(d.cells().get("A3")!.xf, "alignment")!.attrs.wrapText).toBe("1");
  });

  it("writes a number as a number under the format the PDF showed, and a date as a date", () => {
    // ("15-" stood where "15.00-" stands: a trailing minus after a bare whole number is no longer an amount, AC-1989.)
    const shown = ["1,234.50", "(1,187.20)", "12.5%", "₹ 1,25,000.00", "$93.50", "1.234,50 €", "15.00-", "42"];
    const d = open(writeXlsx(book([sheet([shown.map((s, c) => typed(c, s)), [typed(0, "12 Mar 2024"), typed(1, "2024-03-12")]])])).bytes);
    const cells = d.cells();
    const got = shown.map((_, c) => cells.get(`${columnName(c)}1`)!);
    expect(got.map((g) => [g.type, Number(g.value)])).toEqual([["n", 1234.5], ["n", -1187.2], ["n", 0.125], ["n", 125000], ["n", 93.5], ["n", 1234.5], ["n", -15], ["n", 42]]);
    expect(got[0].format).toBe("#,##0.00");
    expect(got[1].format).toBe("#,##0.00;(#,##0.00)");
    expect(got[2].format).toBe("0.0%");
    expect(got[3].format).toContain("##\\,##\\,##0.00");
    expect(got[3].format).toContain('"₹ "');
    expect(got[4].format).toBe('"$"0.00');
    expect(got[5].format).toBe('#,##0.00" €"');
    expect(got[6].format).toBe("0.00;0.00-");
    // A whole number with nothing about it is in the general format: no style of its own.
    expect(got[7].format).toBe("0");
    // A bank's Cr and Dr: the amount as written, positive, with its side after it in the format. No sign is made up (AC-1986).
    const sides = open(writeXlsx(book([sheet([[typed(0, "1,234.50 Cr"), typed(1, "500.00 Dr")]])])).bytes).cells();
    expect([sides.get("A1"), sides.get("B1")].map((c) => [c!.type, c!.value, c!.format])).toEqual([["n", "1234.5", '#,##0.00" Cr"'], ["n", "500", '0.00" Dr"']]);
    // 12 March 2024 is day 45363 of Excel's calendar.
    expect([cells.get("A2")!.value, cells.get("A2")!.format]).toEqual(["45363", "dd mmm yyyy"]);
    expect([cells.get("B2")!.value, cells.get("B2")!.format]).toEqual(["45363", "yyyy-mm-dd"]);
    // Each format is written once, from id 164 up, and the cells that share it share a style.
    const styles = d.xml(XLSX_PARTS.styles);
    const ids = findAll(styles, "numFmt").map((f) => Number(f.attrs.numFmtId));
    expect(ids).toEqual(ids.map((_, i) => 164 + i));
    expect(child(styles, "numFmts")!.attrs.count).toBe(String(ids.length));
    expect(child(styles, "cellXfs")!.attrs.count).toBe(String(findAll(child(styles, "cellXfs")!, "xf").length));
  });

  it("writes no width that is not a number: a column of a box with no size has Excel's own width, and the workbook passes its check (AC-2005)", () => {
    const planned = book([sheet([[text(0, "a"), text(1, "b"), text(2, "c"), text(3, "d"), text(4, "e"), text(5, "f")]], { widths: [12, NaN, Infinity, -Infinity, 0, 900] })]);
    const out = writeXlsx(planned);
    expect(checkXlsx(out.bytes, planned)).toEqual({ ok: true });
    const cols = findAll(open(out.bytes).xml(XLSX_PARTS.sheet(1)), "col");
    expect(cols.map((c) => [c.attrs.min, c.attrs.width])).toEqual([["1", "12"], ["6", "255"]]);
  });

  it("keeps what the table looked like: header in view, merged cells, column widths, sides, bold and italic, borders", () => {
    const planned = drawn();
    const d = open(writeXlsx(planned).bytes);
    const ws = d.xml(XLSX_PARTS.sheet(1));
    expect(findAll(ws, "pane")[0].attrs).toEqual({ ySplit: "1", topLeftCell: "A2", activePane: "bottomLeft", state: "frozen" });
    const cols = findAll(ws, "col");
    expect(cols.map((c) => [c.attrs.min, c.attrs.max, c.attrs.customWidth])).toEqual([["1", "1", "1"], ["2", "2", "1"], ["3", "3", "1"]]);
    // 200 pt of text column against 100 pt for each of the others.
    expect(Number(cols[0].attrs.width)).toBeGreaterThan(1.5 * Number(cols[1].attrs.width));
    const cells = d.cells();
    const fonts = findAll(d.xml(XLSX_PARTS.styles), "font");
    const fontOf = (ref: string) => fonts[Number(cells.get(ref)!.xf.attrs.fontId)];
    expect([child(fontOf("A1"), "b") !== undefined, child(fontOf("A1"), "i") !== undefined]).toEqual([true, false]);
    expect([child(fontOf("A3"), "b") !== undefined, child(fontOf("A3"), "i") !== undefined]).toEqual([false, true]);
    expect(child(fontOf("A2"), "b")).toBeUndefined();
    // A drawn table's cells are drawn in the sheet, the empty one too.
    for (const ref of ["A1", "B2", "C3", "B3"]) expect(cells.get(ref)!.xf.attrs.borderId).toBe("1");
    expect(cells.get("B3")!.value).toBeUndefined();
    expect(child(cells.get("C1")!.xf, "alignment")!.attrs.horizontal).toBe("right");
    expect(child(cells.get("A2")!.xf, "alignment")!.attrs.horizontal).toBeUndefined();
    expect(cells.get("A2")!.value).toBe("Flour & <salt>");
    expect([cells.get("B2")!.value, cells.get("C2")!.value, cells.get("C3")!.value]).toEqual(["45363", "1234.5", "-187.2"]);
    // Merged cells.
    const merged = book([sheet([[text(0, "Crop", { colSpan: 2 }), text(1, ""), text(2, "Year", { rowSpan: 2 })], [text(0, "Trees"), text(1, "Tonnes"), text(2, "")]])]);
    const m = open(writeXlsx(merged).bytes).xml(XLSX_PARTS.sheet(1));
    expect(child(m, "mergeCells")!.attrs.count).toBe("2");
    expect(findAll(m, "mergeCell").map((c) => c.attrs.ref)).toEqual(["A1:B1", "C1:C2"]);
    // No header, no pane; no merges, no element for them.
    const plain = open(writeXlsx(book([sheet([[text(0, "a")]])])).bytes).xml(XLSX_PARTS.sheet(1));
    expect(findAll(plain, "pane")).toHaveLength(0);
    expect(child(plain, "mergeCells")).toBeUndefined();
  });

  it("names columns as Excel does, up to the last one a sheet takes", () => {
    expect([0, 25, 26, 27, 701, 702, MAX_COLUMNS - 1].map(columnName)).toEqual(["A", "Z", "AA", "AB", "ZZ", "AAA", "XFD"]);
  });
});

describe("the schema's order in SpreadsheetML (spec §6; AC-1962)", () => {
  it("finds an element out of its place in a worksheet, a cell and the styles", () => {
    expect(orderErrors(parseXml("<worksheet><sheetData/><cols/></worksheet>"), "", SML_ORDER, SML_REPEATED)).toEqual(["/worksheet: <cols> comes after <sheetData>, the schema puts it before"]);
    expect(orderErrors(parseXml("<worksheet><sheetData/><mergeCells/><sheetViews/></worksheet>"), "", SML_ORDER, SML_REPEATED)).toHaveLength(1);
    expect(orderErrors(parseXml("<c><v>1</v><f>A1</f></c>"), "", SML_ORDER, SML_REPEATED)).toEqual(["/c: <f> comes after <v>, the schema puts it before"]);
    expect(orderErrors(parseXml("<styleSheet><fonts/><numFmts/></styleSheet>"), "", SML_ORDER, SML_REPEATED)).toHaveLength(1);
    expect(orderErrors(parseXml("<styleSheet><fonts/><fonts/></styleSheet>"), "", SML_ORDER, SML_REPEATED)).toEqual(["/styleSheet: <fonts> is given twice"]);
    expect(orderErrors(parseXml("<worksheet><sheetData/><tableStyles/></worksheet>"), "", SML_ORDER, SML_REPEATED)).toEqual(["/worksheet: <tableStyles> has no place in <worksheet>"]);
    expect(orderErrors(parseXml("<worksheet><sheetViews><sheetView><pane/></sheetView></sheetViews><sheetFormatPr/><cols><col/><col/></cols><sheetData><row><c><v>1</v></c><c/></row><row/></sheetData><mergeCells><mergeCell/></mergeCells></worksheet>"), "", SML_ORDER, SML_REPEATED)).toEqual([]);
  });

  it("writes every part of a workbook in that order: frozen header, columns, merged cells, formats, fonts, borders", () => {
    const planned = drawn();
    planned.sheets[0].rows[0][0].colSpan = 1;
    const bytes = writeXlsx(planned).bytes;
    expect(smlErrors(bytes)).toEqual([]);
    const merged = book([sheet([[text(0, "Crop", { colSpan: 2, border: true }), text(1, "", { border: true }), typed(2, "1.234,50 €")], [typed(0, "12.5%"), typed(1, "(4)"), typed(2, "12 Mar 2024", { bold: true, italic: true, align: "center", wrap: true })]], { frozen: 1 }), sheet([], { name: "Empty", widths: [] })]);
    const out = writeXlsx(merged).bytes;
    expect(smlErrors(out)).toEqual([]);
    // What the lists were checked against: the elements are all there to be looked at.
    const d = open(out);
    const names = (node: XmlNode) => node.children.filter((c): c is XmlNode => typeof c !== "string").map((c) => c.name);
    expect(names(d.xml(XLSX_PARTS.sheet(1)))).toEqual(["dimension", "sheetViews", "sheetFormatPr", "cols", "sheetData", "mergeCells"]);
    expect(names(d.xml(XLSX_PARTS.styles))).toEqual(["numFmts", "fonts", "fills", "borders", "cellStyleXfs", "cellXfs", "cellStyles"]);
    expect(names(d.xml(XLSX_PARTS.workbook))).toEqual(["bookViews", "sheets"]);
    expect(names(d.xml(XLSX_PARTS.sheet(2)))).toEqual(["dimension", "sheetViews", "sheetFormatPr", "sheetData"]);
    // The used range, from A1 to the last row and column a cell or a merged cell reaches; "A1" for a sheet with nothing on it.
    expect([child(d.xml(XLSX_PARTS.sheet(1)), "dimension")!.attrs.ref, child(d.xml(XLSX_PARTS.sheet(2)), "dimension")!.attrs.ref]).toEqual(["A1:C2", "A1"]);
    expect(dimensionOf(sheet([[text(0, "a")], [], [text(3, "b", { rowSpan: 2, colSpan: 2 })]]))).toBe("A1:E4");
    expect(dimensionOf(sheet([[text(0, "only")]]))).toBe("A1");
  });
});

describe("what a sheet takes (spec §6; AC-1960)", () => {
  it("goes on in a further sheet past row 1,048,576, leaves out what stands past column XFD, and counts both", () => {
    const rows: SheetCell[][] = new Array<SheetCell[]>(MAX_ROWS + 3).fill([]);
    rows[0] = [text(0, "Name"), text(MAX_COLUMNS - 1, "last column"), text(MAX_COLUMNS, "one too many")];
    rows[MAX_ROWS - 1] = [text(0, "tall", { rowSpan: 3 })];
    rows[MAX_ROWS] = [text(1, "first row of the next sheet")];
    const clipped = { cells: 0, sheets: 0, columns: 0, formats: 0 };
    const out = withinLimits([sheet(rows, { frozen: 1 })], clipped);
    expect(out.map((s) => [s.name, s.rows.length, s.frozen])).toEqual([["Table 1", MAX_ROWS, 1], ["Table 1 (2)", 3, 0]]);
    expect(clipped).toEqual({ cells: 0, sheets: 1, columns: 1, formats: 0 });
    expect(out[0].rows[0].map((c) => c.value.text)).toEqual(["Name", "last column"]);
    expect(out[1].rows[0][0].value.text).toBe("first row of the next sheet");
    // A merged cell ends at the cut.
    expect(out[0].rows[MAX_ROWS - 1][0].rowSpan).toBe(1);
    // A sheet within the limits is as it was.
    const small = sheet([[text(0, "a")]]);
    expect(withinLimits([small], clipped)).toEqual([small]);
  });

  it("keeps a number or a date as text once the workbook has no number format left for it, and counts it (AC-1990)", () => {
    // 200 amounts, each with a unit of its own after it: 200 formats, and a workbook takes fewer.
    const amount = (col: number, n: number): SheetCell => ({ ...text(col, `${n}.50 u${n}`), value: { kind: "number", text: `${n}.50 u${n}`, value: n + 0.5, plain: `${n}.50`, style: { decimals: 2, grouping: "none", negative: "minus", percent: false, prefix: "", suffix: ` u${n}` } } });
    const rows = Array.from({ length: 200 }, (_, n) => [amount(0, n), typed(1, "12.5%")]);
    // After them: a date in a format of its own, a date and a number in formats already in use, a number that needs none.
    rows.push([typed(0, "12 Mar 2024"), typed(1, "12.5%"), typed(2, "42")], [amount(0, 7), amount(1, 199)]);
    const clipped = { cells: 0, sheets: 0, columns: 0, formats: 0 };
    const [held] = withinLimits([sheet(rows)], clipped);
    const kinds = (r: number) => held.rows[r].map((c) => c.value.kind);
    expect(MAX_FORMATS).toBe(180);
    // The first 180 formats are kept: 179 of the units and the percentage (the second format met).
    expect(held.rows.slice(0, 200).filter((r) => r[0].value.kind === "number")).toHaveLength(179);
    expect([kinds(178), kinds(179), kinds(199)]).toEqual([["number", "number"], ["text", "number"], ["text", "number"]]);
    // What has no format left is the text the PDF wrote, never a date's serial number or a bare value.
    expect(held.rows[179][0].value).toEqual({ kind: "text", text: "179.50 u179" });
    expect(held.rows[200].map((c) => c.value)).toMatchObject([{ kind: "text", text: "12 Mar 2024" }, { kind: "number", value: 0.125 }, { kind: "number", value: 42 }]);
    expect(kinds(201)).toEqual(["number", "text"]);
    expect(clipped.formats).toBe(21 + 1 + 1);
    // It is written and read back as planned, with no more formats than the workbook takes.
    const planned = { ...book([held]), clipped };
    const out = writeXlsx(planned);
    expect(checkXlsx(out.bytes, planned)).toEqual({ ok: true });
    const d = open(out.bytes);
    expect(findAll(d.xml(XLSX_PARTS.styles), "numFmt")).toHaveLength(180);
    expect(d.cells().get("A201")).toMatchObject({ type: "s", value: "12 Mar 2024" });
    expect(d.cells().get("A180")).toMatchObject({ type: "s", value: "179.50 u179" });
  });
});

describe("the read-back check (spec §6; AC-1964)", () => {
  const planned = () => drawn();
  const repack = (bytes: Uint8Array, change: (parts: Record<string, Uint8Array>) => void) => {
    const parts = unzipSync(bytes);
    change(parts);
    return zipSync(parts);
  };
  const edit = (bytes: Uint8Array, path: string, from: string | RegExp, to: string) =>
    repack(bytes, (parts) => {
      const before = strFromU8(parts[path]);
      const after = before.replace(from, to);
      if (after === before) throw new Error(`nothing to change in ${path}`);
      parts[path] = strToU8(after);
    });

  it("passes the workbook as written, and through the entry that writes it", () => {
    const b = planned();
    expect(checkXlsx(writeXlsx(b).bytes, b)).toEqual({ ok: true });
    const rules = [h(100, 100, 400), h(130, 100, 400), h(160, 100, 400), v(100, 100, 160), v(250, 100, 160), v(400, 100, 160)];
    const doc = model([page([cell("Flour", 104, 120), cell("174.00", 396, 120, "r"), cell("Butter", 104, 150), cell("187.20", 396, 150, "r")], { rules })]);
    const out = writeWorkbook(doc, { content: "tables", sheets: "per-table", format: "xlsx" });
    expect(out.check).toEqual({ ok: true });
    expect(out.sheets).toMatchObject({ tables: 1, rows: 2, sheets: 1 });
    expect(out.documentBytes).toBeGreaterThan(0);
  });

  it("refuses a workbook whose cells are not the planned ones", () => {
    const b = planned();
    const bytes = writeXlsx(b).bytes;
    const sheet1 = XLSX_PARTS.sheet(1);
    // A number that is another number, a text that is another text, a cell left out, a cell too many.
    expect(checkXlsx(edit(bytes, sheet1, "<v>1234.5</v>", "<v>1234.6</v>"), b)).toMatchObject({ ok: false, reason: "cell-differs" });
    expect(checkXlsx(edit(bytes, XLSX_PARTS.strings, "Butter", "Butler"), b)).toMatchObject({ ok: false, reason: "cell-differs" });
    expect(checkXlsx(edit(bytes, sheet1, /<c r="C3"[^>]*><v>[^<]*<\/v><\/c>/, ""), b)).toMatchObject({ ok: false, reason: "cell-differs" });
    expect(checkXlsx(edit(bytes, sheet1, "</row></sheetData>", '<c r="D3"><v>1</v></c></row></sheetData>'), b)).toMatchObject({ ok: false, reason: "cell-differs" });
    // A number written as text, and a formula in place of a value.
    expect(checkXlsx(edit(bytes, sheet1, /<c r="C2"([^>]*)><v>1234.5<\/v>/, '<c r="C2"$1 t="s"><v>0</v>'), b)).toMatchObject({ ok: false, reason: "cell-differs" });
    expect(checkXlsx(edit(bytes, sheet1, "<v>1234.5</v>", "<f>1+1</f><v>1234.5</v>"), b)).toMatchObject({ ok: false, reason: "cell-differs", detail: expect.stringContaining("formula") });
    // A merged cell that was not written.
    const merged = book([sheet([[text(0, "Crop", { colSpan: 2 }), text(1, "")], [text(0, "a"), text(1, "b")]])]);
    const mergedBytes = writeXlsx(merged).bytes;
    expect(checkXlsx(mergedBytes, merged)).toEqual({ ok: true });
    expect(checkXlsx(edit(mergedBytes, sheet1, /<mergeCells.*<\/mergeCells>/, ""), merged)).toMatchObject({ ok: false, reason: "cell-differs", detail: expect.stringContaining("merged") });
  });

  it("refuses a workbook with a sheet missing or misnamed, a part missing, or XML that does not parse", () => {
    const two = book([sheet([[text(0, "a")]]), sheet([[text(0, "b")]], { name: "Table 2" })]);
    const bytes = writeXlsx(two).bytes;
    expect(checkXlsx(bytes, two)).toEqual({ ok: true });
    expect(checkXlsx(writeXlsx(book([two.sheets[0]])).bytes, two)).toMatchObject({ ok: false, reason: "sheet-count" });
    expect(checkXlsx(edit(bytes, XLSX_PARTS.workbook, 'name="Table 2"', 'name="Other"'), two)).toMatchObject({ ok: false, reason: "sheet-count" });
    expect(checkXlsx(repack(bytes, (parts) => void delete parts[XLSX_PARTS.styles]), two)).toMatchObject({ ok: false, reason: "missing-part" });
    expect(checkXlsx(edit(bytes, XLSX_PARTS.sheet(2), "</sheetData>", "</sheetdata>"), two)).toMatchObject({ ok: false, reason: "bad-xml" });
    expect(checkXlsx(new Uint8Array([1, 2, 3]), two)).toMatchObject({ ok: false, reason: "not-a-package" });
  });

  it("reads each .csv back too: a field changed, a row lost, a file lost", () => {
    const b = planned();
    const files = b.sheets.map(writeCsv);
    expect(checkCsv(files, b)).toEqual({ ok: true });
    const changed = strToU8(strFromU8(files[0]).replace("1234.50", "1234.60"));
    expect(checkCsv([changed], b)).toMatchObject({ ok: false, reason: "cell-differs" });
    const lost = strToU8(strFromU8(files[0]).split("\r\n").slice(0, -2).join("\r\n") + "\r\n");
    expect(checkCsv([lost], b)).toMatchObject({ ok: false, reason: "cell-differs" });
    expect(checkCsv([], b)).toMatchObject({ ok: false, reason: "sheet-count" });
    expect(checkCsv([strToU8('a,"b\r\n')], b)).toMatchObject({ ok: false, reason: "bad-xml" });
    const out = writeWorkbook(model([page([])]), { content: "tables", sheets: "per-table", format: "csv" });
    expect([out.bytes.length, out.sheets.sheets, out.check.ok]).toEqual([0, 0, true]);
  });
});

describe("a long table (spec §6 \"Memory\"; AC-1967)", () => {
  it("writes a table of a thousand pages as one sheet, its rows passed to the deflater as they are written", { timeout: 120_000 }, () => {
    const pages = Array.from({ length: 1000 }, (_, p) => {
      const lines: TextLine[] = [cell("Date", 72, 100, "l", { bold: true }), cell("Particulars", 150, 100, "l", { bold: true }), cell("Amount", 420, 100, "r", { bold: true }), cell("Balance", 520, 100, "r", { bold: true })];
      for (let i = 0; i < 20; i++) {
        const n = p * 20 + i + 1;
        lines.push(cell(`${String(13 + (n % 15)).padStart(2, "0")}/04/2025`, 72, 114 + 14 * i), cell(`Payment number ${n}`, 150, 114 + 14 * i), cell(`${(n % 900) + 1},250.00`, 420, 114 + 14 * i, "r"), cell(`12,${String(10 + (n % 80)).padStart(2, "0")},500.75`, 520, 114 + 14 * i, "r"));
      }
      return page(lines);
    });
    const out = writeWorkbook(model(pages), { content: "tables", sheets: "per-table", format: "xlsx" });
    expect(out.check).toEqual({ ok: true });
    expect(out.sheets).toMatchObject({ tables: 1, rows: 20_001, sheets: 1, emptyPages: [] });
    // The sheet part is several megabytes of XML and was never one string: the package holds it packed.
    expect(out.documentBytes).toBeGreaterThan(3_000_000);
    expect(out.bytes.length).toBeLessThan(out.documentBytes / 4);
    const d = open(out.bytes);
    const ws = d.raw(XLSX_PARTS.sheet(1));
    expect(ws.match(/<row /g)).toHaveLength(20_001);
    expect(ws).toContain('<pane ySplit="1"');
    // Every description is its own string; the header's four are there once.
    expect(d.strings).toHaveLength(20_000 + 4);
  });

  it("hands a sheet to the package in pieces, never as one string", () => {
    const real = OfficePackage.prototype.openXml;
    const pieces = new Map<string, number[]>();
    const spy = vi.spyOn(OfficePackage.prototype, "openXml").mockImplementation(function (this: OfficePackage, path: string, type?: string) {
      const part = real.call(this, path, type);
      const sizes: number[] = [];
      pieces.set(path, sizes);
      return { write: (xml: string) => (sizes.push(xml.length), part.write(xml)), end: () => part.end(), get size() { return part.size; } };
    });
    const rows = Array.from({ length: 2000 }, (_, r) => [text(0, `Row ${r}`), typed(1, `${r}.50`)]);
    const b = book([sheet(rows)]);
    const out = writeXlsx(b);
    spy.mockRestore();
    expect(checkXlsx(out.bytes, b)).toEqual({ ok: true });
    const sizes = pieces.get(XLSX_PARTS.sheet(1))!;
    // 2,000 rows, 256 at a time: the head, seven full pieces, the rest with the tail.
    expect(sizes.length).toBe(1 + 7 + 1);
    expect(Math.max(...sizes)).toBeLessThan(256 * 120);
    // The shared strings are written the same way.
    expect(pieces.has(XLSX_PARTS.strings)).toBe(true);
  });
});
