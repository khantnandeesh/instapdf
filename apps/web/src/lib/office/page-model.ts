/**
 * The page model the office writers work from (spec docs/specs/f14-pdf-to-office.md §3 step 1):
 * what a page holds, in display space: points, origin at the top-left of the page as it is shown
 * (its own rotation applied), y down. Text comes from the engine's `page_text`, pictures, ruled
 * lines and links from pdf.js (page-graphics.ts). Everything here is pure.
 */
import type { PageText, Rect } from "@/lib/editor/berry-engine";
import { officeFont } from "./fonts";
import { maxOf, minOf, pushAll } from "./extent";
import { GLYPH_HIDDEN, GLYPH_SHOWN, type GlyphTrack } from "./page-graphics";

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
const BLANK = /\s/;

/**
 * The engine puts glyphs on one line whose baselines are within this share of their size, or this
 * many points (crates/berry-engine/src/layout.rs `group`): a line's glyphs are looked for no
 * further from its baseline.
 */
const LINE_BAND = 0.12;
const LINE_BAND_MIN = 0.3;
/** A glyph of a line starts within its box, give or take this share of its size. */
const LINE_EDGE = 0.05;

/** A line's region is looked through when it holds at most this many drawings for each the line reads, and they stand on at most this many baselines: past it there is no evidence. */
const REGION_MOST = 16;
const REGION_BASELINES = 64;

/**
 * The page's glyphs (page-graphics.ts `GlyphTrack`) laid out to be asked for by line: by kind
 * (shown or not) and by the whole point their baseline is on, each row sorted by x.
 */
class GlyphRows {
  private rows = new Map<string, { x: Float64Array; at: Int32Array }>();

  constructor(readonly track: GlyphTrack) {
    const lists = new Map<string, number[]>();
    for (let i = 0; i < track.ch.length; i++) {
      const key = `${track.kind[i]}:${Math.round(track.at[2 * i + 1])}`;
      const list = lists.get(key);
      if (list) list.push(i);
      else lists.set(key, [i]);
    }
    for (const [key, list] of lists) {
      list.sort((a, b) => track.at[2 * a] - track.at[2 * b] || a - b);
      this.rows.set(key, { x: Float64Array.from(list, (i) => track.at[2 * i]), at: Int32Array.from(list) });
    }
  }

  /**
   * The line's own drawings: exactly `want` of them, or null when the page does not say which
   * they are.
   *
   * The engine makes a line of the glyphs of one kind whose baselines lie in one band (at most
   * `LINE_BAND` of their size deep) and which follow each other from left to right. So among the
   * drawings between the line's left and right edge, the line's own are those on a run of
   * baselines next to each other, the line's own baseline among them, and no other. Which run is
   * not told (a second line may lie half a point off: a copy the engine cut from the others), so
   * every run within the band is tried, and the line has evidence only when exactly one of them
   * holds `want` drawings: that one is then the line's glyphs and nothing else.
   *
   * Found by halving in each row, and counted before anything is looked through: a line costs its
   * own length and not the row's.
   */
  on(line: TextLine, want: number): number[] | null {
    const size = line.runs.reduce((most, r) => Math.max(most, r.size), line.size);
    const band = Math.max(LINE_BAND * size, LINE_BAND_MIN) + 0.01;
    const from = line.box.x0 - LINE_EDGE * size;
    const to = line.box.x1 + LINE_EDGE * size;
    if (!Number.isFinite(band) || !Number.isFinite(from) || !Number.isFinite(to) || !Number.isFinite(line.baseline)) return null;
    const kind = line.hidden ? GLYPH_HIDDEN : GLYPH_SHOWN;
    const spans: [row: { x: Float64Array; at: Int32Array }, lo: number, hi: number][] = [];
    let held = 0;
    for (let y = Math.round(line.baseline - band); y <= Math.round(line.baseline + band); y++) {
      const row = this.rows.get(`${kind}:${y}`);
      if (!row) continue;
      const lo = firstAt(row.x, from, false);
      const hi = firstAt(row.x, to, true);
      if (hi > lo) spans.push([row, lo, hi]);
      held += hi - lo;
    }
    if (held < want || held > REGION_MOST * want + 64) return null;
    const y = (d: number) => this.track.at[2 * d + 1];
    const near: number[] = [];
    for (const [row, lo, hi] of spans) for (let k = lo; k < hi; k++) if (Math.abs(y(row.at[k]) - line.baseline) <= band) near.push(row.at[k]);
    if (near.length < want) return null;
    near.sort((a, b) => y(a) - y(b));
    // The baselines the drawings stand on, top to bottom: where each one's drawings start in `near`. (Two drawings share a baseline when a thousandth of the size or less parts them.)
    const same = 0.001 * size + 0.001;
    const starts: number[] = [];
    let own = -1;
    for (let k = 0; k < near.length; k++) {
      if (k === 0 || y(near[k]) - y(near[k - 1]) > same) starts.push(k);
      if (Math.abs(y(near[k]) - line.baseline) <= same) own = starts.length - 1;
    }
    if (starts.length > REGION_BASELINES) return null;
    starts.push(near.length);
    // (A line whose baseline no drawing stands on starts with a blank from elsewhere: any run may then be its own.)
    let found: [number, number] | null = null;
    for (let a = 0; a + 1 < starts.length; a++) {
      if (own >= 0 && a > own) break;
      for (let b = Math.max(a, own); b + 1 < starts.length; b++) {
        const n = starts[b + 1] - starts[a];
        if (n > want) break;
        if (n < want) continue;
        if (found) return null;
        found = [starts[a], starts[b + 1]];
      }
    }
    return found ? near.slice(found[0], found[1]) : null;
  }
}

/** The first index in sorted `xs` whose value is at least `x` (`past`: more than `x`). */
function firstAt(xs: Float64Array, x: number, past: boolean): number {
  let lo = 0;
  let hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (past ? xs[mid] <= x : xs[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * What the page's drawing says of a line: its glyph places from left to right, and how many times
 * the page drew each (`times`). Null unless all of this holds:
 *
 * - the page says which drawings are the line's own (`GlyphRows.on`): as many as the line has
 *   inked characters, and no other set that could be;
 * - every place among them was drawn the same number of times, each time in this region;
 * - the line's text is those places in order, each character `times` times in a row.
 *
 * So a line with evidence reads, character for character, as the page drew it, and `times` - 1 of
 * each character lie on an identical one.
 */
function drawnPlaces(line: TextLine, rows: GlyphRows): { times: number; places: number[]; /** The last of the line's drawings: the higher, the later the page drew the line. */ last: number } | null {
  if (line.turn || line.rtl) return null;
  const text = line.text;
  let inked = 0;
  for (let i = 0; i < text.length; i++) if (!BLANK.test(text[i])) inked++;
  if (!inked) return null;
  const drawings = rows.on(line, inked);
  if (!drawings) return null;
  const { at, ch, place } = rows.track;
  const count = new Map<number, number>();
  const left = new Map<number, number>();
  for (const d of drawings) {
    const p = place[d];
    count.set(p, (count.get(p) ?? 0) + 1);
    left.set(p, Math.min(left.get(p) ?? Infinity, at[2 * d]));
  }
  const times = inked / count.size;
  if (!Number.isInteger(times)) return null;
  for (const n of count.values()) if (n !== times) return null;
  const places = [...count.keys()].sort((a, b) => left.get(a)! - left.get(b)! || a - b);
  let next = 0;
  for (let i = 0; i < text.length; ) {
    if (BLANK.test(text[i])) {
      i++;
      continue;
    }
    if (ch[places[next]] !== text[i]) return null;
    for (let j = 1; j < times; j++) if (text[i + j] !== text[i]) return null;
    next++;
    i += times;
  }
  return { times, places, last: drawings.reduce((a, b) => Math.max(a, b), 0) };
}

/** The line with one of every `times` characters in a row, and one of every `times` blanks. */
function foldLine(line: TextLine, times: number): TextLine {
  const text = line.text;
  // How many characters are kept before each one. (Of the drawings of a character the last is on top: its look is the one kept.)
  const before = new Int32Array(text.length + 1);
  let once = "";
  for (let i = 0; i < text.length; ) {
    let run = 1;
    if (BLANK.test(text[i])) while (i + run < text.length && BLANK.test(text[i + run])) run++;
    else run = times;
    const keep = Math.ceil(run / times);
    for (let j = 0; j < run; j++) before[i + j + 1] = once.length + Math.max(0, j + 1 - (run - keep));
    once += text.slice(i + run - keep, i + run);
    i += run;
  }
  const cut = <T extends { start: number; end: number }>(piece: T): T => ({ ...piece, start: before[piece.start], end: before[piece.end], text: once.slice(before[piece.start], before[piece.end]) });
  return { ...line, text: once, runs: line.runs.map(cut).filter((r) => r.end > r.start), words: line.words.map(cut).filter((w) => w.end > w.start) };
}

/**
 * Text a page draws more than once at one place shows once (slides exported with their build
 * steps draw a line again for every step; a bold or a shadow is made by drawing a line again a
 * hair off). The engine reads such text either as one line with each character k times over
 * ("ssaavvee  aa  lliinnkk"), or as lines of their own that lie on one another. Both are put
 * right here, for every writer and for the read-back check alike, and on one kind of evidence
 * only: the page's own drawing (`glyphs`: every inked glyph pdf.js drew, and which of them it drew
 * on the same glyph, page-graphics.ts).
 *
 * The rule (`drawnPlaces`): what is taken out is a glyph the page drew on an identical glyph, and
 * what is left is exactly the line's distinct glyph places, each once.
 *
 * - A line whose every character stands k times in a row keeps one of each when its region holds
 *   as many places as the folded text has inked characters, each drawn exactly k times, with the
 *   folded text's characters. k is not chosen: it is the number of drawings to a place. "111111"
 *   over three places is "111" drawn twice, over two "11" drawn three times.
 * - A line whose places are those of a line before it with the same text is that line drawn
 *   again, and is left out.
 *
 * A line with no such evidence stays as it reads, doubled or not: a width cannot tell "1100" set
 * narrow from "10" drawn twice, and a lost digit is worse than a doubled word. That is every line
 * of a page whose glyphs pdf.js could not all place (`glyphs` is then null), turned and
 * right-to-left lines, and any line whose region holds one drawing more or less than it reads.
 */
export function mergeRepeats(lines: readonly TextLine[], glyphs?: GlyphTrack | null): TextLine[] {
  if (!glyphs?.ch.length) return [...lines];
  const rows = new GlyphRows(glyphs);
  const out: TextLine[] = [];
  /** The lines kept, by their places and text: where each stands in `out`, and the last of its drawings. */
  const kept = new Map<string, { at: number; last: number }>();
  for (const source of lines) {
    const drawn = drawnPlaces(source, rows);
    if (!drawn) {
      out.push(source);
      continue;
    }
    const line = drawn.times > 1 ? foldLine(source, drawn.times) : source;
    const key = `${line.hidden ? 1 : 0}:${[...drawn.places].sort((a, b) => a - b).join(",")}:${line.text}`;
    const had = kept.get(key);
    if (!had) kept.set(key, { at: out.push(line) - 1, last: drawn.last });
    else if (drawn.last > had.last) {
      // (Of two drawings of a line the later is on top: its look is the one kept, where the first stood.)
      out[had.at] = line;
      had.last = drawn.last;
    }
  }
  return out;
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
export function pageModel(index: number, text: PageText, graphics: PageGraphics, maxSide?: number, /** The page's glyphs as drawn, where it drew one on another (page-graphics.ts). */ glyphs?: GlyphTrack | null): PageModel {
  const lines = attachScripts(splitAtRules(nameBullets(mergeRepeats(textLines(text), glyphs)), graphics.rules));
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

export type Marker = { kind: "bullet" | "number"; /** The marker as written ("•", "3.", "(b)", "3"). */ text: string; /** Characters of the line the marker and the blank after it take. */ length: number; /** A numbered marker's value and shape ("": a number with nothing after it, see `bareNumberOf`). */ value?: number; format?: "decimal" | "lowerLetter" | "upperLetter"; wrap?: "." | ")" | "()" | "" };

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

const BARE_NUMBER = /^([1-9]\d{0,2})(\s+)(?=\S)/;

/**
 * A number with no dot or bracket at the start of a line ("1 Publish the review."), as a list
 * marker. Text alone cannot tell it from a sentence ("3 people came", "2024 was a good year"), and
 * neither can a gap after it: a row of readings ("1    250.00") and a line of a contents list
 * ("1    Introduction") stand clear of their numbers too. So it is one only where the line itself
 * draws the number as something else than its text: in a look of its own (another font, weight,
 * slant, size or colour than the text after it), before text that has a letter in it. One to three
 * digits, no leading zero (Word would write "01" as "1"). That alone makes no list: the caller
 * also asks that such lines count up from 1 over paragraphs that follow each other at one place
 * (structure.ts `markLists`).
 */
export function bareNumberOf(line: TextLine): Marker | null {
  if (line.rtl || line.turn) return null;
  const m = BARE_NUMBER.exec(line.text);
  if (!m || !/\p{L}/u.test(line.text.slice(m[0].length))) return null;
  const digits = m[1].length;
  const own = line.runs.filter((r) => r.start < digits);
  const text = line.runs.find((r) => r.start <= m[0].length && r.end > m[0].length);
  const looks = (r: TextRun) => `${r.family}|${r.bold}|${r.italic}|${Math.round(2 * r.size)}|${r.color}`;
  if (!own.length || !text || !own.every((r) => r.end <= m[0].length && looks(r) === looks(own[0])) || looks(own[0]) === looks(text)) return null;
  return { kind: "number", text: m[1], length: m[0].length, value: Number(m[1]), format: "decimal", wrap: "" };
}

/** A line that is nothing but a list marker: "•", "-", "3.", "(b)". */
const isMarkerLine = (line: TextLine) => line.text.length <= 6 && markerOf(`${line.text} x`)?.length === line.text.length + 1;
/** Marks that are a bullet in a list and a value in a table ("-" for none, "*" for a note). */
const DOUBTFUL = "*-–—";
/** A marker stands at most this many times the text's size before its text. */
const MARKER_REACH = 4;

/**
 * Many PDF makers draw a list's marker as a piece of text of its own, left of its item: in another
 * font, with a box of no width, a point above or below the item's baseline. The engine then reads
 * two lines, "•" and "Approve the plan", and nothing that looks for "• Approve the plan" finds a
 * list. Here a line that is nothing but a marker joins the line beside it: the nearest line to its
 * right on (nearly) the same baseline, when it starts within a few ems, is not a marker itself, and
 * nothing stands left of the marker on that baseline (a dash or a bullet in a table's row has a
 * cell before it, and stays a cell; so does a dash or a star with two cells after it). The joined line reads marker, a blank, the text; it keeps the
 * text's baseline and paragraph, and the marker's run and word at their place.
 *
 * A drawn table is left as it is: the first column of one is often "1.", "2.", "(a)" or a dash,
 * with nothing to its left, and joined to the cell beside it its text would stand in another
 * column. `rules`: no marker joins text across a rule drawn between the two. `cells`: the lines that
 * stand in the cells of drawn grids (asked only when the page has a marker line); none of them
 * joins or is joined.
 *
 * Flowing text asks for this (structure.ts); a layout that places every line where it stood needs
 * the two pieces as they are. `joined`: each joined line and the marker line it took in.
 */
export function joinMarkers(lines: readonly TextLine[], rules: readonly Rule[] = [], cells?: () => ReadonlySet<TextLine>): { lines: TextLine[]; joined: Map<TextLine, TextLine> } {
  const joined = new Map<TextLine, TextLine>();
  if (!lines.some(isMarkerLine)) return { lines: [...lines], joined };
  const inGrid = cells?.() ?? new Set<TextLine>();
  const uprights = rules.filter((r) => r.x0 === r.x1);
  /** A rule drawn down between the two, at their height. */
  const parted = (m: TextLine, text: TextLine) => {
    const y = (Math.max(m.box.y0, text.box.y0) + Math.min(m.box.y1, text.box.y1)) / 2;
    return uprights.some((r) => r.x0 > m.box.x0 && r.x0 <= text.box.x0 + 0.5 && r.y0 <= y && r.y1 >= y);
  };
  const plain = (l: TextLine) => !l.turn && !l.rtl;
  const sorted = lines.filter(plain).sort((a, b) => a.baseline - b.baseline);
  const baselines = Float64Array.from(sorted, (l) => l.baseline);
  // Two lines share a baseline when they are within a third of the larger one's size of each other (as tables.ts `rowsOf` has it).
  const reach = 0.35 * maxOf(sorted, (l) => l.size);
  /** The upright lines on the baseline of `m`, itself aside. */
  const mates = (m: TextLine): TextLine[] => {
    const out: TextLine[] = [];
    for (let k = firstAt(baselines, m.baseline - reach, false); k < sorted.length && baselines[k] <= m.baseline + reach; k++) {
      const l = sorted[k];
      if (l !== m && l.hidden === m.hidden && Math.abs(l.baseline - m.baseline) <= 0.35 * Math.max(l.size, m.size)) out.push(l);
    }
    return out;
  };
  const taken = new Map<TextLine, TextLine>();
  const gone = new Set<TextLine>();
  for (const m of lines) {
    if (!plain(m) || !isMarkerLine(m) || inGrid.has(m)) continue;
    const row = mates(m);
    if (row.some((l) => l.box.x0 < m.box.x0 - 0.5)) continue;
    let text: TextLine | null = null;
    for (const l of row) if (l.box.x0 >= m.box.x1 - 0.5 && (!text || l.box.x0 < text.box.x0)) text = l;
    if (!text || isMarkerLine(text) || taken.has(text) || text.box.x0 - m.box.x1 > MARKER_REACH * text.size || inGrid.has(text) || parted(m, text)) continue;
    // A dash or a star also stands for "none" in the first column of a table without rules: with a further cell after the text on the baseline, it is left as it is.
    if (DOUBTFUL.includes(m.text) && row.some((l) => l !== text && l.box.x0 >= text.box.x1 - 0.5)) continue;
    taken.set(text, m);
    gone.add(m);
  }
  const out: TextLine[] = [];
  for (const l of lines) {
    if (gone.has(l)) continue;
    const m = taken.get(l);
    if (!m) {
      out.push(l);
      continue;
    }
    const line: TextLine = { ...l, box: { ...l.box }, origin: [Math.min(m.origin[0], l.origin[0]), l.origin[1]] };
    const last = m.runs.length - 1;
    spliceLine(line, 0, 0, { text: `${m.text} `, runs: m.runs.map((r, i) => (i === last ? { ...r, end: r.end + 1, text: `${r.text} ` } : r)), words: m.words, box: m.box });
    joined.set(line, m);
    out.push(line);
  }
  return { lines: out, joined };
}
