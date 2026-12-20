/**
 * Structure (spec §3 step 2): from page models to what a document is made of. Two results:
 *
 * - `exactBoxes`: for "Same as the PDF", each paragraph as a box at its place.
 * - `structureDocument`: for "Flowing text", the blocks of the whole document in reading order
 *   (columns read down, then across), wrapped lines merged into paragraphs with their alignment,
 *   indents and spacing, lists, headings by size, tables, pictures in line, and the running headers,
 *   footers and page numbers that repeat across pages taken out of the flow.
 *
 * Pure functions over the page model: the PowerPoint writer reuses `exactBoxes`, the Excel writer
 * the tables.
 */
import { meanGap, measurable, TAB_GAP } from "./fit";
import { bareNumberOf, joinMarkers, markerOf, shownContent, type Box, type DocModel, type Marker, type PageModel, type Picture, type TextLine, type TextRun } from "./page-model";
import { tableHeaderRows } from "./sheets";
import { continuation, gridTables, ROW_AIR, rowsOf, ruledTables, type Cell, type GridOptions, type Table } from "./tables";
import { maxOf, minOf, pushAll } from "./extent";
import { clamp } from "./units";

export type Align = "left" | "right" | "center" | "both";

const within = (v: number[], tol: number) => v.length < 2 || maxOf(v) - minOf(v) <= tol;
const width = (l: TextLine) => l.box.x1 - l.box.x0;
const union = (boxes: Box[]): Box => ({ x0: minOf(boxes, (b) => b.x0), y0: minOf(boxes, (b) => b.y0), x1: maxOf(boxes, (b) => b.x1), y1: maxOf(boxes, (b) => b.y1) });

/** Share of the em below the baseline for the common families: where Word and LibreOffice put the baseline in a line of exact height. */
const DESCENT: [RegExp, number][] = [
  [/courier|liberation mono|cousine/i, 0.3],
  // Measured against LibreOffice's print of the complex-script fixture.
  [/naskh/i, 0.47],
  [/calibri|carlito/i, 0.25],
  [/dejavu|verdana/i, 0.236],
  [/cambria|caladea/i, 0.222],
  [/times|liberation serif|tinos|georgia/i, 0.216],
  [/arial|helvetica|liberation sans|arimo|inter/i, 0.212],
];
export const descentOf = (family: string) => DESCENT.find(([re]) => re.test(family))?.[1] ?? 0.22;

/** Where a line needs a tab instead of a space: before these word indexes, with the x the next word starts at. */
export function tabStops(line: TextLine): { before: number; x: number }[] {
  if (line.rtl || line.turn) return [];
  const out: { before: number; x: number }[] = [];
  for (let i = 1; i < line.words.length; i++) {
    const gap = line.words[i].x0 - line.words[i - 1].x1;
    if (gap > TAB_GAP * line.size && line.text.slice(line.words[i - 1].end, line.words[i].start).trim() === "") out.push({ before: line.words[i].start, x: line.words[i].x0 });
  }
  return out;
}

export type ExactBox = {
  /** The box on the page, points. It is wider and taller than the text so a slightly wider font does not wrap or clip. */
  box: Box;
  /** Where the text itself starts: the first baseline, and the edge its alignment holds. */
  baseline: number;
  /** Line height, points (exact). */
  pitch: number;
  align: Align;
  rtl: boolean;
  /** Clockwise turn in degrees for text that does not run left to right on the page. */
  turn: number;
  lines: TextLine[];
  /** First-line indent relative to the other lines (negative: hanging), points. */
  firstLine: number;
  /** Every word is held at its place by character spacing (fit.ts `pinLine`): Word does not justify the box itself. */
  pinned: boolean;
};

/**
 * Where the shape of a turned line stands before it is turned (Word, PowerPoint and LibreOffice all
 * turn a shape about its centre): the line laid flat in a box with room to spare, placed so that,
 * once turned by `turn`, the start of its baseline lands where the PDF's baseline starts. `descent`:
 * how far below the baseline the reader ends the line (the font's own unless given), points.
 */
export function turnedFrame(b: ExactBox, descent?: number): { x: number; y: number; w: number; h: number } {
  const width = b.box.x1 - b.box.x0;
  const height = b.box.y1 - b.box.y0;
  const off = Math.abs((b.turn % 180) - 90);
  const long = off < 5 ? height : off > 85 ? width : Math.hypot(width, height);
  const line = b.lines[0];
  descent ??= maxOf(line.runs, (r) => descentOf(r.family) * r.size);
  const w = long + 0.25 * long + 6;
  const h = b.pitch + 2;
  const t = (b.turn * Math.PI) / 180;
  const lx = -w / 2;
  const ly = b.pitch - descent - h / 2;
  const cx = line.origin[0] - (lx * Math.cos(t) - ly * Math.sin(t));
  const cy = line.origin[1] - (lx * Math.sin(t) + ly * Math.cos(t));
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** The mean blank between the words of a line, points (0 for a line of one word). */
const wordGap = (line: TextLine): number => meanGap(line) ?? 0;

function alignOf(lines: readonly TextLine[]): Align | null {
  if (lines.length < 2) return "left";
  const lefts = lines.map((l) => l.box.x0);
  const rights = lines.map((l) => l.box.x1);
  const restLefts = lefts.slice(1);
  if (within(restLefts, 1.2)) {
    const flush = within(rights.slice(0, -1), 1.5) && rights[rights.length - 1] <= rights[0] + 1.5;
    // (The first line may be set in or out: that is the paragraph's indent, not its alignment.)
    if (flush && lines.length >= 3) return "both";
    // Two lines: the first is justified when its word spaces are stretched against the last line's.
    if (lines.length === 2 && within(lefts, 1.2) && rights[1] < rights[0] - 1.5 && wordGap(lines[0]) > 1.12 * wordGap(lines[1]) && wordGap(lines[1]) > 0) return "both";
    return "left";
  }
  if (within(rights, 1.2)) {
    // Right-aligned text is ragged on the left by whole words. Lines that all end at one edge and start
    // within a few points of one another are justified lines whose first glyphs sit a little in or out
    // (an italic, a bracket, a formula).
    const width = maxOf(rights) - minOf(lefts);
    const tol = Math.max(6, 0.04 * width);
    // (A first line that starts well left of the others is a longer line of ragged text, not an indent.)
    const ragged = maxOf(restLefts) - minOf(restLefts) > tol || minOf(restLefts) - lefts[0] > tol;
    return ragged ? "right" : lines.length >= 3 ? "both" : "left";
  }
  if (within(lines.map((l) => (l.box.x0 + l.box.x1) / 2), 1.5)) return "center";
  return null;
}

/** Whether a line holds text too large for lines `step` points apart. */
const tall = (l: TextLine, step: number) => maxOf(l.runs, (r) => r.size) > 1.5 * step;

/** "Same as the PDF": every paragraph of the page as a box at its place (spec §3 step 3). */
export function exactBoxes(page: PageModel): ExactBox[] {
  const boxes: ExactBox[] = [];
  const make = (lines: TextLine[], align: Align) => {
    const first = lines[0];
    const size = Math.max(maxOf(first.runs, (r) => r.size), first.size);
    const pitch = lines.length > 1 ? (lines[lines.length - 1].baseline - first.baseline) / (lines.length - 1) : Math.max(1.2 * size, first.box.y1 - first.box.y0);
    const descent = maxOf(first.runs, (r) => descentOf(r.family) * r.size);
    const top = first.baseline - (pitch - descent);
    const x0 = minOf(lines, (l) => l.box.x0);
    const x1 = maxOf(lines, (l) => l.box.x1);
    const w = x1 - x0;
    // Room for a font a little wider than the PDF's: text that wrapped would push every later line down.
    const slack = 0.2 * w + 12;
    const pinned = lines.every(measurable);
    let box: Box;
    if (align === "both" && !pinned) box = { x0, x1: x1 + 0.6, y0: top, y1: 0 };
    else if (align === "right") box = { x0: Math.max(0, x0 - slack), x1, y0: top, y1: 0 };
    else if (align === "center") {
      const side = Math.min(slack / 2, x0, page.width - x1);
      box = { x0: x0 - Math.max(0, side), x1: x1 + Math.max(0, side), y0: top, y1: 0 };
    } else box = { x0, x1: Math.max(x1 + 1, Math.min(page.width, x1 + slack)), y0: top, y1: 0 };
    box.y1 = top + lines.length * pitch + Math.max(4, 0.35 * pitch);
    const body = lines.length > 1 ? minOf(lines.slice(1), (l) => l.box.x0) : first.box.x0;
    boxes.push({ box, baseline: first.baseline, pitch, align, rtl: first.rtl, turn: 0, lines, firstLine: align === "left" || align === "both" ? first.box.x0 - body : 0, pinned });
  };
  const shown = shownContent(page).lines;
  for (const l of shown.filter((x) => x.turn)) {
    // Turned text keeps its place as a turned box, one line each.
    const size = Math.max(maxOf(l.runs, (r) => r.size), l.size);
    boxes.push({ box: l.box, baseline: l.baseline, pitch: 1.2 * size, align: "left", rtl: l.rtl, turn: l.turn, lines: [l], firstLine: 0, pinned: false });
  }
  const groups = new Map<number, TextLine[]>();
  for (const l of shown) {
    if (l.turn) continue;
    const g = groups.get(l.paragraph) ?? [];
    groups.set(l.paragraph, g);
    g.push(l);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => a.baseline - b.baseline || a.box.x0 - b.box.x0);
    // Runs of lines with one step, one direction and one size.
    let run: TextLine[] = [];
    const flush = () => {
      if (!run.length) return;
      const rtl = run[0].rtl;
      let align = alignOf(run);
      if (rtl && align === "left" && run.length === 1) align = "right";
      if (align && !(tabStops(run[0]).length && align !== "left")) {
        // Long paragraphs are cut so that rounding the line height to Word's 1/20 pt cannot add up.
        for (let i = 0; i < run.length; i += 24) make(run.slice(i, i + 24), align);
      } else for (const l of run) make([l], l.rtl ? "right" : "left");
      run = [];
    };
    for (const l of group) {
      const prev = run[run.length - 1];
      if (prev) {
        const step = l.baseline - prev.baseline;
        const first = run.length > 1 ? run[1].baseline - run[0].baseline : step;
        const even = step > 0.3 * l.size && Math.abs(step - first) <= 0.6 && step <= 3 * l.size;
        const alike = Math.abs(l.size - prev.size) <= 0.12 * prev.size && l.rtl === prev.rtl;
        // A line with text much larger than its line step ("Form W-9" with a 24 pt number in 7 pt text) cannot
        // share a box of that step: Word and LibreOffice place a baseline in a line too low for its text differently.
        if (!even || !alike || tall(l, step) || tall(prev, step)) flush();
      }
      run.push(l);
    }
    flush();
  }
  return boxes.sort((a, b) => a.baseline - b.baseline || a.box.x0 - b.box.x0);
}

// ---------------------------------------------------------------------------------------------
// Flowing text
// ---------------------------------------------------------------------------------------------

export type ListInfo = { kind: "bullet" | "number"; marker: Marker; /** Paragraphs of one list share an id. */ list: number };

export type Para = Placed & {
  kind: "para";
  lines: TextLine[];
  box: Box;
  align: Align;
  rtl: boolean;
  /** Left indent of the body lines from the column's edge, and the first line's offset from that (negative: hanging), points. */
  indent: number;
  firstLine: number;
  /** Space above, points. */
  before: number;
  /** Baseline to baseline, points (0 for a single line). */
  pitch: number;
  /** The size most of the text is set in. */
  size: number;
  heading?: 1 | 2 | 3;
  list?: ListInfo;
  /** Starts on a new page. */
  pageBreak?: boolean;
  /** Page numbers in a header or footer: characters [start, end) of a line of the paragraph that are the page's number. */
  pageFields?: ReadonlyMap<TextLine, { start: number; end: number }>;
  /** x of the tab stops (from the column's edge) for lines that sit side by side on one baseline. */
  tabs: number[];
  /** The width a line of this paragraph can fill (its column, less its indent), points. */
  measure: number;
};
/** The column of a multi-column region a block stands in (see `leaves`). */
export type ColumnTag = { /** Columns in the region, and the blank between two of them, points. */ count: number; gap: number };
type Placed = { /** The page it comes from (index in the document). */ page?: number; column?: ColumnTag };
export type PictureBlock = Placed & { kind: "picture"; picture: Picture; align: Align; before: number; pageBreak?: boolean };
export type TableBlock = Placed & {
  kind: "table";
  table: Table;
  /** The paragraphs of each cell, in `table.cells` order. */
  cells: Para[][];
  indent: number;
  before: number;
  pageBreak?: boolean;
  /** A table that goes on over pages, joined (`joinTable`): the rows at its top that every part repeated, which Word repeats on each page it runs over. */
  header?: number;
  /** A joined table: for each row, what to add to a y of its text (on the page it stood on) to have it in the table's own rows. */
  lift?: number[];
  /**
   * A joined table: the rows of its later parts left out because they say its header rows again
   * (`DocStructure.repeats` has the same rows, of all tables). `header`: which of the table's header
   * rows the row says; `row`: the lines of its cells that hold text, left to right; `cols`: the
   * column of the table each of those cells stands in.
   */
  repeated?: { header: number; row: TextLine[][]; cols: number[] }[];
};
export type Block = Para | PictureBlock | TableBlock;

/** A running line placed in a header or footer. */
type Furnishing = { line: TextLine; /** The first flowing page that has it. */ from: number };

/**
 * What a page's structure looks like in numbers: how sure the structure pass can be that the page
 * reads as flowing text (spec §3 step 2 "Pages kept as they are").
 */
export type PageStats = {
  /** Characters of text on the page (blanks aside). */
  chars: number;
  /** Share of them that is turned text, in side-by-side pieces (tab rows outside tables), or in short stray lines. */
  turned: number;
  sideBySide: number;
  stray: number;
  /** Share of them in tables found from aligned text alone (no ruled grid). */
  aligned: number;
  /** Ruled lines on the page that belong to no table found. */
  looseRules: number;
  /** Shapes the page draws (curves, slanted strokes, filled outlines: figures and charts), which flowing text would lose. */
  shapes: number;
};

/** A run of the document with one page setup: flowing blocks in one or more columns, or one page kept as it is. */
export type FlowSection = { kind: "flow"; blocks: Block[]; columns: number; gap: number; /** Starts on a new page (a section in other columns goes on in the same page). */ newPage: boolean; header: Para[]; footer: Para[] };
export type ExactSection = { kind: "exact"; page: PageModel };
export type Section = FlowSection | ExactSection;

export type DocStructure = {
  /** Every flowing block of the document, in reading order (the pages kept as they are aside). */
  blocks: Block[];
  /** The document as sections, in order. */
  sections: Section[];
  /** Pages kept in exact layout because their structure is not that of flowing text, with the numbers that say so. */
  kept: Map<PageModel, PageStats>;
  header: Para[];
  footer: Para[];
  /** Lines left out of the flow because they repeat as a running header or footer (the ones in `header`/`footer` included). */
  furniture: Set<TextLine>;
  /**
   * The header rows a table that goes on over pages says again on a later page (`joinTable`), left
   * out of the flow because Word repeats the table's header rows on every page: each such row as
   * the lines of its cells, left to right (its table names it too, with its columns:
   * `TableBlock.repeated`). The read-back check asks that each reads, column by column, as the
   * header row of its own table that it says again, marked as a header row in the document (check.ts).
   */
  repeats: TextLine[][][];
  /**
   * List markers taken out of the text because Word draws them: line → characters dropped from its
   * start. A marker the page drew as a line of its own (page-model.ts `joinMarkers`) is here whole,
   * beside the joined line the paragraph holds.
   */
  markers: Map<TextLine, number>;
  /** The number the document's first page has, when its running page numbers do not count from 1 (a cover that is page 0, a report that starts at 5). */
  pageStart?: number;
  page: { width: number; height: number };
  margins: { top: number; right: number; bottom: number; left: number };
  bodySize: number;
  bodyFamily: string;
};

type Item = { box: Box; line?: TextLine; picture?: Picture; table?: Table };
type Leaf = { items: Item[]; frame: { x0: number; x1: number }; column?: ColumnTag };

/** The band of a line that holds its letters' bodies: lines of one column never overlap in it. */
const core = (it: Item): [number, number] => (it.line ? [it.line.baseline - 0.7 * it.line.size, it.line.baseline + 0.1 * it.line.size] : [it.box.y0, it.box.y1]);

const COLUMN_GAP = 9;

/** Free x-gaps between the items, each with what lies left and right of it. */
function columnCuts(items: readonly Item[]): number[] {
  const spans = items.map((it) => [it.box.x0, it.box.x1] as [number, number]).sort((a, b) => a[0] - b[0]);
  const cuts: number[] = [];
  let right = -Infinity;
  for (const [a, b] of spans) {
    if (right > -Infinity && a - right >= COLUMN_GAP) cuts.push((right + a) / 2);
    right = Math.max(right, b);
  }
  return cuts;
}

const rowCount = (items: readonly Item[]) => {
  const ys = items.map((it) => core(it)[0]).sort((a, b) => a - b);
  let n = 0;
  let last = -Infinity;
  for (const y of ys) {
    if (y - last > 3) n++;
    last = y;
  }
  return n;
};

/** Columns of running text are at least this many lines long, and there are at most this many side by side. */
const COLUMN_ROWS = 6;
const MAX_COLUMNS = 4;

/**
 * Whether side-by-side parts are the columns of a page of running text (written as real Word
 * columns): two to four of them, each a few lines long, of like width, together most of the frame.
 */
function pageColumns(parts: readonly Item[][], boxes: readonly Box[], frame: { x0: number; x1: number }): ColumnTag | undefined {
  if (parts.length < 2 || parts.length > MAX_COLUMNS || parts.some((p) => rowCount(p) < COLUMN_ROWS || p.some((it) => it.line?.rtl))) return undefined;
  const widths = boxes.map((b) => b.x1 - b.x0);
  if (maxOf(widths) > 1.35 * minOf(widths)) return undefined;
  if (boxes[boxes.length - 1].x1 - boxes[0].x0 < 0.6 * (frame.x1 - frame.x0)) return undefined;
  const gaps = boxes.slice(1).map((b, k) => b.x0 - boxes[k].x1);
  return { count: parts.length, gap: Math.max(COLUMN_GAP, minOf(gaps)) };
}

/** Reading order by recursive cuts: side-by-side columns (each at least three rows) read left to right, everything else top to bottom. */
function leaves(items: Item[], frame: { x0: number; x1: number }, depth = 0, column?: ColumnTag): Leaf[] {
  if (items.length <= 1 || depth > 8) return [{ items, frame, column }];
  const cuts = columnCuts(items);
  if (cuts.length) {
    const parts: Item[][] = [];
    const edges = [-Infinity, ...cuts, Infinity];
    for (let k = 0; k + 1 < edges.length; k++) parts.push(items.filter((it) => (it.box.x0 + it.box.x1) / 2 > edges[k] && (it.box.x0 + it.box.x1) / 2 <= edges[k + 1]));
    // Columns only when every part is a real column; short side-by-side pieces stay rows (joined with tabs).
    if (parts.every((p) => rowCount(p) >= 3)) {
      const boxes = parts.map((p) => union(p.map((it) => it.box)));
      const tag = column ?? pageColumns(parts, boxes, frame);
      return parts.flatMap((p, k) => leaves(p, { x0: boxes[k].x0, x1: boxes[k].x1 }, depth + 1, tag));
    }
  }
  // Bands: maximal sets of items that overlap vertically.
  const sorted = [...items].sort((a, b) => core(a)[0] - core(b)[0]);
  const bands: Item[][] = [];
  let bottom = -Infinity;
  for (const it of sorted) {
    const [top, end] = core(it);
    if (bands.length && top < bottom) {
      bands[bands.length - 1].push(it);
      bottom = Math.max(bottom, end);
    } else {
      bands.push([it]);
      bottom = end;
    }
  }
  if (bands.length === 1) return [{ items: sorted, frame, column }];
  // Runs of bands that share a free gap can be columns; the bands between them are one column of their own.
  const out: Leaf[] = [];
  let plain: Item[] = [];
  const flushPlain = () => {
    if (plain.length) out.push({ items: plain, frame, column });
    plain = [];
  };
  let i = 0;
  while (i < bands.length) {
    let j = i;
    let group = [...bands[i]];
    let best = 0;
    if (columnCuts(group).length) {
      let free = freeGaps(group);
      for (let k = i + 1; k < bands.length; k++) {
        const next = intersect(free, freeOf(bands[k], group));
        if (!next.length) break;
        free = next;
        group = group.concat(bands[k]);
        j = k;
      }
      const cut = columnCuts(group);
      if (cut.length) {
        const parts = [group.filter((it) => (it.box.x0 + it.box.x1) / 2 <= cut[0]), group.filter((it) => (it.box.x0 + it.box.x1) / 2 > cut[0])];
        if (parts.every((p) => rowCount(p) >= 3)) best = j - i + 1;
      }
    }
    if (best && best < bands.length) {
      flushPlain();
      pushAll(out, leaves(group, frame, depth + 1, column));
      i = j + 1;
    } else {
      pushAll(plain, bands[i]);
      i++;
    }
  }
  flushPlain();
  return out;
}

type Gap = [number, number];
/** Gaps between the items of a group, at least a column gap wide. */
function freeGaps(items: readonly Item[]): Gap[] {
  const spans = items.map((it) => [it.box.x0, it.box.x1] as Gap).sort((a, b) => a[0] - b[0]);
  const out: Gap[] = [];
  let right = -Infinity;
  for (const [a, b] of spans) {
    if (right > -Infinity && a - right >= COLUMN_GAP) out.push([right, a]);
    right = Math.max(right, b);
  }
  return out;
}
/** Where a band leaves room, seen from a group: everything its items do not cover. */
function freeOf(band: readonly Item[], group: readonly Item[]): Gap[] {
  const lo = minOf(group, (it) => it.box.x0);
  const hi = maxOf(group, (it) => it.box.x1);
  const spans = band.map((it) => [it.box.x0, it.box.x1] as Gap).sort((a, b) => a[0] - b[0]);
  const out: Gap[] = [];
  let right = lo;
  for (const [a, b] of spans) {
    if (a - right >= COLUMN_GAP) out.push([right, a]);
    right = Math.max(right, b);
  }
  if (hi - right >= COLUMN_GAP) out.push([right, hi]);
  return out;
}
function intersect(a: readonly Gap[], b: readonly Gap[]): Gap[] {
  const out: Gap[] = [];
  for (const [a0, a1] of a) for (const [b0, b1] of b) if (Math.min(a1, b1) - Math.max(a0, b0) >= COLUMN_GAP) out.push([Math.max(a0, b0), Math.min(a1, b1)]);
  return out;
}

const dominantSize = (lines: readonly TextLine[]) => {
  const count = new Map<number, number>();
  for (const l of lines) for (const r of l.runs) count.set(Math.round(r.size * 2) / 2, (count.get(Math.round(r.size * 2) / 2) ?? 0) + r.text.length);
  let best = lines[0]?.size ?? 11;
  let most = -1;
  for (const [size, n] of count) if (n > most) [best, most] = [size, n];
  return best;
};
const allBold = (l: TextLine) => l.runs.every((r) => r.bold || !r.text.trim());
const firstWordWidth = (l: TextLine) => {
  const w = l.words.find((x) => x.text.trim());
  return w ? w.x1 - w.x0 : 0;
};

/** The paragraphs of one column of lines (top to bottom), measured against the column's frame. */
export function paragraphsOf(lines: readonly TextLine[], frame: { x0: number; x1: number }): Para[] {
  const rows = rowsOf(lines);
  const paras: Para[] = [];
  // The measure a wrapped line fills, per engine paragraph: its widest line when two lines come near it, else the frame.
  const groupWidth = new Map<number, number>();
  const byPara = new Map<number, TextLine[]>();
  for (const l of lines) byPara.set(l.paragraph, [...(byPara.get(l.paragraph) ?? []), l]);
  for (const [id, group] of byPara) {
    const widest = maxOf(group, width);
    const near = group.filter((l) => width(l) >= 0.88 * widest).length;
    groupWidth.set(id, near >= 2 && widest >= 0.6 * (frame.x1 - frame.x0) ? widest : 0);
  }
  let cur: TextLine[][] = [];
  const flush = () => {
    if (cur.length) paras.push(makePara(cur, frame, paras[paras.length - 1]));
    cur = [];
  };
  for (const row of rows) {
    const cells = row.cells;
    const prevRow = cur[cur.length - 1];
    if (cells.length > 1 || !prevRow || prevRow.length > 1) {
      flush();
      cur.push(cells);
      continue;
    }
    const a = prevRow[0];
    const b = cells[0];
    const step = b.baseline - a.baseline;
    const first = cur.length > 1 ? cur[1][0].baseline - cur[0][0].baseline : step;
    const size = Math.max(a.size, b.size);
    const even = step <= 2.6 * size && Math.abs(step - first) <= Math.max(1, 0.1 * first);
    const alike = Math.abs(a.size - b.size) <= 0.6 && a.rtl === b.rtl && allBold(a) === allBold(b);
    const startsItem = !!markerOf(b.text) && b.box.x0 <= cur[0][0].box.x0 + 2;
    const inItem = !!markerOf(cur[0][0].text);
    // A wrapped line: the one before it was full (the next word would not have fitted).
    const measure = groupWidth.get(a.paragraph) || frame.x1 - Math.min(a.box.x0, b.box.x0);
    const full = width(a) + 0.25 * a.size + firstWordWidth(b) > measure - 1;
    const sameBlock = a.paragraph === b.paragraph;
    const body = cur.length > 1 ? cur[1][0].box.x0 : null;
    const lined = a.rtl ? true : body === null ? (inItem ? b.box.x0 > a.box.x0 - 2 : Math.abs(b.box.x0 - a.box.x0) <= 0.25 * measure) : Math.abs(b.box.x0 - body) <= 2 || within([a, b].map((l) => (l.box.x0 + l.box.x1) / 2), 2) || Math.abs(a.box.x1 - b.box.x1) <= 2;
    if (sameBlock && even && alike && !startsItem && full && lined) cur.push(cells);
    else {
      flush();
      cur.push(cells);
    }
  }
  flush();
  return paras;
}

function makePara(rows: TextLine[][], frame: { x0: number; x1: number }, prev: Para | undefined): Para {
  const lines = rows.flat();
  const single = rows.map((r) => r[0]);
  const first = lines[0];
  const box = union(lines.map((l) => l.box));
  const fw = frame.x1 - frame.x0;
  let align: Align = "left";
  if (rows.length > 1) align = alignOf(single) ?? "left";
  else if (rows[0].length === 1) {
    const mid = (first.box.x0 + first.box.x1) / 2;
    const centred = Math.abs(mid - (frame.x0 + frame.x1) / 2) <= Math.max(2, 0.012 * fw) && first.box.x0 - frame.x0 >= 0.06 * fw;
    const right = Math.abs(first.box.x1 - frame.x1) <= 2 && first.box.x0 - frame.x0 > 0.2 * fw;
    align = centred ? "center" : right ? "right" : "left";
    if (first.rtl && frame.x1 - first.box.x1 <= 0.2 * fw) align = "right";
  }
  const body = rows.length > 1 ? minOf(single.slice(1), (l) => l.box.x0) : first.box.x0;
  const leftish = align === "left" || align === "both";
  const snap = (v: number) => (Math.abs(v) < 1.5 ? 0 : v);
  const pitch = rows.length > 1 ? (single[single.length - 1].baseline - single[0].baseline) / (rows.length - 1) : 0;
  const size = dominantSize(lines);
  // Space above: what the gap to the paragraph before exceeds a normal line step by.
  const natural = pitch || 1.2 * size;
  const before = prev ? Math.max(0, Math.min(72, first.baseline - prev.lines[prev.lines.length - 1].baseline - natural)) : 0;
  const tabs = rows[0].length > 1 ? rows[0].slice(1).map((l) => l.box.x0 - frame.x0) : [];
  return { kind: "para", lines, box, align, rtl: first.rtl, indent: leftish ? Math.max(0, snap(body - frame.x0)) : 0, firstLine: leftish ? snap(first.box.x0 - body) : 0, before: snap(before), pitch, size, tabs, measure: frame.x1 - Math.min(body, first.box.x0) };
}

/** The share of the pages after its first that a running header or footer stands on, at least. */
const RUNNING_SHARE = 0.9;
/** The pages a line stands on, at least, to be a running header or footer. */
const MIN_RUNNING = 3;
/** How the flowing text finds its tables (tables.ts `gridTables`): a line set tight under a row is in that row, and a drawn grid is the table it draws, whatever its cells hold. */
const FLOW_TABLES: GridOptions = { joinWraps: true, keepGrids: true };
type FurnitureGroup = { zone: "top" | "bottom"; hits: { page: number; line: TextLine }[] };

/** Text in the top or bottom band of the page that repeats (digits aside) on three or more pages. */
function findFurniture(pages: readonly PageModel[]): FurnitureGroup[] {
  if (pages.length < 3) return [];
  type Group = FurnitureGroup & { key: string; y: number };
  const groups: Group[] = [];
  pages.forEach((page, p) => {
    for (const line of page.lines) {
      if (line.turn || line.hidden) continue;
      const zone = line.box.y1 <= 0.12 * page.height ? "top" : line.box.y0 >= 0.88 * page.height ? "bottom" : null;
      if (!zone) continue;
      const key = line.text.replace(/\d+/g, "#").trim().toLowerCase();
      const y = zone === "top" ? line.baseline : page.height - line.baseline;
      const g = groups.find((x) => x.key === key && x.zone === zone && Math.abs(x.y - y) <= 3 && !x.hits.some((h) => h.page === p));
      if (g) g.hits.push({ page: p, line });
      else groups.push({ key, zone, y, hits: [{ page: p, line }] });
    }
  });
  return groups.filter((g) => g.hits.length >= MIN_RUNNING);
}

/** Rows above (or below) a line whose steps say what the step of the rows around it is. */
const RHYTHM_ROWS = 4;
/** A row stands apart from the rows before it when its step is this many times the largest of theirs, or more. */
const APART = 1.5;

/**
 * The candidates for a running line (`groups`) that are cells of a table's row instead, which a
 * running line never is: the line shares its baseline with another cell of the row, in a table
 * found on the page as `flowPage` finds it, and the row goes on in the step of the table's rows.
 * (The last row of each full page of a long table reads the same at the same height wherever a
 * column holds one value: "QA", "Paid", "USD". Taken as a footer, those cells left their rows and
 * the table stopped at every page.) A true footer under a table stands clearly apart from the
 * rows' step, and stays a running line; so does a row of nothing but running lines ("Acme Ltd",
 * "Confidential" and "Page 3" on one baseline) unless it keeps that step.
 *
 * The tables are found only on pages where a candidate has another line on its baseline and keeps
 * the step of the lines before it: a document whose footers stand alone, or apart, costs a look at
 * its lines and no more.
 */
function tableRowHits(pages: readonly PageModel[], groups: readonly FurnitureGroup[]): Set<TextLine> {
  const out = new Set<TextLine>();
  const byPage = new Map<number, { line: TextLine; zone: "top" | "bottom" }[]>();
  for (const g of groups) for (const h of g.hits) byPage.set(h.page, [...(byPage.get(h.page) ?? []), { line: h.line, zone: g.zone }]);
  const sameRow = (a: TextLine, b: TextLine) => Math.abs(a.baseline - b.baseline) <= 0.35 * Math.max(a.size, b.size);
  for (const [p, hits] of byPage) {
    const page = pages[p];
    const lines = shownContent(page).lines.filter((l) => !l.turn);
    // The page's baselines, top to bottom (lines of one row once): read when a candidate first has company on its own.
    let rows: number[] | undefined;
    const suspects = hits.filter(({ line, zone }) => {
      if (!lines.some((o) => o !== line && sameRow(o, line))) return false;
      if (!rows) {
        rows = [];
        for (const l of [...lines].sort((a, b) => a.baseline - b.baseline)) if (!rows.length || l.baseline - rows[rows.length - 1] > 0.35 * l.size) rows.push(l.baseline);
      }
      const baselines = rows;
      // The rows on from this one, away from the page's edge: the first step is the line's own, the rest are the rows'.
      const at = baselines.findIndex((y) => Math.abs(y - line.baseline) <= 0.35 * line.size);
      if (at < 0) return false;
      const steps: number[] = [];
      for (let k = 0; k <= RHYTHM_ROWS; k++) {
        const [a, b] = zone === "bottom" ? [at - k - 1, at - k] : [at + k, at + k + 1];
        if (a < 0 || b >= baselines.length) break;
        steps.push(baselines[b] - baselines[a]);
      }
      return steps.length >= 2 && steps[0] < APART * maxOf(steps.slice(1));
    });
    if (!suspects.length) continue;
    const sure = new Set(hits.filter((x) => !suspects.includes(x)).map((x) => x.line));
    const { tables } = gridTables(lines.filter((l) => !sure.has(l)), page.rules, FLOW_TABLES);
    for (const { line, zone } of suspects) {
      const y = (line.box.y0 + line.box.y1) / 2;
      const x = (line.box.x0 + line.box.x1) / 2;
      const table = tables.find((t) => y > t.box.y0 && y < t.box.y1 && x > t.box.x0 - 1 && x < t.box.x1 + 1);
      if (!table) continue;
      // (A cell holds the line itself or a piece of it, cut at a column: the row is found by its place.)
      const row = table.rows.findLastIndex((edge, r) => r < table.rows.length - 1 && y >= edge);
      const apart = (c: Cell) => c.lines.some((l) => !sameRow(l, line) || l.box.x0 >= line.box.x1 || l.box.x1 <= line.box.x0);
      if (row < 0 || !table.cells.some((c) => c.row <= row && c.row + c.rowSpan > row && apart(c))) continue;
      if (!table.ruled) {
        // The step of each row of the table from the one before it, by the first baseline of each.
        const firsts: number[] = new Array<number>(table.rows.length - 1).fill(Infinity);
        for (const c of table.cells) for (const l of c.lines) if (l.baseline < firsts[c.row]) firsts[c.row] = l.baseline;
        const filled = firsts.flatMap((b, r) => (Number.isFinite(b) ? [{ b, r }] : []));
        const at = filled.findIndex((f) => f.r === row);
        const own = zone === "bottom" ? at : at + 1;
        const others = filled.slice(1).flatMap((f, k) => (k + 1 === own ? [] : [f.b - filled[k].b]));
        if (at < 0 || own < 1 || own >= filled.length || !others.length || filled[own].b - filled[own - 1].b >= APART * maxOf(others)) continue;
      }
      out.add(line);
    }
  }
  return out;
}

/**
 * What the numbers in a running line do from page to page. "same": none of them changes. A page
 * number: exactly one changes, and on every page it is that page's number in the document plus
 * `offset` (n, n + 1, ... with the pages; `index` says which of the line's numbers it is). "other":
 * anything else changes (a slide number that skips, a date, two numbers): the line is not the same
 * on every page and cannot run as one.
 */
function numbersOf(hits: FurnitureGroup["hits"]): "same" | "other" | { index: number; offset: number } {
  const numbers = hits.map((h) => (h.line.text.match(/\d+/g) ?? []).map(Number));
  const changing = numbers[0].flatMap((v, k) => (numbers.some((n) => n[k] !== v) ? [k] : []));
  if (!changing.length) return "same";
  const index = changing[0];
  const offset = numbers[0][index] - (hits[0].page + 1);
  return changing.length === 1 && hits.every((h, i) => numbers[i][index] === h.page + 1 + offset) ? { index, offset } : "other";
}

/** Characters [start, end) of the line's number `index`. */
function numberAt(line: TextLine, index: number): { start: number; end: number } | undefined {
  const m = [...line.text.matchAll(/\d+/g)][index];
  return m ? { start: m.index, end: m.index + m[0].length } : undefined;
}

const SENTENCE_END = /[.!?:;…"”)\]]$/;

/** Whether paragraph `b`, at the top of the next column or page, is the rest of paragraph `a`. */
function continues(a: Block, b: Block): boolean {
  if (a.kind !== "para" || b.kind !== "para" || a.tabs.length || b.tabs.length || a.rtl !== b.rtl) return false;
  const last = a.lines[a.lines.length - 1];
  const first = b.lines[0];
  if (last.turn || first.turn || Math.abs(a.size - b.size) > 0.6 || last.runs[last.runs.length - 1]?.family !== first.runs[0]?.family) return false;
  if (markerOf(first.text) || markerOf(a.lines[0].text) || SENTENCE_END.test(last.text) || !/^[\p{Ll}\p{Nd}(]/u.test(first.text)) return false;
  // The line the column or page cut was a full one.
  const widest = maxOf(a.lines, width);
  return a.lines.length > 1 ? width(last) >= 0.85 * widest : a.measure > 0 && width(last) >= 0.85 * a.measure;
}
function join(a: Para, b: Para): void {
  if (a.lines.length === 1 && b.lines.length > 1) a.align = b.align;
  a.pitch ||= b.pitch;
  pushAll(a.lines, b.lines);
}

const bottomOf = (b: Block) => (b.kind === "para" ? b.box.y1 : b.kind === "picture" ? b.picture.box.y1 : b.table.box.y1);
const topOf = (b: Block) => (b.kind === "para" ? b.box.y0 : b.kind === "picture" ? b.picture.box.y0 : b.table.box.y0);
const inked = (l: TextLine) => l.text.replace(/\s+/g, "").length;

/** One page's flowing blocks in reading order, and the numbers that say how well the page reads as flowing text. */
function flowPage(page: PageModel, lines: readonly TextLine[], pictures: readonly Picture[], left: number, right: number, /** Lines that took in the marker drawn beside them (`joinMarkers`). */ joined?: ReadonlyMap<TextLine, TextLine>): { blocks: Block[]; stats: PageStats } {
  const upright = lines.filter((l) => !l.turn);
  const turned = lines.filter((l) => l.turn);
  // The frame is the running text's: a line turned up the margin (a preprint's stamp) is outside it and indents nothing.
  const frame = { x0: Math.min(left, minOf(upright, (l) => l.box.x0)), x1: Math.max(page.width - right, maxOf(upright, (l) => l.box.x1)) };
  // The tables as the sheet writer finds them (one finder for both, tables.ts `gridTables`): each whole, its header rows in it.
  // (A drawn grid is the table it draws, whatever its cells hold: `keepGrids`.)
  const { tables, rest } = gridTables(upright, page.rules, FLOW_TABLES);
  const items: Item[] = [...rest.map((line) => ({ box: line.box, line })), ...pictures.map((picture) => ({ box: picture.box, picture })), ...tables.map((table) => ({ box: table.box, table }))];
  const pageBlocks: Block[] = [];
  for (const leaf of leaves(items, frame)) {
    // Inside a column: text between pictures and tables forms paragraphs; pictures and tables keep their turn.
    const sorted = [...leaf.items].sort((a, b) => core(a)[0] - core(b)[0] || a.box.x0 - b.box.x0);
    const leafBlocks: Block[] = [];
    let text: TextLine[] = [];
    let prevBottom: number | null = null;
    const flushText = () => {
      if (!text.length) return;
      const paras = paragraphsOf(text, leaf.frame);
      if (paras.length && prevBottom !== null) paras[0].before = Math.max(0, Math.min(72, paras[0].box.y0 - prevBottom));
      pushAll(leafBlocks, paras);
      prevBottom = paras.length ? paras[paras.length - 1].box.y1 : prevBottom;
      text = [];
    };
    for (const it of sorted) {
      if (it.line) {
        text.push(it.line);
        continue;
      }
      flushText();
      const gap = prevBottom === null ? 0 : Math.max(0, Math.min(72, it.box.y0 - prevBottom));
      if (it.picture) {
        const mid = (it.box.x0 + it.box.x1) / 2;
        const fw = leaf.frame.x1 - leaf.frame.x0;
        const align: Align = Math.abs(mid - (leaf.frame.x0 + leaf.frame.x1) / 2) <= 0.02 * fw && it.box.x0 - leaf.frame.x0 > 0.05 * fw ? "center" : leaf.frame.x1 - it.box.x1 <= 2 && it.box.x0 - leaf.frame.x0 > 0.2 * fw ? "right" : "left";
        leafBlocks.push({ kind: "picture", picture: it.picture, align, before: gap });
      } else if (it.table) {
        const t = it.table;
        const cells = t.cells.map((c) => cellParas(c, t));
        leafBlocks.push({ kind: "table", table: t, cells, indent: Math.max(0, t.box.x0 - leaf.frame.x0), before: gap });
      }
      prevBottom = it.box.y1;
    }
    flushText();
    for (const b of leafBlocks) {
      b.page = page.index;
      b.column = leaf.column;
    }
    const head = leafBlocks[0];
    const tail = pageBlocks[pageBlocks.length - 1];
    if (head && tail) {
      // A paragraph cut by the column's end goes on at the top of the next column.
      if (continues(tail, head)) {
        join(tail as Para, head as Para);
        leafBlocks.shift();
      } else {
        // Below what came before (not a second column beside it): the gap is space above.
        const gap = topOf(head) - maxOf(pageBlocks, bottomOf);
        if (gap > 0) head.before = Math.max(head.before, Math.min(72, gap));
      }
    }
    pushAll(pageBlocks, leafBlocks);
  }
  // Turned text has no place in a flow of upright lines: it follows the page's text, a paragraph each,
  // in the columns that text ends in (a section of its own would end the columns there and balance them).
  const lastColumn = pageBlocks[pageBlocks.length - 1]?.column;
  for (const l of turned) pageBlocks.push({ kind: "para", lines: [l], box: l.box, align: "left", rtl: l.rtl, indent: 0, firstLine: 0, before: 0, pitch: 0, size: l.size, tabs: [], measure: 0, page: page.index, column: lastColumn });

  // How the page reads (see `PageStats`).
  const chars = lines.reduce((n, l) => n + inked(l), 0);
  const share = (n: number) => (chars ? n / chars : 0);
  const paras = pageBlocks.filter((b): b is Para => b.kind === "para" && !b.lines[0].turn);
  const inCells = pageBlocks.flatMap((b) => (b.kind === "table" ? b.cells.flat() : []));
  const single = (b: Block | undefined): b is Para => !!b && b.kind === "para" && b.lines.length === 1 && !b.tabs.length && !b.lines[0].turn;
  let sideBySide = 0;
  let stray = 0;
  // (The gap between a marker that was drawn apart and its item is the list's, not a piece set beside another.)
  const gapped = (l: TextLine) => tabStops(l).some((t) => !joined?.has(l) || t.before > joined.get(l)!.text.length + 1);
  paras.forEach((b, i) => {
    const count = b.lines.reduce((n, l) => n + inked(l), 0);
    if (b.tabs.length || b.lines.some(gapped)) sideBySide += count;
    else if (single(b)) {
      // A short line that does not line up with the short line before or after it: a label set at its own place.
      const apart = (o: Block | undefined) => single(o) && !(o.align === "center" && b.align === "center") && Math.abs(o.box.x0 - b.box.x0) > 3 && Math.abs(o.box.x1 - b.box.x1) > 3;
      if (apart(paras[i - 1]) || apart(paras[i + 1])) stray += count;
    }
  });
  // Pieces side by side inside one cell: the table found is a form's box, not a table.
  for (const b of inCells) if (b.tabs.length || b.lines.some((l) => tabStops(l).length)) sideBySide += b.lines.reduce((n, l) => n + inked(l), 0);
  const inTable = (r: { x0: number; y0: number; x1: number; y1: number }) => tables.some((t) => r.x0 >= t.box.x0 - 2 && r.x1 <= t.box.x1 + 2 && r.y0 >= t.box.y0 - 2 && r.y1 <= t.box.y1 + 2);
  const aligned = tables.filter((t) => !t.ruled).reduce((n, t) => n + t.cells.reduce((m, c) => m + c.lines.reduce((k, l) => k + inked(l), 0), 0), 0);
  const stats: PageStats = { chars, turned: share(turned.reduce((n, l) => n + inked(l), 0)), sideBySide: share(sideBySide), stray: share(stray), aligned: share(aligned), looseRules: page.rules.filter((r) => !inTable(r)).length, shapes: page.shapes ?? 0 };
  return { blocks: pageBlocks, stats };
}

/**
 * Pages kept as they are (spec §3 step 2). A page whose text is mostly placed, not set as running
 * text, cannot become a clean flowing page: a form (boxes, rules and labels), a page of figures with
 * their labels, a slide. The structure pass says so in numbers (`PageStats`), and such a page goes
 * into the flowing document in exact layout, as a section of its own. A page is kept when
 *
 * - a sixth or more of its text is turned (figure and axis labels), or
 * - two fifths or more of its text is placed: turned, in pieces side by side on one baseline, or
 *   in short lines that line up with nothing next to them, or
 * - it draws a dozen or more ruled lines that belong to no table (the boxes of a form, a chart's
 *   grid) and at least a twentieth of its text is placed or stands in columns that only its
 *   alignment makes a table (the rules would be lost, and they are what makes it a form), or
 * - it draws thirty or more shapes (a vector figure or chart, which flowing text cannot carry).
 *
 * A page with little text (under 300 characters: a cover, a picture, a short letter) always flows.
 */
export const KEEP = { minChars: 300, turned: 1 / 6, placed: 0.4, rules: 12, placedWithRules: 0.05, shapes: 30 };
export function keepsExact(stats: PageStats): boolean {
  if (stats.chars < KEEP.minChars) return false;
  const placed = stats.sideBySide + stats.stray + stats.turned;
  return stats.turned >= KEEP.turned || placed >= KEEP.placed || (stats.looseRules >= KEEP.rules && placed + stats.aligned >= KEEP.placedWithRules) || stats.shapes >= KEEP.shapes;
}

/**
 * "Flowing text": the whole document as blocks in reading order (spec §1, §3 step 2).
 * `own`: lines that repeat like a running line but have no flowing page to run on (found by a first
 * pass, which then runs again with them): they are their pages' own text.
 */
export function structureDocument(doc: DocModel, own: ReadonlySet<TextLine> = new Set()): DocStructure {
  const pages = doc.pages;
  // A running line runs: from the page it first stands on, nearly every page has it. A line that only
  // some pages repeat ("continued on the next page", the head of every other page) is those pages' own
  // text and stays in the flow, where it stands: a header would print it on pages that never had it.
  // And it is the same line on every page, but for the page's number: "Lecture 2 - 7" runs as "Lecture 2 -"
  // and a page field, wherever it stands in its row. Word counts the pages itself, from the number the
  // first page has (`pageStart`): a line whose number does not go with the pages (it skips, or two numbers
  // change, or it is offset otherwise than the document's other page numbers, or by more than Word can
  // start at) would show a wrong number on some page, and stays each page's own text instead.
  let counted = new Map<FurnitureGroup, number>();
  let pageStart: number | undefined;
  const running = (found: readonly FurnitureGroup[]) => {
    counted = new Map();
    pageStart = undefined;
    return found.filter((g) => {
      const on = new Set(g.hits.map((h) => h.page));
      if (on.size < RUNNING_SHARE * (pages.length - minOf([...on])) || g.hits.some((h) => own.has(h.line))) return false;
      const numbers = numbersOf(g.hits);
      if (numbers === "same") return true;
      if (numbers === "other" || numbers.offset < -1 || (pageStart !== undefined && pageStart !== numbers.offset + 1)) return false;
      pageStart = numbers.offset + 1;
      counted.set(g, numbers.index);
      return true;
    });
  };
  // A row of a table is never a running line: the last row of every full page of a long table says
  // "QA" or "Paid" in the same column at the same height, and is the table's all the same (`tableRowHits`).
  const found = findFurniture(pages);
  let groups = running(found);
  const inRows = tableRowHits(pages, groups);
  if (inRows.size) groups = running(found.map((g) => ({ ...g, hits: g.hits.filter((h) => !inRows.has(h.line)) })).filter((g) => g.hits.length >= MIN_RUNNING));
  const furniture = new Set<TextLine>(groups.flatMap((g) => g.hits.map((h) => h.line)));
  const markers = new Map<TextLine, number>();
  const first = pages[0] ?? { width: 595.28, height: 841.89 };

  // What flows on each page: its text (an OCR layer when that is all the page has), pictures and tables.
  // (A list marker the page drew as a line of its own joins its item's line: page-model.ts `joinMarkers`.)
  const joined = new Map<TextLine, TextLine>();
  const flowing = pages.map((page) => {
    const shown = shownContent(page);
    const lines = shown.lines.filter((l) => !furniture.has(l));
    // (Not in a drawn table: a first column of "1.", "2." is a column. The grids are found as `flowPage` finds them.)
    const own = joinMarkers(lines, page.rules, () => new Set(page.rules.length ? ruledTables(lines.filter((l) => !l.turn), page.rules).flatMap((t) => t.cells.flatMap((c) => c.lines)) : []));
    for (const [line, marker] of own.joined) joined.set(line, marker);
    return { page, lines: own.lines, pictures: shown.pictures };
  });

  // The body's frame: the edges the text itself keeps, across the pages of the first page's size.
  const all = flowing.filter((f) => Math.abs(f.page.width - first.width) < 2).flatMap((f) => [...f.lines.filter((l) => !l.turn).map((l) => l.box), ...f.pictures.map((p) => p.box)]);
  const left = all.length ? clamp(minOf(all, (b) => b.x0), 18, first.width / 3) : 72;
  const right = all.length ? clamp(first.width - maxOf(all, (b) => b.x1), 18, first.width / 3) : 72;
  const top = all.length ? clamp(minOf(all, (b) => b.y0), 18, first.height / 3) : 72;
  // A last page that stops short says nothing about the bottom margin: it is never much more than the top one.
  const bottom = all.length ? clamp(first.height - maxOf(all, (b) => b.y1), 18, Math.max(72, 1.5 * top)) : 72;

  // Each page on its own, then which pages are kept as they are.
  const read = flowing.map(({ page, lines, pictures }) => ({ page, ...flowPage(page, lines, pictures, left, right, joined) }));
  const kept = new Map<PageModel, PageStats>();
  for (const r of read) if (keepsExact(r.stats)) kept.set(r.page, r.stats);
  const isKept = (p: number) => !!pages[p] && kept.has(pages[p]);

  // Running headers and footers: a line a kept page shows is that page's own; the others are placed once,
  // from the first flowing page that has them (never on the pages before it).
  const headers: Furnishing[] = [];
  const footers: Furnishing[] = [];
  const numbered = new Map<TextLine, { start: number; end: number }>();
  for (const g of groups) {
    for (const h of g.hits) if (isKept(h.page)) furniture.delete(h.line);
    const rep = g.hits.find((h) => !isKept(h.page));
    if (!rep) continue;
    const index = counted.get(g);
    const field = index === undefined ? undefined : numberAt(rep.line, index);
    if (field) numbered.set(rep.line, field);
    (g.zone === "top" ? headers : footers).push({ line: rep.line, from: rep.page });
  }
  const tall = headers.length || footers.length ? 1 : 0;
  const margins = { top: Math.max(top, tall && headers.length ? 36 : 0), right, bottom: Math.max(bottom, tall && footers.length ? 36 : 0), left };
  const frame = { x0: left, x1: first.width - right };
  const order = (a: TextLine, b: TextLine) => a.baseline - b.baseline || a.box.x0 - b.box.x0;
  /** The running lines in use on page `p`, as paragraphs. */
  const furnish = (list: Furnishing[], p: number): Para[] => {
    const lines = list.filter((f) => f.from <= p).map((f) => f.line).sort(order);
    return rowsOf(lines).map((row) => {
      // A running line may reach past the body's edges ("Page 1" set a little further out than the text). Measured
      // against the body alone it would be set in to its own start with less room than it is wide, and break
      // in two: it is measured against a frame that holds it, and so keeps to the side it stands on.
      const para = makePara([row.cells], { x0: Math.min(frame.x0, minOf(row.cells, (l) => l.box.x0)), x1: Math.max(frame.x1, maxOf(row.cells, (l) => l.box.x1)) }, undefined);
      const fields = new Map(row.cells.flatMap((l) => (numbered.has(l) ? [[l, numbered.get(l)!] as const] : [])));
      return fields.size ? { ...para, pageFields: fields } : para;
    });
  };
  const activeKey = (p: number) => [...headers, ...footers].map((f) => (f.from <= p ? "1" : "0")).join("");

  const blocks: Block[] = [];
  const sections: Section[] = [];
  const repeats: TextLine[][][] = [];
  /** The tables joined over pages so far, each with what its header rows say (`joinTable`). */
  const heads = new Map<TableBlock, TableHead>();
  let current: (FlowSection & { key: string }) | null = null;
  let lastBottom = 0;
  let lastFlowPage = -1;
  read.forEach(({ page, blocks: pageBlocks }, p) => {
    if (kept.has(page)) {
      current = null;
      sections.push({ kind: "exact", page });
      return;
    }
    if (!pageBlocks.length) return;
    const head = pageBlocks[0];
    const tail = blocks[blocks.length - 1];
    const follows = lastFlowPage === p - 1 && !!current;
    const key = activeKey(p);
    const pageBottom = maxOf(pageBlocks, bottomOf);
    if (follows && tail) {
      const prevPage = pages[p - 1] ?? page;
      const resized = Math.abs(prevPage.width - page.width) > 2 || Math.abs(prevPage.height - page.height) > 2;
      // A page that stopped short ended a section: the next one starts on a new page. A full page just flows on.
      const short = lastBottom < 0.8 * (prevPage.height - margins.bottom);
      // A paragraph cut by the page end goes on as one paragraph.
      if (!resized && continues(tail, head)) {
        join(tail as Para, head as Para);
        pageBlocks.shift();
      } else if (!resized && !short && current?.key === key && tail.kind === "table" && head.kind === "table" && !tail.column && !head.column) {
        // A table cut by the page end goes on as one table: its rows follow, and the header rows the page says again are left to Word.
        const said = joinTable(tail, head, heads, prevPage.rules, new Set(shownContent(page).lines));
        if (said) {
          pushAll(repeats, said);
          pageBlocks.shift();
        }
      } else if (short || resized) head.pageBreak = true;
    }
    for (const b of pageBlocks) {
      const columns = b.column?.count ?? 1;
      if (!current || current.columns !== columns || current.key !== key) {
        // Another set of running lines starts with its page; other columns go on in the same page.
        const newPage = !current || current.key !== key;
        current = { kind: "flow", blocks: [], columns, gap: b.column?.gap ?? 0, newPage, header: furnish(headers, p), footer: furnish(footers, p), key };
        sections.push(current);
        if (newPage) b.pageBreak = false;
      }
      current.blocks.push(b);
      blocks.push(b);
    }
    lastFlowPage = p;
    lastBottom = pageBottom;
  });

  // A header or footer stands in a section, and a section starts with a page that has something to flow.
  // Pages that show the running line and nothing else ("Page 3" on an otherwise empty page, a caption
  // over each scan) start none: with no section after the line first stands, it would be written
  // nowhere. Such a line is not running text; it flows on its pages like any other.
  const placed = new Set(sections.flatMap((x) => (x.kind === "flow" ? [...x.header, ...x.footer].flatMap((para) => para.lines) : [])));
  const homeless = [...headers, ...footers].filter((f) => !placed.has(f.line));
  if (homeless.length) return structureDocument(doc, new Set([...own, ...homeless.map((f) => f.line)]));

  const paras = blocks.flatMap((b) => (b.kind === "para" ? [b] : b.kind === "table" ? b.cells.flat() : []));
  const { size: bodySize, family: bodyFamily } = bodyStyle(paras);
  markHeadings(blocks, bodySize);
  markLists(blocks, markers);
  // Word draws the marker of a list item: where the page drew it as a line of its own, that whole line is the marker.
  for (const line of [...markers.keys()]) {
    const marker = joined.get(line);
    if (marker) markers.set(marker, marker.text.length);
  }

  const last = pages.length - 1;
  return { blocks, sections, kept, header: furnish(headers, last), footer: furnish(footers, last), furniture, repeats, markers, ...(numbered.size && pageStart !== undefined && pageStart !== 1 ? { pageStart } : {}), page: { width: first.width, height: first.height }, margins, bodySize, bodyFamily };
}

/** A cell of a header row as it is compared between two parts of a table: the column it stands in, what it says and how it is set. */
type SaidCell = { col: number; text: string; bold: boolean; italic: boolean; size: number; color: string; lines: TextLine[] };
/** A table joined over pages: its header rows as a later part must say them again to have them left out, in the table's columns. */
export type TableHead = SaidCell[][];

/**
 * What the first `count` rows of a table say, cell by cell (the cells with text, left to right),
 * read in one pass over its cells. `map`: the column of the joined table that each of this
 * table's columns is.
 */
function saidRows(table: Table, count: number, map?: readonly number[]): TableHead {
  const rows: TableHead = Array.from({ length: count }, () => []);
  for (const c of table.cells) {
    if (c.row >= count || !c.lines.length) continue;
    const inked = c.lines.flatMap((l) => l.runs.filter((r) => r.text.trim()));
    rows[c.row].push({ col: map ? (map[c.col] ?? -1) : c.col, text: c.lines.map((l) => l.text).join(" ").replace(/\s+/g, " ").trim(), bold: inked.every((r) => r.bold), italic: inked.every((r) => r.italic), size: c.lines[0].size, color: inked[0]?.color ?? "", lines: c.lines });
  }
  for (const row of rows) row.sort((x, y) => x.col - y.col);
  return rows;
}

/**
 * Whether a row says a header row again: the same text in the same columns, cell for cell, and set
 * the same way (weight, slant, size and colour). A header printed again on the next page is the
 * same row in every respect; a row of the body that says the header's words in other columns, or
 * in the body's plain type under a bold header, is a row of the body.
 */
const saysAgain = (head: readonly SaidCell[], row: readonly SaidCell[]) =>
  head.length > 0 && head.length === row.length && head.every((h, k) => h.col >= 0 && h.col === row[k].col && h.text === row[k].text && h.bold === row[k].bold && h.italic === row[k].italic && Math.abs(h.size - row[k].size) <= 0.6 && h.color === row[k].color);

/**
 * A table that goes on over a page break, as one table: `next` (the first thing on its page) is put
 * under `block` (the last thing on the page before, a full one), when the two are one table
 * (tables.ts `continuation`, which the sheet writer joins by too). The joined table has the columns
 * of the part with more of them; the rows of `next` follow, their edges moved to go on from the
 * last row's.
 *
 * The rows at the top of `next` that say again the table's header rows (printed on every page) are
 * left out, and `block.header` names those first rows for Word to repeat on each page: the document
 * then reads as the PDF does, however its pages break. Which rows are the header is not read from
 * the repeat: rows of the body may stand at the top of two pages with the same text, and are rows
 * of the table. It is the header the table's first part has by the evidence the sheet writer goes
 * by (sheets.ts `tableHeaderRows`: bold over plain, a rule under it, names over values, the first
 * row of a drawn grid; `rules`: the rules of that part's page). A part repeats at most those rows,
 * from the first on and never the whole of the part, and a row is a repeat only when it says the
 * header row again column by column, through the columns the two parts share, and looks as it does
 * (`saysAgain`): in doubt the row stays a row. (The sheet writer compares what the rows say with
 * the empty cells aside, tables.ts `repeatedRows`: a sheet keeps every part's place, and there the
 * repeat is only marked.) A table with no header by that evidence keeps every row of every part.
 * Only whole lines of the page are left out (`whole`: a row whose text was cut from a longer line,
 * or joined from two, stays a row), and only the rows the first join left out.
 *
 * `heads`: the tables joined so far, each with its repeated header rows. A table is joined in
 * place (the first time, on arrays of its own): each part costs what it holds, not what the table
 * has grown to, and the cells already in it are set in other columns only when a part brings more
 * columns than the table has.
 *
 * Returns the rows left out, each as the lines of its cells (`block.repeated` says which header row
 * each is and where its cells stand), or null when the two are not one table (nothing is changed then).
 */
export function joinTable(block: TableBlock, next: TableBlock, heads: Map<TableBlock, TableHead>, rules: PageModel["rules"], whole: ReadonlySet<TextLine>): TextLine[][][] | null {
  const b = next.table;
  const how = continuation(block.table, b);
  if (!how) return null;
  const first = !heads.has(block);
  if (first) {
    const a = block.table;
    block.table = { ...a, box: { ...a.box }, rows: [...a.rows], cells: [...a.cells] };
    block.cells = [...block.cells];
    block.lift = a.rows.slice(1).map(() => 0);
  }
  const t = block.table;
  const lift = (block.lift ??= []);
  // The columns of the joined table that the columns of each of the two are.
  const widened = how.wider === "b" && !how.map.every((m, c) => m === c);
  const mapA = how.wider === "b" ? how.map : undefined;
  const mapB = how.wider === "a" ? how.map : undefined;
  const moved = (rows: TableHead): TableHead => (mapA ? rows.map((row) => row.map((cell) => ({ ...cell, col: mapA[cell.col] ?? -1 }))) : rows);
  const head = moved(heads.get(block) ?? saidRows(t, tableHeaderRows(t, rules)));
  const limit = Math.min(head.length, b.rows.length - 2);
  const theirs = saidRows(b, Math.max(0, limit), mapB);
  let said = 0;
  while (said < limit && saysAgain(head[said], theirs[said])) said++;
  for (const c of b.cells) {
    if (c.row >= said) continue;
    if (c.row + c.rowSpan > said || c.lines.some((l) => !whole.has(l))) said = 0;
  }
  if (first) block.header = said;
  heads.set(block, first ? head.slice(0, said) : head);
  if (mapA) for (const r of block.repeated ?? []) r.cols = r.cols.map((c) => mapA[c] ?? -1);
  const out = theirs.slice(0, said).map((row) => row.map((cell) => cell.lines));
  if (said) pushAll((block.repeated ??= []), out.map((row, k) => ({ header: k, row, cols: theirs[k].map((cell) => cell.col) })));
  const rowsA = t.rows.length - 1;
  const placed = (c: Cell, map: readonly number[], row: number): Cell => {
    const col = map[c.col] ?? 0;
    return { ...c, row, col, colSpan: Math.max(1, (map[c.col + c.colSpan - 1] ?? col) - col + 1) };
  };
  if (how.wider === "b") {
    // The new part has the columns of the whole: the cells before it are set in them (they stand in them already when it brings no column more).
    if (widened) for (let k = 0; k < t.cells.length; k++) t.cells[k] = placed(t.cells[k], how.map, t.cells[k].row);
    t.cols = b.cols;
    t.aligns = b.aligns;
  }
  for (let k = 0; k < b.cells.length; k++) {
    const c = b.cells[k];
    if (c.row < said) continue;
    const row = c.row - said + rowsA;
    t.cells.push(mapB ? placed(c, mapB, row) : { ...c, row });
    block.cells.push(next.cells[k]);
  }
  // (Where the two meet, the air under the last row's text and over the first row's is no part of a row's step.)
  const air = t.ruled ? 0 : ROW_AIR;
  const end = t.rows[rowsA] - air;
  const offset = end - (b.rows[said] + (said ? 0 : air));
  t.rows[rowsA] = end;
  for (let r = said + 1; r < b.rows.length; r++) {
    t.rows.push(b.rows[r] + offset);
    lift.push(offset);
  }
  t.box = { x0: t.cols[0], x1: t.cols[t.cols.length - 1], y0: t.box.y0, y1: t.rows[t.rows.length - 1] };
  return out;
}

function cellParas(cell: Cell, table: Table): Para[] {
  if (!cell.lines.length) return [];
  const pad = table.ruled ? 3 : 0;
  const frame = { x0: table.cols[cell.col] + pad, x1: table.cols[cell.col + cell.colSpan] - pad };
  const paras = paragraphsOf(cell.lines, frame);
  const side = cell.colSpan === 1 ? table.aligns?.[cell.col] : undefined;
  for (const p of paras) {
    p.firstLine = 0;
    // In a cell, what matters is the side the text keeps to: its column's, or its own when the column has none.
    if (p.lines.length === 1 && p.tabs.length === 0) {
      const l = p.lines[0];
      const leftGap = l.box.x0 - frame.x0;
      const rightGap = frame.x1 - l.box.x1;
      p.align = side ?? (Math.abs(leftGap - rightGap) <= 2 && leftGap > 6 ? "center" : rightGap < leftGap - 2 && rightGap <= 8 ? "right" : "left");
    }
    // Text set in from the cell's edge keeps that space (a table with roomy cells).
    const set = minOf(p.lines.slice(p.lines.length > 1 ? 1 : 0), (l) => l.box.x0) - frame.x0;
    p.indent = p.align === "left" || p.align === "both" ? Math.max(0, Math.min(set < 1.5 ? 0 : set, 0.5 * (frame.x1 - frame.x0))) : 0;
  }
  if (paras[0]) paras[0].before = 0;
  return paras;
}

function bodyStyle(paras: readonly Para[]): { size: number; family: string } {
  const sizes = new Map<number, number>();
  const families = new Map<string, number>();
  for (const p of paras) {
    for (const l of p.lines) {
      for (const r of l.runs) {
        const s = Math.round(r.size * 2) / 2;
        sizes.set(s, (sizes.get(s) ?? 0) + r.text.length);
        families.set(r.family, (families.get(r.family) ?? 0) + r.text.length);
      }
    }
  }
  const top = <K>(m: Map<K, number>, or: K) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? or;
  return { size: top(sizes, 11), family: top(families, "Liberation Sans") };
}

/** Headings by size: short paragraphs set larger than the body, the largest size first; then short all-bold lines of body size. */
function markHeadings(blocks: Block[], bodySize: number): void {
  const paras = blocks.filter((b): b is Para => b.kind === "para");
  const short = (p: Para) => p.lines.length <= 3 && p.lines.reduce((n, l) => n + l.text.length, 0) <= 200 && !p.list && p.tabs.length === 0;
  const larger = [...new Set(paras.filter((p) => short(p) && p.size >= 1.12 * bodySize).map((p) => p.size))].sort((a, b) => b - a);
  for (const p of paras) {
    if (!short(p)) continue;
    const rank = larger.indexOf(p.size);
    if (rank >= 0) p.heading = Math.min(3, rank + 1) as 1 | 2 | 3;
  }
  const next = Math.min(3, larger.length + 1) as 1 | 2 | 3;
  paras.forEach((p, i) => {
    if (p.heading || p.lines.length !== 1 || !short(p) || markerOf(p.lines[0].text)) return;
    const l = p.lines[0];
    const follow = paras[i + 1];
    if (allBold(l) && l.text.length <= 90 && !/[.,;:]$/.test(l.text) && Math.abs(p.size - bodySize) < 0.12 * bodySize && follow && !allBold(follow.lines[0]) && follow.lines.length > 1) p.heading = next;
  });
}

/** List paragraphs: a bullet anywhere, numbers and letters where they count up from a first item. */
function markLists(blocks: Block[], markers: Map<TextLine, number>): void {
  // A number with no dot or bracket ("1 Publish the review.") is a marker only on strong evidence: the
  // line sets it apart from its text (page-model.ts `bareNumberOf`), and such lines count up 1, 2, 3
  // from 1 over paragraphs that follow one another at one place. A sentence that starts with a number
  // and a row of a table have neither, and stay as they read.
  const bare = new Map<Block, Marker>();
  for (let i = 0; i < blocks.length; ) {
    const run: [Para, Marker][] = [];
    let j = i;
    for (; j < blocks.length; j++) {
      const b = blocks[j];
      if (b.kind !== "para" || b.heading || b.tabs.length || markerOf(b.lines[0].text)) break;
      const m = bareNumberOf(b.lines[0]);
      if (!m || m.value !== run.length + 1 || (run.length && Math.abs(b.lines[0].box.x0 - run[0][0].lines[0].box.x0) > 2)) break;
      if (b.lines.some((l, k) => tabStops(l).some((t) => k > 0 || t.before > m.length))) break;
      run.push([b, m]);
    }
    if (run.length >= 2) for (const [b, m] of run) bare.set(b, m);
    i = Math.max(j, i + 1);
  }
  const markOf = (b: Block | undefined): Marker | null => (b?.kind === "para" ? (markerOf(b.lines[0].text) ?? bare.get(b) ?? null) : null);
  let nextList = 1;
  let open: { kind: "bullet" | "number"; list: number; value: number; format?: string; wrap?: string; x: number; bullet?: string } | null = null;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.kind !== "para" || b.heading) {
      if (b.kind !== "para") open = null;
      continue;
    }
    const line = b.lines[0];
    const m = markOf(b);
    if (!m || line.rtl || m.length >= line.text.length) {
      // Plain text between items ends the list, unless it is set in from the markers (a second paragraph of an item).
      if (open && b.box.x0 <= open.x + 2) open = null;
      continue;
    }
    if (m.kind === "bullet") {
      // A dash or star is a bullet only when the next paragraph is one too.
      if ("*-–—".includes(m.text) && !(open?.kind === "bullet" && open.bullet === m.text)) {
        const follow = blocks[i + 1];
        const fm = follow?.kind === "para" ? markerOf(follow.lines[0].text) : null;
        if (!(fm?.kind === "bullet" && fm.text === m.text)) continue;
      }
      if (!(open?.kind === "bullet" && open.bullet === m.text && Math.abs(open.x - line.box.x0) <= 3)) open = { kind: "bullet", list: nextList++, value: 0, x: line.box.x0, bullet: m.text };
      b.list = { kind: "bullet", marker: m, list: open.list };
    } else {
      const continues = open?.kind === "number" && open.format === m.format && open.wrap === m.wrap && m.value === open.value + 1;
      if (continues && open) open.value = m.value!;
      else {
        // A list starts at 1 (or a), with a second item after it.
        const fm = markOf(blocks.slice(i + 1, i + 4).find((x) => markOf(x)?.kind === "number"));
        if (m.value !== 1 || !fm || fm.value !== 2 || fm.format !== m.format) continue;
        open = { kind: "number", list: nextList++, value: 1, format: m.format, wrap: m.wrap, x: line.box.x0 };
      }
      b.list = { kind: "number", marker: m, list: open.list };
    }
    markers.set(line, m.length);
    // The text hangs from the marker: its indent is where the lines after the first start.
    const textStart = b.lines.length > 1 ? minOf(b.lines.slice(1), (l) => l.box.x0) - line.box.x0 : line.words.find((w) => w.start >= m.length)?.x0 !== undefined ? line.words.find((w) => w.start >= m.length)!.x0 - line.box.x0 : 18;
    b.indent = b.indent + b.firstLine + Math.max(10, textStart);
    b.firstLine = -Math.max(10, textStart);
  }
}

/** One styled piece of a paragraph's text. `tab`: a tab comes before it; `field`: it is the page number. */
export type Piece = Pick<TextRun, "text" | "family" | "bold" | "italic" | "size" | "color" | "script" | "link" | "vert" | "rise" | "baseSize"> & { tab?: boolean; field?: boolean; /** A slide: points added to each character of this piece. */ track?: number; /** Exact layout: character spacing in twentieths of a point, and character scale in percent, of this piece alone. */ spacing?: number; scale?: number };

/** Two pieces that one run can hold: the same look, and nothing (a tab, a field) between them. */
export const sameStyle = (a: Piece, b: Piece) => a.family === b.family && a.bold === b.bold && a.italic === b.italic && a.size === b.size && a.color === b.color && a.script === b.script && a.link === b.link && a.vert === b.vert && !a.field && !b.field && !b.tab;

/**
 * A flowing paragraph's text as styled pieces: wrapped lines joined with a space (none after a
 * hyphen that broke a word), lines side by side joined with a tab, the list marker dropped where
 * Word draws it.
 */
export function paraPieces(para: Para, markers?: ReadonlyMap<TextLine, number>): Piece[] {
  const out: Piece[] = [];
  const push = (p: Piece) => {
    const last = out[out.length - 1];
    if (last && sameStyle(last, p)) last.text += p.text;
    else out.push(p);
  };
  para.lines.forEach((line, i) => {
    const prev = para.lines[i - 1];
    let lead: "" | " " | "tab" = "";
    if (prev) {
      const sameRow = Math.abs(prev.baseline - line.baseline) <= 0.35 * Math.max(prev.size, line.size);
      if (sameRow) lead = "tab";
      else if (!(/[\p{L}]-$/u.test(prev.text) && /^\p{Ll}/u.test(line.text)) && !/\s$/.test(prev.text)) lead = " ";
    }
    const skip = (i === 0 && markers?.get(line)) || 0;
    const stops = tabStops(line).map((t) => t.before);
    const f = para.pageFields?.get(line);
    let started = false;
    for (const r of line.runs) {
      // Cut the run at the marker's end, at each tab position and around the page number.
      const inner = [...stops, ...(f ? [f.start, f.end] : [])].filter((s) => s > r.start && s < r.end);
      const cuts = [...new Set([r.start, ...inner, r.end])].sort((a, b) => a - b);
      for (let k = 0; k + 1 < cuts.length; k++) {
        const from = Math.max(cuts[k], skip);
        const to = cuts[k + 1];
        if (to <= from) continue;
        const piece: Piece = { text: r.text.slice(from - r.start, to - r.start), family: r.family, bold: r.bold, italic: r.italic, size: r.size, color: r.color, script: r.script, link: r.link, vert: r.vert, rise: r.rise, baseSize: r.baseSize };
        if (f && from >= f.start && to <= f.end) piece.field = true;
        const last = out[out.length - 1];
        if (!started) {
          started = true;
          if (lead === "tab") piece.tab = true;
          else if (lead === " " && last) last.text += " ";
        } else if (stops.includes(from) && from > skip) {
          piece.tab = true;
          if (last) last.text = last.text.replace(/\s+$/, "");
        }
        push(piece);
      }
    }
  });
  return out.filter((p) => p.text || p.tab);
}
