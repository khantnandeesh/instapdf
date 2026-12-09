/**
 * What a page draws beside its text, read from a pdf.js operator list (spec §3 step 1): where each
 * picture is placed, the ruled lines (thin strokes and hair-thin filled rectangles, the way table
 * borders are drawn), and whether anything else is painted. Pure: the operator list and the OPS
 * table are passed in, so the same code runs in the browser and in Node tests.
 */
import type { Box, PageLink, Rule } from "./page-model";
import { maxOf, minOf } from "./extent";

export type OpsTable = Record<string, number>;
export type OperatorList = { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> };
type Matrix = [number, number, number, number, number, number];

/** A picture painted upright on the page: `id` is pdf.js's object id, or null for an inline picture (`inline` holds it). */
export type Placement = { box: Box; id: string | null; inline?: unknown };

/** What the text tracker needs to know of a font (pdf.js's font object has both). */
export type FontFacts = { vertical?: boolean; fontMatrix?: ArrayLike<number> };
/** A font by the name the operator list gives it; null when it is not known (its text is then not tracked). */
export type FontLookup = (name: string) => FontFacts | null;

export type GraphicsRead = { placements: Placement[]; rules: Rule[]; /** Where a glyph was drawn again on the same glyph (see `overdrawn` in page-model.ts): x and y of each such drawing, in turn. */ overdrawn: number[]; /** Painted things that are neither text nor an upright picture. */ drawn: boolean; /** How many of them are shapes: paths that are neither ruled lines nor plain boxes (curves, slanted strokes, filled outlines: what figures and charts are made of), shadings and masks. */ shapes: number; /** Pictures also painted turned, mirrored or cut by a clip: they stay in the backdrop everywhere. */ unplaced: Set<string> };

const mul = (m: Matrix, n: Matrix): Matrix => [n[0] * m[0] + n[1] * m[2], n[0] * m[1] + n[1] * m[3], n[2] * m[0] + n[3] * m[2], n[2] * m[1] + n[3] * m[3], n[4] * m[0] + n[5] * m[2] + m[4], n[4] * m[1] + n[5] * m[3] + m[5]];
const at = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** A ruled line is at most this thick, and at least this long. */
const MAX_RULE = 3;
const MIN_RULE = 6;
/** A picture smaller than this on a side is a dot or a rule, not a picture to place. */
const MIN_PICTURE = 4;

const isWhite = (c: unknown) => typeof c === "string" && /^#f{6}$/i.test(c);

/**
 * A glyph drawn within this share of its size of the same glyph drawn before is drawn on it (a build
 * step's redraw, a bold or a shadow made by drawing again a hair off), but never further off than
 * this share of its own advance: the next letter of "ll" or of a row of dots stands a whole advance
 * on, however narrow the type is set.
 */
const SAME_PLACE = 0.2;
const SAME_PLACE_ADVANCE = 0.4;
/** No more glyphs than this are followed on a page, and no more redraws kept: past it the page gives no more evidence, and text is then left as it reads. */
const MAX_TRACKED = 400_000;
const MAX_OVERDRAWN = 100_000;
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
type Glyph = { unicode?: unknown; width?: unknown; isSpace?: unknown };

/**
 * Walks the list. `base` is the page's viewport transform at scale 1 (user space to display space).
 */
export function readGraphics(list: OperatorList, OPS: OpsTable, base: readonly number[], page: { width: number; height: number }, fontOf?: FontLookup): GraphicsRead {
  const placements: Placement[] = [];
  const rules: Rule[] = [];
  const overdrawn: number[] = [];
  let drawn = false;
  let shapes = 0;
  let ctm = [...base] as Matrix;
  let fill: unknown = "#000000";
  let width = 1;
  // The clip in force as a box (clips are nearly always rectangles; a shaped clip is treated as its box).
  let clip: Box | null = null;
  let clipNext = false;
  const unplaced = new Set<string>();
  // The text state, as pdf.js's canvas keeps it (display/canvas.js `showText`): where the next glyph is drawn.
  let text = { font: null as FontFacts | null, size: 0, dir: 1, charSpace: 0, wordSpace: 0, hScale: 1, leading: 0, rise: 0, tm: IDENTITY, x: 0, y: 0, lineX: 0, lineY: 0, lost: false };
  const stack: { ctm: Matrix; fill: unknown; width: number; clip: Box | null; text: typeof text }[] = [];
  const save = () => stack.push({ ctm, fill, width, clip, text: { ...text } });
  const restore = () => {
    const s = stack.pop();
    if (s) ({ ctm, fill, width, clip, text } = s);
  };
  const moveText = (x: number, y: number) => {
    text.x = text.lineX += x;
    text.y = text.lineY += y;
    text.lost = false;
  };
  // Every inked glyph's place, by cells of its own tolerance: a glyph that lands on the same glyph is a redraw.
  const places = new Map<string, number[]>();
  let tracked = 0;
  const glyphAt = (ch: string, x: number, y: number, near: number) => {
    if (tracked >= MAX_TRACKED || !(near > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return;
    tracked++;
    // Cells by size class, so that two drawings of one glyph (whose sizes agree) are looked up in the same grid.
    const cls = Math.round(Math.log2(near) * 8);
    const cell = 2 ** (cls / 8) * 1.5;
    const cx = Math.round(x / cell);
    const cy = Math.round(y / cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const had = places.get(`${ch}:${cls}:${cx + dx}:${cy + dy}`);
        if (!had) continue;
        for (let i = 0; i < had.length; i += 2) {
          if (Math.abs(had[i] - x) <= near && Math.abs(had[i + 1] - y) <= near) {
            if (overdrawn.length < 2 * MAX_OVERDRAWN) overdrawn.push(x, y);
            return;
          }
        }
      }
    }
    const key = `${ch}:${cls}:${cx}:${cy}`;
    const list = places.get(key);
    if (list) list.push(x, y);
    else places.set(key, [x, y]);
  };
  const showText = (glyphs: unknown) => {
    if (!Array.isArray(glyphs)) return;
    const font = text.font;
    // (A font with no matrix of its own has the usual one, a thousand units to the em: pdf.js's own default.)
    const scale = font?.fontMatrix ? font.fontMatrix[0] : 0.001;
    // A font that is not known, a vertical one, a size of nothing: where its glyphs go is not known, so
    // nothing is said about them, and nothing about what follows until the text is placed anew.
    if (!font || font.vertical || !scale || !Number.isFinite(scale) || !(text.size > 0) || text.lost) {
      text.lost = true;
      return;
    }
    const m = mul(ctm, text.tm);
    const hScale = text.hScale * text.dir;
    const advanceScale = text.size * scale;
    const unit = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
    let x = 0;
    for (const g of glyphs) {
      if (typeof g === "number") {
        x -= (g * text.size) / 1000;
        continue;
      }
      const glyph = g as Glyph | null;
      const w = glyph && typeof glyph.width === "number" ? glyph.width : NaN;
      if (!glyph || !Number.isFinite(w)) {
        text.lost = true;
        return;
      }
      const ch = typeof glyph.unicode === "string" ? glyph.unicode : "";
      // (A glyph with no width stands where its neighbour does, an accent on its letter: it says nothing.)
      if (w > 0 && ch.trim() && !glyph.isSpace) {
        const [px, py] = at(m, text.x + x * hScale, text.y + text.rise);
        glyphAt(ch, px, py, unit * Math.min(SAME_PLACE * text.size, SAME_PLACE_ADVANCE * w * advanceScale * Math.abs(text.hScale)));
      }
      x += w * advanceScale + ((glyph.isSpace ? text.wordSpace : 0) + text.charSpace) * text.dir;
    }
    text.x += x * hScale;
  };
  const scaleOf = () => Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]));

  const segment = (a: [number, number], b: [number, number]) => {
    const dx = Math.abs(a[0] - b[0]);
    const dy = Math.abs(a[1] - b[1]);
    if (dy <= 0.6 && dx >= MIN_RULE) rules.push({ x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: (a[1] + b[1]) / 2, y1: (a[1] + b[1]) / 2 });
    else if (dx <= 0.6 && dy >= MIN_RULE) rules.push({ y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]), x0: (a[0] + b[0]) / 2, x1: (a[0] + b[0]) / 2 });
  };

  const path = (op: number, data: ArrayLike<number> | undefined, minMax: ArrayLike<number> | undefined) => {
    if (clipNext) {
      clipNext = false;
      if (minMax && minMax.length >= 4) {
        const c = [at(ctm, minMax[0], minMax[1]), at(ctm, minMax[2], minMax[1]), at(ctm, minMax[0], minMax[3]), at(ctm, minMax[2], minMax[3])];
        const b = { x0: minOf(c, (p) => p[0]), x1: maxOf(c, (p) => p[0]), y0: minOf(c, (p) => p[1]), y1: maxOf(c, (p) => p[1]) };
        clip = clip ? { x0: Math.max(clip.x0, b.x0), y0: Math.max(clip.y0, b.y0), x1: Math.min(clip.x1, b.x1), y1: Math.min(clip.y1, b.y1) } : b;
      }
    }
    if (!data) return;
    const strokes = op === OPS.stroke || op === OPS.closeStroke || op === OPS.fillStroke || op === OPS.eoFillStroke || op === OPS.closeFillStroke || op === OPS.closeEOFillStroke;
    const fills = op === OPS.fill || op === OPS.eoFill || op === OPS.fillStroke || op === OPS.eoFillStroke || op === OPS.closeFillStroke || op === OPS.closeEOFillStroke;
    if (!strokes && !fills) return; // a clip or a path that paints nothing
    const closes = op === OPS.closeStroke || op === OPS.closeFillStroke || op === OPS.closeEOFillStroke;
    // Subpaths as point lists; a curve makes its subpath "not straight".
    const subs: { pts: [number, number][]; straight: boolean; closed: boolean }[] = [];
    let cur: (typeof subs)[number] | null = null;
    for (let i = 0; i < data.length; ) {
      const cmd = data[i++];
      if (cmd === 0) {
        cur = { pts: [at(ctm, data[i], data[i + 1])], straight: true, closed: false };
        subs.push(cur);
        i += 2;
      } else if (cmd === 1) {
        cur?.pts.push(at(ctm, data[i], data[i + 1]));
        i += 2;
      } else if (cmd === 2) {
        if (cur) {
          cur.straight = false;
          cur.pts.push(at(ctm, data[i + 4], data[i + 5]));
        }
        i += 6;
      } else if (cmd === 3) {
        if (cur) {
          cur.straight = false;
          cur.pts.push(at(ctm, data[i + 2], data[i + 3]));
        }
        i += 4;
      } else if (cmd === 4) {
        if (cur) cur.closed = true;
      } else break;
    }
    const thin = width * scaleOf() <= MAX_RULE;
    for (const s of subs) {
      if (s.pts.length < 2) continue;
      const box = { x0: minOf(s.pts, (p) => p[0]), x1: maxOf(s.pts, (p) => p[0]), y0: minOf(s.pts, (p) => p[1]), y1: maxOf(s.pts, (p) => p[1]) };
      const w = box.x1 - box.x0;
      const h = box.y1 - box.y0;
      const axisRect = s.straight && s.pts.every((p) => (Math.abs(p[0] - box.x0) < 0.3 || Math.abs(p[0] - box.x1) < 0.3) && (Math.abs(p[1] - box.y0) < 0.3 || Math.abs(p[1] - box.y1) < 0.3));
      // A filled rectangle as thin as a pen stroke is a ruled line (how many writers draw table borders).
      const hair = fills && axisRect && Math.min(w, h) <= MAX_RULE && Math.max(w, h) >= MIN_RULE;
      if (hair) {
        if (w >= h) segment([box.x0, (box.y0 + box.y1) / 2], [box.x1, (box.y0 + box.y1) / 2]);
        else segment([(box.x0 + box.x1) / 2, box.y0], [(box.x0 + box.x1) / 2, box.y1]);
        drawn = true;
        continue;
      }
      if (strokes && s.straight && thin) {
        for (let k = 1; k < s.pts.length; k++) segment(s.pts[k - 1], s.pts[k]);
        if ((s.closed || closes) && s.pts.length > 2) segment(s.pts[s.pts.length - 1], s.pts[0]);
      }
      // White paint over the whole page is the paper, not a drawing.
      const paper = fills && !strokes && isWhite(fill) && axisRect && w >= 0.98 * page.width && h >= 0.98 * page.height;
      if (!paper) drawn = true;
      // Lines along the page's axes and plain boxes are what tables and forms are drawn with; the rest is a shape.
      // (A slanted stroke's two ends are the corners of its own box: every edge is looked at, the closing one too.)
      const along = (a: readonly number[], b: readonly number[]) => Math.abs(a[0] - b[0]) <= 0.6 || Math.abs(a[1] - b[1]) <= 0.6;
      const shut = s.closed || closes || fills;
      const alongAxes = s.straight && s.pts.every((q, k) => k === 0 || along(q, s.pts[k - 1])) && (!shut || s.pts.length < 3 || along(s.pts[s.pts.length - 1], s.pts[0]));
      if (!paper && !alongAxes) shapes++;
    }
  };

  const picture = (id: string | null, inline?: unknown) => {
    const corners = [at(ctm, 0, 0), at(ctm, 1, 0), at(ctm, 0, 1), at(ctm, 1, 1)];
    const xs = corners.map((p) => p[0]);
    const ys = corners.map((p) => p[1]);
    const box = { x0: minOf(xs), x1: maxOf(xs), y0: minOf(ys), y1: maxOf(ys) };
    // Upright in display space: x runs right, y (which PDF pictures count from the bottom) runs up.
    const skew = Math.abs(ctm[1]) + Math.abs(ctm[2]);
    const upright = ctm[0] > 0 && ctm[3] < 0 && skew <= 0.002 * (Math.abs(ctm[0]) + Math.abs(ctm[3]));
    const cut = !!clip && (clip.x0 > box.x0 + 1 || clip.y0 > box.y0 + 1 || clip.x1 < box.x1 - 1 || clip.y1 < box.y1 - 1);
    if (upright && !cut && box.x1 - box.x0 >= MIN_PICTURE && box.y1 - box.y0 >= MIN_PICTURE) placements.push({ box, id, inline });
    else {
      drawn = true;
      if (id) unplaced.add(id);
    }
  };

  const n = list.fnArray.length;
  for (let i = 0; i < n; i++) {
    const fn = list.fnArray[i];
    const args = (list.argsArray[i] ?? []) as unknown[];
    switch (fn) {
      case OPS.save:
        save();
        break;
      case OPS.restore:
        restore();
        break;
      case OPS.transform:
        ctm = mul(ctm, args as unknown as Matrix);
        break;
      case OPS.paintFormXObjectBegin:
        save();
        if (Array.isArray(args[0]) || ArrayBuffer.isView(args[0])) ctm = mul(ctm, Array.from(args[0] as ArrayLike<number>) as Matrix);
        break;
      case OPS.paintFormXObjectEnd:
        restore();
        break;
      case OPS.setLineWidth:
        width = Number(args[0]) || 0;
        break;
      case OPS.setFillRGBColor:
      case OPS.setFillGray:
      case OPS.setFillCMYKColor:
      case OPS.setFillColor:
      case OPS.setFillColorN:
        fill = args.length === 1 ? args[0] : args;
        break;
      case OPS.setFillTransparent:
        fill = "#ffffff";
        break;
      case OPS.clip:
      case OPS.eoClip:
        clipNext = true;
        break;
      case OPS.constructPath:
        path(Number(args[0]), (args[1] as ArrayLike<number>[] | undefined)?.[0], args[2] as ArrayLike<number> | undefined);
        break;
      case OPS.rawFillPath:
      case OPS.shadingFill:
      case OPS.paintImageMaskXObject:
      case OPS.paintImageMaskXObjectGroup:
      case OPS.paintImageMaskXObjectRepeat:
      case OPS.paintSolidColorImageMask:
      case OPS.paintInlineImageXObjectGroup:
      case OPS.paintImageXObjectRepeat:
        drawn = true;
        shapes++;
        break;
      case OPS.paintImageXObject:
        if (typeof args[0] === "string") picture(args[0]);
        else drawn = true;
        break;
      case OPS.paintInlineImageXObject:
        if (args[0] && typeof args[0] === "object") picture(null, args[0]);
        break;
      case OPS.beginText:
        text.tm = IDENTITY;
        text.x = text.lineX = text.y = text.lineY = 0;
        text.lost = false;
        break;
      case OPS.setFont: {
        const size = Number(args[1]);
        text.font = typeof args[0] === "string" && fontOf ? fontOf(args[0]) : null;
        text.size = Math.abs(size) || 0;
        text.dir = size < 0 ? -1 : 1;
        break;
      }
      case OPS.setCharSpacing:
        text.charSpace = Number(args[0]) || 0;
        break;
      case OPS.setWordSpacing:
        text.wordSpace = Number(args[0]) || 0;
        break;
      case OPS.setHScale:
        text.hScale = Number(args[0]) / 100;
        break;
      case OPS.setLeading:
        text.leading = -Number(args[0]) || 0;
        break;
      case OPS.setTextRise:
        text.rise = Number(args[0]) || 0;
        break;
      case OPS.moveText:
        moveText(Number(args[0]), Number(args[1]));
        break;
      case OPS.setLeadingMoveText:
        text.leading = Number(args[1]) || 0;
        moveText(Number(args[0]), Number(args[1]));
        break;
      case OPS.setTextMatrix: {
        const tm = (args.length >= 6 ? args : args[0]) as ArrayLike<number> | undefined;
        text.tm = tm && tm.length >= 6 ? (Array.from(tm).slice(0, 6) as Matrix) : IDENTITY;
        text.x = text.lineX = text.y = text.lineY = 0;
        text.lost = !(tm && tm.length >= 6);
        break;
      }
      case OPS.nextLine:
        moveText(0, text.leading);
        break;
      case OPS.showText:
      case OPS.showSpacedText:
        showText(args[0]);
        break;
      case OPS.nextLineShowText:
        moveText(0, text.leading);
        showText(args[0]);
        break;
      case OPS.nextLineSetSpacingShowText:
        text.wordSpace = Number(args[0]) || 0;
        text.charSpace = Number(args[1]) || 0;
        moveText(0, text.leading);
        showText(args[2]);
        break;
      default:
    }
  }
  return { placements: placements.filter((p) => !p.id || !unplaced.has(p.id)), rules: mergeRules(rules), overdrawn, drawn, shapes, unplaced };
}

/** Joins rules that lie on one line and touch or overlap (a border drawn cell by cell is one rule). */
export function mergeRules(rules: readonly Rule[]): Rule[] {
  const out: Rule[] = [];
  const pass = (horizontal: boolean) => {
    const set = rules.filter((r) => (r.y0 === r.y1) === horizontal && (horizontal || r.x0 === r.x1));
    const pos = (r: Rule) => (horizontal ? r.y0 : r.x0);
    const lo = (r: Rule) => (horizontal ? r.x0 : r.y0);
    const hi = (r: Rule) => (horizontal ? r.x1 : r.y1);
    set.sort((a, b) => pos(a) - pos(b) || lo(a) - lo(b));
    let cur: { p: number; a: number; b: number; n: number } | null = null;
    const flush = () => {
      if (!cur) return;
      out.push(horizontal ? { x0: cur.a, x1: cur.b, y0: cur.p, y1: cur.p } : { y0: cur.a, y1: cur.b, x0: cur.p, x1: cur.p });
    };
    // Rules within a point of each other across the line are one line; sort by position first, then sweep each band.
    const bands: Rule[][] = [];
    for (const r of set) {
      const last = bands[bands.length - 1];
      if (last && Math.abs(pos(last[0]) - pos(r)) <= 1) last.push(r);
      else bands.push([r]);
    }
    for (const band of bands) {
      band.sort((a, b) => lo(a) - lo(b));
      cur = null;
      for (const r of band) {
        if (cur && lo(r) <= cur.b + 1.5) {
          cur.b = Math.max(cur.b, hi(r));
          cur.p = (cur.p * cur.n + pos(r)) / (cur.n + 1);
          cur.n++;
        } else {
          flush();
          cur = { p: pos(r), a: lo(r), b: hi(r), n: 1 };
        }
      }
      flush();
    }
  };
  pass(true);
  pass(false);
  return out;
}

/** The addresses a link may carry into the document: web, mail and phone. */
const LINK_SCHEME = /^(https?:|mailto:|tel:)/i;

/** Link annotations with a web address, in display space. */
export function readLinks(annotations: readonly { subtype?: string; url?: string; /** As the file wrote it, unchecked: never read. */ unsafeUrl?: string; rect?: readonly number[] }[], base: readonly number[]): PageLink[] {
  const m = [...base] as Matrix;
  const out: PageLink[] = [];
  for (const a of annotations) {
    // Only the address pdf.js has validated (`url`); what the file wrote as it stands (`unsafeUrl`) is never used.
    const url = a.url;
    if (a.subtype !== "Link" || !url || !a.rect || a.rect.length < 4 || !LINK_SCHEME.test(url) || !URL.canParse(url)) continue;
    const p = at(m, a.rect[0], a.rect[1]);
    const q = at(m, a.rect[2], a.rect[3]);
    out.push({ url, box: { x0: Math.min(p[0], q[0]), x1: Math.max(p[0], q[0]), y0: Math.min(p[1], q[1]), y1: Math.max(p[1], q[1]) } });
  }
  return out;
}
