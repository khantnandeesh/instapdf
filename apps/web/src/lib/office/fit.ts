/**
 * Keeping a line its width in exact layout (spec §3 step 3). A text box must never wrap a line the
 * PDF has on one line: a wrapped line pushes every later line of its box down and the last ones out
 * of it. Two things make a line wider in Word than in the PDF:
 *
 * - The font Word draws it in is not the PDF's. Text set in a font Office does not have is named by
 *   its class (fonts.ts); a condensed face then comes out wider. The line's words say by how much:
 *   their widths in the PDF against their widths in the named family (font-widths.ts). The runs are
 *   scaled by that share (`w:w`), which also keeps each word near its place.
 * - The PDF's maker squeezed the blanks of a justified line below a space's width (TeX and InDesign
 *   do). The characters are then set closer by a fraction of a point (`w:spacing`) until the line
 *   fits; Word's own justification fills what is left.
 */
import { advanceOf, type MetricClass } from "./font-widths";
import { metricClass } from "./fonts";
import type { TextLine, TextRun } from "./page-model";

export type Fit = {
  /** Character scale in percent (`w:w`); 100 leaves the text as it is. */
  scale: number;
  /** Twentieths of a point added after each character (`w:spacing`); negative sets them closer. */
  spacing: number;
};

export const NO_FIT: Fit = { scale: 100, spacing: 0 };

/** A character the width tables do not hold (Greek, maths, symbols) is taken as this share of an em: on the wide side, so a line is never thought narrower than it is. */
const UNKNOWN_ADVANCE = 700;
/** A scale nearer to 100% than this is not worth writing: the words' boxes are measured from their ink, not their advances. */
const SCALE_SLACK = 0.04;
/** Characters of whole words a line must have before its scale is believed. */
const MIN_EVIDENCE = 8;
const MIN_SCALE = 50;
const MAX_SCALE = 150;
/** The line must end this far before its limit, points. */
const MARGIN = 0.5;
/** Characters are never set closer than this share of their size; past it the text is scaled instead. */
const MAX_TIGHTEN = 0.04;

type Measured = { width: number; /** Width of the characters the tables hold, and how many they do not. */ unknown: number };

function measure(text: string, runs: readonly TextRun[], from: number, to: number, classes: ReadonlyMap<TextRun, MetricClass | null>): Measured | null {
  let width = 0;
  let unknown = 0;
  for (const r of runs) {
    const a = Math.max(r.start, from);
    const b = Math.min(r.end, to);
    if (a >= b) continue;
    const cls = classes.get(r);
    if (!cls) return null;
    for (const ch of text.slice(a, b)) {
      const adv = advanceOf(ch, cls, r.bold, r.italic);
      if (adv === null) unknown++;
      width += ((adv ?? UNKNOWN_ADVANCE) * r.size) / 1000;
    }
  }
  return { width, unknown };
}

/** A gap between two words this many ems wide was made by positioning (a tab or a column), not by a space. */
export const TAB_GAP = 1.5;

/** The mean blank between the words of a line, points; null for a line of one word. Gaps made by positioning are left out. */
export function meanGap(line: TextLine): number | null {
  let sum = 0;
  let n = 0;
  for (let i = 1; i < line.words.length; i++) {
    const gap = line.words[i].x0 - line.words[i - 1].x1;
    if (line.words[i].start > line.words[i - 1].end && gap > 0 && gap < TAB_GAP * line.size) {
      sum += gap;
      n++;
    }
  }
  return n ? sum / n : null;
}

/**
 * How to set a line so that it is no wider than `limit` points (left out: only the scale its words
 * ask for). `naturalGap`: the blank between words where the paragraph does not stretch it (its last
 * line), for a line whose family has no width table.
 */
export function fitLine(line: TextLine, limit?: number, naturalGap?: number | null): Fit {
  if (line.turn || line.rtl || !line.text) return NO_FIT;
  const classes = new Map(line.runs.map((r) => [r, metricClass(r.family)] as const));
  const count = [...line.text].length;
  if ([...classes.values()].some((c) => !c)) {
    // The family is the PDF's own or its metric-compatible stand-in: the words keep their widths, and
    // only blanks squeezed below a space's width can make the line too wide.
    const gap = meanGap(line);
    if (limit === undefined || gap === null || !naturalGap || gap >= naturalGap - 0.01 * line.size) return NO_FIT;
    const blanks = line.words.length - 1;
    const over = (naturalGap - gap) * blanks + MARGIN;
    return { scale: 100, spacing: -Math.min(Math.ceil((20 * over) / Math.max(1, count - 1)), Math.ceil(20 * MAX_TIGHTEN * line.size)) };
  }
  // The scale the words ask for: their widths in the PDF against their widths in the named family.
  // The middle word decides: a few words of maths in another face must not scale the line.
  // Raised and lowered pieces are left out, and so is a line with too little text to tell.
  const ratios: number[] = [];
  let seen = 0;
  for (const w of line.words) {
    if (w.end - w.start < 3 || line.runs.some((r) => r.vert && r.start < w.end && r.end > w.start)) continue;
    const m = measure(line.text, line.runs, w.start, w.end, classes);
    if (!m || m.unknown || !m.width) continue;
    ratios.push((w.x1 - w.x0) / m.width);
    seen += w.end - w.start;
  }
  ratios.sort((x, y) => x - y);
  const ratio = seen >= MIN_EVIDENCE ? ratios[Math.floor(ratios.length / 2)] : 1;
  let scale = Math.abs(ratio - 1) <= SCALE_SLACK ? 100 : Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.round(ratio * 100)));
  if (limit === undefined) return { scale, spacing: 0 };
  const whole = measure(line.text, line.runs, 0, line.text.length, classes);
  if (!whole) return { scale, spacing: 0 };
  const room = limit - MARGIN;
  const gaps = Math.max(1, count - 1);
  const tightest = MAX_TIGHTEN * line.size * gaps;
  // Past what closer setting can take up, the text is scaled down.
  if ((whole.width * scale) / 100 - room > tightest) scale = Math.max(MIN_SCALE, Math.floor((100 * (room + tightest)) / whole.width));
  const over = (whole.width * scale) / 100 - room;
  return { scale, spacing: over > 0 ? -Math.ceil((20 * over) / gaps) : 0 };
}

/** Whether a line's width in Word can be told here: upright, left to right, every run in a family whose widths are known. */
export const measurable = (line: TextLine): boolean => !line.turn && !line.rtl && line.runs.length > 0 && line.runs.every((r) => !!metricClass(r.family));

/**
 * How `length` characters of a line from character `at` are set: a blank scaled to `scale` percent
 * of its width, or `twips` twentieths of a point added after a character.
 */
export type Adjust = { at: number; length: number; scale?: number; twips?: number; /** Points added after each of the characters (a slide's text, which has no character scale). */ track?: number };

/** A word may stand this far from its place before the blank before it is changed, points. */
const PIN_SLACK = 0.25;
/** A word's width may be this far from the PDF's before it gets a scale of its own, points (its box is its ink, not its advances). */
const WORD_SLACK = 0.8;
/** The scale Word takes for a run, percent. */
const BLANK_MIN = 1;
const BLANK_MAX = 600;

/** Where the character that ends at `end` starts (a character outside the BMP is two units long). */
const lastCharacter = (text: string, end: number) => end - (end >= 2 && /[\udc00-\udfff]/.test(text[end - 1]) ? 2 : 1);

const WORD_MIN = 50;
const WORD_MAX = 200;
const wordScale = (want: number, natural: number) => Math.max(WORD_MIN, Math.min(WORD_MAX, Math.round((100 * want) / natural)));

/**
 * Where each word of a measurable line must start is known (the PDF says), and so is where Word
 * will put it (the widths of the named family). The line is set so that the two agree, with
 * character scale (`w:w`) alone, which Word and LibreOffice both follow to the letter (LibreOffice
 * does not set a lone blank or a last character closer by spacing):
 *
 * - The blank before a word is scaled to the width the PDF gives it.
 * - A word much wider or narrower than the line's own scale makes it (maths set in another face)
 *   is scaled to its width in the PDF; so is a piece that the next one touches (a letter before its
 *   index), so that the next one starts where it must.
 * - A piece with a character the width tables do not hold is taken as wide as the PDF has it; what
 *   follows it without a blank is moved by spacing on its last character.
 *
 * A justified line keeps its stretched or squeezed blanks this way without being justified by Word,
 * so it cannot wrap. Words after a tab (`tabsBefore`: their character offsets) start at their stop.
 *
 * `by` "track": for a slide. DrawingML has character spacing (`spc`, to a hundredth of a point,
 * added after each character of a run) and no character scale. So the same words are held by
 * spacing alone (`track`), and `scale` is 100:
 *
 * - The blank before a word gets the PDF's width by spacing on the last character of the word
 *   before it and on the blank: both spacings fall into the gap, none between two letters. (The
 *   blank is not set alone: LibreOffice Impress 24.2 sets a run of one character closer by none of
 *   a negative spacing, and a run of n by n - 1 of it; a run of two keeps half, a blank alone none.)
 * - A word wider or narrower than its family makes it is spaced between its letters.
 */
export function pinLine(line: TextLine, scale: number, tabsBefore: readonly number[] = [], by: "scale" | "track" = "scale"): Adjust[] {
  if (!measurable(line) || !line.words.length) return [];
  const classes = new Map(line.runs.map((r) => [r, metricClass(r.family)] as const));
  const out: Adjust[] = [];
  const track = by === "track";
  /** `over` points shared among the characters of [from, to), to a hundredth of a point each; returns what they take. */
  const spread = (from: number, to: number, over: number): number => {
    const count = [...line.text.slice(from, to)].length;
    const each = Math.round((100 * over) / count) / 100;
    if (each) out.push({ at: from, length: to - from, track: each });
    return each * count;
  };
  let cursor = line.words[0].x0;
  for (let k = 0; k < line.words.length; k++) {
    const w = line.words[k];
    const next = line.words[k + 1];
    const tabbed = !!next && tabsBefore.includes(next.start);
    const touching = !!next && !tabbed && next.start === w.end;
    const m = measure(line.text, line.runs, w.start, w.end, classes);
    const natural = m && !m.unknown && m.width > 0 ? m.width : null;
    const source = w.x1 - w.x0;
    let end: number;
    if (natural === null) end = cursor + source;
    else if (track) {
      // What follows without a blank starts after the word's last character; else the spacing after that one belongs to the gap.
      const off = (touching ? next.x0 - cursor : source) - natural;
      const moved = touching ? spread(w.start, w.end, off) : w.end - w.start >= 3 && Math.abs(off) > Math.max(WORD_SLACK, 0.03 * source) ? spread(w.start, lastCharacter(line.text, w.end), off) : 0;
      end = cursor + natural + moved;
    } else {
      let percent = scale;
      if (touching) percent = wordScale(next.x0 - cursor, natural);
      else if (w.end - w.start >= 3 && Math.abs(source - (natural * scale) / 100) > Math.max(WORD_SLACK, 0.03 * source)) percent = wordScale(source, natural);
      if (percent !== scale) out.push({ at: w.start, length: w.end - w.start, scale: percent });
      end = cursor + (natural * percent) / 100;
    }
    if (!next) break;
    if (tabbed) {
      cursor = next.x0;
      continue;
    }
    const blank = next.start > w.end ? measure(line.text, line.runs, w.end, next.start, classes) : null;
    const plain = end + (blank ? (blank.width * scale) / 100 : 0);
    if (Math.abs(next.x0 - plain) < PIN_SLACK) {
      cursor = plain;
      continue;
    }
    if (track) cursor = plain + (blank ? spread(lastCharacter(line.text, w.end), next.start, next.x0 - plain) : 0);
    else if (blank && blank.width > 0) {
      const percent = Math.max(BLANK_MIN, Math.min(BLANK_MAX, Math.round((100 * (next.x0 - end)) / blank.width)));
      if (percent !== scale) out.push({ at: w.end, length: next.start - w.end, scale: percent });
      cursor = end + (blank.width * percent) / 100;
    } else {
      const twips = Math.round(20 * (next.x0 - plain));
      if (twips) out.push({ at: w.end - 1, length: 1, twips });
      cursor = plain + twips / 20;
    }
  }
  return out;
}

/** Text set wider by more than this share of its size a character looks spaced out: its blanks are widened instead. */
const EVEN_TRACK = 0.015;
/** A piece this near to its width in the PDF is left as it is, points. */
const TRACK_SLACK = 0.5;

/**
 * How a line of a slide keeps its width (the `track` of its characters). Between two tabs
 * (`tabsBefore`), a piece that is a little wider or narrower in the PDF than its family makes it
 * (a justified line, a narrower face) is set wider or closer evenly, by a spacing too small to
 * see: one value for the piece, which every reader follows alike. Only a line whose blanks are
 * stretched far, or one with a character whose width is not known, is held word by word (`pinLine`).
 */
export function trackLine(line: TextLine, tabsBefore: readonly number[] = []): Adjust[] {
  if (!measurable(line) || !line.words.length) return [];
  const classes = new Map(line.runs.map((r) => [r, metricClass(r.family)] as const));
  const cuts = [0, ...tabsBefore, line.text.length];
  const out: Adjust[] = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const words = line.words.filter((w) => w.start >= cuts[k] && w.end <= cuts[k + 1] && w.text.trim());
    if (!words.length) continue;
    const from = words[0].start;
    const to = words[words.length - 1].end;
    const m = measure(line.text, line.runs, from, to, classes);
    const gaps = [...line.text.slice(from, to)].length - 1;
    if (!m || m.unknown) return pinLine(line, 100, tabsBefore, "track");
    const over = words[words.length - 1].x1 - words[0].x0 - m.width;
    if (gaps < 1 || Math.abs(over) < TRACK_SLACK) continue;
    const each = Math.round((100 * over) / gaps) / 100;
    if (each > EVEN_TRACK * line.size) return pinLine(line, 100, tabsBefore, "track");
    if (each) out.push({ at: from, length: to - from, track: each });
  }
  return out;
}
