/**
 * Tables on a page (spec §3 step 2): from crossing ruled lines, with merged cells, or from three or
 * more rows of text whose cells line up in columns. Pure; shared by the Word writer (`w:tbl`) and,
 * later, the Excel writer.
 */
import { markerOf, type Box, type Rule, type TextLine } from "./page-model";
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
const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[s.length >> 1] : 0;
};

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
    let run = [rows[i]];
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
    if (table) {
      // A single line set tight under a row is that row's cell wrapping, not a row of its own.
      const pitch = median(full.slice(1).map((r, k) => r.baseline - full[k].baseline)) || 0;
      const merged: Row[] = [];
      for (const r of run) {
        const prev = merged[merged.length - 1];
        if (prev && r.cells.length < prev.cells.length && pitch > 0 && r.baseline - prev.baseline < 0.8 * pitch) pushAll(prev.cells, r.cells);
        else merged.push({ ...r, cells: [...r.cells] });
      }
      run = merged;
      const all = run.flatMap((r) => r.cells);
      const between = gaps(all, MIN_GAP);
      const x0 = minOf(all, (l) => l.box.x0);
      const x1 = maxOf(all, (l) => l.box.x1);
      // The side each column keeps to: numbers line up on the right, most text on the left.
      const columnOf = (l: TextLine) => between.filter(([, b]) => centre(l).x >= b).length;
      const aligns = Array.from({ length: between.length + 1 }, (_, c) => columnAlign(all.filter((l) => columnOf(l) === c)) ?? "left");
      // A column edge sits against the side its text keeps to, so the text keeps its place in the cell.
      const cols = [x0, ...between.map(([a, b], k) => (aligns[k] === "right" ? a : aligns[k + 1] === "left" ? b : (a + b) / 2)), x1];
      const tops = run.map((r) => minOf(r.cells, (c) => c.box.y0));
      const bottoms = run.map((r) => maxOf(r.cells, (c) => c.box.y1));
      const edges = [tops[0] - 1, ...run.slice(1).map((_, k) => (bottoms[k] + tops[k + 1]) / 2), bottoms[bottoms.length - 1] + 1];
      const cells: Cell[] = [];
      run.forEach((r, ri) => {
        for (let c = 0; c + 1 < cols.length; c++) {
          const own = r.cells.filter((l) => indexIn(cols, centre(l).x) === c).sort((a, b) => a.baseline - b.baseline || a.box.x0 - b.box.x0);
          cells.push({ row: ri, col: c, rowSpan: 1, colSpan: 1, lines: own });
        }
      });
      tables.push({ box: { x0: cols[0], x1: cols[cols.length - 1], y0: edges[0], y1: edges[edges.length - 1] }, cols, rows: edges, cells, ruled: false, aligns });
    }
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

/** Every table on the page, and the lines no table holds. */
export function findTables(lines: readonly TextLine[], rules: readonly Rule[]): { tables: Table[]; rest: TextLine[] } {
  const ruled = ruledTables(lines, rules);
  const taken = new Set(ruled.flatMap((t) => t.cells.flatMap((c) => c.lines)));
  const aligned = alignedTables(lines.filter((l) => !taken.has(l)));
  for (const t of aligned) for (const c of t.cells) for (const l of c.lines) taken.add(l);
  return { tables: [...ruled, ...aligned].sort((a, b) => a.box.y0 - b.box.y0), rest: lines.filter((l) => !taken.has(l)) };
}
