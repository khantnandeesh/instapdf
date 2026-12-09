/**
 * The page model the office writers work from (spec docs/specs/f14-pdf-to-office.md §3 step 1):
 * what a page holds, in display space: points, origin at the top-left of the page as it is shown
 * (its own rotation applied), y down. Text comes from the engine's `page_text`, pictures, ruled
 * lines and links from pdf.js (page-graphics.ts). Everything here is pure.
 */
import type { PageText, Rect } from "@/lib/editor/berry-engine";
import { officeFont } from "./fonts";
import { maxOf, minOf, pushAll } from "./extent";

export { officeFamily } from "./fonts";
/** One function drops what XML cannot carry: the package writer's (package.ts). */
export { cleanText } from "./package";

export type Box = { x0: number; y0: number; x1: number; y1: number };

/** How Word must treat a run: plain, complex-script (Indic and similar: `w:cs`) or right-to-left (`w:rtl`). */
export type Script = "plain" | "complex" | "rtl";

export type TextRun = {
  /** Character range [start, end) in the line's text. */
  start: number;
  end: number;
  text: string;
  /** The family the Office file names (see `officeFamily`). */
  family: string;
  bold: boolean;
  italic: boolean;
  /** Points. */
  size: number;
  /** "RRGGBB". */
  color: string;
  script: Script;
  /** The web address the text links to. */
  link?: string;
  /** Raised or lowered text set in its line (a footnote mark, an exponent, an index): see `attachScripts`. */
  vert?: "super" | "sub";
  /** How far its baseline is above the line's (negative: below), points. */
  rise?: number;
  /** The size of the text it is raised from. */
  baseSize?: number;
};

export type Word = { start: number; end: number; text: string; x0: number; x1: number };

export type TextLine = {
  text: string;
  box: Box;
  /** y of the baseline. */
  baseline: number;
  /** Where the baseline starts (for turned text, which is placed by this point). */
  origin: [number, number];
  size: number;
  rtl: boolean;
  /** Clockwise turn of the baseline on the shown page, in degrees; 0 for upright text. */
  turn: number;
  runs: TextRun[];
  /** The words with their places. After `attachScripts` a raised or lowered piece is a word of its own that touches its neighbour. */
  words: Word[];
  /** The engine's paragraph index on its page. */
  paragraph: number;
  /** Text the page does not show (an OCR layer under a scan). */
  hidden: boolean;
};

export type Media = { bytes: Uint8Array; mime: "image/jpeg" | "image/png"; width: number; height: number };
export type Picture = { box: Box; /** Key into `DocModel.media`. */ media: string };
/** A ruled line: a thin horizontal (y0 = y1) or vertical (x0 = x1) stroke. */
export type Rule = { x0: number; y0: number; x1: number; y1: number };
export type PageLink = { box: Box; url: string };

/** What pdf.js reads from a page beside its text. */
export type PageGraphics = {
  width: number;
  height: number;
  pictures: Picture[];
  rules: Rule[];
  links: PageLink[];
  /** Something other than text and the placed pictures is drawn (paths, shadings, masks, turned pictures). */
  drawn: boolean;
  /** How many drawn things are shapes (curves, slanted strokes, filled outlines: figures and charts), not ruled lines or plain boxes. */
  shapes?: number;
};

export type PageModel = PageGraphics & {
  index: number;
  lines: TextLine[];
  /** The page without its text and placed pictures, as a picture (key into `DocModel.media`); absent when nothing else is drawn. */
  backdrop?: string;
  /** The page was larger than its file allows and everything on it is this share of its size in the PDF (`fitPage`). */
  scaled?: number;
};

export type DocModel = { pages: PageModel[]; media: Map<string, Media> };

const hex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
export const colorHex = (c: readonly [number, number, number]) => `${hex(c[0])}${hex(c[1])}${hex(c[2])}`.toUpperCase();

/** Hebrew, Arabic and the other scripts written right to left. */
export const RTL_CHAR = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;
/** Indic, South-East Asian and other scripts Word lays out through its complex-script path. */
export const COMPLEX_CHAR = /[ऀ-෿฀-໿ༀ-࿿က-႟ក-៿꣠-ꣿ]/;
export const scriptOf = (text: string): Script => (RTL_CHAR.test(text) ? "rtl" : COMPLEX_CHAR.test(text) ? "complex" : "plain");

/** Maps engine user space (y up, unrotated) to display space for a page box and clockwise rotation. */
export function displayMap(box: readonly [number, number, number, number], rotation: number) {
  const [bx0, by0, bx1, by1] = box;
  const r = ((rotation % 360) + 360) % 360;
  const point = (x: number, y: number): [number, number] => (r === 90 ? [y - by0, x - bx0] : r === 180 ? [bx1 - x, y - by0] : r === 270 ? [by1 - y, bx1 - x] : [x - bx0, by1 - y]);
  const rect = (b: Rect): Box => {
    const [ax, ay] = point(b.x0, b.y0);
    const [cx, cy] = point(b.x1, b.y1);
    return { x0: Math.min(ax, cx), y0: Math.min(ay, cy), x1: Math.max(ax, cx), y1: Math.max(ay, cy) };
  };
  const turned = r === 90 || r === 270;
  return { point, rect, width: turned ? by1 - by0 : bx1 - bx0, height: turned ? bx1 - bx0 : by1 - by0, rotation: r };
}

/** Splits `runs` so that [from, to) is covered by runs of its own, and gives those runs the link. */
function linkRange(runs: TextRun[], from: number, to: number, url: string): TextRun[] {
  const out: TextRun[] = [];
  for (const r of runs) {
    const a = Math.max(r.start, from);
    const b = Math.min(r.end, to);
    if (a >= b) {
      out.push(r);
      continue;
    }
    const part = (s: number, e: number, link?: string) => {
      if (e > s) out.push({ ...r, start: s, end: e, text: r.text.slice(s - r.start, e - r.start), link: link ?? r.link });
    };
    part(r.start, a);
    part(a, b, url);
    part(b, r.end);
  }
  return out;
}

/** The engine's lines of one page as model lines in display space. */
export function textLines(text: PageText): TextLine[] {
  const map = displayMap(text.page_box, text.rotation);
  const fonts = text.fonts.map(officeFont);
  const out: TextLine[] = [];
  for (const l of text.lines) {
    if (!l.text.trim()) continue;
    const box = map.rect(l.bbox);
    const turn = (((map.rotation - l.angle) % 360) + 360) % 360;
    const upright = turn < 1 || turn > 359;
    // The engine counts a ligature as one character; the writers cut text by string offsets, so the
    // runs and words are placed in the line's string here.
    let at = 0;
    let runs: TextRun[] = l.runs.map((r) => {
      const f = fonts[r.font];
      const start = at;
      at += r.text.length;
      return { start, end: at, text: r.text, family: f?.family ?? "Arial", bold: !!f?.bold, italic: !!f?.italic, size: r.size, color: colorHex(r.color), script: scriptOf(r.text) };
    });
    // The runs must spell the line; a line whose runs do not (never seen, but the writer depends on it) gets one run.
    if (runs.map((r) => r.text).join("") !== l.text) {
      const first = runs[0];
      runs = [{ start: 0, end: l.text.length, text: l.text, family: first?.family ?? "Arial", bold: !!first?.bold, italic: !!first?.italic, size: first?.size ?? l.size, color: first?.color ?? "000000", script: scriptOf(l.text) }];
    }
    let cursor = 0;
    let words: Word[] = l.words.map((w) => {
      const b = map.rect(w.bbox);
      const found = l.text.indexOf(w.text, cursor);
      const start = found >= 0 ? found : Math.min(w.start, l.text.length);
      cursor = start + w.text.length;
      return { start, end: Math.min(cursor, l.text.length), text: w.text, x0: b.x0, x1: b.x1 };
    });
    // A wrapped line often carries its trailing blank, and a line set in by blanks its leading ones: they
    // are not part of the text's extent (the line's box starts at its first inked word).
    const lead = l.text.length - l.text.trimStart().length;
    const trimmed = l.text.trim();
    if (trimmed.length < l.text.length) {
      const to = lead + trimmed.length;
      runs = runs.flatMap((r) => {
        const a = Math.max(r.start, lead);
        const b = Math.min(r.end, to);
        return b > a ? [{ ...r, start: a - lead, end: b - lead, text: r.text.slice(a - r.start, b - r.start) }] : [];
      });
      words = words.filter((w) => w.start >= lead && w.start < to).map((w) => ({ ...w, start: w.start - lead, end: Math.min(w.end, to) - lead }));
    }
    const inked = words.filter((w) => w.text.trim());
    if (upright && inked.length) {
      box.x0 = Math.max(box.x0, minOf(inked, (w) => w.x0));
      box.x1 = Math.min(box.x1, maxOf(inked, (w) => w.x1));
    }
    out.push({
      text: trimmed,
      box,
      baseline: map.point(l.origin[0], l.origin[1])[1],
      origin: map.point(l.origin[0], l.origin[1]),
      size: l.size,
      rtl: l.direction === "rtl",
      turn: upright ? 0 : turn,
      runs,
      words,
      paragraph: l.paragraph,
      hidden: l.read_only_reason === "invisible-text",
    });
  }
  return out;
}

/** Cuts a line in two before the word that starts at character `at`: the parts keep their runs, words and extents. */
export function splitLine(line: TextLine, at: number): [TextLine, TextLine] {
  const part = (from: number, to: number): TextLine => {
    const words = line.words.filter((w) => w.start >= from && w.end <= to).map((w) => ({ ...w, start: w.start - from, end: w.end - from }));
    const raw = line.text.slice(from, to);
    const lead = raw.length - raw.trimStart().length;
    const text = raw.trim();
    const a = from + lead;
    const b = a + text.length;
    const runs = line.runs.flatMap((r) => {
      const s = Math.max(r.start, a);
      const e = Math.min(r.end, b);
      return e > s ? [{ ...r, start: s - a, end: e - a, text: r.text.slice(s - r.start, e - r.start) }] : [];
    });
    const inked = words.filter((w) => w.text.trim());
    const box = inked.length ? { ...line.box, x0: minOf(inked, (w) => w.x0), x1: maxOf(inked, (w) => w.x1) } : { ...line.box };
    return { ...line, text, box, runs, words: words.map((w) => ({ ...w, start: w.start - lead, end: w.end - lead })), };
  };
  return [part(0, at), part(at, line.text.length)];
}

/**
 * Cells set close together come from the engine as one line ("14,950 New store"). Where a vertical
 * rule runs through the blank between two words of a line, the line is cut there.
 */
export function splitAtRules(lines: readonly TextLine[], rules: readonly Rule[]): TextLine[] {
  const verticals = rules.filter((r) => r.x0 === r.x1);
  if (!verticals.length) return [...lines];
  const out: TextLine[] = [];
  const cut = (line: TextLine) => {
    if (line.turn || line.rtl) return void out.push(line);
    const mid = (line.box.y0 + line.box.y1) / 2;
    for (let i = 1; i < line.words.length; i++) {
      const a = line.words[i - 1].x1;
      const b = line.words[i].x0;
      if (b <= a || !verticals.some((v) => v.x0 > a - 0.5 && v.x0 < b + 0.5 && v.y0 <= mid && v.y1 >= mid)) continue;
      const [left, right] = splitLine(line, line.words[i].start);
      if (!left.text || !right.text) continue;
      out.push(left);
      return cut(right);
    }
    out.push(line);
  };
  for (const l of lines) cut(l);
  return out;
}

/** A line is spliced: `insert` goes in at character `pos` in place of `drop` characters. Its words keep their own places, so two may touch. */
function spliceLine(line: TextLine, pos: number, drop: number, insert: { text: string; runs: TextRun[]; words: Word[]; box: Box }): void {
  const delta = insert.text.length - drop;
  const runs: TextRun[] = [];
  for (const r of line.runs) {
    if (r.start < pos) {
      const end = Math.min(r.end, pos);
      runs.push({ ...r, end, text: r.text.slice(0, end - r.start) });
    }
    const from = Math.max(r.start, pos + drop);
    if (r.end > from) runs.push({ ...r, start: from + delta, end: r.end + delta, text: r.text.slice(from - r.start) });
  }
  pushAll(runs, insert.runs.map((r) => ({ ...r, start: r.start + pos, end: r.end + pos })));
  const words: Word[] = [...line.words.filter((w) => w.end <= pos), ...insert.words.map((w) => ({ ...w, start: w.start + pos, end: w.end + pos })), ...line.words.filter((w) => w.start >= pos + drop).map((w) => ({ ...w, start: w.start + delta, end: w.end + delta }))].sort((a, b) => a.start - b.start);
  line.text = line.text.slice(0, pos) + insert.text + line.text.slice(pos + drop);
  line.runs = runs.filter((r) => r.end > r.start).sort((a, b) => a.start - b.start);
  line.words = words;
  line.box = { ...line.box, x0: Math.min(line.box.x0, insert.box.x0), x1: Math.max(line.box.x1, insert.box.x1) };
}

const LETTER = /[\p{L}\p{N}]/u;
/** A line drawn again stands this near to its first drawing, as a share of its size. */
const REPEAT_NEAR = 0.2;
/** Of the redraws a k-fold line needs to be folded, this share must have been seen (a glyph pdf.js and the engine name differently may be missed): all of them up to three, seven of eight. */
const REPEAT_SEEN = 0.85;

/** Redrawn glyphs (x, y in turn) by the whole point their baseline is on, each row sorted by x. */
function redrawRows(overdrawn: ArrayLike<number>): Map<number, number[]> {
  const rows = new Map<number, number[]>();
  for (let i = 0; i + 1 < overdrawn.length; i += 2) {
    const y = Math.round(overdrawn[i + 1]);
    const row = rows.get(y);
    if (row) row.push(overdrawn[i]);
    else rows.set(y, [overdrawn[i]]);
  }
  for (const row of rows.values()) row.sort((a, b) => a - b);
  return rows;
}

/** How many glyphs were drawn again on the line: on its baseline, from its left edge to its right. */
function redrawsOn(line: TextLine, rows: Map<number, number[]>): number {
  const slack = 0.25 * line.size;
  let count = 0;
  for (let y = Math.floor(line.baseline - slack); y <= Math.ceil(line.baseline + slack); y++) {
    const row = rows.get(y);
    if (!row) continue;
    // (The first x at or after the left edge, by halving.)
    let lo = 0;
    let hi = row.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (row[mid] < line.box.x0 - slack) lo = mid + 1;
      else hi = mid;
    }
    for (; lo < row.length && row[lo] <= line.box.x1 + slack; lo++) count++;
  }
  return count;
}

/**
 * The lines kept so far, to ask whether a line is one of them drawn again: by their text, and
 * where many lines share a text ("Total" down a long page) by a grid of cells as large as the
 * distance that counts as "the same place". So a line is compared with the few lines like it and
 * near it, never with every line of the page.
 */
class DrawnLines {
  private byText = new Map<string, { lines: TextLine[]; grid: Map<string, TextLine[]> | null }>();
  /** A text's lines are looked through one by one up to this many. */
  private static readonly FEW = 12;
  /** Sizes within a twentieth share a class; a class's cell is a quarter of its size, more than `REPEAT_NEAR` of any size in it or next to it. */
  private static cls = (size: number) => Math.round(Math.log(Math.max(size, 1e-3)) / Math.log(1.05));
  private static cell = (cls: number) => 0.25 * 1.05 ** cls;
  private static same = (o: TextLine, line: TextLine, near: number) => Math.abs(o.size - line.size) <= 0.02 * line.size && Math.abs(o.box.x0 - line.box.x0) <= near && Math.abs(o.box.x1 - line.box.x1) <= near && Math.abs(o.baseline - line.baseline) <= near;
  private static key = (l: TextLine) => `${l.hidden ? 1 : 0}:${l.turn}:${l.text}`;

  has(line: TextLine): boolean {
    const had = this.byText.get(DrawnLines.key(line));
    if (!had) return false;
    const near = REPEAT_NEAR * line.size;
    if (!had.grid) return had.lines.some((o) => DrawnLines.same(o, line, near));
    const own = DrawnLines.cls(line.size);
    for (let cls = own - 1; cls <= own + 1; cls++) {
      const cell = DrawnLines.cell(cls);
      const cx = Math.round(line.box.x0 / cell);
      const cy = Math.round(line.baseline / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (had.grid.get(`${cls}:${cx + dx}:${cy + dy}`)?.some((o) => DrawnLines.same(o, line, near))) return true;
    }
    return false;
  }

  add(line: TextLine): void {
    const key = DrawnLines.key(line);
    let had = this.byText.get(key);
    if (!had) this.byText.set(key, (had = { lines: [], grid: null }));
    had.lines.push(line);
    if (had.grid) DrawnLines.place(had.grid, line);
    else if (had.lines.length > DrawnLines.FEW) {
      had.grid = new Map();
      for (const l of had.lines) DrawnLines.place(had.grid, l);
    }
  }

  private static place(grid: Map<string, TextLine[]>, line: TextLine): void {
    const cls = DrawnLines.cls(line.size);
    const cell = DrawnLines.cell(cls);
    const key = `${cls}:${Math.round(line.box.x0 / cell)}:${Math.round(line.baseline / cell)}`;
    const at = grid.get(key);
    if (at) at.push(line);
    else grid.set(key, [line]);
  }
}

/**
 * Text a page draws more than once at one place shows once (slides exported with their build
 * steps draw a line again for every step). The engine reads such text either as one line with
 * each character k times over ("ssaavvee  aa  lliinnkk"), or as lines of their own that lie on
 * one another. Both are put right here, for every writer and for the read-back check alike, and
 * only on evidence that the page did draw the same thing twice at one place:
 *
 * - a line in which every character, blanks too, stands k times in a row keeps one of each when
 *   the page's drawing shows its glyphs drawn again on themselves (`overdrawn`: where pdf.js saw a
 *   glyph drawn on the same glyph, page-graphics.ts): k - 1 redraws for each inked character. The
 *   engine gives a word's box, not its characters' places, and a box cannot tell "1100" set
 *   narrow from "10" drawn twice, so a line's width is never the evidence: with no redraw seen,
 *   the line stays as it reads, however narrow it is.
 * - a line with the text, size and place of a line before it is left out.
 */
export function mergeRepeats(lines: readonly TextLine[], overdrawn: ArrayLike<number> = []): TextLine[] {
  const out: TextLine[] = [];
  const kept = new DrawnLines();
  const rows = overdrawn.length ? redrawRows(overdrawn) : null;
  let changed = false;
  for (const source of lines) {
    let line = source;
    const text = line.text;
    // The largest k for which the text is k-fold and the redraws are there: "11110000" with four
    // redraws is "1100" drawn twice, not "10" drawn four times.
    let k = 0;
    let once = "";
    if (rows && !line.turn && text.length >= 2 && text[1] === text[0]) {
      let run = 1;
      while (run < text.length && text[run] === text[0]) run++;
      const redraws = redrawsOn(line, rows);
      for (let n = run; n >= 2 && redraws > 0 && !k; n--) {
        if (run % n || text.length % n) continue;
        let folded = "";
        let uniform = true;
        for (let i = 0; uniform && i < text.length; i += n) {
          for (let j = 1; j < n; j++) if (text[i + j] !== text[i]) uniform = false;
          folded += text[i];
        }
        const inked = folded.replace(/\s/g, "").length;
        if (uniform && inked > 0 && redraws >= Math.max(1, Math.round(REPEAT_SEEN * (n - 1) * inked))) {
          k = n;
          once = folded;
        }
      }
    }
    const fold = k >= 2;
    if (fold) {
      // (Of the drawings of a character the last one is on top: its look is the one kept.)
      const at = (i: number) => Math.floor(i / k);
      const cut = <T extends { start: number; end: number }>(piece: T): T => ({ ...piece, start: at(piece.start), end: at(piece.end), text: once.slice(at(piece.start), at(piece.end)) });
      line = { ...line, text: once, runs: line.runs.map(cut).filter((r) => r.end > r.start), words: line.words.map(cut).filter((w) => w.end > w.start) };
      changed = true;
    }
    if (kept.has(line)) {
      changed = true;
      continue;
    }
    kept.add(line);
    out.push(line);
  }
  return changed ? out : [...lines];
}

/** What the engine gives for a glyph its font maps to no character. */
const UNMAPPED = "\uFFFD";

/**
 * List bullets drawn from a font that names no character for them come from the engine as lines of
 * one unmapped glyph, and would be written as the "no such character" sign. Two or more such lines
 * of one size that start at one place down the page are a list's bullets: each becomes "•". A lone
 * unmapped glyph (an icon, a sign in a formula) is left as it is.
 */
export function nameBullets(lines: readonly TextLine[]): TextLine[] {
  const marks = new Map<string, TextLine[]>();
  for (const l of lines) {
    if (l.text !== UNMAPPED || l.turn) continue;
    const key = `${Math.round(l.box.x0)}:${Math.round(10 * l.size)}:${l.hidden}`;
    const group = marks.get(key);
    if (group) group.push(l);
    else marks.set(key, [l]);
  }
  const bullets = new Set([...marks.values()].filter((g) => g.length >= 2).flat());
  if (!bullets.size) return [...lines];
  const named = <T extends { text: string }>(piece: T): T => ({ ...piece, text: "•" });
  return lines.map((l) => (bullets.has(l) ? { ...named(l), runs: l.runs.map(named), words: l.words.map(named) } : l));
}

/** A raised or lowered piece is at most this long, and this much smaller than the text it belongs to. */
const SCRIPT_CHARS = 24;
const SCRIPT_SIZE = 0.86;
/** A footnote's mark: a number or two ("2", "2,4"), a sign, or one letter ("r" for revised). */
const MARK = /^(?:\d{1,2}(?:,\s?\d{1,2})*|[*†‡§]{1,3}|[a-z])$/;
/** A raised piece stands at most this share of its line's size above the baseline (a lowered one less far below). */
const SCRIPT_RISE = 0.75;

/**
 * Footnote marks, exponents and indexes ("d" with a small "model" below the line) come from the
 * engine as lines of their own, because they stand on another baseline. Each goes back into the line
 * it belongs to as a raised or lowered run: one that is smaller than the line's text, stands a
 * fraction of a line above or below its baseline, and touches it (in a gap between two of its words,
 * or at its start or end). Text on the same baseline that follows a raised or lowered end ("= 512."
 * after the index) is the rest of that line.
 *
 * `marks`: a footnote's mark set raised at the end of a text in the text's own size ("Q2" with a
 * raised "r", "Consumer credit" with a raised "2", as statistics tables print them) is taken too.
 * Only where the caller reads cells, not running text: a table's row must not count the mark as a cell.
 */
export function attachScripts(lines: readonly TextLine[], marks = false): TextLine[] {
  const work = lines.map((l) => ({ ...l, box: { ...l.box } }));
  const gone = new Set<TextLine>();
  const plain = (l: TextLine) => !l.turn && !l.rtl;
  // A piece and its line stand within a line's height of each other: the lines are looked up by
  // baseline, not each against every other. How far a line reaches goes by its own size, so the
  // lines are kept by size (classes of a factor of two, each sorted by baseline): a heading of 60 pt
  // on the page does not make every 8 pt line a candidate for every other. (A baseline never
  // changes here. Of two lines that fit as well, the one earlier on the page wins.)
  const order = new Map(work.map((l, i) => [l, i] as const));
  const bySize = new Map<number, TextLine[]>();
  for (const l of work) {
    if (!plain(l)) continue;
    const cls = Math.floor(Math.log2(Math.max(l.size, 2 ** -10)));
    const list = bySize.get(cls);
    if (list) list.push(l);
    else bySize.set(cls, [l]);
  }
  const classes = [...bySize].map(([cls, list]) => {
    list.sort((a, b) => a.baseline - b.baseline);
    return { lines: list, baselines: list.map((l) => l.baseline), reach: SCRIPT_RISE * 2 ** (cls + 1) };
  });
  /** Calls `visit` for every line whose baseline is within `span` of `y` (left out: within the reach of a line of its size). */
  const around = (y: number, span: number | null, visit: (l: TextLine) => void) => {
    for (const c of classes) {
      const d = span ?? c.reach;
      let lo = 0;
      let hi = c.baselines.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (c.baselines[mid] < y - d) lo = mid + 1;
        else hi = mid;
      }
      for (let k = lo; k < c.lines.length && c.baselines[k] <= y + d; k++) visit(c.lines[k]);
    }
  };
  for (const s of [...work].sort((a, b) => a.box.x0 - b.box.x0)) {
    if (gone.has(s) || !plain(s) || s.text.length > SCRIPT_CHARS) continue;
    let best: { base: TextLine; pos: number; drop: number; rise: number; cost: number; end: boolean } | null = null;
    around(s.baseline, null, (b) => {
      // (A line of nothing but a bullet or a rule has no text to raise anything from: the smaller text beside a large bullet is that item's text.)
      const mark = s.size > SCRIPT_SIZE * b.size;
      if (b === s || gone.has(b) || !plain(b) || b.hidden !== s.hidden || (mark && !(marks && MARK.test(s.text) && s.size <= 1.05 * b.size)) || !LETTER.test(b.text)) return;
      const rise = b.baseline - s.baseline;
      const raised = rise >= 0.15 * b.size && rise <= SCRIPT_RISE * b.size;
      const lowered = rise <= -0.08 * b.size && rise >= -0.5 * b.size;
      if (!raised && !lowered) return;
      if (mark && !raised) return;
      const tol = 0.12 * b.size;
      const reach = 0.35 * b.size;
      const take = (pos: number, drop: number, cost: number, end = false) => {
        if (!best || cost < best.cost || (cost === best.cost && order.get(b)! < order.get(best.base)!)) best = { base: b, pos, drop, rise, cost, end };
      };
      const after = s.box.x0 - b.box.x1;
      const before = b.box.x0 - s.box.x1;
      if (after >= -tol && after <= reach) take(b.text.length, 0, Math.abs(after), true);
      else if (mark) return;
      else if (before >= -tol && before <= reach) take(0, 0, Math.abs(before));
      else if (s.box.x0 > b.box.x0 && s.box.x1 < b.box.x1) {
        for (let i = 0; i + 1 < b.words.length; i++) {
          const left = b.words[i];
          const right = b.words[i + 1];
          // An exponent over an index ("W" with "i" below and "Q" above) overlaps the index: it cannot follow it in the line, and stays a line of its own.
          if (left.x1 > s.box.x0 + tol || s.box.x1 > right.x0 + tol || s.box.x0 - left.x1 > reach) continue;
          // The blank the engine put where the piece stands goes, unless a real space follows the piece.
          const blank = right.start - left.end;
          take(left.end, right.x0 - s.box.x1 < 0.2 * b.size ? blank : 0, Math.abs(s.box.x0 - left.x1));
          break;
        }
      }
    });
    if (!best) continue;
    const { base, pos, drop, rise, end } = best as { base: TextLine; pos: number; drop: number; rise: number; cost: number; end: boolean };
    const vert = rise > 0 ? ("super" as const) : ("sub" as const);
    spliceLine(base, pos, drop, { text: s.text, runs: s.runs.map((r) => ({ ...r, vert, rise, baseSize: base.size })), words: s.words, box: s.box });
    gone.add(s);
    if (!end) continue;
    // What follows on the base's own baseline is the rest of the line.
    for (;;) {
      let found: TextLine | null = null;
      around(base.baseline, 0.6, (c) => {
        if (c === base || gone.has(c) || c.hidden !== base.hidden || Math.abs(c.baseline - base.baseline) > 0.6 || Math.abs(c.size - base.size) > 0.12 * base.size || c.box.x0 - base.box.x1 < -0.12 * base.size || c.box.x0 - base.box.x1 > base.size) return;
        if (!found || order.get(c)! < order.get(found)!) found = c;
      });
      if (!found) break;
      const next: TextLine = found;
      const sep = next.box.x0 - base.box.x1 > 0.18 * base.size ? " " : "";
      const at = base.text.length;
      spliceLine(base, at, 0, {
        text: sep + next.text,
        // The blank between the two is the first run's.
        runs: next.runs.map((r, i) => (i === 0 ? { ...r, start: 0, end: r.end + sep.length, text: sep + r.text } : { ...r, start: r.start + sep.length, end: r.end + sep.length })),
        words: next.words.map((w) => ({ ...w, start: w.start + sep.length, end: w.end + sep.length })),
        box: next.box,
      });
      gone.add(next);
    }
  }
  return work.filter((l) => !gone.has(l));
}

/** Gives the runs under each link annotation its address, splitting a run where the link covers part of it. */
export function applyLinks(lines: TextLine[], links: readonly PageLink[]): void {
  for (const link of links) {
    for (const line of lines) {
      if (line.turn || line.baseline < link.box.y0 - 1 || line.baseline - 0.3 * line.size > link.box.y1 + 1) continue;
      if (line.box.x1 < link.box.x0 || line.box.x0 > link.box.x1) continue;
      const inside = line.words.filter((w) => {
        const mid = (w.x0 + w.x1) / 2;
        return mid >= link.box.x0 - 0.5 && mid <= link.box.x1 + 0.5;
      });
      if (!inside.length) continue;
      line.runs = linkRange(line.runs, minOf(inside, (w) => w.start), maxOf(inside, (w) => w.end), link.url);
    }
  }
}

/** The longest side a page can have in Word: 22 inches, in points. */
export const MAX_PAGE_SIDE = 22 * 72;

/**
 * A page with everything on it (text sizes, places, pictures, rules, links) at `k` times its size:
 * how a page too large for its file is made to fit, and how a page stands on a slide of another size.
 */
export function scalePage(page: PageModel, k: number): PageModel {
  const box = <T extends Box>(b: T): T => ({ ...b, x0: b.x0 * k, y0: b.y0 * k, x1: b.x1 * k, y1: b.y1 * k });
  return {
    ...page,
    width: page.width * k,
    height: page.height * k,
    pictures: page.pictures.map((p) => ({ ...p, box: box(p.box) })),
    rules: page.rules.map(box),
    links: page.links.map((l) => ({ ...l, box: box(l.box) })),
    lines: page.lines.map((l) => ({
      ...l,
      box: box(l.box),
      baseline: l.baseline * k,
      origin: [l.origin[0] * k, l.origin[1] * k],
      size: l.size * k,
      runs: l.runs.map((r) => ({ ...r, size: r.size * k, ...(r.rise === undefined ? {} : { rise: r.rise * k }), ...(r.baseSize === undefined ? {} : { baseSize: r.baseSize * k }) })),
      words: l.words.map((w) => ({ ...w, x0: w.x0 * k, x1: w.x1 * k })),
    })),
  };
}

/**
 * A page larger than its file allows (a poster, a plan; `maxSide` points a side: Word's 22 inches
 * unless the writer takes more) cannot keep its size: Word would refuse the file or cut the page.
 * It is scaled to fit, with everything on it, and says so in `scaled`. Any other page is returned
 * as it is.
 */
export function fitPage(page: PageModel, maxSide: number = MAX_PAGE_SIDE): PageModel {
  const side = Math.max(page.width, page.height);
  if (!(side > maxSide)) return page;
  const k = maxSide / side;
  return { ...scalePage(page, k), scaled: k * (page.scaled ?? 1) };
}

/** One page's model from the engine's text and pdf.js's graphics, within the page size the file allows (`maxSide`: Word's unless given). */
export function pageModel(index: number, text: PageText, graphics: PageGraphics, maxSide?: number, /** Where the page drew a glyph again on the same glyph (page-graphics.ts), x and y in turn. */ overdrawn?: ArrayLike<number>): PageModel {
  const lines = attachScripts(splitAtRules(nameBullets(mergeRepeats(textLines(text), overdrawn)), graphics.rules));
  applyLinks(lines, graphics.links);
  return fitPage({ ...graphics, index, lines }, maxSide);
}

const coversPage = (p: Picture, page: Pick<PageModel, "width" | "height">) => (p.box.x1 - p.box.x0) * (p.box.y1 - p.box.y0) >= 0.7 * page.width * page.height;

/** A page with no text at all and one picture over (nearly) all of it: a scan (spec §1 "Scanned pages"). */
export function isScanPage(page: Pick<PageModel, "lines" | "pictures" | "width" | "height">): boolean {
  return !page.lines.length && page.pictures.some((p) => coversPage(p, page));
}

/**
 * What of a page the writers show. Text the page does not show (`hidden`) is left out, with one
 * exception: a scan that went through OCR is a picture of the page with its text laid over it
 * unseen. That text is the page's text: it is written as text you can edit, at its place, and the
 * picture of the page (which shows the same words) is left out. In both layouts, so no text is
 * ever dropped without a word.
 */
export function shownContent(page: Pick<PageModel, "lines" | "pictures" | "width" | "height">): { lines: TextLine[]; pictures: Picture[]; /** The text is an OCR layer. */ ocr: boolean } {
  const visible = page.lines.filter((l) => !l.hidden);
  if (visible.length || !page.lines.length) return { lines: visible, pictures: page.pictures, ocr: false };
  return { lines: page.lines, pictures: page.pictures.filter((p) => !coversPage(p, page)), ocr: true };
}

export type Marker = { kind: "bullet" | "number"; /** The marker as written ("•", "3.", "(b)"). */ text: string; /** Characters of the line the marker and the blank after it take. */ length: number; /** A numbered marker's value and shape. */ value?: number; format?: "decimal" | "lowerLetter" | "upperLetter"; wrap?: "." | ")" | "()" };

const BULLETS = "•◦▪▫■□●○‣⁃∙·➢✓✔–—◆◇♦❖▶►➔→*-";
const BULLET_RE = new RegExp(`^([${BULLETS.replace(/[-\\\]^]/g, "\\$&")}])(\\s+|$)`);
const NUMBER_RE = /^(\()?(\d{1,3}|[a-z]|[A-Z])([.)])(\s+|$)/;

/** The list marker a line starts with, if any: a bullet character, or "1." "2)" "(a)" "B." and the like. */
export function markerOf(text: string): Marker | null {
  const b = BULLET_RE.exec(text);
  if (b) {
    // A dash or star starts a list only with text after it ("- item"), and a lone dash is punctuation.
    if ("*-–—".includes(b[1]) && !b[2]) return null;
    return { kind: "bullet", text: b[1], length: b[0].length };
  }
  const m = NUMBER_RE.exec(text);
  if (!m || (m[1] && m[3] !== ")")) return null;
  const body = m[2];
  const digit = /\d/.test(body);
  const value = digit ? Number(body) : body.toLowerCase().charCodeAt(0) - 96;
  return { kind: "number", text: `${m[1] ?? ""}${body}${m[3]}`, length: m[0].length, value, format: digit ? "decimal" : body === body.toLowerCase() ? "lowerLetter" : "upperLetter", wrap: m[1] ? "()" : (m[3] as "." | ")") };
}
