"use client";
/**
 * Test-only PDF to Office pages (F14 AC-1912 to AC-1914, AC-1970 to AC-1977): each real page's component
 * and options with a stand-in converter and scan check, so the page's own wiring (the options passed on,
 * the result card, the scan notice and its hand-over) is tested apart from the converters in `lib/office`.
 * The routes answer 404 unless the server runs with IP_TEST_FIXTURES=1 (middleware.ts).
 */
import { DOCX_MIME } from "@/lib/office/docx-mime";
import { PPTX_MIME } from "@/lib/office/pptx-mime";
import { CSV_MIME, XLSX_MIME } from "@/lib/office/xlsx-mime";
import { baseName } from "@/lib/pdf/naming";
import type { ToolOutput } from "@/components/tool-flow/types";
import type { OfficeKind } from "@/tools/office/kind";
import { OfficeTool } from "@/tools/office/OfficeTool";
import { excelKind } from "@/tools/office/PdfToExcelTool";
import { powerPointKind } from "@/tools/office/PdfToPowerPointTool";
import { wordKind } from "@/tools/office/PdfToWordTool";

const text = (t: string) => new TextEncoder().encode(t);

/** What a stand-in hands out: the file's ending and type, the part that holds its words, and the ZIP of several. */
type Shape = { extension: string; mime: ToolOutput["type"]; part: string; zip: string; noun: string };

/**
 * The kind with a stand-in in place of its converter. One file is a ZIP shaped like the Office file (a CSV
 * is plain text) whose body says what the page asked for: the file, its pages, each option and a password
 * or none. Several come as one ZIP.
 */
function standIn<O extends Record<string, string>>(kind: OfficeKind<O>, shapeOf: (options: O) => Shape): OfficeKind<O> {
  return {
    ...kind,
    warm: () => {},
    // A file named like a scan is one.
    scanned: async (f) => /^scan/i.test(f.name),
    convert: async (files, options, signal, onProgress) => {
      const { createZipWriter } = await import("@/lib/pdf/zip");
      const shape = shapeOf(options);
      const made = files.map((f, i) => {
        const asked = [f.name, `${f.pageCount} pages`, ...Object.entries(options).map(([key, value]) => `${key}=${value}`), `password=${f.password ? "given" : "none"}`].join("|");
        const zip = createZipWriter();
        zip.add("[Content_Types].xml", text('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'));
        zip.add(shape.part, text(`<?xml version="1.0"?><document><p>${asked}</p></document>`));
        onProgress((i + 1) / files.length);
        return { name: `${baseName(f.name)}${shape.extension}`, blob: shape.mime === CSV_MIME ? new Blob([asked], { type: CSV_MIME }) : new Blob([zip.finish()], { type: shape.mime }), pageCount: f.pageCount };
      });
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
      if (made.length === 1) return { name: made[0].name, type: shape.mime, blob: made[0].blob, size: made[0].blob.size, pageCount: made[0].pageCount, wasEncrypted: false };
      const zip = createZipWriter();
      for (const m of made) zip.add(m.name, new Uint8Array(await m.blob.arrayBuffer()));
      const blob = zip.finish();
      return { name: shape.zip, type: "application/zip", blob, size: blob.size, lead: `${made.length} ${shape.noun}`, entries: made.map((m) => ({ name: m.name, pageCount: m.pageCount })), wasEncrypted: false };
    },
  };
}

const word = standIn(wordKind, () => ({ extension: ".docx", mime: DOCX_MIME, part: "word/document.xml", zip: "berrypdf-word.zip", noun: "documents" }));
const powerPoint = standIn(powerPointKind, () => ({ extension: ".pptx", mime: PPTX_MIME, part: "ppt/slides/slide1.xml", zip: "berrypdf-powerpoint.zip", noun: "presentations" }));
const excel = standIn(excelKind, ({ format }) => ({ extension: `.${format}`, mime: format === "csv" ? CSV_MIME : XLSX_MIME, part: "xl/worksheets/sheet1.xml", zip: "berrypdf-excel.zip", noun: "workbooks" }));

export const OfficeFixture = () => <OfficeTool kind={word} />;
export const PowerPointFixture = () => <OfficeTool kind={powerPoint} />;
export const ExcelFixture = () => <OfficeTool kind={excel} />;
