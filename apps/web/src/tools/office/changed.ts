import type { OfficeChoice } from "./kind";

/** How many of these choices are off their first value: the count on the More options button (OfficeMore). */
export const changedCount = (choices: [string, OfficeChoice][], value: Record<string, string>) => choices.filter(([key, c]) => value[key] !== c.initial).length;
