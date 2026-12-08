/**
 * PDF to Word (spec docs/specs/f14-pdf-to-office.md §1 to §3): each PDF becomes a .docx, in this tab.
 * This file is the tool page's only way in; the conversion's page side is office-run.ts, which
 * PDF to PowerPoint shares, and the reading, structure and writers sit beside it.
 */
import type { ToolOutput } from "@/components/tool-flow/types";
import type { WordLayout } from "./docx";
import { DOCX_MIME } from "./docx-mime";
import { convertPdfs, warmConverter, type OfficeSource } from "./office-run";

export type { OfficeSource, WordLayout };
export { DOCX_MIME };
/** "exact": each page as it looked, text in boxes at their place. "flow": one continuous, easily edited document. */
export type WordOptions = { layout: WordLayout };

/** Starts the worker and pdf.js's picture worker ahead of the run (the tool page calls it when a file is picked). */
export const warmWord = warmConverter;

/** One .docx per PDF; several come as one ZIP. Throws the shared USER_ERROR messages for files it cannot convert. */
export function pdfsToWord(sources: readonly OfficeSource[], options: WordOptions, signal: AbortSignal, onProgress: (fraction: number) => void): Promise<ToolOutput> {
  return convertPdfs(
    sources,
    { write: { op: "word", layout: options.layout }, kind: "word", layout: options.layout, extension: ".docx", mime: DOCX_MIME, zipName: "berrypdf-word.zip", app: "Word", maxInches: 22, noun: ["document", "documents"], retry: "Try the other layout." },
    signal,
    onProgress,
  );
}
