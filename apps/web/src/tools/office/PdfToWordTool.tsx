"use client";
import type { WordLayout } from "@/lib/office/word";
import { flowTool } from "@/tools/registry";
import { officeCopy as c } from "./copy";
import type { OfficeKind } from "./kind";
import { OfficeTool } from "./OfficeTool";

const run = () => import("./word-run");

/** PDF to Word (spec F14 PDF to Office §1): each PDF becomes a .docx in this tab, in one of two layouts. */
export const wordKind: OfficeKind<{ layout: WordLayout }> = {
  tool: flowTool("pdf-to-word"),
  choices: { layout: { label: c.layout, options: (["exact", "flow"] as const).map((value) => ({ value, ...c.layouts[value] })), initial: "exact" } },
  warm: () => void run().then((m) => m.warmWord(), () => {}),
  convert: async (files, options, signal, onProgress) =>
    (await run()).pdfsToWord(
      files.map((f) => ({ name: f.name, source: f.source, password: f.password })),
      options,
      signal,
      onProgress,
    ),
  scanned: async (f) => (await run()).looksScanned(f.source, f.password),
};

export function PdfToWordTool() {
  return <OfficeTool kind={wordKind} />;
}
