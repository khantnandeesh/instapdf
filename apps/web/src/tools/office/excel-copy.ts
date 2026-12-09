/** PDF to Excel's choices (spec F14 PDF to Office §6 Options). Our own wording. Apart from copy.ts, so the other two pages do not carry it. */
export const excelCopy = {
  content: "Content",
  contents: {
    tables: { label: "Tables only", title: "Only what is laid out as a table" },
    page: { label: "Whole page", title: "Every line of the page, in the columns its text stands in" },
  },
  sheets: "Sheets",
  sheetsOf: { "per-table": "One per table", "per-page": "One per page", one: "One sheet" },
  format: "Format",
  formats: { xlsx: "Excel", csv: "CSV" },
  /** The main button when the files will be CSV; the tool's own action label otherwise. */
  toCsv: "Convert to CSV",
};
