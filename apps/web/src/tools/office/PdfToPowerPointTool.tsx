"use client";
import { officeKind } from "./kind";
import { OfficeTool } from "./OfficeTool";

/** PDF to PowerPoint (spec F14 PDF to Office §5): each PDF becomes a .pptx in this tab, a slide per page. Nothing to choose. */
export const powerPointKind = officeKind<Record<never, never>>("pdf-to-ppt", {}, (part) => ({ convert: part.pdfsToPowerPoint, warm: part.warmPowerPoint }));

export function PdfToPowerPointTool() {
  return <OfficeTool kind={powerPointKind} />;
}
