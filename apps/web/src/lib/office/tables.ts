/**
 * Tables on a page (spec §3 step 2): from crossing ruled lines, with merged cells, or from three or
 * more rows of text whose cells line up in columns. Pure; shared by the Word writer (`w:tbl`) and
 * the Excel writer, which also wants a table whole: `gridTables` joins the pieces of one table on a
 * page, `continuation` says how a table goes on over a page break.
 */
import { markerOf, splitLine, type Box, type Rule, type TextLine } from "./page-model";
import { maxOf, minOf, pushAll } from "./extent";

export type Cell = { row: number; col: number; rowSpan: number; colSpan: number; lines: TextLine[] };
export type Table = {
  box: Box;
  /** Column edges left to right (columns + 1 values) and row edges top to bottom. */
  cols: number[];
  rows: number[];
  /** One entry per cell that exists (a merged area is one cell at its top-left position). */
  cells: Cell[];
  /** Drawn with rules (bordered in the output) or found from aligned text (no borders). */
  ruled: boolean;
  /** The side each column's cells keep to, where its cells agree. */
  aligns?: (ColumnAlign | undefined)[];
};

export type ColumnAlign = "left" | "right" | "center";

const TOL = 2;

/** The side a column's lines keep to: numbers line up on the right, most text on the left. Undefined when they agree on none. */
export function columnAlign(own: readonly TextLine[]): ColumnAlign | undefined {
  if (own.length < 2) return undefined;
  const spread = (v: number[]) => maxOf(v) - minOf(v);
  const lefts = spread(own.map((l) => l.box.x0));
  const rights = spread(own.map((l) => l.box.x1));
  const mids = spread(own.map((l) => (l.box.x0 + l.box.x1) / 2));
  return lefts <= 1.5 ? "left" : rights <= 1.5 ? "right" : mids <= 1.5 ? "center" : undefined;
}

function cluster(values: number[], tol: number): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  let sum = 0;
  let count = 0;
  for (const v of sorted) {
    if (count && v - sum / count > tol) {
      out.push(sum / count);
      sum = count = 0;
    }
    sum += v;
    count++;
  }
  if (count) out.push(sum / count);
  return out;
}

const centre = (l: TextLine) => ({ x: (l.box.x0 + l.box.x1) / 2, y: (l.box.y0 + l.box.y1) / 2 });
const indexIn = (edges: readonly number[], v: number) => {
  for (let i = 0; i + 1 < edges.length; i++) if (v >= edges[i] && v <= edges[i + 1]) return i;
  return -1;
};

/** Tables whose grid is drawn: groups of crossing horizontal and vertical rules. */
export function ruledTables(lines: readonly TextLine[], rules: readonly Rule[]): Table[] {
  const n = rules.length;
  const parent = rules.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const horizontal = (r: Rule) => r.y0 === r.y1;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = rules[i];
      const b = rules[j];
      if (horizontal(a) === horizontal(b)) continue;
      const h = horizontal(a) ? a : b;
      const v = horizontal(a) ? b : a;
      if (v.x0 >= h.x0 - TOL && v.x0 <= h.x1 + TOL && h.y0 >= v.y0 - TOL && h.y0 <= v.y1 + TOL) parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, Rule[]>();
  rules.forEach((r, i) => {
    const g = groups.get(find(i)) ?? [];
    groups.set(find(i), g);
    g.push(r);
  });
  const tables: Table[] = [];
  // A line belongs to one table: the innermost grid around it (a box drawn in a box), smallest first.
  const taken = new Set<TextLine>();
  const area = (g: Rule[]) => (maxOf(g, (r) => r.x1) - minOf(g, (r) => r.x0)) * (maxOf(g, (r) => r.y1) - minOf(g, (r) => r.y0));
  for (const group of [...groups.values()].sort((a, b) => area(a) - area(b))) {
    const hs = group.filter(horizontal);
    const vs = group.filter((r) => !horizontal(r));
    if (hs.length < 2 || vs.length < 2) continue;
    const rows = cluster(hs.map((r) => r.y0), TOL);
    const cols = cluster(vs.map((r) => r.x0), TOL);
    const nr = rows.length - 1;
    const nc = cols.length - 1;
    if (nr < 1 || nc < 1 || nr * nc < 2) continue;
    const box = { x0: cols[0], x1: cols[nc], y0: rows[0], y1: rows[nr] };
    // An inner edge is there when a rule covers the middle of it.
    const vAt = (c: number, r: number) => {
      const mid = (rows[r] + rows[r + 1]) / 2;
      return vs.some((v) => Math.abs(v.x0 - cols[c]) <= TOL && v.y0 <= mid && v.y1 >= mid);
    };
    const hAt = (r: number, c: number) => {
      const mid = (cols[c] + cols[c + 1]) / 2;
      return hs.some((h) => Math.abs(h.y0 - rows[r]) <= TOL && h.x0 <= mid && h.x1 >= mid);
    };
    const id = (r: number, c: number) => r * nc + c;
    const up = Array.from({ length: nr * nc }, (_, i) => i);
    const top = (i: number): number => (up[i] === i ? i : (up[i] = top(up[i])));
    for (let r = 0; r < nr; r++) {
      for (let c = 0; c < nc; c++) {
        if (c + 1 < nc && !vAt(c + 1, r)) up[top(id(r, c + 1))] = top(id(r, c));
        if (r + 1 < nr && !hAt(r + 1, c)) up[top(id(r + 1, c))] = top(id(r, c));
      }
    }
    const areas = new Map<number, { r0: number; r1: number; c0: number; c1: number; count: number }>();
    for (let r = 0; r < nr; r++) {
      for (let c = 0; c < nc; c++) {
        const k = top(id(r, c));
        const a = areas.get(k);
        if (a) {
          a.r0 = Math.min(a.r0, r);
          a.r1 = Math.max(a.r1, r);
          a.c0 = Math.min(a.c0, c);
          a.c1 = Math.max(a.c1, c);
          a.count++;
        } else areas.set(k, { r0: r, r1: r, c0: c, c1: c, count: 1 });
      }
    }
    const cells: Cell[] = [];
    const owner = new Map<number, Cell>();
    for (const [k, a] of areas) {
      const rectangular = (a.r1 - a.r0 + 1) * (a.c1 - a.c0 + 1) === a.count;
      if (rectangular) {
        const cell: Cell = { row: a.r0, col: a.c0, rowSpan: a.r1 - a.r0 + 1, colSpan: a.c1 - a.c0 + 1, lines: [] };
        cells.push(cell);
        for (let r = a.r0; r <= a.r1; r++) for (let c = a.c0; c <= a.c1; c++) owner.set(id(r, c), cell);
      } else {
        // An L-shaped area cannot be one cell: its squares stay single cells.
        for (let r = 0; r < nr; r++) {
          for (let c = 0; c < nc; c++) {
            if (top(id(r, c)) !== k) continue;
            const cell: Cell = { row: r, col: c, rowSpan: 1, colSpan: 1, lines: [] };
            cells.push(cell);
            owner.set(id(r, c), cell);
          }
        }
      }
    }
    let held = 0;
    for (const l of lines) {
      if (l.turn || l.hidden || taken.has(l)) continue;
      const p = centre(l);
      if (p.x < box.x0 - 1 || p.x > box.x1 + 1 || p.y < box.y0 - 1 || p.y > box.y1 + 1) continue;
      const r = indexIn(rows, Math.min(Math.max(p.y, rows[0]), rows[nr]));
      const c = indexIn(cols, Math.min(Math.max(p.x, cols[0]), cols[nc]));
      if (r < 0 || c < 0) continue;
      owner.get(id(r, c))!.lines.push(l);
      held++;
    }
    if (!held) continue; // a drawn grid with nothing in it is a drawing
    for (const cell of cells) for (const l of cell.lines) taken.add(l);
    cells.sort((a, b) => a.row - b.row || a.col - b.col);
    // Each column's side, from its unmerged cells that hold one line.
    const aligns = Array.from({ length: nc }, (_, c) => columnAlign(cells.filter((x) => x.col === c && x.colSpan === 1 && x.lines.length === 1).map((x) => x.lines[0])));
    tables.push({ box, cols, rows, cells, ruled: true, aligns });
  }
  return tables.sort((a, b) => a.box.y0 - b.box.y0);
}

type Row = { baseline: number; size: number; cells: TextLine[] };

/** Lines that share a baseline, top to bottom; each row's lines left to right. */
export function rowsOf(lines: readonly TextLine[]): Row[] {
  const sorted = [...lines].sort((a, b) => a.baseline - b.baseline);
  const rows: Row[] = [];
  for (const l of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(l.baseline - last.baseline) <= 0.35 * Math.max(l.size, last.size)) last.cells.push(l);
    else rows.push({ baseline: l.baseline, size: l.size, cells: [l] });
  }
  for (const r of rows) r.cells.sort((a, b) => a.box.x0 - b.box.x0);
  return rows;
}

/** The free gaps (at least `min` wide) between the x-ranges of these lines. */
function gaps(lines: readonly TextLine[], min: number): [number, number][] {
  const spans = lines.map((l) => [l.box.x0, l.box.x1] as [number, number]).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  let right = -Infinity;
  for (const [a, b] of spans) {
    if (right > -Infinity && a - right >= min) out.push([right, a]);
    right = Math.max(right, b);
  }
  return out;
}

/**
 * The x-ranges of `lines` added to `spans`: ranges less than `min` apart are one span, so the spans
 * are the columns and what lies between two of them is a free gap (as `gaps` finds them). A new list;
 * `spans` is sorted and stays as it is.
 */
function addSpans(spans: readonly (readonly [number, number])[], lines: readonly TextLine[], min: number): [number, number][] {
  let out = spans.map(([a, b]) => [a, b] as [number, number]);
  for (const l of lines) {
    let a = l.box.x0;
    let b = l.box.x1;
    const next: [number, number][] = [];
    let placed = false;
    for (const s of out) {
      if (a - s[1] >= min) next.push(s);
      else if (s[0] - b >= min) {
        if (!placed) next.push([a, b]);
        placed = true;
        next.push(s);
      } else {
        a = Math.min(a, s[0]);
        b = Math.max(b, s[1]);
      }
    }
    if (!placed) next.push([a, b]);
    out = next;
  }
  return out;
}

const MIN_GAP = 7;
/** A table found from aligned text starts this far above its first row's text and ends this far below its last row's, points. */
export const ROW_AIR = 1;
const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[s.length >> 1] : 0;
};

/**
 * A long name reaches under the numbers of other rows ("Total flow (annual rate)" beside "237.8",
 * over "4,512.7" two rows down): no free strip runs between the names and the first column of
 * numbers, though every row has its gap. Where most rows of a column hold two lines or more and the
 * last of them all end at one right edge, those are a column of their own: a gap is put in before
 * the leftmost of them, as long as every other line of the column has its middle left of it.
 */
function partRightColumns(rows: readonly Row[], between: [number, number][]): void {
  for (let guard = 0; guard < 4; guard++) {
    const columnOf = (l: TextLine) => between.filter(([, b]) => centre(l).x >= b).length;
    let parted = false;
    for (let c = 0; c <= between.length && !parted; c++) {
      const own = rows.map((r) => r.cells.filter((l) => columnOf(l) === c)).filter((ls) => ls.length);
      const multi = own.filter((ls) => ls.length >= 2);
      if (multi.length < Math.max(3, 0.6 * own.length)) continue;
      const lasts = multi.map((ls) => ls.reduce((a, l) => (l.box.x1 > a.box.x1 ? l : a)));
      const edge = median(lasts.map((l) => l.box.x1));
      const group = new Set(lasts.filter((l) => Math.abs(l.box.x1 - edge) <= 1.5));
      if (group.size < 0.8 * multi.length) continue;
      // (A row with one line in the column: a value that ends at the edge is of the group too.)
      for (const ls of own) if (ls.length === 1 && Math.abs(ls[0].box.x1 - edge) <= 1.5 && ls[0].words.filter((w) => w.text.trim()).length === 1 && /\d/.test(ls[0].text)) group.add(ls[0]);
      const at = minOf([...group], (l) => l.box.x0);
      if (own.flat().some((l) => (group.has(l) ? centre(l).x < at : centre(l).x >= at))) continue;
      between.push([maxOf(own.flat().filter((l) => !group.has(l)), (l) => Math.min(l.box.x1, at)), at]);
      between.sort((p, q) => p[1] - q[1]);
      parted = true;
    }
    if (!parted) return;
  }
}

/**
 * The table a run of rows makes: its columns are what the free gaps between the rows' cells leave,
 * its rows the baselines. `across`: rows of the run that are not set in the columns (a line of text
 * that runs over several of them: a section's name, a note); they take no part in finding the
 * columns and become one cell over the columns they cross. `joinWraps`: a single line set tight under
 * a row is put into that row (the sheet writer asks for every baseline as a row and joins them
 * itself, knowing which cells are numbers). `minGap`: how wide the free space between two columns is
 * at least.
 */
function tableOfRows(rows: readonly Row[], across?: ReadonlySet<Row>, joinWraps = true, minGap = MIN_GAP): Table {
  const set = (r: Row) => !across?.has(r);
  const full = rows.filter((r) => set(r) && r.cells.length >= 2);
  // A single line set tight under a row is that row's cell wrapping, not a row of its own.
  const pitch = median(full.slice(1).map((r, k) => r.baseline - full[k].baseline)) || 0;
  const run: Row[] = [];
  const wide = new Set<Row>();
  for (const r of rows) {
    const prev = run[run.length - 1];
    if (joinWraps && prev && set(r) && !wide.has(prev) && r.cells.length < prev.cells.length && pitch > 0 && r.baseline - prev.baseline < 0.8 * pitch) pushAll(prev.cells, r.cells);
    else {
      const row = { ...r, cells: [...r.cells] };
      run.push(row);
      if (!set(r)) wide.add(row);
    }
  }
  const all = run.filter((r) => !wide.has(r)).flatMap((r) => r.cells);
  const between = gaps(all, minGap);
  if (!joinWraps) partRightColumns(run.filter((r) => !wide.has(r)), between);
  const x0 = minOf(all, (l) => l.box.x0);
  const x1 = maxOf(all, (l) => l.box.x1);
  // The side each column keeps to: numbers line up on the right, most text on the left.
  const columnOf = (l: TextLine) => between.filter(([, b]) => centre(l).x >= b).length;
  const aligns = Array.from({ length: between.length + 1 }, (_, c) => columnAlign(all.filter((l) => columnOf(l) === c)) ?? "left");
  // A column edge sits against the side its text keeps to, so the text keeps its place in the cell.
  const cols = [x0, ...between.map(([a, b], k) => (aligns[k] === "right" ? a : aligns[k + 1] === "left" ? b : (a + b) / 2)), x1];
  const tops = run.map((r) => minOf(r.cells, (c) => c.box.y0));
  const bottoms = run.map((r) => maxOf(r.cells, (c) => c.box.y1));
  const edges = [tops[0] - ROW_AIR, ...run.slice(1).map((_, k) => (bottoms[k] + tops[k + 1]) / 2), bottoms[bottoms.length - 1] + ROW_AIR];
  const cells: Cell[] = [];
  const last = cols.length - 2;
  const at = (x: number) => Math.max(0, Math.min(last, cols.findLastIndex((e, k) => k <= last && x >= e)));
  run.forEach((r, ri) => {
    if (wide.has(r)) {
      // Each text is a cell from the column it starts in to the one it ends in (texts that share a column are one cell); the columns beside them stay empty cells.
      const groups: { from: number; to: number; lines: TextLine[] }[] = [];
      for (const l of [...r.cells].sort((a, b) => a.box.x0 - b.box.x0)) {
        const from = at(l.box.x0 + 1);
        const to = Math.max(from, at(l.box.x1 - 1));
        const prev = groups[groups.length - 1];
        if (prev && from <= prev.to) {
          prev.to = Math.max(prev.to, to);
          prev.lines.push(l);
        } else groups.push({ from, to, lines: [l] });
      }
      let next = 0;
      for (const g of groups) {
        for (let c = next; c < g.from; c++) cells.push({ row: ri, col: c, rowSpan: 1, colSpan: 1, lines: [] });
        cells.push({ row: ri, col: g.from, rowSpan: 1, colSpan: g.to - g.from + 1, lines: g.lines.sort((a, b) => a.baseline - b.baseline || a.box.x0 - b.box.x0) });
        next = g.to + 1;
      }
      for (let c = next; c <= last; c++) cells.push({ row: ri, col: c, rowSpan: 1, colSpan: 1, lines: [] });
      return;
    }
    for (let c = 0; c + 1 < cols.length; c++) {
      const own = r.cells.filter((l) => indexIn(cols, centre(l).x) === c).sort((a, b) => a.baseline - b.baseline || a.box.x0 - b.box.x0);
      cells.push({ row: ri, col: c, rowSpan: 1, colSpan: 1, lines: own });
    }
  });
  return { box: { x0: cols[0], x1: cols[cols.length - 1], y0: edges[0], y1: edges[edges.length - 1] }, cols, rows: edges, cells, ruled: false, aligns };
}

/** Tables without rules: three or more rows whose cells line up in two or more columns. */
export function alignedTables(lines: readonly TextLine[]): Table[] {
  const rows = rowsOf(lines.filter((l) => !l.turn && !l.hidden));
  const tables: Table[] = [];
  let i = 0;
  while (i < rows.length) {
    if (rows[i].cells.length < 2) {
      i++;
      continue;
    }
    const run = [rows[i]];
    let spans = addSpans([], rows[i].cells, MIN_GAP);
    let most = rows[i].cells.length;
    let j = i + 1;
    for (; j < rows.length; j++) {
      const prev = run[run.length - 1];
      const row = rows[j];
      if (row.baseline - prev.baseline > 3.2 * Math.max(row.size, prev.size)) break;
      // The columns the run has with this row: its free gaps are kept as the run grows, not found again from every cell.
      const withRow = addSpans(spans, row.cells, MIN_GAP);
      if (withRow.length < Math.max(2, most, row.cells.length)) break;
      spans = withRow;
      run.push(row);
      most = Math.max(most, row.cells.length);
    }
    // A table does not end in loose single lines (the paragraph after it).
    while (run.length && run[run.length - 1].cells.length < 2) run.pop();
    const next = i + Math.max(run.length, 1);
    const full = run.filter((r) => r.cells.length >= 2);
    const cellLengths = run.flatMap((r) => r.cells.map((c) => c.text.length));
    // A list whose markers stand apart from their text has two "columns" too: it is a list.
    const markers = full.filter((r) => markerOf(`${r.cells[0].text} x`)?.length === r.cells[0].text.length + 1).length;
    const table = full.length >= 3 && median(cellLengths) <= 30 && !looksLikeProse(run) && markers < 0.6 * full.length;
    if (table) tables.push(tableOfRows(run));
    i = table ? next : i + 1;
  }
  return tables;
}

/** Two columns of running text look like a two-column table: long lines that fill their column. */
function looksLikeProse(run: readonly Row[]): boolean {
  const lefts = run.filter((r) => r.cells.length >= 2).map((r) => r.cells[0]);
  if (lefts.length < 4) return false;
  const right = median(lefts.map((l) => l.box.x1));
  const flush = lefts.filter((l) => Math.abs(l.box.x1 - right) <= 4).length;
  const words = median(lefts.map((l) => l.words.length));
  return flush >= 0.6 * lefts.length && words >= 4;
}

/** Every table on the page, and the lines no table holds. `drawn`: which of the drawn grids are taken for tables (default: all). */
export function findTables(lines: readonly TextLine[], rules: readonly Rule[], drawn?: (table: Table) => boolean): { tables: Table[]; rest: TextLine[] } {
  const ruled = drawn ? ruledTables(lines, rules).filter(drawn) : ruledTables(lines, rules);
  const taken = new Set(ruled.flatMap((t) => t.cells.flatMap((c) => c.lines)));
  const aligned = alignedTables(lines.filter((l) => !taken.has(l)));
  for (const t of aligned) for (const c of t.cells) for (const l of c.lines) taken.add(l);
  return { tables: [...ruled, ...aligned].sort((a, b) => a.box.y0 - b.box.y0), rest: lines.filter((l) => !taken.has(l)) };
}

/** What stands in a column of numbers where there is none: "n.a.", "NA", "nil", a dash, dots. */
const NO_VALUE = /^(?:n\.?\s?a\.?|nil|-+|[–—]|\.{2,}|…)$/i;

/**
 * Numbers set close together come from the engine as one line ("18,472.8 19,084.0 19,273.4"). When
 * every word of a line stands in one of the table's columns, and the line stands in two or more, it
 * is cut between the columns.
 */
function splitAtColumns(line: TextLine, spans: readonly (readonly [number, number])[]): TextLine[] {
  const inked = line.words.filter((w) => w.text.trim());
  if (line.rtl || inked.length < 2) return [line];
  // (A wide number reaches out of a column that narrower ones made: a word is in the column its middle is in, or the one it ends with.)
  const columnOf = (w: { x0: number; x1: number }) => spans.findIndex(([a, b]) => ((w.x0 + w.x1) / 2 >= a - 2 && (w.x0 + w.x1) / 2 <= b + 2) || (Math.abs(w.x1 - b) <= 2 && w.x0 < b));
  const columns = inked.map(columnOf);
  if (columns.some((c) => c < 0) || columns.every((c) => c === columns[0])) return [line];
  // Only values are set so close that they read as one line ("n.a." and a dash stand for one); a heading
  // of two words over two columns is one cell. Words are cut too where each of three or more stands in a
  // column of its own: the names over the columns ("Q3 Q4 Aug Sep").
  const isValue = (w: { text: string }) => /\d/.test(w.text) || NO_VALUE.test(w.text);
  // (And a row's name read as one line with its values, "Nonrevolving 3,479.2 3,665.8": the name in the first of the line's columns, two values or more after it.)
  const tail = inked.filter((_, i) => columns[i] !== columns[0]);
  // (Each value in a column of its own, the name in the table's first: "December 4, 2026" over the last two columns is a date.)
  const tailColumns = columns.filter((c) => c !== columns[0]);
  const named = columns[0] === 0 && tail.length >= 2 && tail.every(isValue) && new Set(tailColumns).size === tail.length && columns.every((c, i) => i === 0 || c >= columns[i - 1]);
  if (!inked.every(isValue) && !named && (inked.length < 3 || new Set(columns).size < inked.length)) return [line];
  const out: TextLine[] = [];
  let rest = line;
  let cut = 0;
  for (let i = 1; i < inked.length; i++) {
    if (columns[i] === columns[i - 1]) continue;
    const [left, right] = splitLine(rest, inked[i].start - cut);
    if (!left.text || !right.text) return [line];
    out.push(left);
    // `splitLine` trims the right part: its words are counted from its first inked character.
    cut = inked[i].start;
    rest = right;
  }
  out.push(rest);
  return out;
}

/**
 * Two cells of text come from the engine as one line where the blank between them is not wide
 * enough for it ("12. … के सृजन       12. Grants in Aid for"). Where a line runs over the free space
 * between two of the table's columns, and the blank it has there is several word spaces wide and
 * ends where the next column starts, the line is cut at that blank.
 */
function splitAtGaps(line: TextLine, spans: readonly (readonly [number, number])[]): TextLine[] {
  const inked = line.words.filter((w) => w.text.trim());
  if (line.rtl || line.turn || inked.length < 2) return [line];
  for (let k = 0; k + 1 < spans.length; k++) {
    const from = spans[k][1];
    const to = spans[k + 1][0];
    if (line.box.x0 >= from || line.box.x1 <= to) continue;
    const i = inked.findIndex((w) => w.x0 >= to - 0.5);
    if (i <= 0) continue;
    const blank = inked[i].x0 - inked[i - 1].x1;
    const others = inked.slice(1).map((w, n) => w.x0 - inked[n].x1).filter((_, n) => n !== i - 1);
    const space = others.length ? median(others) : LONE_SPACE * line.size;
    // (Half of the blank at least lies over the columns' free space.)
    if (blank < WIDE_STRIP * space || Math.min(inked[i].x0, to) - Math.max(inked[i - 1].x1, from) < 0.5 * blank) continue;
    const [left, right] = splitLine(line, inked[i].start);
    if (!left.text || !right.text) continue;
    return [left, ...splitAtGaps(right, spans)];
  }
  return [line];
}

/**
 * Two columns set close together come from the engine as one line a row ("02/04/2025 UPI/Asha
 * Stores"). Where most rows of a table have a word that starts at the same place, at least half of
 * them inside a line, and no row has a word across that place, a column starts there: the lines are
 * cut before that word. `cut` is told of each piece and the line it is from.
 */
function cutAtStarts(rows: readonly Row[], cut: (piece: TextLine, whole: TextLine) => void): void {
  if (rows.length < 4) return;
  const inked = (l: TextLine) => (l.rtl || l.turn ? [] : l.words.filter((w) => w.text.trim()));
  const inner: number[] = [];
  /** For each word inside a line: where it starts and how far it stands from the word before it. */
  const spaces: { x: number; gap: number; size: number }[] = [];
  for (const r of rows) {
    for (const l of r.cells) {
      const words = inked(l);
      pushAll(inner, words.slice(1).map((w) => w.x0));
      words.slice(1).forEach((w, k) => spaces.push({ x: w.x0, gap: w.x0 - words[k].x1, size: l.size }));
    }
  }
  // (Places by the point: words start all over a table, and only a place many of them share is looked at.)
  const places = new Map<number, number[]>();
  for (const v of inner) places.set(Math.round(v), [...(places.get(Math.round(v)) ?? []), v]);
  for (const at of [...places.values()].filter((v) => v.length >= 3)) {
    const x = at.reduce((n, v) => n + v, 0) / at.length;
    const inside = inner.filter((v) => Math.abs(v - x) <= 1).length;
    let starts = 0;
    let crossed = false;
    for (const r of rows) {
      const words = r.cells.flatMap(inked);
      if (words.some((w) => Math.abs(w.x0 - x) <= 1)) starts++;
      if (words.some((w) => w.x0 < x - 1 && w.x1 > x + 0.5)) crossed = true;
    }
    if (crossed || starts < 0.7 * rows.length || inside < 0.5 * starts) continue;
    // (A sign before its number, "+   14,035", stands apart from it and is no column.)
    const before = rows.flatMap((r) => r.cells.flatMap((l) => inked(l).filter((w, k, all) => k + 1 < all.length && Math.abs(all[k + 1].x0 - x) <= 1)));
    if (before.filter((w) => /^[+\-−–]$/.test(w.text)).length >= 0.5 * before.length) continue;
    // A column stands further from the one before it than a word from the word before it: rows that all
    // begin with the same word ("Payment number 1", "Payment number 2") have a shared start too.
    const here = spaces.filter((s) => Math.abs(s.x - x) <= 1);
    const others = spaces.filter((s) => Math.abs(s.x - x) > 1).map((s) => s.gap);
    // (With no other space to hold it against, it is wider than any font's word space.)
    const space = others.length ? median(others) : LONE_SPACE * median(here.map((s) => s.size));
    if (median(here.map((s) => s.gap)) < WIDE_SPACE * space) continue;
    for (const r of rows) {
      r.cells = r.cells.flatMap((l) => {
        const word = inked(l).slice(1).find((w) => Math.abs(w.x0 - x) <= 1);
        if (!word) return [l];
        const parts = splitLine(l, word.start);
        if (!parts[0].text || !parts[1].text) return [l];
        for (const part of parts) cut(part, l);
        return parts;
      });
    }
  }
  // Two columns of text whose lines start at several places (a list in two languages side by side,
  // its sub-items set in): a strip no word of any row stands in, clearly wider than a word space,
  // that a good share of the rows' lines run across. Those lines are cut at the strip.
  if (!spaces.length) return;
  const space = median(spaces.map((s) => s.gap));
  const size = median(spaces.map((s) => s.size));
  const boxes = rows.flatMap((r) => r.cells.flatMap(inked)).sort((a, b) => a.x0 - b.x0);
  let right = -Infinity;
  const strips: [number, number][] = [];
  for (const w of boxes) {
    if (right > -Infinity && w.x0 - right >= Math.max(WIDE_STRIP * space, 0.5 * size)) strips.push([right, w.x0]);
    right = Math.max(right, w.x1);
  }
  for (const [a, b] of strips) {
    const crossing = rows.flatMap((r) => r.cells).filter((l) => !l.rtl && !l.turn && l.box.x0 < a && l.box.x1 > b);
    if (!crossing.length) continue;
    // (Many lines run across it; or a few do, where most rows have a line that ends before it and one that starts after it.)
    const parted = rows.filter((r) => r.cells.some((l) => l.box.x1 <= a + 0.5) && r.cells.some((l) => l.box.x0 >= b - 0.5)).length;
    if (crossing.length < Math.max(3, 0.3 * rows.length) && parted < 0.5 * rows.length) continue;
    const lefts = crossing.map((l) => inked(l).filter((w) => w.x1 <= a + 0.5).map((w) => w.text).join(" "));
    // (A row's number before its name is part of the name: "12 Loans to banks".)
    if (lefts.filter((t) => /^\(?\d{1,3}[.)]?$/.test(t)).length >= 0.5 * lefts.length) continue;
    const hit = new Set(crossing);
    for (const r of rows) {
      r.cells = r.cells.flatMap((l) => {
        if (!hit.has(l)) return [l];
        const word = inked(l).find((w) => w.x0 >= b - 0.5);
        if (!word) return [l];
        const parts = splitLine(l, word.start);
        if (!parts[0].text || !parts[1].text) return [l];
        for (const part of parts) cut(part, l);
        return parts;
      });
    }
  }
}

/** A column starts inside a line where the space before it is at least this many times a word space (`cutAtStarts`). */
const WIDE_SPACE = 1.2;
const LONE_SPACE = 0.65;
/** A free strip through a table's lines parts two columns where it is at least this many word spaces wide (`cutAtStarts`). */
const WIDE_STRIP = 2.5;
/**
 * A grid drawn around the columns and the header only (a statistics table: rules between some
 * columns, none between the rows) reads as a table with one tall cell a column, every number of the
 * column in it. Its rows are the baselines, as in a table without rules: where two cells or more of
 * one drawn row hold five lines or more each, the grid is not taken for the table.
 */
function isOpenGrid(table: Table): boolean {
  const tall = new Map<number, number>();
  for (const c of table.cells) if (new Set(c.lines.map((l) => Math.round(l.baseline))).size >= 5) tall.set(c.row, (tall.get(c.row) ?? 0) + 1);
  return [...tall.values()].some((n) => n >= 2);
}

/** The y of the last rule on the page drawn across most of x0 to x1 (one with another below it is the rule under a header, or under a row), or null. */
function lowestRule(rules: readonly Rule[], x0: number, x1: number): number | null {
  const across = rules.filter((r) => r.y0 === r.y1 && Math.min(r.x1, x1) - Math.max(r.x0, x0) >= 0.7 * (x1 - x0));
  return across.length ? maxOf(across, (r) => r.y0) : null;
}

/** A cell's text is seldom longer than this many characters; a note's line is. */
const LONG_TEXT = 45;
/** The narrowest column gap of a table of four rows or more (`gridTables`). */
const CLOSE_GAP = 2;
/** Rows further apart than this many times their type size are not one table. */
const ROW_STEP = 3.2;
/** A table keeps at least this share of its column gaps when rows join it. */
const KEEP_GAPS = 0.6;
/** At most this many rows in a row that are not set in the columns (a wrapped label, a section's name, a note) stand inside a table. */
const LOOSE_ROWS = 3;

/**
 * Every table on the page, each whole (spec §6 "Tables found well"). `findTables` is strict about
 * what starts a table without rules, which is right for a page that flows as text, and it ends one
 * at the first row that does not keep every column: a statement or a statistics table comes out in
 * pieces, with its header rows and its section rows left over. Here the pieces of one table are put
 * together again: a piece takes in the rows above and below it that keep its columns (other pieces
 * among them), and rows between them that are not set in the columns stay in the table as rows of
 * their own. Tables with drawn grids are as `findTables` gives them.
 *
 * The two writers ask for two things each their own way (`GridOptions`); the sheet writer's are the default.
 */
export type GridOptions = {
  /**
   * A single line set tight under a row is put into that row. The sheet writer leaves it out (it
   * asks for every baseline as a row and joins them itself, knowing which cells are numbers); the
   * Word writer, which reads no values, asks for it.
   */
  joinWraps?: boolean;
  /**
   * Every drawn grid is the table it draws, as `findTables` has it: a cell of many lines stays one
   * cell (the Word writer: its text is the cell's paragraph, and the grid its borders). Left out,
   * a grid drawn around the columns only is read by its baselines (`isOpenGrid`: the sheet writer,
   * which wants a number a cell).
   */
  keepGrids?: boolean;
};
export function gridTables(lines: readonly TextLine[], rules: readonly Rule[], { joinWraps = false, keepGrids = false }: GridOptions = {}): { tables: Table[]; rest: TextLine[] } {
  const found = findTables(lines, rules, keepGrids ? undefined : (t) => !isOpenGrid(t));
  const pieces = found.tables.filter((t) => !t.ruled);
  if (!pieces.length) return found;
  const ruled = found.tables.filter((t) => t.ruled);
  const pieceOf = new Map<TextLine, Table>();
  for (const t of pieces) for (const c of t.cells) for (const l of c.lines) pieceOf.set(l, t);
  const loose = found.rest.filter((l) => !l.turn && !l.hidden);
  // A row is a piece's row (all its lines are the piece's: a piece takes whole rows, and the lines it wrapped into a row) or a loose one.
  const rows: (Row & { piece?: Table })[] = [];
  for (const r of rowsOf([...pieceOf.keys(), ...loose])) {
    const own = r.cells.filter((l) => pieceOf.has(l));
    if (!own.length || own.length === r.cells.length) rows.push({ ...r, piece: own.length ? pieceOf.get(own[0]) : undefined });
    else {
      // A wrapped line of a piece on the baseline of a loose line: the piece keeps its own.
      rows.push({ ...r, cells: own, piece: pieceOf.get(own[0]) });
      rows.push({ ...r, cells: r.cells.filter((l) => !pieceOf.has(l)) });
    }
  }
  rows.sort((a, b) => a.baseline - b.baseline);
  // A piece may run on under the rule that closes its table, into the notes set in columns below it: it ends at the rule.
  for (const piece of pieces) {
    const closing = lowestRule(rules, piece.box.x0, piece.box.x1);
    const own = rows.filter((r) => r.piece === piece);
    const under = closing === null ? -1 : own.findIndex((r, j) => j > 0 && r.baseline > closing && own[j - 1].baseline < closing);
    // (Its rows under the rule are looked at one by one again as the table grows: a row set in the columns is taken, a note is not.)
    if (under >= 3) for (const r of own.slice(under)) r.piece = undefined;
  }
  const gapsOf = (spans: readonly unknown[]) => spans.length - 1;
  const used = new Set<Table>();
  /** Rows a table has taken: no other table takes them again. */
  const inTable = new Set<Row>();
  const tables: Table[] = [];
  const taken = new Set<TextLine>();
  /** The line of the page a cut piece is from. */
  const wholeOf = new Map<TextLine, TextLine>();
  for (let i = 0; i < rows.length; i++) {
    const seed = rows[i].piece;
    if (!seed || used.has(seed)) continue;
    used.add(seed);
    let first = i;
    let last = i;
    for (let j = i + 1; j < rows.length; j++) if (rows[j].piece === seed) last = j;
    /** How wide the free space between two columns of this table is at least. */
    let gap = MIN_GAP;
    let spans = addSpans([], rows.slice(first, last + 1).filter((r) => r.piece === seed).flatMap((r) => r.cells), gap);
    let most = gapsOf(spans);
    const across = new Set<Row>();
    const near = (a: Row, b: Row) => Math.abs(a.baseline - b.baseline) <= ROW_STEP * Math.max(a.size, b.size);
    /** A row is set in the table's columns when none of its lines runs from one column into the next. (A count of the columns would not do: a note's line over two of them, and its mark beside it as a new one, leave as many.) */
    const fits = (r: Row) => {
      const union = addSpans(spans, r.cells, gap);
      let u = 0;
      let prev = -1;
      for (const [a] of spans) {
        while (u + 1 < union.length && union[u][1] < a) u++;
        if (u === prev) return false;
        prev = u;
      }
      return true;
    };
    /** A line of several cells the engine read as one is cut at the columns. */
    /**
     * The columns as the lines that are one cell show them: a line of one word, or a name of several
     * words. (A line with two values or more in it may be several cells read as one, and would bridge
     * the columns it is to be cut at.) With four rows or more the columns may stand close (`CLOSE_GAP`).
     */
    const fine = (of: readonly Row[]): [number, number][] => {
      const whole = of.flatMap((r) => r.cells).filter((l) => {
        const inked = l.words.filter((w) => w.text.trim());
        return inked.length <= 1 || inked.filter((w) => /\d/.test(w.text) || NO_VALUE.test(w.text)).length < 2;
      });
      return addSpans([], whole, of.length >= 4 ? CLOSE_GAP : MIN_GAP);
    };
    const own = () => rows.slice(first, last + 1).filter((r) => !across.has(r));
    const cutUp = (r: Row, at: readonly (readonly [number, number])[] = fine([...own(), r])) => {
      if (at.length < 2) return;
      const cut = r.cells.flatMap((l) => {
        const parts = splitAtColumns(l, at).flatMap((part) => splitAtGaps(part, spans));
        if (parts.length > 1) for (const part of parts) wholeOf.set(part, wholeOf.get(l) ?? l);
        return parts;
      });
      if (cut.length > r.cells.length) r.cells = cut;
    };
    /** Whether a row stands under the rule that closes the table. */
    const ruledOff = (row: Row) => {
      const lowest = lowestRule(rules, spans[0][0], spans[spans.length - 1][1]);
      return lowest !== null && rows[first].baseline < lowest && minOf(row.cells, (l) => l.box.y0) > lowest - 1;
    };
    /** A text over two of the table's columns or more that is no cell of the first: not a name that reaches under the next column. */
    const headsColumns = (l: TextLine, columns: readonly (readonly [number, number])[] = spans) => {
      const over = columns.map((sp, k) => (Math.min(l.box.x1, sp[1]) - Math.max(l.box.x0, sp[0]) > 2 ? k : -1)).filter((k) => k >= 0);
      // (Nor a wide number of the last of them, set to its right edge.)
      const value = /\d/.test(l.text) && over.length > 0 && Math.abs(l.box.x1 - columns[over[over.length - 1]][1]) <= 1.5;
      return over.length >= 2 && !value && !(over[0] === 0 && Math.abs(l.box.x0 - columns[0][0]) <= 3);
    };
    /** Rows that waited are in the table now: those not set in its columns are rows across them. */
    const settle = (waiting: readonly Row[]) => {
      for (const p of waiting) {
        cutUp(p);
        if (!fits(p)) across.add(p);
      }
    };
    /** Whether the table takes row `j` (and with it the rest of its piece), going down (`step` 1) or up (-1). Returns the last row taken, or -1. */
    const take = (j: number, step: 1 | -1, pending: Row[]): number => {
      const row = rows[j];
      if (inTable.has(row)) return -1;
      if (row.piece) {
        if (used.has(row.piece)) return -1;
        let k = j;
        while (rows[k + step]?.piece === row.piece) k += step;
        // Of two pieces of one table, one may have its numbers read as one line a row where the other has them apart: each is cut at the other's columns.
        const theirRows = rows.slice(Math.min(j, k), Math.max(j, k) + 1);
        const mine = rows.slice(first, last + 1).filter((r) => !across.has(r));
        const before = theirRows.flatMap((r) => r.cells);
        if (gapsOf(addSpans(spans, before, gap)) < Math.max(most, gapsOf(addSpans([], before, gap)))) {
          const both = fine([...mine, ...theirRows]);
          for (const r of [...theirRows, ...mine]) cutUp(r, both);
          spans = addSpans([], mine.flatMap((r) => r.cells), gap);
          most = gapsOf(spans);
        }
        // The rows of names over the columns may come as a piece of their own: a row of the piece with fewer columns that heads columns of the other is a row across them.
        const theirSpans = addSpans([], theirRows.flatMap((r) => r.cells), gap);
        const headed: Row[] = [];
        if (gapsOf(theirSpans) > most) {
          const over = mine.filter((r) => r.cells.some((l) => headsColumns(l, theirSpans)));
          if (over.length && over.length < mine.length) {
            for (const r of over) across.add(r);
            spans = addSpans([], mine.filter((r) => !over.includes(r)).flatMap((r) => r.cells), gap);
            most = gapsOf(spans);
          }
        } else for (const r of theirRows) if (r.cells.some((l) => headsColumns(l))) headed.push(r);
        const theirs = theirRows.filter((r) => !headed.includes(r)).flatMap((r) => r.cells);
        let union = addSpans(spans, theirs, gap);
        const kept = () => gapsOf(union) >= Math.max(1, KEEP_GAPS * Math.max(most, gapsOf(addSpans([], theirs, gap))));
        if (!kept() && gap > CLOSE_GAP && mine.length + theirRows.length >= 4) {
          // Wide numbers stand closer than a column gap is taken to be: with this many rows a narrow free strip parts two columns.
          const wide = gap;
          gap = CLOSE_GAP;
          const closer = addSpans([], mine.flatMap((r) => r.cells), gap);
          union = addSpans(closer, theirs, gap);
          if (gapsOf(union) >= Math.max(1, KEEP_GAPS * Math.max(gapsOf(closer), gapsOf(addSpans([], theirs, gap))))) {
            spans = closer;
            most = gapsOf(closer);
          } else gap = wide;
        }
        if (!kept()) return -1;
        for (const r of headed) across.add(r);
        used.add(row.piece);
        spans = union;
        most = Math.max(most, gapsOf(spans));
        settle(pending);
        return k;
      }
      cutUp(row);
      const withRow = addSpans(spans, row.cells, gap);
      // (Two columns of running text keep a gap too: at least half of a table row's cells are short.)
      const short = row.cells.filter((l) => l.text.length <= 30).length;
      // (And it is set in the table's columns: at most one of them is lost to it, as when a label reaches under a number column of its own.)
      // (In a table of few columns that is a large share of them: then the row has a cell for each column.)
      const kept = gapsOf(withRow) >= Math.max(1, KEEP_GAPS * most, gapsOf(spans) - 1) || (row.cells.length === spans.length && gapsOf(withRow) >= Math.max(1, gapsOf(spans) - 1)) || fits(row);
      if (row.cells.length >= 2 && 2 * short >= row.cells.length && kept) {
        // A heading over two columns ("Change from week ended" over two dates) is a row of the table and no column of it.
        if (gapsOf(withRow) < gapsOf(spans) && row.cells.some((l) => headsColumns(l))) {
          settle(pending);
          across.add(row);
          return j;
        }
        spans = withRow;
        most = Math.max(most, gapsOf(spans));
        settle(pending);
        return j;
      }
      return -2; // not set in the columns: it waits for a row that is
    };
    // A loose line among the piece's own rows (on the baseline of one of them, but not in its columns).
    settle(rows.slice(first, last + 1).filter((r) => r.piece !== seed));
    for (const step of [1, -1] as const) {
      let edge = step === 1 ? last : first;
      let pending: Row[] = [];
      let closed = false;
      for (let j = edge + step; j >= 0 && j < rows.length; j += step) {
        const before = pending.length ? pending[pending.length - 1] : rows[edge];
        if (!near(before, rows[j])) break;
        // Under a rule drawn across the table, long text that is not set in its columns is what follows the table (its notes), not a row of it.
        if (step === 1 && !closed) closed = ruledOff(rows[j]);
        if (closed && rows[j].cells.some((l) => l.text.length > LONG_TEXT) && !fits(rows[j])) break;
        const got = take(j, step, pending);
        if (got === -1) break;
        if (got === -2) {
          pending.push(rows[j]);
          if (pending.length > LOOSE_ROWS) break;
          continue;
        }
        pending = [];
        edge = j = got;
        // (The table's reach is known as it grows: a piece met later is cut at the columns of all its rows.)
        if (step === 1) last = edge;
        else first = edge;
      }
      if (step === 1) last = edge;
      else {
        // A heading over some of the columns ("Week ending" above the last four) stands just above the table, clear of its first column.
        while (pending.length && rows[edge].baseline - pending[0].baseline <= 1.6 * rows[edge].size && pending[0].cells.every((l) => l.box.x0 >= spans[0][1] && l.box.x1 <= spans[spans.length - 1][1] + 2 && l.text.length <= 30)) {
          across.add(pending.shift()!);
          edge--;
        }
        first = edge;
      }
    }
    const run = rows.slice(first, last + 1);
    for (const r of run) inTable.add(r);
    // With all the table's columns known, a row across them may turn out to be cells read as one line.
    for (const r of [...across]) {
      cutUp(r);
      if (fits(r)) across.delete(r);
    }
    cutAtStarts(run.filter((r) => !across.has(r)), (piece, whole) => wholeOf.set(piece, wholeOf.get(whole) ?? whole));
    for (const r of run) for (const l of r.cells) taken.add(wholeOf.get(l) ?? l);
    // The engine has already parted what stands a word space apart: with four rows or more, any space that
    // runs free between their lines from top to bottom is a column gap, however narrow (a date set close to its text).
    tables.push(tableOfRows(run, across, joinWraps, run.length - across.size >= 4 ? CLOSE_GAP : MIN_GAP));
  }
  // Top to bottom; tables side by side left to right.
  const all = [...ruled, ...tables].sort((a, b) => (Math.abs(a.box.y0 - b.box.y0) > 6 ? a.box.y0 - b.box.y0 : a.box.x0 - b.box.x0));
  return { tables: all, rest: found.rest.filter((l) => !taken.has(l)) };
}

/**
 * How table `b` goes on from table `a` (the next page's first table from this page's last): for
 * each column of the one with fewer columns, the column of the other it lies under. Null when they
 * are not one table: one drawn and one not, columns that do not lie under each other one to one.
 * `wider`: which of the two has the columns the joined table keeps.
 */
export function continuation(a: Table, b: Table): { wider: "a" | "b"; map: number[] } | null {
  if (a.ruled !== b.ruled) return null;
  const na = a.cols.length - 1;
  const nb = b.cols.length - 1;
  if (Math.abs(na - nb) > (a.ruled ? 0 : 2)) return null;
  const [few, many, wider] = na <= nb ? ([a, b, "b"] as const) : ([b, a, "a"] as const);
  const width = Math.max(a.box.x1 - a.box.x0, b.box.x1 - b.box.x0);
  if (Math.min(a.box.x1, b.box.x1) - Math.max(a.box.x0, b.box.x0) < 0.7 * width) return null;
  const map: number[] = [];
  let from = 0;
  for (let c = 0; c + 1 < few.cols.length; c++) {
    let best = -1;
    let bestShare = 0;
    for (let m = from; m + 1 < many.cols.length; m++) {
      const over = Math.min(few.cols[c + 1], many.cols[m + 1]) - Math.max(few.cols[c], many.cols[m]);
      const share = over / Math.max(1, Math.min(few.cols[c + 1] - few.cols[c], many.cols[m + 1] - many.cols[m]));
      if (share > bestShare) [best, bestShare] = [m, share];
    }
    if (best < 0 || bestShare < 0.5) return null;
    map.push(best);
    from = best + 1;
  }
  return { wider, map };
}

/** What a row says, from the text of its cells left to right (empty cells aside): the same for a header row and the row that says it again on the next page. */
export const rowKey = (cells: readonly string[]) => cells.map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean).join("|");

/**
 * How many rows at the top of a part of a table that goes on over pages (`continuation`) say again
 * the table's header rows: the header a long table prints on every page. The sheet writer's rule,
 * which marks such rows and keeps them at their place (the Word writer leaves its repeats out, and
 * so asks more of one: the same columns and the same look, structure.ts `joinTable`). `head`: the keys (`rowKey`) of the rows the table's first part has as its header, and so
 * the most a part repeats: a row of the body that happens to stand at the top of two pages with the
 * same text is a row of the table, and is never taken for a repeat. `rows`, `keyOf`: how many rows
 * the part has, and the key of one of them. Never the whole of the part, and only rows that hold text.
 */
export function repeatedRows(head: readonly string[], rows: number, keyOf: (row: number) => string): number {
  const limit = Math.min(head.length, rows - 1);
  let same = 0;
  while (same < limit && head[same] && keyOf(same) === head[same]) same++;
  return same;
}
