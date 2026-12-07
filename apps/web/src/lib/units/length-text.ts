/**
 * A length typed into a number field (docs/specs/f14-html-to-pdf.md §4.2): the one rule for every such
 * field (HTML to PDF's margin and screen width, Image to PDF's own page size).
 *
 * The field takes digits and one separator, a dot or a comma, and keeps what was typed: "2.5" stays
 * "2.5" and "2,5" stays "2,5", and both mean two and a half. A key it does not take (a minus, a letter,
 * a space, a second separator), or a paste holding one, changes nothing. Nothing is rewritten, clamped
 * or rounded: text that is no length in the range is told so by the field, and held back by the tool.
 */

/** What a field may hold: from `min` (0 when left out) to `max`, with at most `decimals` decimals (0: whole numbers only). */
export type LengthRule = { min?: number; max: number; decimals: number };

/** The text a field takes as typed, or null when it takes none of it. */
export function typedLength(text: string, maxLength: number, decimals: number): string | null {
  return text.length <= maxLength && (decimals ? /^\d*[.,]?\d*$/ : /^\d*$/).test(text) ? text : null;
}

/** The length a typed text stands for, or null when it is none the rule allows ("", ".", "51", "2.55" with one decimal). "2.50" is 2.5. */
export function lengthOf(text: unknown, { min = 0, max, decimals }: LengthRule): number | null {
  if (typeof text !== "string" || typedLength(text, text.length, decimals) === null || !/\d/.test(text)) return null;
  const length = Number(text.replace(",", "."));
  return length >= min && length <= max && Number(length.toFixed(decimals)) === length ? length : null;
}

/** A length as it is sent and shown after a reload: a dot, no leading zero but the one before the dot, no closing zeros. */
export const lengthText = (length: number, decimals: number): string => String(Number(length.toFixed(decimals)));

/** Every length a rule allows, in order, as text: the list a job API checks a sent length against. */
export const lengthsOf = ({ min = 0, max, decimals }: LengthRule): string[] => {
  const step = 10 ** decimals;
  return Array.from({ length: Math.round((max - min) * step) + 1 }, (_, i) => lengthText(min + i / step, decimals));
};
