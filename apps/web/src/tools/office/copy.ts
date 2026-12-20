/** PDF to Office copy (spec F14 PDF to Office §1). Our own wording. Excel's own words are in excel-copy.ts. */
export const officeCopy = {
  layout: "Layout",
  layouts: {
    exact: { label: "Same as the PDF", title: "Every page as it looks, with the text in boxes at its place" },
    flow: { label: "Flowing text", title: "One continuous document that is easy to rewrite" },
  },
  /** Said as soon as a scan is in, before any converting; with several files in, the file is named. */
  scan: (name?: string) => `${name ?? "This PDF"} is a scan. Run OCR first to get text you can edit.`,
};
