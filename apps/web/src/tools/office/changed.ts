import type { OfficeChoice } from "./kind";

/**
 * How many of these choices are off their first value: the count on the More options button (OfficeMore).
 * Apart from kind.ts, which every PDF to Office page loads: only a page with More options counts.
 */
export const changedCount = (choices: [string, OfficeChoice][], value: Record<string, string>) => choices.filter(([key, c]) => value[key] !== c.initial).length;
