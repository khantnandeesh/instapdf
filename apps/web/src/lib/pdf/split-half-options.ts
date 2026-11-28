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
  /** With no page picked: pages whose shape differs from most of the file (a cover among spreads) stay whole. */
  wholeOdd: boolean;
};
export const HALF_DEFAULTS: HalfOptions = { direction: "auto", rightToLeft: false, booklet: false, at: 0.5, wholeOdd: true };
export const CUT_MIN = 0.2;
export const CUT_MAX = 0.8;
export const cutAt = (at: unknown) => (typeof at === "number" && Number.isFinite(at) ? Math.min(CUT_MAX, Math.max(CUT_MIN, at)) : 0.5);

/**
 * The pages (0-based) whose shape differs from most of the file: wide among tall ones, or tall among
 * wide ones, sizes as the reader sees them. With as many of each, the wide pages are the spreads.
 */
export function oddPages(sizes: readonly { width: number; height: number }[]): number[] {
  const wide = sizes.map((s) => s.width >= s.height);
  const count = wide.filter(Boolean).length;
  if (count === 0 || count === sizes.length) return [];
  const spreadsAreWide = count * 2 >= sizes.length;
  return wide.flatMap((w, i) => (w === spreadsAreWide ? [] : [i]));
}
