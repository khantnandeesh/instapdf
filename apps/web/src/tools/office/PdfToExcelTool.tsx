"use client";
import type { ExcelOptions } from "@/lib/office/excel";
import { excelCopy as c } from "./excel-copy";
import { officeKind } from "./kind";
import { OfficeMore } from "./OfficeMore";
import { OfficeTool } from "./OfficeTool";

const labelled = <V extends string>(labels: Record<V, string>) => (Object.keys(labels) as V[]).map((value) => ({ value, label: labels[value] }));

/**
 * PDF to Excel (spec F14 PDF to Office §6): the tables of each PDF become a workbook, or a .csv per sheet,
 * in this tab. Content is the row's tabs; Sheets and Format are one press away, behind More options (§6 UI):
 * two sets of tabs do not fit a phone's bar, and the main button names the format ("Convert to CSV").
 */
export const excelKind = officeKind<ExcelOptions>(
  "pdf-to-excel",
  {
    content: { label: c.content, options: (["tables", "page"] as const).map((value) => ({ value, ...c.contents[value] })), initial: "tables" },
    sheets: { label: c.sheets, options: labelled(c.sheetsOf), initial: "per-table", more: true },
    format: { label: c.format, options: labelled(c.formats), initial: "xlsx", more: true },
  },
  (part) => ({ convert: part.pdfsToExcel, warm: part.warmExcel }),
  { More: OfficeMore, action: (o) => (o.format === "csv" ? c.toCsv : undefined) },
);

export function PdfToExcelTool() {
  return <OfficeTool kind={excelKind} />;
}
