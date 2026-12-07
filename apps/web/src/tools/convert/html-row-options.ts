/**
 * The three of HTML to PDF's options that have a field in the top row, and so are in the page's first
 * load: the values each may take, the default first. The whole list, these among them, is html-options.ts
 * (the job API's check and the options panel, neither of them in first load).
 */
export const HTML_ROW_OPTIONS = {
  size: ["a4", "letter", "a3", "a2", "legal"],
  orientation: ["portrait", "landscape", "auto"],
  margin: ["small", "none", "large", "custom"],
} as const;
