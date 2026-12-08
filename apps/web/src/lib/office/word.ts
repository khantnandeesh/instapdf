/**
 * PDF to Word (spec docs/specs/f14-pdf-to-office.md §1 to §3): each PDF becomes a .docx, in this tab.
 * This file is the tool page's only way in; the reading, structure and writers sit beside it.
 */
import type { ToolOutput } from "@/components/tool-flow/types";

/** "exact": each page as it looked, text in boxes at their place. "flow": one continuous, easily edited document. */
export type WordLayout = "exact" | "flow";
export type WordOptions = { layout: WordLayout };
export type OfficeSource = { name: string; source: Blob; password?: string };

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** One .docx per PDF; several come as one ZIP. Throws the shared USER_ERROR messages for files it cannot convert. */
export async function pdfsToWord(
  _sources: readonly OfficeSource[],
  _options: WordOptions,
  _signal: AbortSignal,
  _onProgress: (fraction: number) => void,
): Promise<ToolOutput> {
  throw new Error("not built yet");
}
