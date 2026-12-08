"use client";
import type { WordLayout } from "@/lib/office/word";
import { flowTool } from "@/tools/registry";
import { officeCopy as c } from "./copy";
import { OfficeTool, type OfficeKind } from "./OfficeTool";

const run = () => import("./word-run");

/** PDF to Word (spec F14 PDF to Office §1): each PDF becomes a .docx in this tab, in one of two layouts. */
export const wordKind: OfficeKind<WordLayout> = {
  tool: flowTool("pdf-to-word"),
  choice: { label: c.layout, options: (["exact", "flow"] as const).map((value) => ({ value, ...c.layouts[value] })) },
  initial: "exact",
  warm: () => void run().then((m) => m.warmWord(), () => {}),
  convert: async (files, layout, signal, onProgress) =>
    (await run()).pdfsToWord(
      files.map((f) => ({ name: f.name, source: f.source, password: f.password })),
      { layout },
      signal,
      onProgress,
    ),
  scanned: async (f) => (await run()).looksScanned(f.source, f.password),
};

export function PdfToWordTool() {
  return <OfficeTool kind={wordKind} />;
}
