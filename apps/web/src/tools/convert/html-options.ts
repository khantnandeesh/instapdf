/**
 * HTML to PDF's options (spec f14-html-to-pdf.md §1) and the values each may take, the default first.
 * One list for the page's controls and for the job API's check; the worker has the same values
 * (services/worker/app/converters/html.py) and takes its default for anything else.
 */
export const HTML_PAGE_OPTIONS = {
  size: ["a4", "letter", "a3", "legal"],
  orientation: ["portrait", "landscape"],
  margin: ["small", "none", "large"],
} as const;

export type HtmlPageOptions = { [K in keyof typeof HTML_PAGE_OPTIONS]: (typeof HTML_PAGE_OPTIONS)[K][number] };

export const HTML_PAGE_DEFAULTS = Object.fromEntries(Object.entries(HTML_PAGE_OPTIONS).map(([key, values]) => [key, values[0]])) as HtmlPageOptions;
