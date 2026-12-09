/**
 * The .xlsx writer (spec docs/specs/f14-pdf-to-office.md §6 "A valid minimal workbook"): the sheets
 * `planWorkbook` laid out, as SpreadsheetML. Each sheet's rows go through the deflater as they are
 * written (`OfficePackage.openXml`), so a workbook of a thousand pages is never one string.
 *
 * Text is always a string cell that points into the shared strings, never a formula: a cell that
 * reads "=1+1" in the PDF is the text "=1+1" in the sheet. Shared strings, not inline ones
 * (`t="inlineStr"`): Excel, LibreOffice and Google Sheets read both, but readers that do not are on
 * record (see the spec), and the table costs one map of the distinct texts.
 */
import { numberFormat } from "./cell-values";
import { esc, OfficePackage, REL } from "./package";
import { MAX_FORMATS, mergesOf, type Sheet, type SheetCell, type Workbook } from "./sheets";
import { finite } from "./units";

export const XLSX_PARTS = {
  workbook: "xl/workbook.xml",
  styles: "xl/styles.xml",
  strings: "xl/sharedStrings.xml",
  sheet: (n: number) => `xl/worksheets/sheet${n}.xml`,
};

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const TYPE = {
  workbook: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
  sheet: "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml",
  styles: "application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml",
  strings: "application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml",
};
const REL_SHEET = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet";
const REL_STRINGS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings";

/** The first id a workbook's own number formats may take. */
const FIRST_FORMAT = 164;
/** Rows written to the deflater at a time. */
const ROWS_A_PIECE = 256;

/** "A", "B", … "Z", "AA", … for a column counted from 0. */
export function columnName(col: number): string {
  let out = "";
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  return out;
}

/** The cell formats of a workbook (`cellXfs`), each written once. */
class Styles {
  private xfs = new Map<string, number>();
  private formats = new Map<string, number>();
  private list: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];

  private formatId(code: string): number {
    if (code === "General") return 0;
    const had = this.formats.get(code);
    if (had !== undefined) return had;
    // (The plan holds no more formats than this: `withinLimits` keeps a number or a date past it as text.)
    if (this.formats.size >= MAX_FORMATS) throw new Error("More number formats than a workbook takes");
    const id = FIRST_FORMAT + this.formats.size;
    this.formats.set(code, id);
    return id;
  }

  of(cell: SheetCell): number {
    const v = cell.value;
    const format = v.kind === "number" ? this.formatId(numberFormat(v.style)) : v.kind === "date" ? this.formatId(v.format) : 0;
    const font = (cell.bold ? 1 : 0) + (cell.italic ? 2 : 0);
    const wrap = cell.wrap || v.text.includes("\n");
    const key = `${format}|${font}|${cell.border ? 1 : 0}|${cell.align ?? ""}|${wrap ? 1 : 0}`;
    const had = this.xfs.get(key);
    if (had !== undefined) return had;
    // Every cell stands at the top of its row: beside a cell of several lines, a row reads from its first line.
    const alignment = `<alignment${cell.align ? ` horizontal="${cell.align}"` : ""} vertical="top"${wrap ? ' wrapText="1"' : ""}/>`;
    const xf = `<xf numFmtId="${format}" fontId="${font}" fillId="0" borderId="${cell.border ? 1 : 0}" xfId="0"${format ? ' applyNumberFormat="1"' : ""}${font ? ' applyFont="1"' : ""}${cell.border ? ' applyBorder="1"' : ""} applyAlignment="1">${alignment}</xf>`;
    const id = this.list.push(xf) - 1;
    this.xfs.set(key, id);
    return id;
  }

  xml(): string {
    const font = (extra: string) => `<font>${extra}<sz val="11"/><name val="Calibri"/><family val="2"/></font>`;
    const side = (name: string) => `<${name} style="thin"><color auto="1"/></${name}>`;
    return (
      `<styleSheet xmlns="${MAIN}">` +
      (this.formats.size ? `<numFmts count="${this.formats.size}">${[...this.formats].map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${esc(code)}"/>`).join("")}</numFmts>` : "") +
      `<fonts count="4">${font("")}${font("<b/>")}${font("<i/>")}${font("<b/><i/>")}</fonts>` +
      `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
      `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${side("left")}${side("right")}${side("top")}${side("bottom")}<diagonal/></border></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="${this.list.length}">${this.list.join("")}</cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
      `</styleSheet>`
    );
  }
}

/** A number as SpreadsheetML holds it (xsd:double): the shortest text that reads back as the same number. */
const numberText = (n: number) => String(n);
const preserve = (s: string) => (/^\s|\s$|\n|\s{2}/.test(s) ? ' xml:space="preserve"' : "");

export type XlsxResult = { bytes: Uint8Array; /** Bytes of the sheet parts before they are packed. */ documentBytes: number };

export function writeXlsx(book: Workbook): XlsxResult {
  const pkg = new OfficePackage();
  const styles = new Styles();
  const strings = new Map<string, number>();
  let stringUses = 0;
  const stringId = (text: string) => {
    stringUses++;
    let id = strings.get(text);
    if (id === undefined) strings.set(text, (id = strings.size));
    return id;
  };
  pkg.relate("", REL.officeDocument, XLSX_PARTS.workbook);
  let documentBytes = 0;
  const sheetRefs: string[] = [];
  book.sheets.forEach((sheet, i) => {
    const path = XLSX_PARTS.sheet(i + 1);
    const rid = pkg.relate(XLSX_PARTS.workbook, REL_SHEET, path.slice("xl/".length));
    sheetRefs.push(`<sheet name="${esc(sheet.name)}" sheetId="${i + 1}" r:id="${rid}"/>`);
    const part = pkg.openXml(path, TYPE.sheet);
    writeSheet(sheet, part.write, styles, stringId);
    part.end();
    documentBytes += part.size;
  });
  pkg.addXml(XLSX_PARTS.workbook, `<workbook xmlns="${MAIN}" xmlns:r="${R}"><bookViews><workbookView/></bookViews><sheets>${sheetRefs.join("")}</sheets></workbook>`, TYPE.workbook);
  pkg.relate(XLSX_PARTS.workbook, REL.styles, "styles.xml");
  pkg.addXml(XLSX_PARTS.styles, styles.xml(), TYPE.styles);
  pkg.relate(XLSX_PARTS.workbook, REL_STRINGS, "sharedStrings.xml");
  const sst = pkg.openXml(XLSX_PARTS.strings, TYPE.strings);
  sst.write(`<sst xmlns="${MAIN}" count="${stringUses}" uniqueCount="${strings.size}">`);
  let piece = "";
  for (const text of strings.keys()) {
    piece += `<si><t${preserve(text)}>${esc(text)}</t></si>`;
    if (piece.length > 60_000) {
      sst.write(piece);
      piece = "";
    }
  }
  sst.write(`${piece}</sst>`);
  sst.end();
  return { bytes: pkg.toBytes(), documentBytes };
}

/** The used range of a sheet ("A1:F71"; "A1" for an empty one): from the first cell to the last row and column a cell or a merged cell reaches. */
export function dimensionOf(sheet: Sheet): string {
  let lastRow = 0;
  let lastCol = 0;
  sheet.rows.forEach((cells, r) => {
    for (const c of cells) {
      lastRow = Math.max(lastRow, r + c.rowSpan);
      lastCol = Math.max(lastCol, c.col + c.colSpan);
    }
  });
  return lastRow && (lastRow > 1 || lastCol > 1) ? `A1:${columnName(lastCol - 1)}${lastRow}` : "A1";
}

function writeSheet(sheet: Sheet, write: (xml: string) => void, styles: Styles, stringId: (text: string) => number): void {
  const frozen = Math.min(sheet.frozen, Math.max(0, sheet.rows.length - 1));
  const view = frozen > 0 ? `<sheetView workbookViewId="0"><pane ySplit="${frozen}" topLeftCell="A${frozen + 1}" activePane="bottomLeft" state="frozen"/></sheetView>` : `<sheetView workbookViewId="0"/>`;
  // (A width that is no number, from a box with no size, is left out: the column has Excel's own width. 255 is the widest Excel takes.)
  const cols = sheet.widths.map((w, c) => (finite(w) > 0 ? `<col min="${c + 1}" max="${c + 1}" width="${Math.min(255, w)}" customWidth="1"/>` : "")).join("");
  write(`<worksheet xmlns="${MAIN}" xmlns:r="${R}"><dimension ref="${dimensionOf(sheet)}"/><sheetViews>${view}</sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols ? `<cols>${cols}</cols>` : ""}<sheetData>`);
  let piece = "";
  sheet.rows.forEach((cells, r) => {
    if (cells.length) {
      piece += `<row r="${r + 1}">`;
      for (const cell of cells) {
        const ref = `${columnName(cell.col)}${r + 1}`;
        const s = styles.of(cell);
        const style = s ? ` s="${s}"` : "";
        const v = cell.value;
        if (v.kind === "number") piece += `<c r="${ref}"${style}><v>${numberText(v.value)}</v></c>`;
        else if (v.kind === "date") piece += `<c r="${ref}"${style}><v>${numberText(v.serial)}</v></c>`;
        else if (v.text) piece += `<c r="${ref}"${style} t="s"><v>${stringId(v.text)}</v></c>`;
        else piece += `<c r="${ref}"${style}/>`;
      }
      piece += "</row>";
    }
    if ((r + 1) % ROWS_A_PIECE === 0) {
      write(piece);
      piece = "";
    }
  });
  const merges = mergesOf(sheet).map((m) => `<mergeCell ref="${columnName(m.col)}${m.row + 1}:${columnName(m.col + m.colSpan - 1)}${m.row + m.rowSpan}"/>`);
  write(`${piece}</sheetData>${merges.length ? `<mergeCells count="${merges.length}">${merges.join("")}</mergeCells>` : ""}</worksheet>`);
}
