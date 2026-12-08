/**
 * What Word does not take (spec f14-pdf-to-office.md §3 "Word's limits", AC-1934) and what a page
 * loses when its backdrop cannot be drawn (AC-1933): a page side over 22 inches, a font size or a
 * line height past Word's range, a link pdf.js did not accept, and the count of lost backdrops.
 */
import { describe, expect, it, vi } from "vitest";
import type { PageText } from "@/lib/editor/berry-engine";
import { checkDocx } from "./check";
import { Conversion } from "./convert";
import { writeDocx, type WordLayout } from "./docx";
import { readPdf, type BackdropDrawer } from "./node-read";
import { findAll } from "./package";
import { fitPage, MAX_PAGE_SIDE, pageModel } from "./page-model";
import { encodePng } from "./png";
import { child, fixture, line, model, openDocx, orderErrors, page } from "./test-model";

const LAYOUTS: WordLayout[] = ["exact", "flow"];
const png = { bytes: encodePng(new Uint8Array(16).fill(255), 2, 2), mime: "image/png" as const, width: 2, height: 2 };

describe("a page larger than Word allows (AC-1934)", () => {
  it("scales the page to 22 inches on its longer side, with everything on it", () => {
    // A poster of 100 by 50 inches.
    const raised = line("m2", 3600, 1800, { size: 40 });
    raised.runs = [
      { ...raised.runs[0], end: 1, text: "m" },
      { ...raised.runs[0], start: 1, end: 2, text: "2", size: 24, vert: "super", rise: 16, baseSize: 40 },
    ];
    const poster = page([line("A poster headline", 720, 720, { size: 100 }), raised], {
      width: 7200,
      height: 3600,
      pictures: [{ box: { x0: 720, y0: 1440, x1: 2160, y1: 2880 }, media: "m" }],
      rules: [{ x0: 720, y0: 3000, x1: 6480, y1: 3000 }],
      links: [{ box: { x0: 720, y0: 620, x1: 1700, y1: 740 }, url: "https://example.org/" }],
    });
    const fitted = fitPage(poster);
    const k = MAX_PAGE_SIDE / 7200;
    expect(fitted.scaled).toBeCloseTo(k, 10);
    expect(fitted.width).toBeCloseTo(1584, 6);
    expect(fitted.height).toBeCloseTo(792, 6);
    const [head, second] = fitted.lines;
    expect(head.size).toBeCloseTo(100 * k, 6);
    expect(head.runs[0].size).toBeCloseTo(100 * k, 6);
    expect(head.baseline).toBeCloseTo(720 * k, 6);
    expect(head.origin).toEqual([720 * k, 720 * k]);
    expect(head.box.x0).toBeCloseTo(720 * k, 6);
    expect(head.words[1].x0).toBeCloseTo(poster.lines[0].words[1].x0 * k, 6);
    expect(head.text).toBe("A poster headline");
    expect(second.runs[1]).toMatchObject({ vert: "super" });
    expect(second.runs[1].rise).toBeCloseTo(16 * k, 6);
    expect(second.runs[1].baseSize).toBeCloseTo(40 * k, 6);
    expect(fitted.pictures[0].box).toEqual({ x0: 720 * k, y0: 1440 * k, x1: 2160 * k, y1: 2880 * k });
    expect(fitted.rules[0]).toEqual({ x0: 720 * k, y0: 3000 * k, x1: 6480 * k, y1: 3000 * k });
    expect(fitted.links[0].box.x1).toBeCloseTo(1700 * k, 6);
    // The page given is not changed, and a page within the limit is handed back as it is.
    expect(poster.width).toBe(7200);
    expect(poster.lines[0].size).toBe(100);
    const a4 = page([line("Text", 72, 100)]);
    expect(fitPage(a4)).toBe(a4);
    const edge = page([], { width: MAX_PAGE_SIDE, height: 600 });
    expect(fitPage(edge)).toBe(edge);
  });

  it("fits a page when it is read, counts it, and writes a section Word takes", () => {
    const text = (w: number, h: number) =>
      ({
        page: 0,
        page_box: [0, 0, w, h],
        rotation: 0,
        fonts: [{ id: 0, name: "LiberationSans", family: "Liberation Sans", bold: false, italic: false, serif: false, monospace: false, embedded: true, subset: false }],
        paragraphs: [],
        lines: [{ id: 0, text: "Site plan", bbox: { x0: 100, y0: h - 300, x1: 700, y1: h - 180 }, origin: [100, h - 280], angle: 0, size: 120, direction: "ltr", paragraph: 0, editable: true, runs: [{ start: 0, end: 9, text: "Site plan", font: 0, size: 120, color: [0, 0, 0], bbox: { x0: 0, y0: 0, x1: 0, y1: 0 } }], words: [{ start: 0, end: 4, text: "Site", bbox: { x0: 100, y0: h - 300, x1: 330, y1: h - 180 } }, { start: 5, end: 9, text: "plan", bbox: { x0: 370, y0: h - 300, x1: 700, y1: h - 180 } }] }],
      }) as unknown as PageText;
    const graphics = (w: number, h: number) => ({ width: w, height: h, pictures: [], rules: [], links: [], drawn: false });
    const big = pageModel(0, text(4000, 3000), graphics(4000, 3000));
    expect(big.scaled).toBeCloseTo(1584 / 4000, 10);
    expect(big.width).toBeCloseTo(1584, 6);
    expect(big.lines[0].size).toBeCloseTo(120 * (1584 / 4000), 6);
    const plain = pageModel(1, text(595, 842), graphics(595, 842));
    expect(plain.scaled).toBeUndefined();
    expect(plain.lines[0].size).toBe(120);

    const engine = { pageCount: 2, pageText: (i: number) => (i === 0 ? text(4000, 3000) : text(595, 842)) };
    const conversion = new Conversion(engine, async () => null);
    return (async () => {
      await conversion.addPage({ index: 0, width: 4000, height: 3000, graphics: { placements: [], rules: [], drawn: false }, links: [], images: [] });
      await conversion.addPage({ index: 1, width: 595, height: 842, graphics: { placements: [], rules: [], drawn: false }, links: [], images: [] });
      for (const layout of LAYOUTS) {
        const out = conversion.write(layout);
        expect(out.check).toEqual({ ok: true });
        expect(out.scaledPages).toBe(1);
        const sizes = findAll(openDocx(out.bytes).document, "w:pgSz").map((s) => [Number(s.attrs["w:w"]), Number(s.attrs["w:h"])]);
        expect(sizes.length).toBeGreaterThan(0);
        for (const [w, h] of sizes) {
          expect(w).toBeLessThanOrEqual(31680);
          expect(h).toBeLessThanOrEqual(31680);
        }
        if (layout === "exact") expect(sizes[0]).toEqual([31680, 23760]);
      }
    })();
  });

  it("keeps every number within Word's range even for a model that was not fitted: page size, font size, exact line height", () => {
    // Text 2,000 pt tall on a page of 3,000 by 2,500 pt, written straight from a hand-made model.
    const huge = model([page([line("Huge", 100, 2100, { size: 2000 }), line("Tiny", 100, 2400, { size: 0.2, paragraph: 1 })], { width: 3000, height: 2500 })]);
    for (const layout of LAYOUTS) {
      const out = writeDocx(huge, layout);
      const d = openDocx(out.bytes);
      const parts = [d.document, d.xml("word/styles.xml")];
      const values = (name: string, attr = "w:val") => parts.flatMap((p) => findAll(p, name)).map((n) => Number(n.attrs[attr]));
      for (const sz of [...values("w:sz"), ...values("w:szCs")]) {
        expect(sz).toBeGreaterThanOrEqual(2);
        expect(sz).toBeLessThanOrEqual(3276);
      }
      expect(Math.max(...values("w:sz"))).toBe(3276);
      for (const s of findAll(d.document, "w:pgSz")) {
        expect(Number(s.attrs["w:w"])).toBe(31680);
        expect(Number(s.attrs["w:h"])).toBe(31680);
      }
      for (const s of findAll(d.document, "w:spacing").filter((x) => x.attrs["w:lineRule"] === "exact")) {
        expect(Number(s.attrs["w:line"])).toBeGreaterThanOrEqual(1);
        expect(Number(s.attrs["w:line"])).toBeLessThanOrEqual(31680);
      }
      expect(d.textOf(d.document)).toContain("Huge");
      expect(orderErrors(d.document)).toEqual([]);
      expect(checkDocx(out.bytes, huge, layout, out.structure)).toEqual({ ok: true });
    }
    // An ordinary page is written at its own size.
    const a4 = openDocx(writeDocx(model([page([line("Text", 72, 100)])]), "exact").bytes);
    expect(child(findAll(a4.document, "w:sectPr")[0], "w:pgSz")!.attrs).toMatchObject({ "w:w": "11900", "w:h": "16840" });
  });
});

describe("a page whose backdrop could not be drawn (AC-1933)", () => {
  const white: BackdropDrawer = async (_pdf, pages) => new Map(pages.map((p) => [p, png]));

  it("counts the pages that draw more than text and have no backdrop, and none once each has one", async () => {
    // report.pdf has a ruled table: its page is drawn behind the text in exact layout.
    const without = await readPdf(fixture("report"));
    const lost = without.write("exact");
    expect(lost.lostBackdrops).toBe(1);
    // The document is sound and says what it holds: the text, and no backdrop.
    expect(lost.check).toEqual({ ok: true });
    expect(findAll(openDocx(lost.bytes).document, "wp:anchor").filter((a) => a.attrs.behindDoc === "1")).toHaveLength(0);
    const drawn = await readPdf(fixture("report"), { drawBackdrops: white });
    const kept = drawn.write("exact");
    expect(kept.lostBackdrops).toBe(0);
    expect(findAll(openDocx(kept.bytes).document, "wp:anchor").filter((a) => a.attrs.behindDoc === "1")).toHaveLength(1);
    // Flowing text draws no backdrop for a page it lets flow: nothing is lost there. A page of text alone needs none in any layout.
    expect(without.write("flow").lostBackdrops).toBe(0);
    expect((await readPdf(fixture("lists"))).write("exact").lostBackdrops).toBe(0);
  });

  it("counts them when the PDF to draw them from cannot be made", async () => {
    // pdf-lib could not open the file for editing (the loader answers with nothing): no backdrop PDF, and the result says how many pages lack one.
    const source = await readPdf(fixture("report"));
    const page0 = source.model.pages[0];
    const engine = { pageCount: 1, pageText: () => ({ page: 0, page_box: [0, 0, page0.width, page0.height], rotation: 0, fonts: [], paragraphs: [], lines: [] }) as unknown as PageText };
    const conversion = new Conversion(engine, async () => null);
    await conversion.addPage({ index: 0, width: page0.width, height: page0.height, graphics: { placements: [], rules: page0.rules, drawn: true }, links: [], images: [] });
    expect(await conversion.backdropPdf("exact")).toBeNull();
    expect(conversion.write("exact").lostBackdrops).toBe(1);
  });

  it("holds the backdrops written against the pages that have one in the read-back", () => {
    const doc = model([page([line("Over a drawing", 72, 100)], { backdrop: "b", drawn: true }), page([line("Plain", 72, 100)])], [["b", png]]);
    const out = writeDocx(doc, "exact");
    expect(checkDocx(out.bytes, doc, "exact")).toEqual({ ok: true });
    // The same file held against a model whose second page has a backdrop too: one is missing.
    const two = model([page([line("Over a drawing", 72, 100)], { backdrop: "b", drawn: true }), page([line("Plain", 72, 100)], { backdrop: "b", drawn: true })], [["b", png]]);
    expect(checkDocx(out.bytes, two, "exact")).toMatchObject({ ok: false, reason: "picture-count" });
    // A backdrop swapped for an ordinary picture (the count of pictures is the same) is caught by the count of backdrops.
    const swapped = model([page([line("Over a drawing", 72, 100)], { pictures: [{ box: { x0: 0, y0: 0, x1: 10, y1: 10 }, media: "b" }] }), page([line("Plain", 72, 100)])], [["b", png]]);
    expect(checkDocx(writeDocx(swapped, "exact").bytes, doc, "exact")).toMatchObject({ ok: false, reason: "picture-count", detail: "1 page backdrops expected, 0 written" });
  });
});

describe("the structure of a flowing document is made once (AC-1935)", () => {
  it("uses the structure the backdrops were chosen from to write the document", async () => {
    const structure = await import("./structure");
    const spy = vi.spyOn(structure, "structureDocument");
    try {
      // paper.pdf ends in a form: a page kept as it is, with a backdrop, so both steps need the structure.
      const conversion = await readPdf(fixture("paper"));
      spy.mockClear();
      const backdrop = await conversion.backdropPdf("flow");
      expect(backdrop!.pages.length).toBeGreaterThan(0);
      const out = conversion.write("flow");
      expect(out.check).toEqual({ ok: true });
      if (vi.isMockFunction(structure.structureDocument)) expect(spy).toHaveBeenCalledTimes(1);
      // The document is the one a fresh structure gives.
      const fresh = writeDocx(conversion.model, "flow");
      expect(openDocx(out.bytes).raw("word/document.xml")).toBe(openDocx(fresh.bytes).raw("word/document.xml"));
      // A page read again afterwards is in the next structure.
      const before = spy.mock.calls.length;
      const first = conversion.model.pages[0];
      await conversion.addPage({ index: 0, width: first.width, height: first.height, graphics: { placements: [], rules: [], drawn: false }, links: [], images: [] });
      conversion.write("flow");
      expect(spy.mock.calls.length).toBeGreaterThan(before);
    } finally {
      spy.mockRestore();
    }
  });
});
