import { PDFDocument } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { findAll } from "./package";
import { pdfToDocx, readPdf } from "./node-read";
import type { OpsTable } from "./page-graphics";
import type { Media } from "./page-model";
import { encodePng } from "./png";
import { pageLooksScanned } from "./scan";
import { child, fixture, openDocx } from "./test-model";

const SCAN = "tests/parity/forms/scan-form.pdf";
/** Stands in for the browser's canvas: a small white picture for each page that asks for a backdrop. */
const whiteBackdrops = async (_pdf: Uint8Array, pages: number[]) => new Map<number, Media>(pages.map((p) => [p, { bytes: encodePng(new Uint8Array(4 * 4 * 4).fill(255), 4, 4), mime: "image/png", width: 4, height: 4 }]));

async function firstPage(bytes: Uint8Array) {
  const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: bytes.slice(), verbosity: 0, isOffscreenCanvasSupported: false, isImageDecoderSupported: false });
  const pdf = await task.promise;
  return { page: await pdf.getPage(1), OPS: OPS as unknown as OpsTable, close: () => task.destroy() };
}

describe("one PDF to a document (spec f14-pdf-to-office.md §1 to §3)", () => {
  it.each(["exact", "flow"] as const)("writes a scanned page as its picture, says so, and passes the read-back, %s layout (spec §1 Scanned pages; AC-1908, AC-1911)", async (layout) => {
    const r = await pdfToDocx(fixture(SCAN), layout);
    expect(r.check).toEqual({ ok: true });
    expect(r.pageCount).toBe(1);
    expect(r.scanPages).toBe(1);
    const d = openDocx(r.bytes);
    expect(findAll(d.document, "a:blip", d.skip)).toHaveLength(1);
    expect(d.textOf(d.document).trim()).toBe("");
    // The picture keeps the page's shape.
    const extent = findAll(d.document, "wp:extent", d.skip)[0].attrs;
    const size = child(findAll(d.document, "w:sectPr")[0], "w:pgSz")!.attrs;
    expect(Number(extent.cx) / Number(extent.cy)).toBeCloseTo(Number(size["w:w"]) / Number(size["w:h"]), 1);
  });

  it("tells a scan from a page of text before converting (spec §1 Scanned pages)", async () => {
    const scan = await firstPage(fixture(SCAN));
    expect(await pageLooksScanned(scan.page as never, scan.OPS)).toBe(true);
    await scan.close();
    for (const name of ["letter", "report"]) {
      const text = await firstPage(fixture(name));
      expect(await pageLooksScanned(text.page as never, text.OPS), name).toBe(false);
      await text.close();
    }
  });

  it("counts no scan pages in a document of text", async () => {
    expect((await pdfToDocx(fixture("report"), "flow")).scanPages).toBe(0);
  });

  it("opens a password-protected PDF with its password and refuses it without (spec §1; AC-1904)", async () => {
    const doc = await PDFDocument.load(fixture("letter"));
    doc.encrypt({ userPassword: "open sesame", ownerPassword: "owner" });
    const locked = await doc.save({ useObjectStreams: false });
    const plain = await pdfToDocx(fixture("letter"), "exact");
    const opened = await pdfToDocx(locked, "exact", { password: "open sesame" });
    expect(opened.check).toEqual({ ok: true });
    expect(openDocx(opened.bytes).textOf(openDocx(opened.bytes).document)).toBe(openDocx(plain.bytes).textOf(openDocx(plain.bytes).document));
    await expect(pdfToDocx(locked, "exact")).rejects.toMatchObject({ kind: "encrypted" });
    // The engine reports a wrong password as a file it cannot read; either way nothing is written.
    await expect(pdfToDocx(locked, "exact", { password: "wrong" })).rejects.toMatchObject({ kind: "parse", message: "invalid password for encrypted PDF" });
  });

  it("asks for a backdrop only for pages that draw more than text and placed pictures (AC-1905)", async () => {
    // The handbook is text alone: nothing to draw behind it.
    expect(await (await readPdf(fixture("lists"))).backdropPdf()).toBeNull();
    // The report has a ruled table: its page is drawn again without its text and its placed pictures.
    const report = await readPdf(fixture("report"));
    const backdrop = await report.backdropPdf();
    expect(backdrop!.pages).toEqual([0]);
    const { BerryDocument } = await (await import("./node-read")).nodeEngine();
    const stripped = new BerryDocument(backdrop!.bytes.slice(), null);
    expect(stripped.pageText(0).lines).toHaveLength(0);
    const page = await firstPage(backdrop!.bytes);
    const list = await page.page.getOperatorList();
    expect(list.fnArray.includes(page.OPS.paintImageXObject)).toBe(false);
    expect(list.fnArray.includes(page.OPS.constructPath)).toBe(true);
    await page.close();
  });

  it("lays the backdrop behind the page's text boxes and counts it in the read-back (AC-1905, AC-1911)", async () => {
    const r = await pdfToDocx(fixture("report"), "exact", { drawBackdrops: whiteBackdrops });
    expect(r.check).toEqual({ ok: true });
    const d = openDocx(r.bytes);
    const pictures = findAll(d.document, "wp:anchor", d.skip).filter((a) => findAll(a, "pic:pic").length);
    expect(pictures.map((a) => a.attrs.behindDoc)).toEqual(["1", "0", "0"]);
    // Flowing text takes no backdrop: its table is a real table.
    const flow = await pdfToDocx(fixture("report"), "flow", { drawBackdrops: whiteBackdrops });
    expect(findAll(openDocx(flow.bytes).document, "a:blip")).toHaveLength(2);
  });

  it("stores a picture drawn on every page once (AC-1908)", async () => {
    const d = openDocx((await pdfToDocx(fixture("tests/parity/editor/shared-xobject.pdf"), "exact")).bytes);
    const media = Object.keys(d.parts).filter((p) => p.startsWith("word/media/"));
    const blips = findAll(d.document, "a:blip", d.skip);
    if (blips.length > 1) expect(media.length).toBeLessThan(blips.length);
    expect(new Set(blips.map((b) => b.attrs["r:embed"])).size).toBe(media.length);
  });
});
