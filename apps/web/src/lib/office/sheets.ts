/**
 * From a PDF's pages to the sheets of a workbook (spec docs/specs/f14-pdf-to-office.md §6): the
 * tables of each page, read into cells with their values typed column by column, a table that goes
 * on over pages joined into one, and the whole laid out as the chosen option asks. The xlsx and
 * csv writers both write what this plans, and the read-back check compares against it. Pure.
 */
import { addEvidence, decide, decideColumn, evidenceInText, evidenceOf, footnoteMarks, isCurrency, MARK_SIGNS, markUse, noEvidence, noMarkUse, numberFormat, RAISED_DIGITS, RAISED_SIGNS, readCell, type CellValue, type Evidence, type Reading } from "./cell-values";
import { maxOf, minOf } from "./extent";
import { clamp } from "./units";
import { attachScripts, cleanText, isScanPage, shownContent, type DocModel, type PageModel, type TextLine } from "./page-model";
import { continuation, gridTables, repeatedRows, rowKey, rowsOf, type Table } from "./tables";

export type ExcelContent = "tables" | "page";
export type ExcelSheets = "per-table" | "per-page" | "one";
export type ExcelFormat = "xlsx" | "csv";
/**
 * `content`: only the tables, or everything on the page laid on the grid. `sheets`: a sheet for
 * each table, one for each page, or everything on one. (A whole page is not cut into tables: with
 * "page", "per-table" gives a sheet for each page.)
 */
export type ExcelOptions = { content: ExcelContent; sheets: ExcelSheets; format: ExcelFormat };

export type SheetCell = {
  col: number;
  value: CellValue;
  bold: boolean;
  italic: boolean;
  align?: "left" | "right" | "center";
  wrap: boolean;
  /** The cell of a table with a drawn grid. */
  border: boolean;
  colSpan: number;
  rowSpan: number;
};
/** A row's cells, left to right; columns no cell names are empty. */
export type SheetRow = SheetCell[];
export type Sheet = { name: string; rows: SheetRow[]; /** Column widths in Excel's unit (characters of the default font). */ widths: number[]; /** Header rows kept in view. */ frozen: number };
export type Workbook = {
  sheets: Sheet[];
  /** Tables found (a table that goes on over pages counts once) and the rows they have. */
  tables: number;
  rows: number;
  pages: number;
  /** Pages (from 1) with text but no table, in "Tables only". */
  emptyPages: number[];
  /** Pages (from 1) that are scans: no text, so no tables. */
  scanPages: number[];
  /** Cells whose text was longer than a cell takes, rows and columns beyond a sheet's size, and numbers and dates kept as text because the workbook had no number format left for them. */
  clipped: { cells: number; sheets: number; columns: number; formats: number };
  /** Cells kept as text because their separator reads two ways and nothing said which ("1,234"); the separator of the first, "" when there is none. */
  unsure: { cells: number; mark: "" | "," | "." };
};

/** Excel's limits (support.microsoft.com "Excel specifications and limits"). */
export const MAX_ROWS = 1_048_576;
export const MAX_COLUMNS = 16_384;
export const MAX_CELL_CHARS = 32_767;
export const MAX_SHEET_NAME = 31;
/**
 * Number formats of its own a workbook takes. Excel's limit is "between 200 and 250, depending on
 * the language version" (support.microsoft.com "Excel specifications and limits"); this stays
 * under the lower figure. A number or a date past it is kept as text, as the PDF wrote it: with no
 * format a date would show as its serial number and a percentage as its fraction.
 */
export const MAX_FORMATS = 180;

/** The raised characters a raised run is written with (cell-values.ts has the one set); a footnote's signs and what parts two marks stay as they are. */
const SUPER: Readonly<Record<string, string>> = { ...RAISED_DIGITS, ...RAISED_SIGNS };
const KEEPS = `${MARK_SIGNS}, `;
const SUPER_LETTER: Record<string, string> = { a: "ᵃ", b: "ᵇ", c: "ᶜ", d: "ᵈ", e: "ᵉ", f: "ᶠ", g: "ᵍ", h: "ʰ", i: "ⁱ", j: "ʲ", k: "ᵏ", l: "ˡ", m: "ᵐ", n: "ⁿ", o: "ᵒ", p: "ᵖ", r: "ʳ", s: "ˢ", t: "ᵗ", u: "ᵘ", v: "ᵛ", w: "ʷ", x: "ˣ", y: "ʸ", z: "ᶻ" };

/** A line's text. A raised mark (a footnote's number) is written with the raised digits Unicode has, so "credit2" reads "credit²" and "5.02" stays 5.0 with its mark. */
function lineText(line: TextLine): string {
  if (!line.runs.some((r) => r.vert === "super")) return line.text;
  return line.runs
    .map((r) => {
      if (r.vert !== "super") return r.text;
      const chars = [...r.text];
      // (One raised letter is a mark too: "r" for revised, "p" for preliminary.)
      if (chars.length === 1 && SUPER_LETTER[chars[0]]) return SUPER_LETTER[chars[0]];
      return chars.every((c) => SUPER[c] || KEEPS.includes(c)) ? chars.map((c) => SUPER[c] ?? c).join("") : r.text;
    })
    .join("");
}

type GCell = {
  col: number;
  colSpan: number;
  rowSpan: number;
  text: string;
  reading: Reading;
  value: CellValue;
  bold: boolean;
  italic: boolean;
  align?: "left" | "right" | "center";
  wrap: boolean;
  lines: TextLine[];
};
type GRow = { cells: GCell[]; /** The row's place on its page. */ y0: number; y1: number; baseline: number; size: number; across: boolean };
/** A table read into cells. */
type Grid = { table: Table; page: number; ruled: boolean; /** Column edges, points. */ cols: number[]; rows: GRow[]; /** Leading header rows. */ header: number; /** Leading rows that repeat the header of the table this one continues. */ repeat: number };

const sameBaseline = (a: TextLine, b: TextLine) => Math.abs(a.baseline - b.baseline) <= 0.35 * Math.max(a.size, b.size);

/** The text of a cell's lines: lines on one baseline with a blank between, a wrapped line with a blank, a line that starts anew with a line break. `right`: the cell's right edge. */
function cellText(lines: readonly TextLine[], right: number): string {
  let out = "";
  let prev: TextLine | null = null;
  for (const l of lines) {
    const text = lineText(l).trim();
    if (!text) continue;
    if (prev) {
      if (sameBaseline(prev, l)) out += " ";
      else {
        const first = l.words.find((w) => w.text.trim());
        const room = right - prev.box.x1 - 0.25 * prev.size;
        // The next line's first word had no room left on this one: the text wrapped.
        out += !first || first.x1 - first.x0 > room - 1 ? " " : "\n";
      }
    }
    out += text;
    prev = l;
  }
  return cleanText(out);
}

function makeCell(col: number, colSpan: number, rowSpan: number, lines: TextLine[], right: number, align?: GCell["align"]): GCell {
  const text = cellText(lines, right);
  const runs = lines.flatMap((l) => l.runs).filter((r) => r.text.trim() && !r.vert);
  const reading = readCell(text);
  return { col, colSpan, rowSpan, text, reading, value: { kind: "text", text }, bold: runs.length > 0 && runs.every((r) => r.bold), italic: runs.length > 0 && runs.every((r) => r.italic), align, wrap: new Set(lines.map((l) => Math.round(l.baseline))).size > 1, lines };
}

/** The side a cell's text keeps to in a drawn cell. */
function alignIn(lines: readonly TextLine[], x0: number, x1: number): GCell["align"] {
  if (!lines.length) return undefined;
  const left = minOf(lines, (l) => l.box.x0) - x0;
  const right = x1 - maxOf(lines, (l) => l.box.x1);
  if (Math.abs(left - right) <= 2 && left > 4) return "center";
  return right < left - 3 && right <= 8 ? "right" : undefined;
}

/**
 * A statement of accounts sets the currency sign at the left of a column and the amount at its right:
 * without rules that reads as two columns, "$" and "69,958". A column that holds nothing but
 * currency signs, each with a cell beside it on its right, is put into that column: the amount
 * reads "$ 69,958", a number shown with its sign.
 */
function foldSigns(table: Table): Table {
  if (table.ruled) return table;
  let out = table;
  for (let c = out.cols.length - 3; c >= 0; c--) {
    const own = out.cells.filter((x) => x.col === c && x.colSpan === 1 && x.lines.length);
    if (!own.length) continue;
    if (!own.every((x) => isCurrency(x.lines.map((l) => l.text.trim()).join("")))) continue;
    const beside = (x: Table["cells"][number]) => out.cells.find((y) => y.row === x.row && y.col === c + 1 && y.colSpan === 1);
    if (!own.every((x) => beside(x)?.lines.length)) continue;
    const signs = new Map(own.map((x) => [beside(x)!, x.lines]));
    const cells = out.cells
      .filter((x) => !(x.col === c && x.colSpan === 1))
      .map((x) => {
        const lines = signs.has(x) ? [...signs.get(x)!, ...x.lines] : x.lines;
        return x.col > c ? { ...x, col: x.col - 1, lines } : x.col + x.colSpan > c ? { ...x, colSpan: x.colSpan - 1, lines } : x;
      });
    out = { ...out, cells, cols: out.cols.filter((_, k) => k !== c + 1), aligns: out.aligns?.filter((_, k) => k !== c) };
  }
  return out;
}

function readTable(table: Table, page: number, rules: PageModel["rules"]): Grid {
  const rows: GRow[] = [];
  const nr = table.rows.length - 1;
  for (let r = 0; r < nr; r++) rows.push({ cells: [], y0: table.rows[r], y1: table.rows[r + 1], baseline: -Infinity, size: 10, across: false });
  for (const c of table.cells) {
    if (c.row >= nr) continue;
    const right = table.cols[c.col + c.colSpan];
    const across = !table.ruled && c.colSpan > 1;
    const align = table.ruled ? alignIn(c.lines, table.cols[c.col], right) : across ? undefined : table.aligns?.[c.col];
    const row = rows[c.row];
    if (!c.lines.length && !table.ruled) continue;
    row.cells.push(makeCell(c.col, c.colSpan, c.rowSpan, c.lines, right, align === "left" ? undefined : align));
    if (across) row.across = true;
    if (c.lines.length) {
      row.baseline = Math.max(row.baseline, maxOf(c.lines, (l) => l.baseline));
      row.size = c.lines[0].size;
    }
  }
  for (const row of rows) {
    row.cells.sort((a, b) => a.col - b.col);
    if (row.baseline === -Infinity) row.baseline = row.y1;
  }
  const grid: Grid = { table, page, ruled: table.ruled, cols: table.cols, rows, header: 0, repeat: 0 };
  if (!table.ruled) {
    joinBands(grid, rules);
    joinWraps(grid);
  }
  return grid;
}

const filled = (row: GRow) => row.cells.filter((c) => c.text);
const isValue = (c: GCell) => c.reading.kind !== "text";
const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[s.length >> 1] : 0;
};
/** A year standing as a column's name. */
const isYear = (c: GCell) => c.reading.kind === "number" && c.reading.bare && /^(19|20)\d\d$/.test(c.text);
const NUMBERED = /^\d{1,3}[.)]?(\s|$)/;

/** `from`'s cells go into `into`: side by side where a column is free, as a further line of the cell where it is not. */
function mergeRows(into: GRow, from: GRow, grid: Grid, order: "after" | "before" = "after"): void {
  for (const c of from.cells) {
    if (!c.text) continue;
    const at = into.cells.find((x) => x.col === c.col);
    if (!at || !at.text) {
      if (at) into.cells.splice(into.cells.indexOf(at), 1);
      into.cells.push(c);
      continue;
    }
    const lines = order === "after" ? [...at.lines, ...c.lines] : [...c.lines, ...at.lines];
    into.cells[into.cells.indexOf(at)] = { ...makeCell(at.col, at.colSpan, at.rowSpan, lines, grid.cols[at.col + at.colSpan], at.align), wrap: true };
  }
  into.cells.sort((a, b) => a.col - b.col);
  into.y0 = Math.min(into.y0, from.y0);
  into.y1 = Math.max(into.y1, from.y1);
  into.baseline = Math.max(into.baseline, from.baseline);
}

/**
 * A table without rules comes with every baseline as a row. The rows that are one row of the table
 * are put together: a line set tight under a row in columns the row leaves free, or with fewer
 * cells (a cell's text wrapping); a row of text only, clear of the first column, under a row with
 * values (a description that wraps under its amount); and, where the rows are numbered, a numbered
 * line with no values before the line that has them ("30 Total federal funds sold and reverse" over
 * "RPs  761.1  772.9").
 */
function joinWraps(grid: Grid): void {
  const rows = grid.rows.filter((r) => filled(r).length);
  const full = rows.filter((r) => !r.across && filled(r).length >= 2);
  // The step from one row to the next: between rows with values where there are some (a wrapped name's second line has none, and stands closer).
  const valued = full.filter((r) => r.cells.some(isValue));
  const stepped = valued.length >= 4 ? valued : full;
  const pitch = median(stepped.slice(1).map((r, k) => r.baseline - stepped[k].baseline));
  // (Of the rows with values: the rows of names above them have no number.)
  const firsts = full.filter((r) => r.cells.some((c) => isValue(c) && !isYear(c))).map((r) => filled(r)[0]).filter((c) => c.col === 0);
  const numbered = firsts.length >= 3 && firsts.filter((c) => NUMBERED.test(c.text)).length >= 0.7 * firsts.length;
  const out: GRow[] = [];
  for (const row of rows) {
    const prev = out[out.length - 1];
    if (!prev || prev.across || row.across) {
      out.push(row);
      continue;
    }
    const mine = filled(row);
    const theirs = filled(prev);
    const step = row.baseline - prev.baseline;
    const tight = pitch > 0 && step < 0.8 * pitch;
    const clash = mine.some((c) => isValue(c) && theirs.some((t) => t.col === c.col && isValue(t)));
    const disjoint = mine.every((c) => !theirs.some((t) => t.col === c.col));
    if (tight && !clash && (disjoint || mine.length < theirs.length)) {
      mergeRows(prev, row, grid);
      continue;
    }
    // A numbered line with nothing but its label, and under it the line with the values and no number.
    if (numbered && theirs.length === 1 && theirs[0].col === 0 && NUMBERED.test(theirs[0].text) && mine[0]?.col === 0 && !NUMBERED.test(mine[0].text) && mine.length >= 2 && step <= 1.8 * row.size) {
      out.pop();
      mergeRows(row, prev, grid, "before");
      out.push(row);
      continue;
    }
    // Text only, clear of the first column, under a row with values: the row's text wrapping.
    if (mine.length <= 2 && mine.length < theirs.length && mine.every((c) => c.col > 0 && !isValue(c)) && theirs.some(isValue) && theirs[0].col === 0 && step <= 1.8 * row.size) {
      mergeRows(prev, row, grid);
      continue;
    }
    out.push(row);
  }
  grid.rows = out;
}

/**
 * A table with a rule under every row and none between its columns (a statement): what stands
 * between two rules is one row, however many lines its cells have and wherever in the row its
 * other cells are set. Only where the rules do part rows: three or more of them across the table,
 * a few lines between two, and most of what is between two with one line of several cells.
 */
function joinBands(grid: Grid, rules: PageModel["rules"]): void {
  const { x0, x1 } = grid.table.box;
  const ys = rules
    .filter((r) => r.y0 === r.y1 && r.x0 <= x0 + 0.15 * (x1 - x0) && r.x1 >= x1 - 0.15 * (x1 - x0) && r.y0 > grid.rows[0].y0 && r.y0 < grid.rows[grid.rows.length - 1].y1 + 4)
    .map((r) => r.y0)
    .sort((a, b) => a - b);
  if (ys.length < 3) return;
  const bandOf = (row: GRow) => ys.filter((y) => y < (row.y0 + row.y1) / 2).length;
  const bands = new Map<number, GRow[]>();
  for (const row of grid.rows) {
    if (!filled(row).length) continue;
    const b = bandOf(row);
    bands.set(b, [...(bands.get(b) ?? []), row]);
  }
  const groups = [...bands.values()];
  if (groups.some((g) => g.length > 4 || g.some((r) => r.across)) || groups.filter((g) => g.filter((r) => filled(r).length >= 2).length === 1).length < 0.5 * groups.length) return;
  grid.rows = groups.map((g) => {
    const [first, ...more] = g;
    for (const row of more) mergeRows(first, row, grid);
    return first;
  });
}

const keyOf = (row: GRow) => rowKey(row.cells.map((c) => c.text));

/** How many rows at the top of a table are its header (spec §6 "Structure"). */
function headerRows(grid: Grid, rules: PageModel["rules"]): number {
  const rows = grid.rows;
  if (rows.length < 2) return 0;
  const limit = Math.min(5, rows.length - 1);
  if (grid.ruled) {
    // The first row, and the rows its merged cells reach into (a heading over two columns has their names under it).
    const first = rows[0].cells;
    // (A first row with amounts in it is a row of the table: a list of names and values has no header.)
    if (first.some((c) => isValue(c) && !isYear(c))) return 0;
    const deep = maxOf(first, (c) => c.rowSpan);
    const grouped = first.some((c) => c.colSpan > 1 && c.text) && rows.length > 2 && !rows[1].cells.some(isValue);
    return Math.min(limit, Math.max(1, deep, grouped ? 2 : 1));
  }
  // The rows in bold above the first that is not.
  const bold = (r: GRow) => filled(r).length > 0 && filled(r).every((c) => c.bold);
  let k = 0;
  // (A row with amounts in it is a row of the table, as in a drawn one: a table set all in bold has no header of five rows.)
  while (k < limit && bold(rows[k]) && !rows[k].cells.some((c) => isValue(c) && !isYear(c))) k++;
  if (k > 0 && !rows.slice(k).every(bold)) return k;
  // The rows above a rule drawn across the table near its top.
  const { x0, x1 } = grid.table.box;
  const under = rules.filter((r) => r.y0 === r.y1 && r.x0 <= x0 + 0.2 * (x1 - x0) && r.x1 >= x1 - 0.2 * (x1 - x0) && r.y0 > rows[0].y0 + 2 && r.y0 < rows[limit].y1);
  if (under.length) {
    const y = minOf(under, (r) => r.y0);
    const above = rows.filter((r) => (r.y0 + r.y1) / 2 < y).length;
    if (above >= 1 && above <= limit && !rows.slice(0, above).some((r) => r.cells.some(isValue) && r.cells.filter(isValue).length > filled(r).length / 2)) return above;
  }
  // The rows of names above the first row of values, where the table has columns of values.
  const body = rows.filter((r) => !r.across);
  const columns = grid.cols.length - 1;
  let valued = 0;
  for (let c = 0; c < columns; c++) {
    const cells = body.flatMap((r) => r.cells.filter((x) => x.col === c && x.text));
    if (cells.length >= 2 && cells.filter(isValue).length >= 0.6 * (cells.length - 1)) valued++;
  }
  if (!valued) return 0;
  // (A heading over some of the columns, "Week ending", is a header row when names follow it.)
  k = 0;
  const over = (r: GRow) => r.across || (filled(r).length === 1 && filled(r)[0].col > 0);
  // (A date over a column of numbers is the column's name: "Week ended Dec 2, 2026".)
  const dated = (c: GCell) => c.reading.kind === "date" || c.reading.kind === "date2";
  const numbers = (col: number) => body.flatMap((r) => r.cells.filter((x) => x.col === col && x.reading.kind === "number")).length;
  const dates = (col: number) => body.flatMap((r) => r.cells.filter((x) => x.col === col && dated(x))).length;
  const named = (c: GCell) => !isValue(c) || (dated(c) && numbers(c.col) > dates(c.col));
  while (k < limit && (over(rows[k]) || filled(rows[k]).length >= 2) && rows[k].cells.every(named)) k++;
  while (k > 0 && over(rows[k - 1])) k--;
  // (Years over their columns are names: a row of whole numbers over rows of decimals is a header row too.)
  if (k === 0 && filled(rows[0]).length >= 2 && filled(rows[0]).every((c) => c.reading.kind === "text" || isYear(c))) {
    k = 1;
    while (k < limit && !rows[k].across && filled(rows[k]).length >= 2 && !rows[k].cells.some(isValue)) k++;
  }
  return k;
}

/**
 * How many rows at the top of `table` are its header, by the one set of evidence both writers go by
 * (`headerRows`): the Word writer asks it of the table it is about to join over pages. Counted in
 * the table's own rows (the reading may put several of them into one row of the sheet).
 */
export function tableHeaderRows(table: Table, rules: PageModel["rules"]): number {
  const grid = readTable(table, 0, rules);
  const header = headerRows(grid, rules);
  const body = grid.rows[header];
  if (!header || !body) return 0;
  let rows = 0;
  while (rows + 2 < table.rows.length && (table.rows[rows] + table.rows[rows + 1]) / 2 < body.y0) rows++;
  return rows;
}

/** A table, or one that goes on over pages: its parts, and for each the column of the whole that each of its columns is. */
type Chain = { parts: { grid: Grid; map: number[] }[]; master: Table };

/** A line as it is compared between two pages: a short line's numbers aside (a page number), and a "(continued)" aside. */
const normal = (s: string) => {
  const t = s.replace(/\(?\b(continued|contd?\.?)\)?/gi, "").replace(/\s+/g, " ").trim();
  return t.length <= 24 ? t.replace(/\d+/g, "#") : t;
};

/** The tables of the document in reading order, each with the parts it continues in. */
function chains(pages: readonly { page: PageModel; grids: Grid[]; rest: TextLine[] }[]): Chain[] {
  const out: Chain[] = [];
  let open: { chain: Chain; pageAt: number } | null = null;
  pages.forEach((p, at) => {
    p.grids.forEach((grid, k) => {
      const identity = grid.cols.slice(1).map((_, c) => c);
      if (k === 0 && open && open.pageAt === at - 1) {
        const before = pages[at - 1];
        const last = open.chain.parts[open.chain.parts.length - 1].grid;
        const join = continuation(open.chain.master, grid.table);
        // Between the two parts there is only what every page carries: its running head and foot, a page number.
        const theirs = new Set(before.page.lines.map((l) => normal(l.text)));
        const mine = new Set(p.page.lines.map((l) => normal(l.text)));
        const below = before.rest.filter((l) => l.box.y0 >= last.table.box.y1 - 1 && !mine.has(normal(l.text))).length;
        const above = p.rest.filter((l) => l.box.y1 <= grid.table.box.y0 + 1 && !theirs.has(normal(l.text))).length;
        if (join && below <= 1 && above <= 1) {
          const chain = open.chain;
          if (join.wider === "a") chain.parts.push({ grid, map: join.map });
          else {
            // The new part has the columns of the whole: the parts before it are set in them.
            for (const part of chain.parts) part.map = part.map.map((c) => join.map[c]);
            chain.master = grid.table;
            chain.parts.push({ grid, map: identity });
          }
          open.pageAt = at;
          return;
        }
      }
      const chain: Chain = { parts: [{ grid, map: identity }], master: grid.table };
      out.push(chain);
      if (k === p.grids.length - 1) open = { chain, pageAt: at };
    });
    if (!p.grids.length && open && open.pageAt !== at) open = null;
  });
  return out;
}

/** Marks the header rows of a chain's parts: the first part's header, and in each later part the rows that repeat it. */
function markHeaders(chain: Chain, rulesOf: (grid: Grid) => PageModel["rules"]): void {
  const head = chain.parts[0].grid;
  head.header = headerRows(head, rulesOf(head));
  const said = head.rows.slice(0, Math.max(head.header, 1)).map(keyOf);
  for (const { grid } of chain.parts.slice(1)) {
    // (At most the header the first part has by its own evidence; without any, one row.)
    const same = repeatedRows(said, grid.rows.length, (r) => keyOf(grid.rows[r]));
    // A first row that every part repeats is the header, whatever it looks like.
    if (same && !head.header) head.header = same;
    grid.repeat = same;
    grid.header = same;
  }
}

/** Decides the values of a chain's cells, column by column over all its parts. */
function typeChain(chain: Chain, doc: Evidence, marks: ReadonlySet<string>): void {
  const columns = chain.master.cols.length - 1;
  const body: GCell[][] = Array.from({ length: columns }, () => []);
  const alone: GCell[] = [];
  const all: GCell[] = [];
  for (const { grid, map } of chain.parts) {
    grid.rows.forEach((row, r) => {
      if (r < grid.header) return;
      for (const c of row.cells) {
        if (!c.text) continue;
        all.push(c);
        if (c.colSpan > 1 || row.across) alone.push(c);
        else body[map[c.col] ?? 0].push(c);
      }
    });
  }
  const table = evidenceOf(all.map((c) => c.reading));
  for (const cells of body) {
    const values = decideColumn(cells.map((c) => c.reading), [table, doc], marks);
    cells.forEach((c, i) => (c.value = values[i]));
  }
  for (const c of alone) c.value = decideColumn([c.reading], [table, doc], marks)[0];
}

/** Points to Excel's column width: the default font's digit is some 5.25 pt wide, and table type is smaller than it. */
const widthOf = (points: number, size: number) => Math.round(10 * clamp((points / 5.25) * clamp(11 / size, 1, 1.4), 3, 80)) / 10;
const shown = (v: CellValue) => v.text.length;

const sheetCell = (c: GCell, col: number, colSpan: number, border: boolean, header: boolean): SheetCell => ({
  col,
  value: c.value,
  bold: c.bold,
  italic: c.italic,
  // A number keeps to the right by itself, text to the left.
  align: c.align === "right" && c.value.kind !== "text" ? undefined : header && !c.align && c.colSpan > 1 ? "center" : c.align,
  wrap: c.wrap,
  border,
  colSpan,
  rowSpan: c.rowSpan,
});

type Block = { rows: SheetRow[]; widths: number[]; header: number };

/** A chain as one block of rows: its parts under each other in the columns of the whole, the repeated header rows left out. */
function tableBlock(chain: Chain, parts = chain.parts): Block {
  const whole = parts.length === chain.parts.length;
  const columns = whole ? chain.master.cols.length - 1 : parts[0].grid.cols.length - 1;
  const rows: SheetRow[] = [];
  const sizes: number[] = [];
  parts.forEach(({ grid, map }, k) => {
    grid.rows.forEach((row, r) => {
      if (whole && k > 0 && r < grid.repeat) return;
      const cells: SheetRow = [];
      for (const c of row.cells) {
        const col = whole ? (map[c.col] ?? 0) : c.col;
        const end = whole ? (map[c.col + c.colSpan - 1] ?? col) : c.col + c.colSpan - 1;
        const at = cells.find((x) => x.col === col);
        // Two columns of a part that lie under one column of the whole: their texts share its cell.
        if (at) at.value = { kind: "text", text: `${at.value.text} ${c.value.text}`.trim() };
        else cells.push(sheetCell(c, col, Math.max(1, end - col + 1), grid.ruled, r < grid.header));
      }
      rows.push(cells.sort((a, b) => a.col - b.col));
      sizes.push(row.size);
    });
  });
  const cols = whole ? chain.master.cols : parts[0].grid.cols;
  const size = median(sizes) || 10;
  const widths = Array.from({ length: columns }, (_, c) => widthOf(cols[c + 1] - cols[c], size));
  fitValues(rows, widths);
  fillMerges(rows);
  return { rows, widths, header: parts[0].grid.header };
}

/** The cells a drawn merged cell covers are cells too, empty ones: each carries its part of the border. */
function fillMerges(rows: SheetRow[]): void {
  rows.forEach((cells, r) => {
    for (const c of [...cells]) {
      if (!c.border || (c.colSpan === 1 && c.rowSpan === 1)) continue;
      for (let dr = 0; dr < c.rowSpan && r + dr < rows.length; dr++) {
        for (let dc = 0; dc < c.colSpan; dc++) {
          if ((dr || dc) && !rows[r + dr].some((x) => x.col === c.col + dc)) rows[r + dr].push({ col: c.col + dc, value: { kind: "text", text: "" }, bold: false, italic: false, wrap: false, border: true, colSpan: 1, rowSpan: 1 });
        }
      }
    }
  });
  for (const cells of rows) cells.sort((a, b) => a.col - b.col);
}

/** A column is at least as wide as its longest number or date: Excel shows "####" for one that does not fit. */
function fitValues(rows: readonly SheetRow[], widths: number[]): void {
  for (const row of rows) for (const c of row) if (c.value.kind !== "text" && c.colSpan === 1) widths[c.col] = Math.max(widths[c.col] ?? 0, Math.min(40, shown(c.value) + 2));
}

/**
 * A whole page on the grid (spec §6 "Whole page"): the columns are the column edges of the page's
 * tables, the rows its lines from top to bottom. A table's cells stand in their columns; a line of
 * text outside the tables stands in the column it starts in, in the row of its baseline, so a
 * heading is above its table and a total below its column.
 */
function pageBlock(page: PageModel, grids: readonly Grid[], rest: readonly TextLine[], doc: Evidence, marks: ReadonlySet<string>): Block {
  const loose = rest.filter((l) => !l.turn);
  // Column edges: the tables', and where there is no table the left edges the lines keep to.
  const raw = grids.length ? grids.flatMap((g) => g.cols) : loose.map((l) => l.box.x0);
  const edges: number[] = [];
  for (const x of [...raw].sort((a, b) => a - b)) if (!edges.length || x - edges[edges.length - 1] > (grids.length ? 3 : 12)) edges.push(x);
  const leftmost = minOf(loose, (l) => l.box.x0);
  if (!edges.length || leftmost < edges[0] - 3) edges.unshift(Number.isFinite(leftmost) ? leftmost : 0);
  const right = Math.max(page.width, edges[edges.length - 1] + 1);
  const columnAt = (x: number) => {
    let c = 0;
    while (c + 1 < edges.length && x >= edges[c + 1] - 1.5) c++;
    return c;
  };
  type Item = { y0: number; y1: number; grid?: Grid; row?: GRow; lines?: TextLine[] };
  const items: Item[] = [];
  for (const g of grids) for (const row of g.rows) items.push({ y0: row.y0, y1: row.y1, grid: g, row });
  for (const r of rowsOf(loose)) items.push({ y0: minOf(r.cells, (l) => l.box.y0), y1: maxOf(r.cells, (l) => l.box.y1), lines: r.cells });
  items.sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
  const rows: SheetRow[] = [];
  // Where each row of a table came to stand on the sheet, and the cells that reach over rows of their table.
  const placed = new Map<GRow, number>();
  const tall: { cell: SheetCell; grid: Grid; from: number; span: number }[] = [];
  let band: { y0: number; y1: number; grids: Set<Grid>; row: SheetRow } | null = null;
  let lineHeight = median(loose.map((l) => l.size)) || 10;
  if (grids.length) lineHeight = Math.max(lineHeight, median(grids.flatMap((g) => g.rows.map((r) => r.size))));
  for (const item of items) {
    const mid = (item.y0 + item.y1) / 2;
    const joins = band && mid >= band.y0 && mid <= band.y1 && !(item.grid && band.grids.has(item.grid));
    if (!joins) {
      // A gap in the page is an empty row in the sheet.
      if (band && item.y0 - band.y1 > 1.2 * lineHeight) rows.push([]);
      band = { y0: item.y0, y1: item.y1, grids: new Set(), row: [] };
      rows.push(band.row);
    }
    const row = band!.row;
    const put = (cell: SheetCell) => {
      const at = row.find((x) => x.col === cell.col);
      if (at) at.value = { kind: "text", text: `${at.value.text}\n${cell.value.text}` };
      else row.push(cell);
    };
    if (item.grid && item.row) {
      band!.grids.add(item.grid);
      const at = item.grid.rows.indexOf(item.row);
      const header = at < item.grid.header;
      placed.set(item.row, rows.length - 1);
      for (const c of item.row.cells) {
        const from = columnAt(item.grid.cols[c.col] + 2);
        const to = Math.max(from, columnAt(item.grid.cols[c.col + c.colSpan] - 2));
        // Another table's edges may part this cell's column: a merged cell keeps its reach, any other
        // stands in the part its text keeps to, so that amounts set to one right edge share a column.
        if (c.colSpan > 1 || c.rowSpan > 1) {
          const cell = sheetCell(c, from, to - from + 1, item.grid.ruled, header);
          if (c.rowSpan > 1) tall.push({ cell, grid: item.grid, from: at, span: c.rowSpan });
          put(cell);
        }
        else put(sheetCell(c, (c.align === "right" || isValue(c)) && c.lines.length ? Math.min(to, Math.max(from, columnAt(maxOf(c.lines, (l) => l.box.x1) - 3))) : from, 1, item.grid.ruled, header));
      }
    } else {
      for (const l of item.lines!) {
        const cell = makeCell(0, 1, 1, [l], right);
        cell.value = decide(cell.reading, [doc], { marks });
        // A value keeps to its right edge (a total under its column), text to where it starts.
        const col = cell.value.kind === "text" ? columnAt(l.box.x0) : columnAt(Math.max(l.box.x0, l.box.x1 - 3));
        put(sheetCell(cell, col, 1, false, false));
      }
    }
  }
  // A merged cell reaches over rows of its table; on the sheet other rows may stand between them (a
  // gap's empty row, the rows of a table beside it): it reaches from its first row's place to its last row's.
  for (const t of tall) {
    const first = placed.get(t.grid.rows[t.from]);
    const last = placed.get(t.grid.rows[Math.min(t.grid.rows.length - 1, t.from + t.span - 1)]);
    t.cell.rowSpan = first === undefined || last === undefined ? 1 : Math.max(1, last - first + 1);
  }
  // A column no cell stands in (the strip between two tables' edges) is left out; its width goes to the column before it.
  const points = edges.map((e, c) => (edges[c + 1] ?? right) - e);
  const starts = new Set(rows.flatMap((r) => r.map((c) => c.col)));
  const kept = edges.map((_, c) => c).filter((c) => starts.has(c));
  if (kept.length && kept.length < edges.length) {
    const to = edges.map((_, c) => Math.max(0, kept.findLastIndex((k) => k <= c)));
    const folded = kept.map(() => 0);
    points.forEach((w, c) => (folded[to[c]] += w));
    for (const row of rows) {
      for (const c of row) {
        const end = to[Math.min(edges.length - 1, c.col + c.colSpan - 1)];
        c.col = to[c.col];
        c.colSpan = Math.max(1, end - c.col + 1);
      }
    }
    points.splice(0, points.length, ...folded);
  }
  fillMerges(rows);
  const size = lineHeight;
  const widths = points.map((w) => widthOf(w, size));
  fitValues(rows, widths);
  return { rows, widths, header: 0 };
}

/** A name Excel takes for a sheet: at most 31 characters, none of []:*?/\, not empty, no apostrophe at either end, and no name twice (whatever the case). */
export function sheetNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((raw) => {
    const base = cleanText(raw).replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ").replace(/^'+|'+$/g, "").trim() || "Sheet";
    for (let n = 1; ; n++) {
      const suffix = n === 1 ? "" : ` (${n})`;
      const name = [...base].slice(0, MAX_SHEET_NAME - suffix.length).join("").trimEnd() + suffix;
      if (!used.has(name.toLowerCase()) && name.toLowerCase() !== "history") {
        used.add(name.toLowerCase());
        return name;
      }
    }
  });
}

/** Blocks under each other on one sheet, an empty row between two. */
function stack(name: string, blocks: readonly Block[]): Sheet {
  const rows: SheetRow[] = [];
  const widths: number[] = [];
  blocks.forEach((b, i) => {
    if (i) rows.push([]);
    for (const r of b.rows) rows.push(r);
    b.widths.forEach((w, c) => (widths[c] = Math.max(widths[c] ?? 0, w)));
  });
  return { name, rows, widths, frozen: blocks.length === 1 ? blocks[0].header : 0 };
}

/** Holds the sheets to what Excel takes: its rows, columns and characters a cell. What is over goes to a further sheet (rows), or is left out and counted. */
export function withinLimits(sheets: readonly Sheet[], clipped: Workbook["clipped"]): Sheet[] {
  const out: Sheet[] = [];
  // The number formats in use, in the order the writer meets them: the first `MAX_FORMATS` are kept.
  const formats = new Set<string>();
  const formatted = (v: CellValue) => {
    const code = v.kind === "number" ? numberFormat(v.style) : v.kind === "date" ? v.format : "General";
    if (code === "General" || formats.has(code)) return true;
    if (formats.size >= MAX_FORMATS) return false;
    formats.add(code);
    return true;
  };
  for (const sheet of sheets) {
    for (const row of sheet.rows) {
      for (const c of row) {
        if (c.col >= MAX_COLUMNS || formatted(c.value)) continue;
        c.value = { kind: "text", text: c.value.text };
        clipped.formats++;
      }
      for (let i = row.length - 1; i >= 0; i--) {
        const c = row[i];
        if (c.col >= MAX_COLUMNS) {
          row.splice(i, 1);
          clipped.columns++;
          continue;
        }
        if (c.col + c.colSpan > MAX_COLUMNS) c.colSpan = MAX_COLUMNS - c.col;
        if (c.value.text.length > MAX_CELL_CHARS) {
          c.value = { kind: "text", text: c.value.text.slice(0, MAX_CELL_CHARS) };
          clipped.cells++;
        }
      }
    }
    if (sheet.widths.length > MAX_COLUMNS) sheet.widths.length = MAX_COLUMNS;
    if (sheet.rows.length <= MAX_ROWS) {
      out.push(sheet);
      continue;
    }
    for (let from = 0; from < sheet.rows.length; from += MAX_ROWS) {
      // A merged cell does not reach over the cut.
      const rows = sheet.rows.slice(from, from + MAX_ROWS);
      rows.forEach((row, r) => row.forEach((c) => (c.rowSpan = Math.min(c.rowSpan, rows.length - r))));
      out.push({ ...sheet, rows, frozen: from ? 0 : sheet.frozen });
      if (from) clipped.sheets++;
    }
  }
  const names = sheetNames(out.map((s) => s.name));
  return out.map((s, i) => ({ ...s, name: names[i] }));
}

/** The workbook a document becomes with these options. */
export function planWorkbook(doc: DocModel, options: Pick<ExcelOptions, "content" | "sheets">): Workbook {
  const pages = doc.pages.map((page) => {
    // (A footnote's mark set in its text's own size is part of that text here: a cell, not two.)
    const lines = attachScripts(shownContent(page).lines, true);
    const found = gridTables(lines, page.rules);
    found.tables = found.tables.map(foldSigns);
    // (A drawn grid with next to nothing written in it is a form's boxes, not a table.)
    const grids = found.tables.map((t) => readTable(t, page.index, page.rules)).filter((g) => g.rows.flatMap((r) => r.cells).filter((c) => /[\p{L}\p{N}]/u.test(c.text)).length >= 2);
    const kept = new Set(grids.map((g) => g.table));
    const rest = [...found.rest, ...found.tables.filter((t) => !kept.has(t)).flatMap((t) => t.cells.flatMap((c) => c.lines))];
    return { page, grids, rest, text: lines.length > 0 };
  });
  const rulesOf = new Map<Grid, PageModel["rules"]>();
  for (const p of pages) for (const g of p.grids) rulesOf.set(g, p.page.rules);
  const all = chains(pages);
  for (const chain of all) markHeaders(chain, (g) => rulesOf.get(g) ?? []);
  // The document's evidence: every cell of every table, and of the text outside the tables every
  // number written with both separators ("1,234.56" in a sentence). In "Whole page" that text's
  // lines are cells too, and say no more than that. What the document says of raised digits is
  // gathered the same way: from the cells and from the lines around the tables, where the notes
  // stand. Which of them are marks is then asked table by table (`footnoteMarks`).
  const evidence = noEvidence();
  const raised = noMarkUse();
  const names = (g: Grid) => g.rows.flatMap((r) => r.cells.filter((c) => c.reading.kind === "text").flatMap((c) => c.text.split("\n")));
  for (const p of pages) {
    for (const g of p.grids) {
      for (const r of g.rows) addEvidence(evidence, evidenceOf(r.cells.map((c) => c.reading)));
      markUse(names(g), raised);
    }
    const loose = p.rest.map(lineText);
    for (const text of loose) evidenceInText(text, evidence);
    markUse(loose, raised);
    if (options.content === "page") addEvidence(evidence, evidenceOf(loose.map(readCell), true));
  }
  for (const chain of all) typeChain(chain, evidence, footnoteMarks(raised, chain.parts.flatMap((part) => names(part.grid))));
  // (A line outside the tables has no table to name its mark: a note's mark only.)
  const marks = footnoteMarks(raised);

  const whole = options.content === "page";
  const scanPages = pages.filter((p) => isScanPage(p.page)).map((p) => p.page.index + 1);
  const emptyPages = whole ? [] : pages.filter((p) => !p.grids.length && p.text).map((p) => p.page.index + 1);
  const chainOf = new Map<Grid, Chain>();
  for (const chain of all) for (const part of chain.parts) chainOf.set(part.grid, chain);
  const partOf = (g: Grid) => chainOf.get(g)!.parts.find((p) => p.grid === g)!;
  let sheets: Sheet[] = [];
  let rows = 0;
  if (whole) {
    const blocks = pages.map((p) => ({ page: p.page.index + 1, block: pageBlock(p.page, p.grids, p.rest, evidence, marks) })).filter((b) => b.block.rows.length);
    rows = blocks.reduce((n, b) => n + b.block.rows.length, 0);
    sheets = options.sheets === "one" ? (blocks.length ? [stack("All pages", blocks.map((b) => b.block))] : []) : blocks.map((b) => stack(`Page ${b.page}`, [b.block]));
  } else if (options.sheets === "per-page") {
    // A page's tables as they stand on it, one under the other; a table that goes on is not joined.
    for (const p of pages) {
      if (!p.grids.length) continue;
      const blocks = p.grids.map((g) => tableBlock(chainOf.get(g)!, [partOf(g)]));
      rows += blocks.reduce((n, b) => n + b.rows.length, 0);
      sheets.push(stack(`Page ${p.page.index + 1}`, blocks));
    }
  } else {
    const blocks = all.map((chain) => tableBlock(chain));
    rows = blocks.reduce((n, b) => n + b.rows.length, 0);
    if (options.sheets === "one") sheets = blocks.length ? [stack("All tables", blocks)] : [];
    else {
      // "Table 4", or "Page 3 table 2" for the tables of a page that has several.
      const onPage = new Map<number, number>();
      for (const chain of all) onPage.set(chain.parts[0].grid.page, (onPage.get(chain.parts[0].grid.page) ?? 0) + 1);
      const seen = new Map<number, number>();
      sheets = all.map((chain, i) => {
        const page = chain.parts[0].grid.page;
        const nth = (seen.get(page) ?? 0) + 1;
        seen.set(page, nth);
        return stack((onPage.get(page) ?? 1) > 1 ? `Page ${page + 1} table ${nth}` : `Table ${i + 1}`, [blocks[i]]);
      });
    }
  }
  const clipped = { cells: 0, sheets: 0, columns: 0, formats: 0 };
  const within = withinLimits(sheets, clipped);
  const unsure: Workbook["unsure"] = { cells: 0, mark: "" };
  for (const sheet of within) {
    for (const row of sheet.rows) {
      for (const c of row) {
        if (c.value.kind !== "text" || !c.value.unsure) continue;
        unsure.cells++;
        unsure.mark ||= c.value.unsure;
      }
    }
  }
  return { sheets: within, tables: all.length, rows, pages: doc.pages.length, emptyPages, scanPages, clipped, unsure };
}

/** The top-left cell of a merged area and its size, for every merged cell of a sheet. */
export function mergesOf(sheet: Sheet): { row: number; col: number; rowSpan: number; colSpan: number }[] {
  const out: { row: number; col: number; rowSpan: number; colSpan: number }[] = [];
  sheet.rows.forEach((cells, row) => {
    for (const c of cells) if (c.colSpan > 1 || c.rowSpan > 1) out.push({ row, col: c.col, rowSpan: c.rowSpan, colSpan: c.colSpan });
  });
  return out;
}
