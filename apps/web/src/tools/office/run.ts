/**
 * The PDF to Office tools' code beyond the page, as one lazy part for the three of them: each converter's
 * way in (thin: the work is the worker's), the scan check, and what the page does with a file once it is
 * in (work.ts), fetched together when a file is picked. One part, not one per tool: every lazy part is
 * one more entry in every page's chunk table.
 */
export { pdfsToWord, warmWord } from "@/lib/office/word";
export { pdfsToPowerPoint, warmPowerPoint } from "@/lib/office/powerpoint";
export { pdfsToExcel, warmExcel } from "@/lib/office/excel";
export { looksScanned } from "@/lib/office/scan";
export { convertWith, nameScans } from "./work";
