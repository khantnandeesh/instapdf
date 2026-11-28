/**
 * The choices of the page-shape tools (spec F8) and their checks: pure, with no PDF library, so the
 * pages can use them at first load.
 */
import type { Area } from "./area";

export type FlipDirection = "horizontal" | "vertical";

export const NUP_COUNTS = [2, 4, 8, 16, 32] as const;
export type NupCount = (typeof NUP_COUNTS)[number];
export type NupOptions = {
  perSheet: NupCount;
  /** "rows": across then down; "columns": down then across. */
  order: "rows" | "columns";
  /** Start at the right (documents read right to left). */
  rightToLeft: boolean;
  /** Keep the paper the size of the first page (pages shrink) instead of growing the sheet. */
  keepSize: boolean;
};
export const NUP_DEFAULTS: NupOptions = { perSheet: 2, order: "rows", rightToLeft: false, keepSize: false };

/** Paper sizes in points, upright. */
export const PAPERS = {
  a1: { label: "A1", width: 1683.78, height: 2383.94 },
  a2: { label: "A2", width: 1190.55, height: 1683.78 },
  a3: { label: "A3", width: 841.89, height: 1190.55 },
  a4: { label: "A4", width: 595.28, height: 841.89 },
  a5: { label: "A5", width: 419.53, height: 595.28 },
  a6: { label: "A6", width: 297.64, height: 419.53 },
  letter: { label: "Letter", width: 612, height: 792 },
  legal: { label: "Legal", width: 612, height: 1008 },
  // Tabloid and Ledger are one sheet, upright and on its side: a page gets it the way the page already lies.
  tabloid: { label: "Tabloid / Ledger", width: 792, height: 1224 },
  executive: { label: "Executive", width: 522, height: 756 },
} as const;
export type Paper = keyof typeof PAPERS;
export const isPaper = (v: unknown): v is Paper => typeof v === "string" && v in PAPERS;

export type LengthUnit = "mm" | "in";
const POINTS = { mm: 72 / 25.4, in: 72 } as const;
/** The largest margin: 500 mm (about 20 in). */
export const MAX_MARGIN_PT = 500 * POINTS.mm;

/** A typed page side: from 10 mm to 200 inches, the largest page a PDF can have. */
export const MIN_SIDE_PT = 10 * POINTS.mm;
export const MAX_SIDE_PT = 14400;

/** A typed length in points: digits with an optional decimal point or comma; null when it is not a usable number, or over `max`. */
export function parseLength(text: string, unit: LengthUnit, max = MAX_MARGIN_PT): number | null {
  const t = text.trim().replace(",", ".");
  if (!/^\d{1,4}(\.\d{0,3})?$|^\.\d{1,3}$/.test(t)) return null;
  const pt = Number(t) * POINTS[unit];
  return Number.isFinite(pt) && pt <= max + 0.001 ? pt : null;
}

export type MarginText = { all: string; top: string; right: string; bottom: string; left: string };
export const SIDES = ["top", "right", "bottom", "left"] as const;

/** The four margins in points: a side left empty takes the "all sides" value. Null when any typed value is unusable, or all are zero. */
export function marginsFrom(text: MarginText, unit: LengthUnit): { top: number; right: number; bottom: number; left: number } | null {
  const all = parseLength(text.all, unit);
  const out = { top: 0, right: 0, bottom: 0, left: 0 };
  for (const side of SIDES) {
    const value = text[side].trim() ? parseLength(text[side], unit) : all;
    if (value === null) return null;
    out[side] = value;
  }
  return SIDES.some((s) => out[s] > 0) ? out : null;
}

/** A typed paper size in points, or null while either side is not a usable number. */
export function sizeFrom(width: string, height: string, unit: LengthUnit): { width: number; height: number } | null {
  const [w, h] = [parseLength(width, unit, MAX_SIDE_PT), parseLength(height, unit, MAX_SIDE_PT)];
  return w !== null && h !== null && w >= MIN_SIDE_PT - 0.001 && h >= MIN_SIDE_PT - 0.001 ? { width: w, height: h } : null;
}

/** A page size for people: the paper's name when it is one ("A4", "Letter"), else its sides ("200 × 300 mm", "8.5 × 12 in"). */
export function sizeName(width: number, height: number, unit: LengthUnit): string {
  const [short, long] = [Math.min(width, height), Math.max(width, height)];
  const paper = (Object.keys(PAPERS) as Paper[]).find((k) => Math.abs(PAPERS[k].width - short) <= 1.5 && Math.abs(PAPERS[k].height - long) <= 1.5);
  if (paper) return paper === "tabloid" ? (width > height ? "Ledger" : "Tabloid") : PAPERS[paper].label;
  const show = (pt: number) => (unit === "mm" ? String(Math.round(pt / POINTS.mm)) : String(Math.round((pt / 72) * 10) / 10));
  return `${show(width)} × ${show(height)} ${unit}`;
}

export type CutSide = (typeof SIDES)[number];

/** How much an area cuts from each side of a page of `page` points, in points. */
export function cutOf(a: Area, page: { width: number; height: number }): Record<CutSide, number> {
  return { top: a.y * page.height, right: (1 - a.x - a.w) * page.width, bottom: (1 - a.y - a.h) * page.height, left: a.x * page.width };
}

/** The area with one side's cut set to a typed length in mm (the other three edges stay), or null when the text is not a length or leaves under a fiftieth of the page. */
export function cutArea(a: Area, page: { width: number; height: number }, side: CutSide, text: string): Area | null {
  const pt = parseLength(text, "mm", MAX_SIDE_PT);
  if (pt === null) return null;
  const f = pt / (side === "top" || side === "bottom" ? page.height : page.width);
  const next = side === "left" ? { ...a, x: f, w: a.x + a.w - f } : side === "right" ? { ...a, w: 1 - a.x - f } : side === "top" ? { ...a, y: f, h: a.y + a.h - f } : { ...a, h: 1 - a.y - f };
  return next.w >= 0.02 && next.h >= 0.02 ? next : null;
}

/** How many sheets `pages` pages make. */
export const sheetCount = (pages: number, perSheet: number) => Math.ceil(pages / perSheet);

export type { Area };
