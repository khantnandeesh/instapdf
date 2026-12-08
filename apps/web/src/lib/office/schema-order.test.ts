/**
 * Children in the schema's order (spec f14-pdf-to-office.md §3 step 4, AC-1929). Word reads a part
 * strictly by the schema where LibreOffice, the oracle we can run, does not: an element out of its
 * place is caught here, on every part of every fixture's output in both layouts.
 */
import { describe, expect, it } from "vitest";
import { writeDocx, type WordLayout } from "./docx";
import { pdfToDocx } from "./node-read";
import { parseXml, type XmlNode } from "./package";
import { fixture, h, line, model, openDocx, orderErrors, page, SCHEMA_ORDER, v } from "./test-model";
import { encodePng } from "./png";

const LAYOUTS: WordLayout[] = ["exact", "flow"];
const FIXTURES = ["article", "invoice", "letter", "lists", "paper", "report", "tests/parity/editor/scripts-libreoffice.pdf"];
const W = 'xmlns:w="w"';

/** Every XML part of a package but the relationships and content types (they are not WordprocessingML), with what is out of order in it. */
function packageErrors(bytes: Uint8Array): string[] {
  const d = openDocx(bytes);
  const out: string[] = [];
  for (const path of Object.keys(d.parts)) if (/^word\/[^/]+\.xml$/.test(path)) out.push(...orderErrors(d.xml(path), path));
  return out;
}

/** How many elements of the tree the lists cover, by name. */
function covered(root: XmlNode, seen = new Map<string, number>()): Map<string, number> {
  if (SCHEMA_ORDER[root.name]) seen.set(root.name, (seen.get(root.name) ?? 0) + 1);
  for (const c of root.children) if (typeof c !== "string") covered(c, seen);
  return seen;
}

describe("the schema's order of children (AC-1929)", () => {
  it("finds a child before one the schema puts ahead of it, a child given twice and a child with no place", () => {
    // The fault this check was written for: the section's properties before the paragraph mark's run properties.
    const wrong = parseXml(`<w:p ${W}><w:pPr><w:spacing/><w:sectPr><w:pgSz/><w:pgMar/></w:sectPr><w:rPr><w:sz/><w:szCs/></w:rPr></w:pPr></w:p>`);
    expect(orderErrors(wrong)).toEqual(["/w:p/w:pPr: <w:rPr> comes after <w:sectPr>, the schema puts it before"]);
    const right = parseXml(`<w:p ${W}><w:pPr><w:spacing/><w:rPr><w:sz/><w:szCs/></w:rPr><w:sectPr><w:pgSz/><w:pgMar/></w:sectPr></w:pPr></w:p>`);
    expect(orderErrors(right)).toEqual([]);
    expect(orderErrors(parseXml(`<w:rPr ${W}><w:sz/><w:rFonts/></w:rPr>`))).toHaveLength(1);
    expect(orderErrors(parseXml(`<w:rPr ${W}><w:rStyle/><w:w/><w:spacing/></w:rPr>`))).toHaveLength(1);
    expect(orderErrors(parseXml(`<w:sectPr ${W}><w:pgSz/><w:type/></w:sectPr>`))).toHaveLength(1);
    expect(orderErrors(parseXml(`<w:tblPr ${W}><w:tblLayout/><w:tblW/></w:tblPr>`))).toHaveLength(1);
    expect(orderErrors(parseXml(`<w:tcPr ${W}><w:vAlign/><w:gridSpan/></w:tcPr>`))).toHaveLength(1);
    expect(orderErrors(parseXml(`<w:tcPr ${W}><w:tcW/><w:tcW/></w:tcPr>`))).toEqual(["/w:tcPr: <w:tcW> is given twice"]);
    expect(orderErrors(parseXml(`<w:pPr ${W}><w:jc/><w:colour/></w:pPr>`))).toEqual(["/w:pPr: <w:colour> has no place in <w:pPr>"]);
    // Every level is looked at, the fallback copies too.
    expect(orderErrors(parseXml(`<w:body ${W} xmlns:mc="mc"><mc:Fallback><w:p><w:pPr><w:jc/><w:spacing/></w:pPr></w:p></mc:Fallback></w:body>`))).toHaveLength(1);
  });

  it.each(FIXTURES)("writes every part of %s in the schema's order, in both layouts", async (name) => {
    for (const layout of LAYOUTS) {
      const out = await pdfToDocx(fixture(name), layout);
      expect(packageErrors(out.bytes), `${name}, ${layout}`).toEqual([]);
    }
  });

  it("writes hand-made pages in the schema's order: a section per page, a ruled table with merged cells, a list, a link, raised text and a backdrop", () => {
    const png = { bytes: encodePng(new Uint8Array(16).fill(255), 2, 2), mime: "image/png" as const, width: 2, height: 2 };
    const raised = line("m2", 300, 60, { paragraph: 9 });
    raised.runs = [
      { ...raised.runs[0], end: 1, text: "m" },
      { ...raised.runs[0], start: 1, end: 2, text: "2", size: 6, vert: "super", rise: 4, baseSize: 10 },
    ];
    const grid = [h(100, 72, 372), h(130, 72, 372), h(160, 72, 372), v(72, 100, 160), v(222, 100, 130), v(372, 100, 160)];
    const cells = [line("Item", 80, 120, { paragraph: 1 }), line("Price", 230, 120, { paragraph: 2 }), line("Both columns", 80, 150, { paragraph: 3 })];
    const list = ["• first thing", "• second thing", "• third thing"].map((t, i) => line(t, 72, 220 + 14 * i, { paragraph: 4 + i }));
    const linked = line("See example.org for more", 72, 300, { paragraph: 8, link: "https://example.org/" });
    const pages = [
      page([line("A heading", 72, 60, { size: 20, bold: true, paragraph: 0 }), raised, ...cells, ...list, linked], { rules: grid, pictures: [{ box: { x0: 72, y0: 400, x1: 172, y1: 460 }, media: "m" }], backdrop: "b", drawn: true }),
      page([line("Second page, wider than tall", 72, 60)], { width: 842, height: 595 }),
    ];
    const doc = model(pages, [["m", png], ["b", png]]);
    const seen = new Map<string, number>();
    for (const layout of LAYOUTS) {
      const out = writeDocx(doc, layout);
      expect(packageErrors(out.bytes), layout).toEqual([]);
      const d = openDocx(out.bytes);
      for (const path of Object.keys(d.parts)) if (/^word\/[^/]+\.xml$/.test(path)) covered(d.xml(path), seen);
    }
    // The check is not empty-handed: these elements were written and held against their lists.
    for (const name of ["w:pPr", "w:rPr", "w:sectPr", "w:tblPr", "w:tcPr", "w:style", "wp:anchor", "wps:wsp", "mc:AlternateContent"]) expect(seen.get(name) ?? 0, name).toBeGreaterThan(0);
  });

  it("ends a page's section in the paragraph that holds its anchors, the mark's run properties before the section's (CT_PPr)", () => {
    const d = openDocx(writeDocx(model([page([line("One", 72, 100)]), page([line("Two", 72, 100)])]), "exact").bytes);
    const first = d.bodyChildren[0];
    const names = first.children.filter((c): c is XmlNode => typeof c !== "string" && c.name === "w:pPr")[0].children.map((c) => (c as XmlNode).name);
    expect(names).toEqual(["w:spacing", "w:rPr", "w:sectPr"]);
  });
});
