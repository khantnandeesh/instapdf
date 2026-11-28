/** Split in half: the choices and their small rules. Pure, with no PDF library, so the page can use them at first load. */
export type HalfDirection = "auto" | "sideBySide" | "topBottom";
export type HalfOptions = {
  direction: HalfDirection;
  /** Side by side only: the right half comes first (books read right to left). */
  rightToLeft: boolean;
  /** The sheets were scanned as an unstapled booklet (12-1, 2-11, 10-3 …): put the pages back in order. */
  booklet: boolean;
  /** Where the cut is, as the reader sees the page: a fraction from the left (side by side) or from the top. 0.5 is the middle. */
  at: number;
  /** With no page picked: pages that are not spreads (an upright cover among wide scans) stay whole. */
  wholeOdd: boolean;
};
export const HALF_DEFAULTS: HalfOptions = { direction: "auto", rightToLeft: false, booklet: false, at: 0.5, wholeOdd: true };
export const CUT_MIN = 0.2;
export const CUT_MAX = 0.8;
export const cutAt = (at: unknown) => (typeof at === "number" && Number.isFinite(at) ? Math.min(CUT_MAX, Math.max(CUT_MIN, at)) : 0.5);

/**
 * The pages (0-based) that are not spreads, sizes as the reader sees them. A spread is a wide page, or
 * a tall one when the cut is top / bottom. A file with no spread of that shape has no odd page: every
 * page is cut the way the direction says.
 */
export function oddPages(sizes: readonly { width: number; height: number }[], direction: HalfDirection = "auto"): number[] {
  const spread = sizes.map((s) => (direction === "topBottom" ? s.height > s.width : s.width >= s.height));
  return spread.some(Boolean) ? spread.flatMap((is, i) => (is ? [] : [i])) : [];
}
