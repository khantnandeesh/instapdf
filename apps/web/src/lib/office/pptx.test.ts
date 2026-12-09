/**
 * The PowerPoint writer (spec f14-pdf-to-office.md §5): the package, the slide size, the text
 * boxes and pictures of a slide, its title, how a line keeps its width, the schema's order of
 * children, the read-back check, and what the shared page model puts right for every writer.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { PageText } from "@/lib/editor/berry-engine";
import { checkPptx } from "./check";
import { Conversion } from "./convert";
import { pinLine, trackLine } from "./fit";
import { pdfToPptx, readPdf } from "./node-read";
import { findAll, parseXml, readPackage, type XmlNode } from "./package";
import { GLYPH_SHOWN, type GlyphTrack } from "./page-graphics";
import { attachScripts, cleanText, mergeRepeats, nameBullets, type Media, type TextLine } from "./page-model";
import { encodePng } from "./png";
import { MAX_SLIDE_SIDE, MIN_SLIDE_SIDE, placeOnSlide, slideLines, slideSize, slideTitle, writePptx } from "./pptx";
import { descentOf, exactBoxes, turnedFrame } from "./structure";
import { child, fixture, line, model, orderErrors, page, SCHEMA_ORDER } from "./test-model";

const EMU = 12700;
const num = (s: string | undefined) => Number(s);
const png = (w = 2, h = 2): Media => ({ bytes: encodePng(new Uint8Array(w * h * 4).fill(255), w, h), mime: "image/png", width: w, height: h });
const whiteBackdrops = async (_pdf: Uint8Array, pages: number[]) => new Map<number, Media>(pages.map((p) => [p, png(4, 4)]));
const FIXTURES = ["article", "invoice", "letter", "lists", "paper", "report", "tests/parity/editor/scripts-libreoffice.pdf"];

/** A converted presentation: its parts, parsed, and each slide's shapes with their places in points. */
function openPptx(bytes: Uint8Array) {
  const parts = readPackage(bytes);
  const raw = (path: string) => strFromU8(parts[path]);
  const xml = (path: string): XmlNode => parseXml(raw(path));
  const frame = (shape: XmlNode) => {
    const xfrm = findAll(shape, "a:xfrm")[0];
    const off = child(xfrm, "a:off")!.attrs;
    const ext = child(xfrm, "a:ext")!.attrs;
    return { x: num(off.x) / EMU, y: num(off.y) / EMU, w: num(ext.cx) / EMU, h: num(ext.cy) / EMU, rot: num(xfrm.attrs.rot ?? "0") / 60000 };
  };
  const slide = (n: number) => {
    const path = `ppt/slides/slide${n}.xml`;
    const root = xml(path);
    const tree = findAll(root, "p:spTree")[0];
    const shapes = tree.children.filter((c): c is XmlNode => typeof c !== "string" && (c.name === "p:sp" || c.name === "p:pic"));
    const boxes = shapes.filter((s) => s.name === "p:sp").map((s) => {
      const runs = findAll(s, "a:r");
      const text = findAll(s, "a:p").map((p) => p.children.filter((c): c is XmlNode => typeof c !== "string").map((c) => (c.name === "a:r" ? findAll(c, "a:t")[0].children.join("") : c.name === "a:br" ? "\n" : "")).join("")).join("\n");
      return { ...frame(s), node: s, runs, text, title: findAll(s, "p:ph").some((ph) => ph.attrs.type === "title"), body: findAll(s, "a:bodyPr")[0], pPr: findAll(s, "a:pPr")[0] };
    });
    const pictures = shapes.filter((s) => s.name === "p:pic").map((s) => ({ ...frame(s), node: s, name: findAll(s, "p:cNvPr")[0].attrs.name, embed: findAll(s, "a:blip")[0].attrs["r:embed"] }));
    const rels = Object.fromEntries(findAll(xml(`ppt/slides/_rels/slide${n}.xml.rels`), "Relationship").map((r) => [r.attrs.Id, r.attrs]));
    return { root, shapes, boxes, pictures, rels, box: (text: string) => boxes.find((b) => b.text.includes(text))! };
  };
  const slides = Object.keys(parts).filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p)).length;
  return { parts, raw, xml, slide, slides, presentation: xml("ppt/presentation.xml") };
}
/** The run properties of the run that holds `text`. */
const rPrOf = (box: { runs: XmlNode[] }, text: string) => child(box.runs.find((r) => findAll(r, "a:t")[0].children.join("").includes(text))!, "a:rPr")!;
/** The package with one part rewritten (or dropped, when `edit` returns null). */
function altered(bytes: Uint8Array, path: string, edit: (xml: string) => string | null): Uint8Array {
  const parts = unzipSync(bytes);
  const next = edit(strFromU8(parts[path]));
  if (next === null) delete parts[path];
  else parts[path] = strToU8(next);
  return zipSync(parts);
}
/** Every PresentationML and theme part of a package, with what is out of the schema's order in it. */
function packageErrors(bytes: Uint8Array, seen?: Map<string, number>): string[] {
  const d = openPptx(bytes);
  const out: string[] = [];
  const count = (node: XmlNode) => {
    if (SCHEMA_ORDER[node.name]) seen?.set(node.name, (seen.get(node.name) ?? 0) + 1);
    for (const c of node.children) if (typeof c !== "string") count(c);
  };
  for (const path of Object.keys(d.parts)) {
    if (!/^ppt\/.*\.xml$/.test(path)) continue;
    out.push(...orderErrors(d.xml(path), path));
    count(d.xml(path));
  }
  return out;
}
const sizeOf = (d: ReturnType<typeof openPptx>) => child(d.presentation, "p:sldSz")!.attrs;

describe("the .pptx package (spec §5 The package; AC-1937)", () => {
  const doc = () => model([page([line("Hello there", 72, 100)]), page([line("Second page", 72, 100)]), page([line("Third page", 72, 100)])]);

  it("writes the least a presentation needs, and nothing else: one slide part per page, a master, two layouts, a theme (AC-1937)", () => {
    const out = writePptx(doc());
    expect([...out.bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 3, 4]);
    expect(strFromU8(out.bytes.subarray(30, 30 + 19))).toBe("[Content_Types].xml");
    const d = openPptx(out.bytes);
    expect(Object.keys(d.parts).sort()).toEqual(
      [
        "[Content_Types].xml",
        "_rels/.rels",
        "ppt/_rels/presentation.xml.rels",
        "ppt/presProps.xml",
        "ppt/presentation.xml",
        "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
        "ppt/slideLayouts/_rels/slideLayout2.xml.rels",
        "ppt/slideLayouts/slideLayout1.xml",
        "ppt/slideLayouts/slideLayout2.xml",
        "ppt/slideMasters/_rels/slideMaster1.xml.rels",
        "ppt/slideMasters/slideMaster1.xml",
        "ppt/slides/_rels/slide1.xml.rels",
        "ppt/slides/_rels/slide2.xml.rels",
        "ppt/slides/_rels/slide3.xml.rels",
        "ppt/slides/slide1.xml",
        "ppt/slides/slide2.xml",
        "ppt/slides/slide3.xml",
        "ppt/theme/theme1.xml",
      ].sort(),
    );
    // No document properties: no author, no title, no clock.
    expect(Object.keys(d.parts).some((p) => p.startsWith("docProps/"))).toBe(false);
    expect(d.raw("[Content_Types].xml")).toContain("application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml");
    expect(d.raw("[Content_Types].xml").match(/presentationml\.slide\+xml/g)).toHaveLength(3);
    expect(d.raw("_rels/.rels")).toContain('Target="ppt/presentation.xml"');
    expect(d.presentation.name).toBe("p:presentation");
    expect(checkPptx(out.bytes, doc())).toEqual({ ok: true });
    // The slides' bytes before packing are counted as they are written, a slide at a time.
    expect(out.documentBytes).toBe([1, 2, 3].reduce((n, i) => n + d.parts[`ppt/slides/slide${i}.xml`].length, 0));
  });

  it("gives the slides, the master, the layouts and every shape ids PowerPoint takes, each once (AC-1937)", () => {
    const media: [string, Media][] = [["m", png()], ["b", png()]];
    const d = openPptx(writePptx(model([page([line("One", 72, 100, { paragraph: 0 }), line("Two", 72, 300, { paragraph: 1 })], { pictures: [{ box: { x0: 72, y0: 400, x1: 172, y1: 460 }, media: "m" }], backdrop: "b", drawn: true }), page([line("Three", 72, 100)])], media)).bytes);
    const slideIds = findAll(d.presentation, "p:sldId").map((s) => num(s.attrs.id));
    expect(slideIds).toEqual([256, 257]);
    const master = d.xml("ppt/slideMasters/slideMaster1.xml");
    const masterIds = [...findAll(d.presentation, "p:sldMasterId"), ...findAll(master, "p:sldLayoutId")].map((s) => num(s.attrs.id));
    expect(masterIds).toEqual([2147483648, 2147483649, 2147483650]);
    // Each slide id names its slide part, in page order.
    const rels = Object.fromEntries(findAll(d.xml("ppt/_rels/presentation.xml.rels"), "Relationship").map((r) => [r.attrs.Id, r.attrs.Target]));
    expect(findAll(d.presentation, "p:sldId").map((s) => rels[s.attrs["r:id"]])).toEqual(["slides/slide1.xml", "slides/slide2.xml"]);
    for (const n of [1, 2]) {
      const ids = findAll(d.slide(n).root, "p:cNvPr").map((c) => num(c.attrs.id));
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids[0]).toBe(1);
      expect(Math.min(...ids)).toBeGreaterThanOrEqual(1);
      // A slide points at one layout, which points at the master.
      expect(Object.values(d.slide(n).rels).filter((r) => r.Type.endsWith("/slideLayout"))).toHaveLength(1);
    }
    expect(d.slide(1).shapes).toHaveLength(4);
  });

  it("carries markup characters, astral characters and no control characters, and writes the same bytes for the same model (AC-1937)", () => {
    const text = `Tom & "Jerry" <b> 'q' ]]> é 漢 😀 \u0001end`;
    const d = model([page([line(text, 72, 100)])]);
    const out = writePptx(d);
    expect(openPptx(out.bytes).slide(1).boxes[0].text).toBe(cleanText(text));
    expect(checkPptx(out.bytes, d)).toEqual({ ok: true });
    expect(writePptx(model([page([line(text, 72, 100)])])).bytes).toEqual(out.bytes);
  });

  it("writes a presentation with no page as one with no slide", () => {
    const out = writePptx(model([]));
    const d = openPptx(out.bytes);
    expect(d.slides).toBe(0);
    expect(findAll(d.presentation, "p:sldIdLst")).toHaveLength(0);
    expect(sizeOf(d)).toMatchObject({ cx: "9144000", cy: "6858000" });
  });
});

describe("the slide size (spec §5 Slide size; AC-1938)", () => {
  it("takes the first page's size, within 1 to 56 inches (AC-1938)", () => {
    expect(MIN_SLIDE_SIDE).toBe(72);
    expect(MAX_SLIDE_SIDE).toBe(4032);
    expect(slideSize(model([page([], { width: 720, height: 405 }), page([])]))).toEqual({ width: 720, height: 405 });
    expect(slideSize(model([page([], { width: 30, height: 5000 })]))).toEqual({ width: 72, height: 4032 });
    const d = openPptx(writePptx(model([page([line("Wide", 72, 100)], { width: 720, height: 405 })])).bytes);
    expect(sizeOf(d)).toMatchObject({ cx: "9144000", cy: "5143500" });
    // The schema's ends (ST_SlideSizeCoordinate): 914,400 and 51,206,400 EMU.
    const ends = openPptx(writePptx(model([page([line("Strip", 2, 100, { size: 4 })], { width: 30, height: 5000 })])).bytes);
    expect(sizeOf(ends)).toMatchObject({ cx: "914400", cy: "51206400" });
    // The master and the layouts' title place is inside the slide.
    const holder = findAll(d.xml("ppt/slideLayouts/slideLayout2.xml"), "a:off")[1].attrs;
    expect(num(holder.x)).toBeLessThan(9144000);
    expect(num(holder.y)).toBeLessThan(5143500);
  });

  it("sets a page of another size whole on the slide, as large as fits, in the middle, and counts it (AC-1938)", () => {
    // An A4 page after a 10 by 5.625 inch slide: scaled by 405/842, centred across.
    const second = page([line("On the second page", 100, 421, { size: 20 })], { pictures: [{ box: { x0: 0, y0: 0, x1: 595, y1: 842 }, media: "m" }] });
    const slide = { width: 720, height: 405 };
    const placed = placeOnSlide(second, slide);
    const k = 405 / 842;
    expect(placed.fitted).toBe(true);
    expect(placed.page.width).toBeCloseTo(595 * k, 6);
    expect(placed.page.height).toBeCloseTo(405, 6);
    expect(placed.dx).toBeCloseTo((720 - 595 * k) / 2, 6);
    expect(placed.dy).toBeCloseTo(0, 6);
    expect(placed.page.lines[0].size).toBeCloseTo(20 * k, 6);
    // A page of the slide's size is not touched.
    const same = page([line("Same", 72, 100)], { width: 720.3, height: 405 });
    expect(placeOnSlide(same, slide)).toEqual({ page: same, dx: 0, dy: 0, fitted: false });
    // A smaller page of the same shape is made larger.
    const small = placeOnSlide(page([line("Small", 36, 50)], { width: 360, height: 202.5 }), slide);
    expect(small).toMatchObject({ dx: 0, dy: 0, fitted: true });
    expect(small.page.lines[0].size).toBeCloseTo(20, 6);

    const doc = model([page([line("First", 72, 100)], { width: 720, height: 405 }), second, page([line("Third", 72, 100)], { width: 720, height: 405 })], [["m", png()]]);
    const out = writePptx(doc);
    expect(out.fittedPages).toBe(1);
    expect(checkPptx(out.bytes, doc)).toEqual({ ok: true });
    const s = openPptx(out.bytes).slide(2);
    // The scan-size picture stands whole and centred; the text is where the scaled page has it.
    expect(s.pictures[0].x).toBeCloseTo(placed.dx, 1);
    expect(s.pictures[0].y).toBeCloseTo(0, 1);
    expect(s.pictures[0].w).toBeCloseTo(595 * k, 1);
    expect(s.pictures[0].h).toBeCloseTo(405, 1);
    const box = s.box("On the second page");
    expect(box.x).toBeCloseTo(placed.dx + 100 * k, 1);
    expect(num(rPrOf(box, "second").attrs.sz)).toBe(Math.round(2000 * k));
  });

  it("keeps a page of up to 56 inches as it is and scales a larger one when it is read (AC-1938)", async () => {
    const text = (w: number, h: number) =>
      ({
        page: 0,
        page_box: [0, 0, w, h],
        rotation: 0,
        fonts: [{ id: 0, name: "LiberationSans", family: "Liberation Sans", bold: false, italic: false, serif: false, monospace: false, embedded: true, subset: false }],
        paragraphs: [],
        lines: [{ id: 0, text: "Site plan", bbox: { x0: 100, y0: h - 300, x1: 700, y1: h - 180 }, origin: [100, h - 280], angle: 0, size: 120, direction: "ltr", paragraph: 0, editable: true, runs: [{ start: 0, end: 9, text: "Site plan", font: 0, size: 120, color: [0, 0, 0], bbox: { x0: 0, y0: 0, x1: 0, y1: 0 } }], words: [{ start: 0, end: 4, text: "Site", bbox: { x0: 100, y0: h - 300, x1: 330, y1: h - 180 } }, { start: 5, end: 9, text: "plan", bbox: { x0: 370, y0: h - 300, x1: 700, y1: h - 180 } }] }],
      }) as unknown as PageText;
    const input = (index: number, w: number, h: number) => ({ index, width: w, height: h, graphics: { placements: [], rules: [], drawn: false }, links: [], images: [] });
    // 30 inches: more than Word takes, within a slide.
    const poster = new Conversion({ pageCount: 1, pageText: () => text(2160, 1440) }, async () => null, "powerpoint");
    await poster.addPage(input(0, 2160, 1440));
    const kept = poster.write();
    expect(kept).toMatchObject({ check: { ok: true }, scaledPages: 0, fittedPages: 0, pageCount: 1 });
    expect(sizeOf(openPptx(kept.bytes))).toMatchObject({ cx: String(2160 * EMU), cy: String(1440 * EMU) });
    // 60 inches: scaled to 56.
    const banner = new Conversion({ pageCount: 1, pageText: () => text(4320, 1440) }, async () => null, "powerpoint");
    await banner.addPage(input(0, 4320, 1440));
    const scaled = banner.write();
    expect(scaled).toMatchObject({ check: { ok: true }, scaledPages: 1 });
    expect(sizeOf(openPptx(scaled.bytes))).toMatchObject({ cx: "51206400", cy: String(Math.round(1344 * EMU)) });
    // The same page for Word is scaled to 22 inches: the limit is the writer's.
    const word = new Conversion({ pageCount: 1, pageText: () => text(2160, 1440) }, async () => null);
    await word.addPage(input(0, 2160, 1440));
    expect(word.write("exact").scaledPages).toBe(1);
  });
});

describe("a paragraph as a text box (spec §5 Text; AC-1939)", () => {
  it("stands where the PDF has it, its baseline a fifth of the size above the line's foot (AC-1939)", () => {
    const lines = [line("The first line of a paragraph", 72, 100, { size: 12 }), line("and its second line here", 72, 115, { size: 12 }), line("and a third one.", 72, 130, { size: 12 })];
    const d = openPptx(writePptx(model([page(lines)])).bytes);
    const [box] = d.slide(1).boxes;
    expect(d.slide(1).boxes).toHaveLength(1);
    expect(box.text).toBe("The first line of a paragraph\nand its second line here\nand a third one.");
    expect(box.x).toBeCloseTo(72, 2);
    // Pitch 15 pt, size 12: the box's top is 15 − 0.2 × 12 above the first baseline.
    expect(box.y).toBeCloseTo(100 - (15 - 2.4), 2);
    expect(child(child(box.pPr, "a:lnSpc"), "a:spcPts")!.attrs.val).toBe("1500");
    expect(child(child(box.pPr, "a:spcBef"), "a:spcPts")!.attrs.val).toBe("0");
    expect(child(child(box.pPr, "a:spcAft"), "a:spcPts")!.attrs.val).toBe("0");
    expect(child(box.pPr, "a:buNone")).toBeDefined();
    expect(box.pPr.attrs).toMatchObject({ marL: "0", indent: "0", algn: "l" });
    // The box holds its lines.
    expect(box.h).toBeGreaterThanOrEqual(3 * 15);
    expect(box.w).toBeGreaterThanOrEqual(lines[0].box.x1 - 72);
  });

  it("never wraps, shrinks or pads its text (AC-1939)", () => {
    const d = openPptx(writePptx(model([page([line("One line", 72, 100, { paragraph: 0 }), line("Another line", 72, 300, { paragraph: 1 })])])).bytes);
    const [box] = d.slide(1).boxes;
    expect(box.body.attrs).toMatchObject({ wrap: "none", lIns: "0", tIns: "0", rIns: "0", bIns: "0", anchor: "t", vert: "horz" });
    expect(box.body.children.map((c) => (c as XmlNode).name)).toEqual(["a:noAutofit"]);
    expect(findAll(box.node, "p:cNvSpPr")[0].attrs.txBox).toBe("1");
    expect(child(child(box.node, "p:spPr"), "a:noFill")).toBeDefined();
  });

  it("keeps each run's font, size, weight, slant and colour (AC-1939)", () => {
    const styled = line("Bold red serif and plain", 72, 100, { size: 13.5, family: "Liberation Serif" });
    styled.runs = [
      { ...styled.runs[0], end: 14, text: "Bold red serif", bold: true, italic: true, color: "C00000" },
      { ...styled.runs[0], start: 14, end: 24, text: " and plain" },
    ];
    const d = openPptx(writePptx(model([page([styled])])).bytes);
    const [box] = d.slide(1).boxes;
    const bold = rPrOf(box, "Bold red");
    expect(bold.attrs).toMatchObject({ sz: "1350", b: "1", i: "1" });
    expect(findAll(bold, "a:srgbClr")[0].attrs.val).toBe("C00000");
    expect(child(bold, "a:latin")!.attrs.typeface).toBe("Liberation Serif");
    const plain = rPrOf(box, "and plain");
    expect(plain.attrs.sz).toBe("1350");
    expect(plain.attrs.b).toBeUndefined();
    expect(plain.attrs.i).toBeUndefined();
    // Black is the master's text colour.
    expect(child(plain, "a:solidFill")).toBeUndefined();
    expect(d.raw("ppt/slideMasters/slideMaster1.xml")).toContain('<a:schemeClr val="tx1"/>');
    // The line break and the paragraph's end have the text's size, so no reader's default makes a line taller.
    const two = openPptx(writePptx(model([page([line("First", 72, 100, { size: 30 }), line("Second", 72, 136, { size: 30 })])])).bytes).slide(1).boxes[0];
    expect(child(findAll(two.node, "a:br")[0], "a:rPr")!.attrs.sz).toBe("3000");
    expect(findAll(two.node, "a:endParaRPr")[0].attrs.sz).toBe("3000");
  });

  it("keeps centred and right-aligned paragraphs so, and a hanging first line (AC-1939)", () => {
    // (Three lines: of two, the first may as well be set in.)
    const mid = 300;
    const centred = ["A centred heading", "of three", "lines of text"].map((t, i) => {
      const w = line(t, 0, 0).box.x1;
      return line(t, mid - w / 2, 100 + 14 * i, { paragraph: 0 });
    });
    const right = ["Right-aligned figure", "and one more", "and a short one"].map((t, i) => line(t, 500 - line(t, 0, 0).box.x1, 300 + 14 * i, { paragraph: 1 }));
    const hanging = [line("1. A list item that goes on", 72, 500, { paragraph: 2 }), line("to a second line", 90, 514, { paragraph: 2 }), line("and a third.", 90, 528, { paragraph: 2 })];
    const s = openPptx(writePptx(model([page([...centred, ...right, ...hanging])])).bytes).slide(1);
    expect(s.box("centred").pPr.attrs.algn).toBe("ctr");
    const c = s.box("centred");
    expect(c.x + c.w / 2).toBeCloseTo(mid, 1);
    expect(s.box("Right-aligned").pPr.attrs.algn).toBe("r");
    expect(s.box("Right-aligned").x + s.box("Right-aligned").w).toBeCloseTo(500, 1);
    expect(s.box("list item").pPr.attrs).toMatchObject({ marL: String(18 * EMU), indent: String(-18 * EMU), algn: "l" });
  });

  it("writes turned text as a box turned about its centre, its baseline's start where the PDF has it (AC-1939)", () => {
    const turned: TextLine = { ...line("Turned by a quarter", 300, 400, { size: 10 }), turn: 90 };
    turned.box = { x0: 292, x1: 302, y0: 400, y1: 490 };
    const p = page([turned]);
    const [b] = exactBoxes(p);
    const want = turnedFrame(b, 2);
    const box = openPptx(writePptx(model([p])).bytes).slide(1).boxes[0];
    expect(box.rot).toBe(90);
    expect(box).toMatchObject({ x: expect.closeTo(want.x, 2), y: expect.closeTo(want.y, 2), w: expect.closeTo(want.w, 2), h: expect.closeTo(want.h, 2) });
    // Turned by 90° about the shape's centre, the baseline's start (the box's left, pitch − descent down) is the line's origin.
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const lx = -box.w / 2;
    const ly = 12 - 2 - box.h / 2;
    expect(cx - ly).toBeCloseTo(300, 1);
    expect(cy + lx).toBeCloseTo(400, 1);
    // Left to itself the frame goes by the font's own descent (Word's way): a deeper foot moves the frame.
    expect(turnedFrame(b)).toEqual(turnedFrame(b, descentOf("Liberation Sans") * 10));
    expect(turnedFrame(b, 4).x).not.toBeCloseTo(want.x, 3);
  });

  it("holds sizes and line heights within what PowerPoint takes (AC-1939)", () => {
    const huge = line("Huge", 100, 3000, { size: 5000 });
    const tiny = line("tiny", 100, 3500, { size: 0.4, paragraph: 1 });
    const s = openPptx(writePptx(model([page([huge, tiny], { width: 4000, height: 4000 })])).bytes).slide(1);
    expect(rPrOf(s.box("Huge"), "Huge").attrs.sz).toBe("400000");
    expect(num(child(child(s.box("Huge").pPr, "a:lnSpc"), "a:spcPts")!.attrs.val)).toBeLessThanOrEqual(158400);
    expect(rPrOf(s.box("tiny"), "tiny").attrs.sz).toBe("100");
    expect(num(child(child(s.box("tiny").pPr, "a:lnSpc"), "a:spcPts")!.attrs.val)).toBeGreaterThanOrEqual(100);
  });
});

describe("pictures and the page's backdrop (spec §5 Pictures; AC-1940)", () => {
  it("lays the backdrop over the whole page at the back, then each picture at its place, then the text (AC-1940)", () => {
    const jpeg: Media = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 0xff, 0xd9]), mime: "image/jpeg", width: 4, height: 3 };
    const doc = model([page([line("Caption", 72, 300)], { pictures: [{ box: { x0: 72, y0: 100, x1: 272, y1: 250 }, media: "j" }, { box: { x0: 300, y0: 100, x1: 400, y1: 200 }, media: "m" }], backdrop: "b", drawn: true })], [["j", jpeg], ["m", png()], ["b", png(4, 4)]]);
    const out = writePptx(doc);
    expect(out.pictures).toBe(3);
    expect(checkPptx(out.bytes, doc)).toEqual({ ok: true });
    const d = openPptx(out.bytes);
    const s = d.slide(1);
    expect(s.shapes.map((x) => x.name)).toEqual(["p:pic", "p:pic", "p:pic", "p:sp"]);
    expect(s.pictures[0]).toMatchObject({ x: 0, y: 0, w: 595, h: 842, name: expect.stringMatching(/^Page \d+$/) });
    expect(s.pictures[1]).toMatchObject({ x: 72, y: 100, w: 200, h: 150, name: expect.stringMatching(/^Picture \d+$/) });
    expect(s.pictures[2]).toMatchObject({ x: 300, y: 100, w: 100, h: 100 });
    // A stored JPEG is in the package byte for byte.
    const target = s.rels[s.pictures[1].embed].Target;
    expect(target).toMatch(/^\.\.\/media\/.+\.jpe?g$/);
    expect(d.parts[`ppt/${target.slice(3)}`]).toEqual(jpeg.bytes);
    expect(d.raw("[Content_Types].xml")).toContain("image/jpeg");
  });

  it("stores a picture that several slides show once (AC-1940)", () => {
    const logo = { box: { x0: 20, y0: 20, x1: 80, y1: 50 }, media: "logo" };
    const doc = model([1, 2, 3].map((n) => page([line(`Slide ${n}`, 72, 100)], { pictures: [logo] })), [["logo", png()]]);
    const d = openPptx(writePptx(doc).bytes);
    expect(Object.keys(d.parts).filter((p) => p.startsWith("ppt/media/"))).toHaveLength(1);
    expect(new Set([1, 2, 3].map((n) => d.slide(n).rels[d.slide(n).pictures[0].embed].Target)).size).toBe(1);
  });

  it("leaves out a picture whose bytes the model does not hold, and the check says so", () => {
    const doc = model([page([line("Text", 72, 100)], { pictures: [{ box: { x0: 0, y0: 0, x1: 10, y1: 10 }, media: "gone" }] })]);
    const out = writePptx(doc);
    expect(out.pictures).toBe(0);
    expect(checkPptx(out.bytes, doc)).toMatchObject({ ok: false, reason: "picture-count" });
  });
});

describe("the slide's title (spec §5 Title; AC-1941)", () => {
  const body = (n: number, y0 = 200) => Array.from({ length: n }, (_, i) => line(`Body line ${i + 1} of the page's running text`, 72, y0 + 14 * i, { paragraph: 1 }));

  it("makes the page's heading the title placeholder, at its place and with its look, on the layout that has one (AC-1941)", () => {
    const doc = model([page([line("Quarterly results", 72, 90, { size: 28, bold: true, paragraph: 0 }), ...body(6)]), page(body(6))]);
    const out = writePptx(doc);
    const d = openPptx(out.bytes);
    const s = d.slide(1);
    const titles = s.boxes.filter((b) => b.title);
    expect(titles).toHaveLength(1);
    expect(titles[0].text).toBe("Quarterly results");
    expect(titles[0].x).toBeCloseTo(72, 2);
    expect(rPrOf(titles[0], "Quarterly").attrs).toMatchObject({ sz: "2800", b: "1" });
    expect(titles[0].body.attrs.wrap).toBe("none");
    expect(findAll(titles[0].node, "a:spLocks")[0].attrs.noGrp).toBe("1");
    const layoutOf = (n: number) => Object.values(d.slide(n).rels).find((r) => r.Type.endsWith("/slideLayout"))!.Target;
    expect(layoutOf(1)).toBe("../slideLayouts/slideLayout2.xml");
    // A page with no heading has no title, and the blank layout.
    expect(d.slide(2).boxes.some((b) => b.title)).toBe(false);
    expect(layoutOf(2)).toBe("../slideLayouts/slideLayout1.xml");
    expect(d.xml("ppt/slideLayouts/slideLayout1.xml").attrs.type).toBe("blank");
    expect(d.xml("ppt/slideLayouts/slideLayout2.xml").attrs.type).toBe("titleOnly");
    expect(findAll(d.xml("ppt/slideLayouts/slideLayout2.xml"), "p:ph")[0].attrs.type).toBe("title");
    expect(findAll(d.xml("ppt/slideLayouts/slideLayout1.xml"), "p:ph")).toHaveLength(0);
    expect(checkPptx(out.bytes, doc)).toEqual({ ok: true });
  });

  it("picks the largest text that starts in the upper half, and none where nothing stands out (AC-1941)", () => {
    const pick = (lines: TextLine[]) => {
      const p = page(lines);
      return slideTitle(exactBoxes(p), p)?.lines.map((l) => l.text).join(" ") ?? null;
    };
    expect(pick([line("Heading", 72, 90, { size: 24, paragraph: 0 }), ...body(4)])).toBe("Heading");
    // Body text alone: no line is larger than the rest.
    expect(pick(body(8, 100))).toBeNull();
    // Large text low on the page (a pull quote, a total) is no title.
    expect(pick([...body(4, 100), line("A large closing line", 72, 700, { size: 24, paragraph: 2 })])).toBeNull();
    // The only text of a page is its title.
    expect(pick([line("Thank you", 200, 300, { size: 40 })])).toBe("Thank you");
    // Of two as large, the topmost.
    expect(pick([line("First heading", 72, 90, { size: 24, paragraph: 0 }), line("Second heading", 72, 200, { size: 24, paragraph: 2 }), ...body(5, 300)])).toBe("First heading");
    // A page number or a rule of dots has no letter to be a title; turned text is never one.
    expect(pick([{ ...line("Sideways label", 30, 100, { size: 30, paragraph: 0 }), turn: 90 }, ...body(4)])).toBeNull();
    // Only a little larger than the text: not a heading.
    expect(pick([line("Barely larger", 72, 90, { size: 11, paragraph: 0 }), ...body(4)])).toBeNull();
  });

  it("gives the text of an OCR layer no title", () => {
    const ocr = [line("SCANNED HEADING", 72, 90, { size: 30, hidden: true, paragraph: 0 }), line("and the scanned text below it", 72, 200, { hidden: true, paragraph: 1 })];
    const doc = model([page(ocr, { pictures: [{ box: { x0: 0, y0: 0, x1: 595, y1: 842 }, media: "m" }] })], [["m", png()]]);
    expect(openPptx(writePptx(doc).bytes).slide(1).boxes.some((b) => b.title)).toBe(false);
  });
});

describe("links, right-to-left text and raised text (spec §5 Text; AC-1942)", () => {
  it("writes a link as a run that opens its address, through an external relationship (AC-1942)", () => {
    const doc = model([page([line("See example.org for more", 72, 100, { link: "https://example.org/a?b=1&c=2" })])]);
    const out = writePptx(doc);
    const s = openPptx(out.bytes).slide(1);
    const link = findAll(s.boxes[0].node, "a:hlinkClick");
    expect(link).toHaveLength(1);
    expect(s.rels[link[0].attrs["r:id"]]).toMatchObject({ Target: "https://example.org/a?b=1&c=2", TargetMode: "External" });
    // The line break and the paragraph's end are no link.
    expect(findAll(s.boxes[0].node, "a:endParaRPr")[0].children).not.toContainEqual(expect.objectContaining({ name: "a:hlinkClick" }));
    expect(checkPptx(out.bytes, doc)).toEqual({ ok: true });
  });

  it("writes Arabic and Hebrew right to left with the font named for complex scripts, and Devanagari with it too (AC-1942)", () => {
    const arabic = line("مرحبا بالعالم", 300, 100, { rtl: true, family: "Noto Naskh Arabic", size: 14, paragraph: 0 });
    const hindi = line("नमस्ते दुनिया", 72, 200, { family: "Noto Sans Devanagari", paragraph: 1 });
    const mixed = line("Total المجموع 42", 72, 300, { paragraph: 2 });
    const cjk = line("漢字 text", 72, 400, { family: "Noto Sans CJK SC", paragraph: 3 });
    const doc = model([page([arabic, hindi, mixed, cjk])]);
    const out = writePptx(doc);
    expect(checkPptx(out.bytes, doc)).toEqual({ ok: true });
    const s = openPptx(out.bytes).slide(1);
    const a = s.box("مرحبا");
    expect(a.pPr.attrs).toMatchObject({ rtl: "1", algn: "r" });
    expect(a.x + a.w).toBeCloseTo(arabic.box.x1, 1);
    expect(child(rPrOf(a, "مرحبا"), "a:cs")!.attrs.typeface).toBe("Noto Naskh Arabic");
    expect(child(rPrOf(s.box("नमस्ते"), "नमस्ते"), "a:cs")!.attrs.typeface).toBe("Noto Sans Devanagari");
    expect(s.box("नमस्ते").pPr.attrs.rtl).toBeUndefined();
    // A line of two scripts: a run for each, the complex-script font only where it is needed.
    const m = s.box("Total");
    expect(m.runs.length).toBeGreaterThanOrEqual(2);
    expect(child(rPrOf(m, "Total"), "a:cs")).toBeUndefined();
    expect(child(rPrOf(m, "المجموع"), "a:cs")).toBeDefined();
    expect(child(rPrOf(s.box("漢字"), "漢字"), "a:ea")!.attrs.typeface).toBe("Noto Sans CJK SC");
    expect(a.body.attrs.rtlCol).toBe("0");
  });

  it("writes raised and lowered text by the PDF's own distance, at a size the reader's 58% brings to the PDF's (AC-1942)", () => {
    // (A family whose widths are not known here: nothing but the scripts sets a spacing.)
    const raised = line("E = mc2 and H2O", 72, 100, { size: 10, family: "Some Face" });
    const base = raised.runs[0];
    raised.runs = [
      { ...base, end: 6, text: "E = mc" },
      { ...base, start: 6, end: 7, text: "2", size: 5.8, vert: "super", rise: 4, baseSize: 10 },
      { ...base, start: 7, end: 13, text: " and H" },
      { ...base, start: 13, end: 14, text: "2", size: 7, vert: "sub", rise: -2, baseSize: 10 },
      { ...base, start: 14, end: 15, text: "O" },
    ];
    const box = openPptx(writePptx(model([page([raised])])).bytes).slide(1).boxes[0];
    expect(box.text).toBe("E = mc2 and H2O");
    const [, sup, , sub] = box.runs.map((r) => child(r, "a:rPr")!);
    // 5.8 pt drawn at 58% of the written size: written at 10 pt, raised by 4 pt of 10.
    expect(sup.attrs).toMatchObject({ sz: "1000", baseline: "40000" });
    expect(sup.attrs.spc).toBeUndefined();
    // 7 pt would need 12 pt: never more than the line's text, so 10 pt, and what the reader draws too narrow is made up by spacing.
    expect(sub.attrs).toMatchObject({ sz: "1000", baseline: "-20000", spc: "60" });
    // The box's place goes by the line's own size, not the scripts'.
    expect(box.y).toBeCloseTo(100 - (12 - 2), 2);
  });
});

describe("how a line keeps its width (spec §5 Widths; AC-1943)", () => {
  const stretched = (text: string, extra: number, o = {}) => {
    const natural = line(text, 72, 100, { family: "Liberation Sans", ...o });
    return line(text, 72, 100, { family: "Liberation Sans", right: natural.box.x1 + extra, ...o });
  };

  it("leaves a line as wide as its family makes it alone, and sets one a little wider or narrower evenly (AC-1943)", () => {
    expect(trackLine(line("Exactly as wide as the font makes it", 72, 100))).toEqual([]);
    const text = "A justified line, a little wider";
    const wider = stretched(text, 2);
    const [adjust, ...rest] = trackLine(wider);
    expect(rest).toEqual([]);
    expect(adjust).toMatchObject({ at: 0, length: text.length });
    // 2 pt over the 31 gaps between its characters, to a hundredth of a point.
    expect(adjust.track).toBeCloseTo(0.06, 6);
    const narrower = trackLine(stretched(text, -3));
    expect(narrower).toHaveLength(1);
    expect(narrower[0].track).toBeCloseTo(-0.1, 6);
    // In the slide: one spacing on the line's runs.
    const box = openPptx(writePptx(model([page([wider])])).bytes).slide(1).boxes[0];
    expect(box.runs.map((r) => child(r, "a:rPr")!.attrs.spc)).toEqual(["6"]);
    expect(box.text).toBe(text);
  });

  it("holds the words of a line whose blanks are stretched far at their places, by spacing that falls into the gaps (AC-1943)", () => {
    const text = "Four words set wide";
    const wide = stretched(text, 30);
    const adjusts = trackLine(wide);
    expect(adjusts).toEqual(pinLine(wide, 100, [], "track"));
    // Three gaps of 10 pt each: half on the word's last letter, half on the blank, and never a blank alone.
    expect(adjusts).toHaveLength(3);
    for (const a of adjusts) {
      expect(a.length).toBe(2);
      expect(wide.text.slice(a.at, a.at + a.length)).toMatch(/^\S $/);
      expect(a.track).toBeCloseTo(5, 6);
      expect(a.scale).toBeUndefined();
    }
    const box = openPptx(writePptx(model([page([wide])])).bytes).slide(1).boxes[0];
    expect(box.text).toBe(text);
    const spaced = box.runs.filter((r) => child(r, "a:rPr")!.attrs.spc);
    expect(spaced.map((r) => findAll(r, "a:t")[0].children.join(""))).toEqual(["r ", "s ", "t "]);
    expect(spaced.map((r) => child(r, "a:rPr")!.attrs.spc)).toEqual(["500", "500", "500"]);
    // Word's way is untouched: the same line is held by scaling its blanks.
    expect(pinLine(wide, 100).every((a) => a.track === undefined)).toBe(true);
  });

  it("does not touch a line whose family's widths are not known, turned text or right-to-left text (AC-1943)", () => {
    expect(trackLine(stretched("Set in a face we cannot measure", 20, { family: "Some Unknown Face" }))).toEqual([]);
    expect(trackLine({ ...stretched("Turned text set wide", 20), turn: 90 })).toEqual([]);
    expect(trackLine(line("مرحبا بالعالم", 72, 100, { rtl: true, right: 300 }))).toEqual([]);
  });

  it("cuts a line at gaps a blank cannot make into pieces of their own, each in the column it starts in (AC-1943)", () => {
    const row = (label: string, amount: string, y: number, paragraph: number) => {
      const l = line(`${label} ${amount}`, 72, y, { paragraph });
      const shift = 400 - l.words[l.words.length - 1].x0;
      const last = l.words[l.words.length - 1];
      last.x0 += shift;
      last.x1 += shift;
      l.box.x1 += shift;
      return l;
    };
    const p = page([row("Rent", "1,200.00", 100, 0), row("Heating", "180.50", 114, 0), line("A plain line of running text", 72, 300, { paragraph: 1 })]);
    const cut = slideLines(p);
    expect(cut.lines.map((l) => l.text.trim())).toEqual(["Rent", "1,200.00", "Heating", "180.50", "A plain line of running text"]);
    // The labels stay in their paragraph; the amounts share one of their own.
    expect(cut.lines[0].paragraph).toBe(cut.lines[2].paragraph);
    expect(cut.lines[1].paragraph).toBe(cut.lines[3].paragraph);
    expect(cut.lines[1].paragraph).not.toBe(cut.lines[0].paragraph);
    expect(cut.lines[1].box.x0).toBeCloseTo(400, 6);
    // A page with no such gap is handed back as it is.
    const plain = page([line("Nothing to cut here", 72, 100)]);
    expect(slideLines(plain)).toBe(plain);
    const doc = model([p]);
    const out = writePptx(doc);
    const s = openPptx(out.bytes).slide(1);
    expect(s.box("1,200.00").x).toBeCloseTo(400, 1);
    expect(s.box("1,200.00").text).toBe("1,200.00\n180.50");
    expect(s.box("Rent").text.split("\n").map((t) => t.trim())).toEqual(["Rent", "Heating"]);
    // No tab is written: a tab holds a gap only while the text before it is no wider than in the PDF.
    expect(openPptx(out.bytes).raw("ppt/slides/slide1.xml")).not.toMatch(/<a:tab|\t/);
    expect(checkPptx(out.bytes, doc)).toEqual({ ok: true });
  });
});

describe("the schema's order of children in a presentation (spec §5 The package; AC-1944)", () => {
  const P = 'xmlns:p="p" xmlns:a="a"';

  it("finds a PresentationML or DrawingML child out of its place (AC-1944)", () => {
    expect(orderErrors(parseXml(`<p:sp ${P}><p:spPr/><p:nvSpPr/><p:txBody/></p:sp>`))).toEqual(["/p:sp: <p:nvSpPr> comes after <p:spPr>, the schema puts it before"]);
    expect(orderErrors(parseXml(`<p:sld ${P}><p:clrMapOvr/><p:cSld/></p:sld>`))).toHaveLength(1);
    expect(orderErrors(parseXml(`<p:spTree ${P}><p:nvGrpSpPr/><p:sp/><p:grpSpPr/></p:spTree>`))).toHaveLength(1);
    // Shapes and pictures may follow one another in any order.
    expect(orderErrors(parseXml(`<p:spTree ${P}><p:nvGrpSpPr/><p:grpSpPr/><p:pic/><p:sp/><p:pic/><p:sp/></p:spTree>`))).toEqual([]);
    expect(orderErrors(parseXml(`<p:spPr ${P}><a:prstGeom/><a:xfrm/></p:spPr>`))).toHaveLength(1);
    expect(orderErrors(parseXml(`<a:bodyPr ${P}><a:noAutofit/><a:prstTxWarp/></a:bodyPr>`))).toHaveLength(1);
    expect(orderErrors(parseXml(`<a:pPr ${P}><a:buNone/><a:lnSpc/></a:pPr>`))).toHaveLength(1);
    expect(orderErrors(parseXml(`<a:pPr ${P}><a:lnSpc/><a:spcBef/><a:spcAft/><a:buNone/></a:pPr>`))).toEqual([]);
    expect(orderErrors(parseXml(`<a:rPr ${P}><a:latin/><a:solidFill/></a:rPr>`))).toHaveLength(1);
    expect(orderErrors(parseXml(`<a:rPr ${P}><a:hlinkClick/><a:cs/></a:rPr>`))).toHaveLength(1);
    expect(orderErrors(parseXml(`<a:rPr ${P}><a:solidFill/><a:latin/><a:ea/><a:cs/><a:hlinkClick/></a:rPr>`))).toEqual([]);
    expect(orderErrors(parseXml(`<a:p ${P}><a:r/><a:pPr/></a:p>`))).toHaveLength(1);
    expect(orderErrors(parseXml(`<a:p ${P}><a:pPr/><a:r/><a:br/><a:r/><a:endParaRPr/></a:p>`))).toEqual([]);
    expect(orderErrors(parseXml(`<p:presentation ${P}><p:sldSz/><p:sldIdLst/></p:presentation>`))).toHaveLength(1);
    expect(orderErrors(parseXml(`<p:presentation ${P}><p:sldMasterIdLst/><p:sldIdLst/><p:sldSz/><p:notesSz/></p:presentation>`))).toEqual([]);
    expect(orderErrors(parseXml(`<p:sldMaster ${P}><p:cSld/><p:sldLayoutIdLst/><p:clrMap/></p:sldMaster>`))).toHaveLength(1);
    expect(orderErrors(parseXml(`<p:txBody ${P}><a:bodyPr/><a:p/><a:lstStyle/></p:txBody>`))).toHaveLength(1);
    expect(orderErrors(parseXml(`<a:rPr ${P}><a:latin/><a:font/></a:rPr>`))).toEqual(["/a:rPr: <a:font> has no place in <a:rPr>"]);
  });

  it.each(FIXTURES)("writes every part of %s in the schema's order (AC-1944)", async (name) => {
    const out = await pdfToPptx(fixture(name), { drawBackdrops: whiteBackdrops });
    expect(packageErrors(out.bytes), name).toEqual([]);
  });

  it("writes hand-made slides in the schema's order: a title, a link, raised text, right-to-left text, turned text, pictures and a backdrop (AC-1944)", () => {
    const raised = line("m2", 300, 60, { paragraph: 9 });
    raised.runs = [
      { ...raised.runs[0], end: 1, text: "m" },
      { ...raised.runs[0], start: 1, end: 2, text: "2", size: 6, vert: "super", rise: 4, baseSize: 10 },
    ];
    const pages = [
      page(
        [
          line("A heading", 72, 60, { size: 20, bold: true, paragraph: 0, color: "336699" }),
          raised,
          line("See example.org for more", 72, 300, { paragraph: 1, link: "https://example.org/" }),
          line("مرحبا بالعالم", 300, 340, { rtl: true, paragraph: 2 }),
          { ...line("Turned", 500, 400, { paragraph: 3 }), turn: 90 },
          line("Two lines of a", 72, 500, { paragraph: 4 }),
          line("paragraph here", 72, 514, { paragraph: 4 }),
        ],
        { pictures: [{ box: { x0: 72, y0: 600, x1: 172, y1: 660 }, media: "m" }], backdrop: "b", drawn: true },
      ),
      page([line("Second page, wider than tall", 72, 60)], { width: 842, height: 595 }),
    ];
    const seen = new Map<string, number>();
    expect(packageErrors(writePptx(model(pages, [["m", png()], ["b", png()]])).bytes, seen)).toEqual([]);
    // The check is not empty-handed: these elements were written and held against their lists.
    for (const name of ["p:presentation", "p:sld", "p:sldMaster", "p:sldLayout", "p:cSld", "p:spTree", "p:sp", "p:pic", "p:nvSpPr", "p:spPr", "p:txBody", "a:bodyPr", "a:p", "a:pPr", "a:r", "a:br", "a:rPr", "a:endParaRPr", "a:xfrm", "a:theme"]) expect(seen.get(name) ?? 0, name).toBeGreaterThan(0);
  });
});

describe("the read-back check of a presentation (spec §5 The check; AC-1945)", () => {
  const doc = () =>
    model(
      [page([line("The first line of the letter", 72, 100, { paragraph: 0 }), line("Total due: 424.20", 72, 140, { paragraph: 1 })], { pictures: [{ box: { x0: 72, y0: 200, x1: 172, y1: 260 }, media: "m" }], backdrop: "b", drawn: true }), page([line("The second page", 72, 100)])],
      [["m", png()], ["b", png(4, 4)]],
    );

  it("passes the presentation as written (AC-1945)", () => {
    const d = doc();
    expect(checkPptx(writePptx(d).bytes, d)).toEqual({ ok: true });
  });

  it("refuses slides whose text is not the PDF's: a changed digit, a lost word, a doubled line (AC-1945)", () => {
    const d = doc();
    const out = writePptx(d);
    for (const edit of [(xml: string) => xml.replaceAll("424.20", "424.50"), (xml: string) => xml.replaceAll("of the letter", "of the"), (xml: string) => xml.replaceAll(">Total due: 424.20<", ">Total due: 424.20Total due: 424.20<")]) {
      const bad = altered(out.bytes, "ppt/slides/slide1.xml", edit);
      expect(bad).not.toEqual(out.bytes);
      expect(checkPptx(bad, d)).toMatchObject({ ok: false, reason: "text-differs" });
    }
  });

  it("refuses a missing slide, a lost picture, a lost backdrop, a relationship to a missing part, a part that does not parse and bytes that are no package (AC-1945)", () => {
    const d = doc();
    const out = writePptx(d);
    const parts = () => unzipSync(out.bytes);
    const without = (path: string) => {
      const p = parts();
      delete p[path];
      return zipSync(p);
    };
    // A slide part is gone, and so is its place in the presentation: a slide for every page is asked for.
    const dropped = parts();
    delete dropped["ppt/slides/slide2.xml"];
    delete dropped["ppt/slides/_rels/slide2.xml.rels"];
    dropped["ppt/_rels/presentation.xml.rels"] = strToU8(strFromU8(dropped["ppt/_rels/presentation.xml.rels"]).replace(/<Relationship [^>]*slides\/slide2\.xml[^>]*\/>/, ""));
    expect(checkPptx(zipSync(dropped), d)).toMatchObject({ ok: false, reason: "missing-part" });
    // The slide is named and not there.
    expect(checkPptx(without("ppt/slides/slide2.xml"), d)).toMatchObject({ ok: false });
    const noPicture = altered(out.bytes, "ppt/slides/slide1.xml", (xml) => xml.replace(/<p:pic><p:nvPicPr><p:cNvPr id="\d+" name="Picture.*?<\/p:pic>/, ""));
    expect(checkPptx(noPicture, d)).toMatchObject({ ok: false, reason: "picture-count" });
    const noBackdrop = altered(out.bytes, "ppt/slides/slide1.xml", (xml) => xml.replace(/<p:pic><p:nvPicPr><p:cNvPr id="\d+" name="Page.*?<\/p:pic>/, ""));
    expect(checkPptx(noBackdrop, d)).toMatchObject({ ok: false, reason: "picture-count" });
    // A backdrop written as a plain picture is one lost and another doubled.
    const renamed = altered(out.bytes, "ppt/slides/slide1.xml", (xml) => xml.replace(/name="Page (\d+)"/, 'name="Picture $1"'));
    expect(checkPptx(renamed, d)).toMatchObject({ ok: false, reason: "picture-count" });
    const media = Object.keys(parts()).find((p) => p.startsWith("ppt/media/"))!;
    expect(checkPptx(without(media), d)).toMatchObject({ ok: false, reason: "bad-relationship" });
    expect(checkPptx(without("ppt/slideLayouts/slideLayout1.xml"), d)).toMatchObject({ ok: false, reason: "bad-relationship" });
    expect(checkPptx(without("ppt/theme/theme1.xml"), d)).toMatchObject({ ok: false, reason: "missing-part" });
    expect(checkPptx(altered(out.bytes, "ppt/slides/slide1.xml", (xml) => xml.replace("</p:spTree>", "")), d)).toMatchObject({ ok: false, reason: "bad-xml" });
    expect(checkPptx(altered(out.bytes, "ppt/slideMasters/slideMaster1.xml", (xml) => xml.replace("<p:cSld>", "<p:cSld & >")), d)).toMatchObject({ ok: false, reason: "bad-xml" });
    expect(checkPptx(out.bytes.subarray(0, 200), d)).toMatchObject({ ok: false, reason: "not-a-package" });
  });

  it.each(FIXTURES)("passes %s as a presentation, a slide for every page (AC-1945)", async (name) => {
    const conversion = await readPdf(fixture(name), { kind: "powerpoint", drawBackdrops: whiteBackdrops });
    const out = conversion.write();
    expect(out.check).toEqual({ ok: true });
    expect(openPptx(out.bytes).slides).toBe(conversion.pageCount);
    expect(out.pageCount).toBe(conversion.pageCount);
    expect(out.lostBackdrops).toBe(0);
    expect(out.fittedPages).toBe(0);
  });
});

describe("scans (spec §5 Scans; AC-1946)", () => {
  it("writes a scanned page as its picture over the slide, says so, and passes the read-back (AC-1946)", async () => {
    const r = await pdfToPptx(fixture("tests/parity/forms/scan-form.pdf"));
    expect(r).toMatchObject({ check: { ok: true }, pageCount: 1, scanPages: 1 });
    const d = openPptx(r.bytes);
    const s = d.slide(1);
    expect(s.pictures).toHaveLength(1);
    expect(s.boxes).toHaveLength(0);
    // The picture keeps the page's shape.
    const size = sizeOf(d);
    expect(s.pictures[0].w / s.pictures[0].h).toBeCloseTo(num(size.cx) / num(size.cy), 1);
  });

  it("writes the text of an OCR'd scan as text boxes, without the picture of the page (AC-1946)", () => {
    const ocr = [line("Scanned and read by an OCR tool", 72, 100, { hidden: true, paragraph: 0 }), line("so its words can be edited.", 72, 114, { hidden: true, paragraph: 0 })];
    const doc = model([page(ocr, { pictures: [{ box: { x0: 0, y0: 0, x1: 595, y1: 842 }, media: "m" }] })], [["m", png()]]);
    const out = writePptx(doc);
    expect(checkPptx(out.bytes, doc)).toEqual({ ok: true });
    const s = openPptx(out.bytes).slide(1);
    expect(s.boxes[0].text).toBe("Scanned and read by an OCR tool\nso its words can be edited.");
    expect(s.pictures).toHaveLength(0);
    // Losing that text fails the check.
    const emptied = model([page([], { pictures: doc.pages[0].pictures })], [["m", png()]]);
    expect(checkPptx(writePptx(emptied).bytes, doc)).toMatchObject({ ok: false });
  });
});

describe("what the page model puts right for every writer (spec §5 Shared fixes; AC-1948)", () => {
  /** A line whose every character is drawn `k` times at one place: the text k-fold, in the width of the text once. */
  const drawnTimes = (text: string, k: number, x: number, y: number): TextLine => {
    const once = line(text, x, y, { size: 20, advance: 0.5 });
    const folded = [...text].map((ch) => ch.repeat(k)).join("");
    const at = (i: number) => i * k;
    return { ...once, text: folded, runs: once.runs.map((r) => ({ ...r, start: at(r.start), end: at(r.end), text: folded })), words: once.words.map((w) => ({ ...w, start: at(w.start), end: at(w.end), text: folded.slice(at(w.start), at(w.end)) })) };
  };

  /** What the page's drawing shows (page-graphics.ts `GlyphTrack`) when it draws each text `k` times where the line stands: every glyph, and the first drawing at its place. */
  const drawn = (k: number, ...texts: [text: string, x: number, y: number][]): GlyphTrack => {
    const track: GlyphTrack = { at: [], ch: [], place: [], kind: [] };
    for (const [text, x, y] of texts) {
      const first = track.ch.length;
      const inked = [...text].flatMap((ch, i) => (ch.trim() ? [{ ch, x: x + i * 10 }] : []));
      for (let n = 0; n < k; n++) {
        inked.forEach((g, i) => {
          track.at.push(g.x, y);
          track.ch.push(g.ch);
          track.place.push(first + i);
          track.kind.push(GLYPH_SHOWN);
        });
      }
    }
    return track;
  };

  it("shows text a page draws k times at one place once (AC-1948)", () => {
    for (const k of [2, 3]) {
      const [merged] = mergeRepeats([drawnTimes("save a link", k, 72, 100)], drawn(k, ["save a link", 72, 100]));
      expect(merged.text).toBe("save a link");
      expect(merged.words.map((w) => w.text)).toEqual(["save", "a", "link"]);
      expect(merged.words[2]).toMatchObject({ start: 7, end: 11 });
      expect(merged.runs).toHaveLength(1);
      expect(merged.runs[0]).toMatchObject({ start: 0, end: 11, text: "save a link" });
    }
    // A line the page drew again on itself, which the engine reads as a line of its own, is left out; the same words elsewhere are kept.
    const a = line("Agenda", 72, 100, { size: 20, advance: 0.5 });
    const again = line("Agenda", 72.5, 103, { size: 20, advance: 0.5 });
    const below = line("Agenda", 72, 300, { size: 20, advance: 0.5 });
    const track = drawn(1, ["Agenda", 72, 100], ["Agenda", 72.5, 103], ["Agenda", 72, 300]);
    // (The second drawing lies on the first.)
    for (let i = 6; i < 12; i++) track.place[i] = i - 6;
    expect(mergeRepeats([a, again, below], track)).toEqual([again, below]);
    // With nothing from the page to say so, the two are two lines.
    expect(mergeRepeats([a, again, below])).toEqual([a, again, below]);
  });

  it("leaves text alone that only reads doubled: it is as wide as all its characters side by side (AC-1948)", () => {
    for (const text of ["aabb", "1100", "oooo", "  "]) {
      const real = line(text, 72, 100, { size: 20 });
      expect(mergeRepeats([real])[0].text).toBe(text);
      expect(mergeRepeats([real], drawn(2, ["other text", 72, 400]))[0].text).toBe(text);
    }
    const lines = [line("Plain text", 72, 100), line("More plain text", 72, 114)];
    expect(mergeRepeats(lines)).toEqual(lines);
    // Turned text is not folded.
    const turned = { ...drawnTimes("save", 2, 72, 100), turn: 90 };
    expect(mergeRepeats([turned], drawn(2, ["save", 72, 100]))[0].text).toBe("ssaavvee");
  });

  it("names a list's bullets that their font maps to no character, and leaves a lone unmapped glyph alone (AC-1948)", () => {
    const mark = (y: number, x = 72) => line("�", x, y, { size: 12 });
    const lines = [mark(100), line("First point", 90, 100), mark(120), line("Second point", 90, 120), mark(300, 400)];
    const named = nameBullets(lines);
    expect(named.map((l) => l.text)).toEqual(["•", "First point", "•", "Second point", "�"]);
    expect(named[0].runs[0].text).toBe("•");
    expect(named[0].words[0].text).toBe("•");
    expect(named[1]).toBe(lines[1]);
    expect(nameBullets([mark(100)])[0].text).toBe("�");
  });

  it("does not take the text beside a large bullet for raised text (AC-1948)", () => {
    // A bullet set larger than its line's text, the text a little above the bullet's baseline.
    const bullet = line("•", 72, 104, { size: 20, paragraph: 0 });
    const text = line("The point made", 90, 100, { size: 12, paragraph: 1 });
    const out = attachScripts([bullet, text]);
    expect(out).toHaveLength(2);
    expect(out.flatMap((l) => l.runs).some((r) => r.vert)).toBe(false);
    // A real exponent still goes back into its line.
    const base = line("x", 72, 300, { size: 12, paragraph: 2 });
    const exponent = line("2", base.box.x1 + 0.2, 295, { size: 7, paragraph: 3 });
    const joined = attachScripts([base, exponent]);
    expect(joined).toHaveLength(1);
    expect(joined[0].runs[1]).toMatchObject({ vert: "super", text: "2" });
  });
});

describe("whole PDFs as presentations (spec §5; AC-1949)", () => {
  it("puts every line of report.pdf within a point of its place in the PDF, by the rule the oracle measured (AC-1949)", async () => {
    const conversion = await readPdf(fixture("report"), { kind: "powerpoint", drawBackdrops: whiteBackdrops });
    const out = conversion.write();
    const d = openPptx(out.bytes);
    let seen = 0;
    conversion.model.pages.forEach((p, i) => {
      const s = d.slide(i + 1);
      const boxes = exactBoxes(slideLines(p));
      expect(s.boxes).toHaveLength(boxes.length);
      // The slide's boxes are the page's, in their order.
      boxes.forEach((b, k) => {
        if (b.turn) return;
        const got = s.boxes[k];
        const size = Math.max(...b.lines[0].runs.map((r) => (r.vert ? Math.min(r.size / 0.58, r.baseSize ?? r.size) : r.size)));
        const pitch = num(child(child(got.pPr, "a:lnSpc"), "a:spcPts")!.attrs.val) / 100;
        // The first baseline as a slide's reader sets it: the box's top, a line down, a fifth of the size up.
        expect(Math.abs(got.y + pitch - 0.2 * size - b.baseline)).toBeLessThan(0.05);
        expect(Math.abs(pitch - b.pitch)).toBeLessThanOrEqual(0.005);
        if (b.align === "left") expect(Math.abs(got.x - b.box.x0)).toBeLessThan(0.05);
        seen++;
      });
      expect(s.pictures.length).toBe(p.pictures.length + (p.backdrop ? 1 : 0));
    });
    expect(seen).toBeGreaterThan(10);
  });

  it("keeps a stored JPEG of report.pdf byte for byte", async () => {
    const conversion = await readPdf(fixture("report"), { kind: "powerpoint" });
    const out = conversion.write();
    const d = openPptx(out.bytes);
    const jpegs = [...conversion.model.media.values()].filter((m) => m.mime === "image/jpeg");
    const stored = Object.keys(d.parts).filter((p) => /^ppt\/media\/.*\.jpe?g$/.test(p)).map((p) => d.parts[p]);
    expect(stored).toHaveLength(jpegs.length);
    for (const j of jpegs) expect(stored.some((s) => s.length === j.bytes.length && s.every((v, i) => v === j.bytes[i]))).toBe(true);
  });
});
