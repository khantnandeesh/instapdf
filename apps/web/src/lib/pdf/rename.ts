/**
 * Rename by content (spec F10 §5): a file's new name is made from text found in up to three areas of its pages.
 * Pure: the tool reads the text, this fills the pattern and keeps every name safe and different.
 */
import { baseName, customName, uniqueNames } from "./naming";

export const RENAME_PATTERN = "{text}";
/** The most of the found text a name takes: a whole paragraph caught by a wide box is not a name. */
export const MAX_TEXT = 100;

/** The most text areas a name is built from: {text} is the first, {text2} and {text3} the others. */
export const MAX_AREAS = 3;
const TOKEN = /\{(text[23]?|name|n)\}/gi;
const TEXT_TOKEN = /\{text([23]?)\}/gi;
/** The token that stands for the text of area `i` (0-based). */
export const textToken = (i: number) => (i ? `{text${i + 1}}` : "{text}");

/** Characters that take no room or turn the reading direction: two names must not look the same and differ, or read backwards. */
const UNSEEN = /[\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

/** The found text as it goes into a name: one line, no unseen characters, cut at a word (never inside a character) where it is too long. */
export function nameText(text: string): string {
  const chars = Array.from(text.replace(UNSEEN, "").replace(/\s+/g, " ").trim());
  if (chars.length <= MAX_TEXT) return chars.join("");
  const cut = chars.slice(0, MAX_TEXT).join("");
  const space = cut.lastIndexOf(" ");
  return (space > cut.length / 2 ? cut.slice(0, space) : cut).trim();
}

/**
 * The new name of one file, or null when it keeps its old one: the pattern asks for text and none of
 * the areas it names had any, or nothing usable is left. `text` is one area's text or one per area.
 */
export function renamedName(pattern: string, file: { name: string; text: string | readonly string[] }, n: number): string | null {
  const texts = (typeof file.text === "string" ? [file.text] : file.text).map(nameText);
  const asked = pattern.trim() || RENAME_PATTERN;
  const wanted = Array.from(asked.matchAll(TEXT_TOKEN), (m) => (m[1] ? Number(m[1]) - 1 : 0));
  if (wanted.length && !wanted.some((i) => texts[i])) return null;
  const values: Record<string, string> = { text: texts[0] ?? "", text2: texts[1] ?? "", text3: texts[2] ?? "", name: baseName(file.name), n: String(n) };
  // An area with no text leaves no double space behind.
  return customName(asked.replace(TOKEN, (_, key: string) => values[key.toLowerCase()]).replace(/\s+/g, " ").trim());
}

/** Every file's name after the rename (each different from the others), and which files kept their old name. */
export function renameAll(files: readonly { name: string; text: string | readonly string[] }[], pattern: string): { names: string[]; kept: number[] } {
  const kept: number[] = [];
  const names = files.map((f, i) => {
    const next = renamedName(pattern, f, i + 1);
    if (next === null) kept.push(i);
    return next ?? f.name;
  });
  return { names: uniqueNames(names), kept };
}
