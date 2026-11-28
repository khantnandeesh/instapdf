import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString, degrees, rgb, StandardFonts } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { bookletOrder, halfBoxes, HALF_DEFAULTS, resolveDirection, splitHalfPdf } from "./split-half";

const box = { x: 0, y: 0, width: 200, height: 100 };

describe("halfBoxes", () => {
  it("cuts left then right on an unrotated page", () => {
    expect(halfBoxes(box, 0, "sideBySide")).toEqual([{ x: 0, y: 0, width: 100, height: 100 }, { x: 100, y: 0, width: 100, height: 100 }]);
  });
  it("cuts top then bottom on an unrotated page (top is the high y)", () => {
    expect(halfBoxes(box, 0, "topBottom")).toEqual([{ x: 0, y: 50, width: 200, height: 50 }, { x: 0, y: 0, width: 200, height: 50 }]);
  });
  it("follows the page's rotation", () => {
    // Rotated 90 clockwise, the reader's left is the low y and the top is the low x.
    expect(halfBoxes(box, 90, "sideBySide")[0]).toEqual({ x: 0, y: 0, width: 200, height: 50 });
    expect(halfBoxes(box, 90, "topBottom")[0]).toEqual({ x: 0, y: 0, width: 100, height: 100 });
    expect(halfBoxes(box, 180, "sideBySide")[0]).toEqual({ x: 100, y: 0, width: 100, height: 100 });
    expect(halfBoxes(box, 180, "topBottom")[0]).toEqual({ x: 0, y: 0, width: 200, height: 50 });
    expect(halfBoxes(box, 270, "sideBySide")[0]).toEqual({ x: 0, y: 50, width: 200, height: 50 });
    expect(halfBoxes(box, 270, "topBottom")[0]).toEqual({ x: 100, y: 0, width: 100, height: 100 });
  });
  it("keeps a box's offset", () => {
    expect(halfBoxes({ x: 10, y: 20, width: 200, height: 100 }, 0, "sideBySide")[1]).toEqual({ x: 110, y: 20, width: 100, height: 100 });
  });
});

describe("resolveDirection", () => {
  it("auto goes by the shape the reader sees", () => {
    expect(resolveDirection("auto", box, 0)).toBe("sideBySide");
    expect(resolveDirection("auto", box, 90)).toBe("topBottom");
    expect(resolveDirection("auto", { ...box, width: 100, height: 200 }, 0)).toBe("topBottom");
    expect(resolveDirection("topBottom", box, 0)).toBe("topBottom");
  });
});

describe("bookletOrder", () => {
  it("puts a 12-page booklet scan back in order", () => {
    const scanned = [12, 1, 2, 11, 10, 3, 4, 9, 8, 5, 6, 7];
    expect(bookletOrder(12).map((i) => scanned[i])).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });
  it("handles a single sheet", () => {
    expect(bookletOrder(2)).toEqual([1, 0]);
  });
});

/** Sheets with a word in each half: "L1 | R1", "L2 | R2" … on landscape pages. */
async function sheets(labels: [string, string][], rotate = 0) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const [l, r] of labels) {
    const page = doc.addPage([400, 200]);
    page.drawText(l, { x: 40, y: 100, size: 20, font, color: rgb(0, 0, 0) });
    page.drawText(r, { x: 240, y: 100, size: 20, font, color: rgb(0, 0, 0) });
    if (rotate) page.setRotation(degrees(rotate));
  }
  return doc.save();
}

/** What each output page shows: the words whose position lies inside the page's box. */
async function visible(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const out: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const [x0, y0, x1, y1] = page.view;
    const items = (await page.getTextContent()).items as { str: string; transform: number[] }[];
    out.push(items.filter((t) => t.str.trim() && t.transform[4] >= x0 && t.transform[4] < x1 && t.transform[5] >= y0 && t.transform[5] < y1).map((t) => t.str).join(" "));
  }
  await doc.loadingTask.destroy();
  return out;
}

describe("splitHalfPdf", () => {
  it("AC-920: each sheet becomes its left page, then its right page", async () => {
    const r = await splitHalfPdf({ bytes: await sheets([["L1", "R1"], ["L2", "R2"]]), cut: [0, 1], options: HALF_DEFAULTS });
    expect(r.pageCount).toBe(4);
    expect(await visible(r.bytes)).toEqual(["L1", "R1", "L2", "R2"]);
  });
  it("AC-921: right to left puts the right page first", async () => {
    const r = await splitHalfPdf({ bytes: await sheets([["L1", "R1"]]), cut: [0], options: { ...HALF_DEFAULTS, rightToLeft: true } });
    expect(await visible(r.bytes)).toEqual(["R1", "L1"]);
  });
  it("AC-922: pages that are not picked stay whole, in place", async () => {
    const r = await splitHalfPdf({ bytes: await sheets([["Cover", "page"], ["L2", "R2"]]), cut: [1], options: HALF_DEFAULTS });
    expect(await visible(r.bytes)).toEqual(["Cover page", "L2", "R2"]);
  });
  it("AC-923: a booklet scan comes out in reading order", async () => {
    const r = await splitHalfPdf({ bytes: await sheets([["p4", "p1"], ["p2", "p3"]]), cut: [0, 1], options: { ...HALF_DEFAULTS, booklet: true } });
    expect(await visible(r.bytes)).toEqual(["p1", "p2", "p3", "p4"]);
  });
  it("AC-924: the halves share the page's content, so the file does not double", async () => {
    const input = await sheets(Array.from({ length: 10 }, (_, i) => [`L${i}`, `R${i}`] as [string, string]));
    const r = await splitHalfPdf({ bytes: input, cut: Array.from({ length: 10 }, (_, i) => i), options: HALF_DEFAULTS });
    expect(r.pageCount).toBe(20);
    expect(r.bytes.length).toBeLessThan(input.length * 1.6);
  });
  it("AC-927: bookmarks stay and still open their page", async () => {
    const { readFile } = await import("node:fs/promises");
    const { outlineEntries } = await import("./split-outline");
    const input = new Uint8Array(await readFile(new URL("../../../tests/fixtures/bookmarks.pdf", import.meta.url)));
    const r = await splitHalfPdf({ bytes: input, cut: [0, 1, 2], options: HALF_DEFAULTS });
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const doc = await pdfjs.getDocument({ data: r.bytes.slice(), verbosity: 0 }).promise;
    const entries = await outlineEntries(doc as never);
    await doc.loadingTask.destroy();
    // Each chapter opens the first half of its old page: pages 1, 3 and 5 of 6.
    expect(entries.map((e) => [e.title, e.page])).toEqual([["Chapter 1", 0], ["Chapter 2", 2], ["Chapter 3", 4]]);
  });
  it("AC-928: a link goes to the half that shows it", async () => {
    const doc = await PDFDocument.load(await sheets([["L1", "R1"]]));
    const page = doc.getPage(0);
    const link = (x: number) => doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [x, 90, x + 60, 130], P: page.ref, A: { S: "URI", URI: PDFString.of("https://example.com/") } }));
    page.node.set(PDFName.of("Annots"), doc.context.obj([link(40), link(240)]));
    const r = await splitHalfPdf({ bytes: await doc.save(), cut: [0], options: HALF_DEFAULTS });
    const out = await PDFDocument.load(r.bytes);
    const rects = out.getPages().map((p) => (p.node.Annots()?.asArray() ?? []).map((a) => out.context.lookup(a, PDFDict).lookup(PDFName.of("Rect"), PDFArray).lookup(0, PDFNumber).asNumber()));
    expect(rects).toEqual([[40], [240]]);
  });
  it("AC-929: a crop box that reaches past the page is cut where the page is", async () => {
    const doc = await PDFDocument.load(await sheets([["L1", "R1"]]));
    doc.getPage(0).setCropBox(-50, -50, 600, 400);
    const r = await splitHalfPdf({ bytes: await doc.save(), cut: [0], options: HALF_DEFAULTS });
    const boxes = (await PDFDocument.load(r.bytes)).getPages().map((p) => p.getMediaBox());
    expect(boxes).toEqual([{ x: 0, y: 0, width: 200, height: 200 }, { x: 200, y: 0, width: 200, height: 200 }]);
    expect(await visible(r.bytes)).toEqual(["L1", "R1"]);
  });
});

describe("cut line and pages left whole (F7 AC-951, AC-952)", () => {
  const box = { x: 0, y: 0, width: 200, height: 100 };
  it("the cut is where the reader sees it, for every rotation", () => {
    expect(halfBoxes(box, 0, "sideBySide", 0.4)).toEqual([{ x: 0, y: 0, width: 80, height: 100 }, { x: 80, y: 0, width: 120, height: 100 }]);
    // Turned half round, the reader's left is the page's right: the first part is still two fifths.
    expect(halfBoxes(box, 180, "sideBySide", 0.4)).toEqual([{ x: 120, y: 0, width: 80, height: 100 }, { x: 0, y: 0, width: 120, height: 100 }]);
    // Top / bottom: the top part is a quarter of the height.
    expect(halfBoxes(box, 0, "topBottom", 0.25)).toEqual([{ x: 0, y: 75, width: 200, height: 25 }, { x: 0, y: 0, width: 200, height: 75 }]);
    // The middle is what it always was.
    expect(halfBoxes(box, 0, "sideBySide", 0.5)).toEqual(halfBoxes(box, 0, "sideBySide"));
  });
  it("the pages that are not spreads are the odd ones: tall among wide, or wide among tall for a top / bottom cut", async () => {
    const { oddPages, cutAt } = await import("./split-half-options");
    const tall = { width: 100, height: 200 };
    const wide = { width: 200, height: 100 };
    expect(oddPages([tall, wide, wide, wide])).toEqual([0]);
    // Two spreads in an upright report: the spreads are cut, the report pages stay.
    expect(oddPages([tall, tall, wide])).toEqual([0, 1]);
    expect(oddPages([tall, tall, wide], "sideBySide")).toEqual([0, 1]);
    expect(oddPages([tall, tall, wide], "topBottom")).toEqual([2]);
    // No spread of that shape: every page is cut the way the direction says.
    expect(oddPages([tall, tall])).toEqual([]);
    expect(oddPages([wide, wide], "topBottom")).toEqual([]);
    expect(oddPages([wide, wide])).toEqual([]);
    expect(oddPages([])).toEqual([]);
    expect([cutAt(0.1), cutAt(0.95), cutAt(Number.NaN), cutAt("x"), cutAt(0.4)]).toEqual([0.2, 0.8, 0.5, 0.5, 0.4]);
  });
  it("with no page picked the cover stays whole and the spreads are cut where the line is; picked pages are always cut", async () => {
    const { PDFDocument } = await import("@cantoo/pdf-lib");
    const doc = await PDFDocument.create();
    doc.addPage([100, 200]);
    doc.addPage([200, 100]);
    doc.addPage([200, 100]);
    const bytes = await doc.save();
    const widths = async (b: Uint8Array) => (await PDFDocument.load(b)).getPages().map((p) => Math.round(p.getCropBox().width));
    const auto = await splitHalfPdf({ bytes, cut: [0, 1, 2], all: true, options: { ...HALF_DEFAULTS, at: 0.4 } });
    expect(await widths(auto.bytes)).toEqual([100, 80, 120, 80, 120]);
    const picked = await splitHalfPdf({ bytes, cut: [0, 1, 2], options: HALF_DEFAULTS });
    expect(picked.pageCount).toBe(6);
    const off = await splitHalfPdf({ bytes, cut: [0, 1, 2], all: true, options: { ...HALF_DEFAULTS, wholeOdd: false } });
    expect(off.pageCount).toBe(6);
  });
});
