/**
 * The page selection behind Extract (picked pages) and Delete (marked pages): spec F4/F5 §0a.2,
 * §0a.3, §3a, AC-402 to AC-408, AC-543. Pure functions over an immutable state, unit tested;
 * `usePageSelection` wraps them for the tools.
 *
 * - Clicks change one file; typing in the shared field applies to every file (§3a).
 * - The field follows the grid: after a grid change it shows the canonical list, or is emptied
 *   with the "Differs per file" placeholder when no single list gives every file its pages.
 * - Page indexes are 0-based; the field's text is 1-based.
 */
import { canonicalPageSet, formatPages, parsePageRanges, selectedPages, validatePageRanges, type RangeError } from "@/lib/page-ranges";

import { noPageMatches, rangeErrorText } from "./range-errors";

export { rangeErrorText };

export type SelFile = { id: string; name: string; pageCount: number };
export type PageSets = Record<string, number[]>;
export type QuickPick = "odd" | "even" | "custom";

export type SelectionState = {
  /** Selected pages per file id (0-based, ascending). */
  sets: PageSets;
  /** The range field's text. */
  text: string;
  /** The files' selections can't be written as one list: the field is empty and says so. */
  differs: boolean;
  /** The tile Shift+click and Shift+Space extend from. */
  anchor: { fileId: string; index: number } | null;
  /** Extract's quick pick: odd or even until the next click or edit. */
  pick: QuickPick;
  /**
   * The list as it was asked for ("odd", "2-", "last"), while the selection is still that list. With one
   * file the field shows it as numbers; a file added later still reads the words against its own length.
   */
  source?: string;
};

export const emptySelection = (): SelectionState => ({ sets: {}, text: "", differs: false, anchor: null, pick: "custom" });

const counts = (files: readonly SelFile[]) => files.map((f) => f.pageCount);
const same = (a: readonly number[] = [], b: readonly number[] = []) => a.length === b.length && a.every((v, i) => v === b[i]);
const allPages = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Selected pages per file for a parsed list (every file reads it against its own length). */
function setsFor(text: string, files: readonly SelFile[]): PageSets | null {
  const parsed = validatePageRanges(text, counts(files));
  if (!parsed.ok) return null;
  return Object.fromEntries(files.map((f) => [f.id, selectedPages(parsed.items, f.pageCount)]));
}

/**
 * The field's text for these sets: one list that gives every file exactly its pages, or
 * `differs` when there is none. One file: its canonical list.
 */
export function textForSets(sets: PageSets, files: readonly SelFile[]): { text: string; differs: boolean } {
  if (files.length <= 1) return { text: formatPages(sets[files[0]?.id] ?? []), differs: false };
  if (files.every((f) => !(sets[f.id]?.length ?? 0))) return { text: "", differs: false };
  const candidates = [...new Set(files.map((f) => formatPages(sets[f.id] ?? [])))];
  // Whole files read best as a keyword-free open list ("1-12" gives a 3-page file all of its pages too).
  if (files.every((f) => (sets[f.id]?.length ?? 0) === f.pageCount)) candidates.unshift(`1-${Math.max(...counts(files))}`);
  for (const text of candidates) {
    if (!text) continue;
    const parsed = parsePageRanges(text);
    if (!parsed.ok) continue;
    if (files.every((f) => same(selectedPages(parsed.items, f.pageCount), sets[f.id]))) return { text, differs: false };
  }
  return { text: "", differs: true };
}

function fromGrid(state: SelectionState, sets: PageSets, files: readonly SelFile[], anchor: SelectionState["anchor"]): SelectionState {
  return { ...state, sets, ...textForSets(sets, files), anchor, pick: "custom", source: undefined };
}

/** Typing in the field: applies to every file when it parses; an invalid text keeps the tiles as they were. */
export function typeText(state: SelectionState, text: string, files: readonly SelFile[]): SelectionState {
  const sets = setsFor(text, files);
  return { ...state, text, differs: false, pick: "custom", sets: sets ?? state.sets, source: text };
}

/** The error the field shows for its text, if any (empty text is fine). */
export function fieldError(text: string, files: readonly SelFile[]): RangeError | null {
  const parsed = validatePageRanges(text, counts(files));
  return parsed.ok ? null : parsed.error;
}

/** On blur: the canonical form (AC-402, AC-455); open ranges and keywords stay with several files. */
export function blurText(state: SelectionState, files: readonly SelFile[]): SelectionState {
  // Only spaces is no list: the field is emptied, so its placeholder and the choice say the same.
  if (state.text && !state.text.trim()) return { ...state, text: "", source: undefined };
  if (state.differs || !state.text.trim() || fieldError(state.text, files)) return state;
  return { ...state, text: canonicalPageSet(state.text, counts(files)) };
}

/** A click (or Space, Enter, Ctrl/Cmd+click) on one tile: toggles that page of that file only. */
export function togglePage(state: SelectionState, files: readonly SelFile[], fileId: string, index: number): SelectionState {
  const cur = state.sets[fileId] ?? [];
  const next = cur.includes(index) ? cur.filter((i) => i !== index) : [...cur, index].sort((a, b) => a - b);
  return fromGrid(state, { ...state.sets, [fileId]: next }, files, { fileId, index });
}

/**
 * Shift+click or Shift+Space: every page from the anchor to this one takes the anchor's state
 * (picked or not). Without an anchor in the same file it is a plain toggle.
 */
export function extendTo(state: SelectionState, files: readonly SelFile[], fileId: string, index: number): SelectionState {
  const a = state.anchor;
  if (!a || a.fileId !== fileId) return togglePage(state, files, fileId, index);
  const on = (state.sets[fileId] ?? []).includes(a.index);
  const [from, to] = a.index <= index ? [a.index, index] : [index, a.index];
  const set = new Set(state.sets[fileId] ?? []);
  for (let i = from; i <= to; i++) {
    if (on) set.add(i);
    else set.delete(i);
  }
  return fromGrid(state, { ...state.sets, [fileId]: [...set].sort((x, y) => x - y) }, files, { fileId, index });
}

/** Clear × and Escape in the grid (AC-406). */
export const clearSelection = (state: SelectionState): SelectionState => ({ ...state, sets: {}, text: "", differs: false, anchor: null, pick: "custom", source: undefined });

/** Ctrl/Cmd+A in Extract's grid: every page of every file. */
export function selectAll(state: SelectionState, files: readonly SelFile[]): SelectionState {
  return fromGrid(state, Object.fromEntries(files.map((f) => [f.id, allPages(f.pageCount)])), files, state.anchor);
}

/** Extract's Odd / Even quick pick: selects them and writes them into the field (AC-452, AC-453). */
export function quickPick(state: SelectionState, files: readonly SelFile[], pick: "odd" | "even"): SelectionState {
  const text = canonicalPageSet(pick, counts(files));
  return { ...state, sets: setsFor(pick, files) ?? {}, text, differs: false, anchor: null, pick, source: pick };
}

/**
 * After files are added or removed: removed files drop out; a new file takes the list as it was asked
 * for (so Odd, `last` and `2-` mean its own pages, not the numbers they came to in the files before it),
 * else the field's list, else nothing. The field then shows the list for the files there are now.
 */
export function syncFiles(state: SelectionState, files: readonly SelFile[]): SelectionState {
  const asked = state.source?.trim() ? state.source : !state.differs && state.text.trim() ? state.text : "";
  const fromText = asked ? setsFor(asked, files) : null;
  const sets: PageSets = {};
  let changed = Object.keys(state.sets).some((id) => !files.some((f) => f.id === id));
  for (const f of files) {
    const have = state.sets[f.id];
    if (have) sets[f.id] = have.filter((i) => i < f.pageCount);
    else {
      sets[f.id] = fromText?.[f.id] ?? [];
      changed = true;
    }
  }
  if (!changed) return state;
  const anchor = state.anchor && files.some((f) => f.id === state.anchor!.fileId) ? state.anchor : null;
  // The field is rewritten only when it shows a list already made canonical (blur, Odd, Even), never text still being typed.
  return { ...state, sets, anchor, ...(state.source?.trim() && fromText && state.text !== state.source ? { text: canonicalPageSet(state.source, counts(files)) } : {}) };
}

/** Total selected pages over every file. */
export const selectedCount = (state: SelectionState, files: readonly SelFile[]) => files.reduce((n, f) => n + (state.sets[f.id]?.length ?? 0), 0);

/**
 * What the tools read off a selection, in one place (the hook works none of it out itself):
 * - `narrowed`: the choice asks for some pages, not all: pages are picked, or the list says something.
 *   A list that picks no page (Even in a one-page file, a typo) is still a choice.
 * - `problem`: why a narrowed choice cannot run as it stands (the list's error, or no page matches),
 *   so it is never run as "every page".
 * - `empty`, `full`: files with nothing selected (Extract skips them) and with every page selected
 *   (Delete can't run).
 */
export function facts<F extends SelFile>(state: SelectionState, files: readonly F[]) {
  const error = fieldError(state.text, files);
  const errorText = error ? rangeErrorText(error, counts(files)) : null;
  const count = selectedCount(state, files);
  const narrowed = count > 0 || !!state.text.trim();
  return {
    error,
    errorText,
    count,
    narrowed,
    problem: errorText ?? (narrowed && !count ? noPageMatches : null),
    empty: files.filter((f) => !(state.sets[f.id]?.length ?? 0)),
    full: files.filter((f) => (state.sets[f.id]?.length ?? 0) >= f.pageCount),
  };
}

export const isSelected = (state: SelectionState, fileId: string, index: number) => (state.sets[fileId] ?? []).includes(index);
