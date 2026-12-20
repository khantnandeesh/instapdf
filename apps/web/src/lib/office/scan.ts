/**
 * "Is this PDF a scan?" (spec §1 "Scanned pages"): asked by the tool page as soon as a file is in,
 * so it must be cheap. Only pdf.js is used (no engine, no converter code): the first pages are
 * read, and the file is a scan when none of them has text and each has a picture over the page.
 */
import { openPdf } from "@/lib/pdf/pdfjs";
import { readGraphics, type OperatorList, type OpsTable } from "./page-graphics";

/** How many pages are looked at. */
const SAMPLE = 3;

type ScanPage = {
  getViewport(o: { scale: number }): { width: number; height: number; transform: number[] };
  getOperatorList(): Promise<OperatorList>;
  getTextContent(): Promise<{ items: unknown[] }>;
};

/** One page: no text, and one picture over most of it. */
export async function pageLooksScanned(page: ScanPage, OPS: OpsTable): Promise<boolean> {
  const text = await page.getTextContent();
  if (text.items.some((i) => typeof (i as { str?: unknown }).str === "string" && (i as { str: string }).str.trim())) return false;
  const viewport = page.getViewport({ scale: 1 });
  const { placements } = readGraphics(await page.getOperatorList(), OPS, viewport.transform, viewport);
  const area = viewport.width * viewport.height;
  return placements.some((p) => (p.box.x1 - p.box.x0) * (p.box.y1 - p.box.y0) >= 0.7 * area);
}

/** True when the PDF's first pages are all scans. A file that cannot be opened is not called a scan: converting it says what is wrong. */
export async function looksScanned(source: Blob, password?: string): Promise<boolean> {
  const opened = await openPdf(new Uint8Array(await source.arrayBuffer()), password);
  if (!opened.ok) return false;
  const { doc, task } = opened.pdf;
  try {
    const { OPS } = await (await import("@/lib/pdf/pdfjs")).loadPdfjs();
    for (let i = 1; i <= Math.min(SAMPLE, doc.numPages); i++) {
      const page = await doc.getPage(i);
      try {
        if (!(await pageLooksScanned(page as unknown as ScanPage, OPS as unknown as OpsTable))) return false;
      } finally {
        page.cleanup();
      }
    }
    return doc.numPages > 0;
  } catch {
    return false;
  } finally {
    void task.destroy();
  }
}
