"use client";
import type { WordLayout } from "@/lib/office/word";
import { officeCopy as c } from "./copy";
import { officeKind } from "./kind";
import { OfficeTool } from "./OfficeTool";

/** PDF to Word (spec F14 PDF to Office §1): each PDF becomes a .docx in this tab, in one of two layouts. */
export const wordKind = officeKind<{ layout: WordLayout }>(
  "pdf-to-word",
  { layout: { label: c.layout, options: (["exact", "flow"] as const).map((value) => ({ value, ...c.layouts[value] })), initial: "exact" } },
  (part) => ({ convert: part.pdfsToWord, warm: part.warmWord }),
);

export function PdfToWordTool() {
  return <OfficeTool kind={wordKind} />;
}
