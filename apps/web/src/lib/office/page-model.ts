/**
 * The page model the office writers work from (spec docs/specs/f14-pdf-to-office.md §3 step 1):
 * what a page holds, in display space: points, origin at the top-left of the page as it is shown
 * (its own rotation applied), y down. Text comes from the engine's `page_text`, pictures, ruled
 * lines and links from pdf.js (page-graphics.ts). Everything here is pure.
 */
import type { FontInfo, PageText, Rect } from "@/lib/editor/berry-engine";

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
};

export type PageModel = PageGraphics & {
  index: number;
  lines: TextLine[];
  /** The page without its text and placed pictures, as a picture (key into `DocModel.media`); absent when nothing else is drawn. */
  backdrop?: string;
};

export type DocModel = { pages: PageModel[]; media: Map<string, Media> };

const hex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
export const colorHex = (c: readonly [number, number, number]) => `${hex(c[0])}${hex(c[1])}${hex(c[2])}`.toUpperCase();

const RTL_CHAR = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;
/** Indic, South-East Asian and other scripts Word lays out through its complex-script path. */
const COMPLEX_CHAR = /[ऀ-෿฀-໿ༀ-࿿က-႟ក-៿꣠-ꣿ]/;
export const scriptOf = (text: string): Script => (RTL_CHAR.test(text) ? "rtl" : COMPLEX_CHAR.test(text) ? "complex" : "plain");

/**
 * Families Word, LibreOffice or the common systems have under this very name: text set in one keeps
 * the name. Keys are the name in lower case without spaces.
 */
const COMMON: Record<string, string> = Object.fromEntries(
  [
    "Arial", "Arial Narrow", "Arial Black", "Times New Roman", "Courier New", "Calibri", "Calibri Light", "Cambria", "Candara", "Consolas", "Constantia", "Corbel",
    "Georgia", "Verdana", "Tahoma", "Trebuchet MS", "Segoe UI", "Garamond", "Book Antiqua", "Bookman Old Style", "Century Gothic", "Century Schoolbook", "Comic Sans MS",
    "Impact", "Palatino Linotype", "Lucida Console", "Lucida Sans Unicode", "Franklin Gothic Medium", "Gill Sans MT", "Aptos", "Mangal", "Nirmala UI", "Symbol",
    "Liberation Sans", "Liberation Serif", "Liberation Mono", "Liberation Sans Narrow", "Carlito", "Caladea", "DejaVu Sans", "DejaVu Serif", "DejaVu Sans Mono",
    "Roboto", "Open Sans", "Lato", "Inter", "Ubuntu", "Montserrat", "Source Sans Pro", "Helvetica Neue", "Tinos", "Arimo", "Cousine",
  ].map((n) => [n.toLowerCase().replace(/\s+/g, ""), n]),
);
/** PostScript names that are another family's: the name Office knows it by. */
const ALIASES: Record<string, string> = { times: "Times New Roman", timesroman: "Times New Roman", helvetica: "Arial", courier: "Courier New", arialmt: "Arial", timesnewromanps: "Times New Roman", couriernewps: "Courier New", symbolmt: "Symbol" };

/** "LiberationSerif" → "Liberation Serif", "TimesNewRomanPSMT" → "Times New Roman PSMT". */
const spaced = (name: string) =>
  name
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Za-z])(\d)/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
const keyOf = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, "");

function known(name: string): string | null {
  const key = keyOf(name);
  const plain = key.replace(/(psmt|mt|ps)$/, "");
  return COMMON[key] ?? ALIASES[key] ?? COMMON[plain] ?? ALIASES[plain] ?? (key.startsWith("noto") ? spaced(name) : null);
}

/**
 * The family an Office file names for a PDF font (spec §1 "Fonts"): the PDF's own family when it is
 * a common Office or system face, otherwise the engine's metric-compatible stand-in, so the text
 * keeps its width.
 */
export function officeFamily(font: Pick<FontInfo, "family" | "name" | "stand_ins" | "serif" | "monospace">): string {
  const own = known(font.family) ?? known(font.name.replace(/[-,](Bold|Italic|Oblique|Regular|BoldItalic|BoldOblique|Roman|Medium).*$/i, ""));
  if (own) return own;
  const self = keyOf(font.family);
  for (const s of font.stand_ins) if (keyOf(s) !== self && s.trim()) return known(s) ?? spaced(s);
  return font.monospace ? "Liberation Mono" : font.serif ? "Liberation Serif" : "Liberation Sans";
}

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
  const families = text.fonts.map(officeFamily);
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
      const f = text.fonts[r.font];
      const start = at;
      at += r.text.length;
      return { start, end: at, text: r.text, family: families[r.font] ?? "Liberation Sans", bold: !!f?.bold, italic: !!f?.italic, size: r.size, color: colorHex(r.color), script: scriptOf(r.text) };
    });
    // The runs must spell the line; a line whose runs do not (never seen, but the writer depends on it) gets one run.
    if (runs.map((r) => r.text).join("") !== l.text) {
      const first = runs[0];
      runs = [{ start: 0, end: l.text.length, text: l.text, family: first?.family ?? "Liberation Sans", bold: !!first?.bold, italic: !!first?.italic, size: first?.size ?? l.size, color: first?.color ?? "000000", script: scriptOf(l.text) }];
    }
    let cursor = 0;
    const words: Word[] = l.words.map((w) => {
      const b = map.rect(w.bbox);
      const found = l.text.indexOf(w.text, cursor);
      const start = found >= 0 ? found : Math.min(w.start, l.text.length);
      cursor = start + w.text.length;
      return { start, end: Math.min(cursor, l.text.length), text: w.text, x0: b.x0, x1: b.x1 };
    });
    // A wrapped line often carries its trailing blank: it is not part of the text's extent.
    const trimmed = l.text.replace(/\s+$/, "");
    if (trimmed.length < l.text.length) {
      runs = runs.flatMap((r) => (r.start >= trimmed.length ? [] : r.end > trimmed.length ? [{ ...r, end: trimmed.length, text: r.text.slice(0, trimmed.length - r.start) }] : [r]));
    }
    const inked = words.filter((w) => w.text.trim());
    if (upright && inked.length) {
      box.x0 = Math.max(box.x0, Math.min(...inked.map((w) => w.x0)));
      box.x1 = Math.min(box.x1, Math.max(...inked.map((w) => w.x1)));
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
    const box = inked.length ? { ...line.box, x0: Math.min(...inked.map((w) => w.x0)), x1: Math.max(...inked.map((w) => w.x1)) } : { ...line.box };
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
      line.runs = linkRange(line.runs, Math.min(...inside.map((w) => w.start)), Math.max(...inside.map((w) => w.end)), link.url);
    }
  }
}

/** One page's model from the engine's text and pdf.js's graphics. */
export function pageModel(index: number, text: PageText, graphics: PageGraphics): PageModel {
  const lines = splitAtRules(textLines(text), graphics.rules);
  applyLinks(lines, graphics.links);
  return { ...graphics, index, lines };
}

/** A page with no text to show and one picture over (nearly) all of it: a scan (spec §1 "Scanned pages"). */
export function isScanPage(page: Pick<PageModel, "lines" | "pictures" | "width" | "height">): boolean {
  if (page.lines.some((l) => !l.hidden)) return false;
  const area = page.width * page.height;
  return page.pictures.some((p) => (p.box.x1 - p.box.x0) * (p.box.y1 - p.box.y0) >= 0.7 * area);
}

/** The text a converted document must hold for a line: what the engine read, without characters XML cannot carry. */
export const cleanText = (s: string) =>
  s
    // the control characters XML 1.0 forbids
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "")
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "");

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
