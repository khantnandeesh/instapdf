/**
 * HTML to PDF's options (spec f14-html-to-pdf.md §1, §2, §4.1) and the values each may take, the default
 * first where one list says it (the lengths run in order; their defaults are named below).
 * One list for the options panel and for the job API's check; the worker has the same values
 * (services/worker/app/converters/html.py) and takes its default for anything else. Never in the page's
 * first load: the row's three fields are html-row-options.ts.
 */
import { lengthsOf, type LengthRule } from "@/lib/units/length-text";
import { HTML_ROW_OPTIONS } from "./html-row-options";

/** What each typed length may be (spec §4.2, §4.1 "Screen width"): millimetres with one decimal, inches with two, whole pixels. */
export const HTML_LENGTHS = {
  marginMm: { max: 50, decimals: 1 },
  marginIn: { max: 2, decimals: 2 },
  widthPx: { min: 320, max: 3840, decimals: 0 },
} as const satisfies Record<string, LengthRule>;

/**
 * The languages a web address can be asked for in (spec §4.1 "Language"): the default first, then by tag.
 * The renderer has the same tags in its own table; no text of a visitor's reaches its command line.
 */
export const HTML_LANGUAGES = [
  "en-US",
  ..."ar am bg bn ca cs da de de-CH el en-AU en-CA en-GB en-IN es es-419 et fa fi fil fr fr-CA gu he hi hr hu id it ja kn ko lt lv ml mr ms nb ne nl pa pl pt-BR pt-PT ro ru si sk sl sr sv sw ta te th tr uk ur vi zh-CN zh-TW".split(" "),
] as const;

export const HTML_PAGE_OPTIONS = {
  ...HTML_ROW_OPTIONS,
  /** With `margin: custom`: the unit, and the length in it as text in the canonical form ("2.5", "0.25"). Only the unit's own length is read. */
  marginUnit: ["mm", "in"],
  marginMm: lengthsOf(HTML_LENGTHS.marginMm),
  marginIn: lengthsOf(HTML_LENGTHS.marginIn),
  styles: ["print", "screen"],
  pages: ["paged", "long"],
  /** The width the page is laid out at, in CSS pixels; `widthPx` ("320" to "3840") is read only with `custom`. */
  width: ["auto", "390", "768", "1280", "1920", "custom"],
  widthPx: lengthsOf(HTML_LENGTHS.widthPx),
  // Read only for a job made from a web address (`HTML_ADDRESS_OPTIONS`).
  lang: HTML_LANGUAGES,
  notices: ["skip", "show"],
  stamp: ["off", "on"],
} as const;

/** The options only a web address has: sent only with `address`, and dropped from a file's job by the job API without a refusal. `day` goes with `stamp: on` (spec §4.1 "Address and date"). */
export const HTML_ADDRESS_OPTIONS = ["lang", "notices", "stamp", "day"] as const;
/** The visitor's own calendar day, `YYYY-MM-DD`, printed with the address when `stamp` is `on`: not a listed value, so the job API has its own rule for it (jobs.ts `dayFor`). */
export const HTML_DAY_OPTION = { name: "day", with: ["stamp", "on"] } as const;

export type HtmlPageOptions = { [K in keyof typeof HTML_PAGE_OPTIONS]: (typeof HTML_PAGE_OPTIONS)[K][number] };

export const HTML_PAGE_DEFAULTS = { ...Object.fromEntries(Object.entries(HTML_PAGE_OPTIONS).map(([key, values]) => [key, values[0]])), marginMm: "10", marginIn: "0.39", widthPx: "1280" } as HtmlPageOptions;
