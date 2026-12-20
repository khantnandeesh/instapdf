/**
 * The numbers an Office file carries, guarded in one place (spec §3 "Limits"): the writers of Word,
 * PowerPoint and Excel files share these, so a number that is not a number (a font with no size, a
 * matrix that divides by zero) never reaches a file as `NaN` or `Infinity`. No imports.
 */

/** A number that can be written: itself, or 0 when it is NaN or infinite. */
export const finite = (v: number): number => (Number.isFinite(v) ? v : 0);

/**
 * `v` within `lo` to `hi`. A value past either end, infinite ones too, is that end; NaN is the
 * value in range nearest zero (so an unknown spacing is none, and an unknown size is the least).
 */
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Number.isNaN(v) ? 0 : v));

/** Points to EMU, the unit of every place and size in a drawing. */
export const emu = (pt: number): number => Math.round(finite(pt) * 12700);

/** Points to twentieths of a point, Word's page and paragraph unit. */
export const twips = (pt: number): number => Math.round(finite(pt) * 20);
