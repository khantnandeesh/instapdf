/**
 * PDF to PowerPoint (spec docs/specs/f14-pdf-to-office.md §5): each PDF becomes a .pptx, in this tab,
 * one slide per page. This file is the tool page's only way in; the conversion's page side is
 * office-run.ts, which PDF to Word shares. The tool has no options.
 */
import type { ToolOutput } from "@/components/tool-flow/types";
import { convertPdfs, warmConverter, type OfficeSource } from "./office-run";
import { PPTX_MIME } from "./pptx-mime";

export type { OfficeSource };
export { PPTX_MIME };
export type PowerPointOptions = Record<string, never>;

/** Starts the worker and pdf.js's picture worker ahead of the run (the tool page calls it when a file is picked). */
export const warmPowerPoint = warmConverter;

/** One .pptx per PDF; several come as one ZIP. Throws the shared USER_ERROR messages for files it cannot convert. */
export function pdfsToPowerPoint(sources: readonly OfficeSource[], _options: PowerPointOptions, signal: AbortSignal, onProgress: (fraction: number) => void): Promise<ToolOutput> {
  return convertPdfs(
    sources,
    // A slide is its page as it looked: the backdrops are those of "Same as the PDF".
    { write: { op: "powerpoint" }, kind: "powerpoint", layout: "exact", extension: ".pptx", mime: PPTX_MIME, zipName: "berrypdf-powerpoint.zip", app: "PowerPoint", maxInches: 56, noun: ["presentation", "presentations"] },
    signal,
    onProgress,
  );
}
