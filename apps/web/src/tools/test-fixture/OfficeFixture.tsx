"use client";
/**
 * Test-only PDF to Word page (F14 AC-1912 to AC-1914): the real page's component and options with a
 * stand-in converter and scan check, so the page's own wiring (the layout passed on, the result card, the
 * scan notice and its hand-over) is tested apart from the converter in `lib/office`. Its route answers
 * 404 unless the server runs with IP_TEST_FIXTURES=1 (middleware.ts).
 */
import { baseName } from "@/lib/pdf/naming";
import { OfficeTool, type OfficeKind } from "@/tools/office/OfficeTool";
import { wordKind } from "@/tools/office/PdfToWordTool";

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document" as const;
const text = (t: string) => new TextEncoder().encode(t);

const standIn: OfficeKind<"exact" | "flow"> = {
  ...wordKind,
  warm: () => {},
  // A file named like a scan is one.
  scanned: async (f) => /^scan/i.test(f.name),
  // A ZIP shaped like a .docx whose body says what the page asked for: the file, its pages, the layout, a password or none.
  convert: async (files, layout, signal, onProgress) => {
    const { createZipWriter } = await import("@/lib/pdf/zip");
    const made = files.map((f, i) => {
      const zip = createZipWriter();
      zip.add("[Content_Types].xml", text('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'));
      zip.add("word/document.xml", text(`<?xml version="1.0"?><document><p>${f.name}|${f.pageCount} pages|layout=${layout}|password=${f.password ? "given" : "none"}</p></document>`));
      onProgress((i + 1) / files.length);
      return { name: `${baseName(f.name)}.docx`, blob: new Blob([zip.finish()], { type: DOCX }), pageCount: f.pageCount };
    });
    if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    if (made.length === 1) return { name: made[0].name, type: DOCX, blob: made[0].blob, size: made[0].blob.size, pageCount: made[0].pageCount, wasEncrypted: false };
    const zip = createZipWriter();
    for (const m of made) zip.add(m.name, new Uint8Array(await m.blob.arrayBuffer()));
    const blob = zip.finish();
    return { name: "berrypdf-word.zip", type: "application/zip", blob, size: blob.size, lead: `${made.length} documents`, entries: made.map((m) => ({ name: m.name, pageCount: m.pageCount })), wasEncrypted: false };
  },
};

export function OfficeFixture() {
  return <OfficeTool kind={standIn} />;
}
