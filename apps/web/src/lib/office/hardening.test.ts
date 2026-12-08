/**
 * What real-world PDFs asked of the converter (spec f14-pdf-to-office.md §3, AC-1917 to AC-1926).
 * `fixtures/paper.pdf` is our own small paper (fixtures/src/paper.fodt): a title page without a
 * running header, two justified columns with raised and lowered figures, a line in a font Office
 * does not have, and a form of ruled rows as its last page.
 */
import { describe, expect, it } from "vitest";
import { checkDocx } from "./check";
import { writeDocx } from "./docx";
import { advanceOf } from "./font-widths";
import { fitLine, pinLine } from "./fit";
import { pdfToDocx, readPdf } from "./node-read";
import { cleanText, esc, findAll, parseXml, type XmlNode } from "./package";
import { attachScripts, type TextLine } from "./page-model";
import { exactBoxes, keepsExact, KEEP, structureDocument, type FlowSection, type PageStats } from "./structure";
import { child, fixture, h, line, model, openDocx, page } from "./test-model";
import { encodePng } from "./png";

const val = (node: XmlNode | undefined, name: string) => child(node, name)?.attrs["w:val"];
const textRuns = (d: ReturnType<typeof openDocx>, root: XmlNode = d.document) => findAll(root, "w:r", d.skip).filter((r) => child(r, "w:t"));
const flowSections = (s: { sections: readonly { kind: string }[] }) => s.sections.filter((x): x is FlowSection => x.kind === "flow");

/** A line as a PDF maker set it: the words of `text` in a face `squeeze` times as wide as Word's, with `gap` points between them. */
function setLine(text: string, x: number, y: number, o: { size?: number; family?: string; squeeze?: number; gap?: number; paragraph?: number } = {}): TextLine {
  const l = line(text, x, y, { size: o.size, family: o.family ?? "Times New Roman", paragraph: o.paragraph });
  let cursor = x;
  l.words = l.words.map((w) => {
    const width = (w.x1 - w.x0) * (o.squeeze ?? 1);
    const placed = { ...w, x0: cursor, x1: cursor + width };
    cursor += width + (o.gap ?? 2.5);
    return placed;
  });
  l.box = { ...l.box, x1: l.words[l.words.length - 1].x1 };
  return l;
}

/** Where Word sets each word of a line written with these adjustments: the widths of the named family, scaled as told. */
function wordStarts(l: TextLine, scale: number, adjusts: ReturnType<typeof pinLine>): number[] {
  const run = l.runs[0];
  const cls = run.family === "Times New Roman" ? "serif" : "sans";
  let x = l.words[0].x0;
  const starts: number[] = [];
  [...l.text].forEach((ch, i) => {
    if (l.words.some((w) => w.start === i)) starts.push(x);
    const adj = adjusts.find((a) => i >= a.at && i < a.at + a.length);
    x += ((advanceOf(ch, cls, run.bold, run.italic) ?? 0) * run.size * (adj?.scale ?? scale)) / 100000 + (adj?.twips ?? 0) / 20;
  });
  return starts;
}

describe("a line keeps its width in exact layout (spec §3 step 3)", () => {
  it("holds every word of a justified line at its place in the PDF, though its blanks are narrower than a space (AC-1918)", () => {
    // TeX sets the blanks of a tight line at 2 pt where a space of Times at 10 pt is 2.5 pt wide.
    const tight = setLine("the quick brown fox jumps over the lazy dog and runs on", 72, 100, { gap: 1.9 });
    const loose = setLine("the quick brown fox jumps over the lazy dog and runs on", 72, 112, { gap: 3.4 });
    for (const l of [tight, loose]) {
      const scale = fitLine(l).scale;
      expect(scale).toBe(100);
      const adjusts = pinLine(l, scale);
      // Only blanks are touched, by character scale (LibreOffice does not set a lone blank closer by spacing).
      expect(adjusts.length).toBeGreaterThan(0);
      for (const a of adjusts) expect(l.text.slice(a.at, a.at + a.length)).toBe(" ");
      expect(adjusts.every((a) => a.scale !== undefined && a.twips === undefined)).toBe(true);
      const starts = wordStarts(l, scale, adjusts);
      l.words.forEach((w, k) => expect(Math.abs(starts[k] - w.x0)).toBeLessThan(0.5));
    }
    // Natural blanks need nothing.
    expect(pinLine(setLine("the quick brown fox jumps over the lazy dog", 72, 100), 100)).toEqual([]);
  });

  it("scales text set in a narrower face than the family it is named by (AC-1918)", () => {
    const condensed = setLine("Identification Number and Certification of the requester", 72, 100, { family: "Arial", squeeze: 0.86, gap: 2.2 });
    const fit = fitLine(condensed);
    expect(fit.scale).toBeGreaterThanOrEqual(85);
    expect(fit.scale).toBeLessThanOrEqual(87);
    const starts = wordStarts(condensed, fit.scale, pinLine(condensed, fit.scale));
    condensed.words.forEach((w, k) => expect(Math.abs(starts[k] - w.x0)).toBeLessThan(0.6));
    // A face within a few percent of the family's is left as it is: the words' boxes are their ink.
    expect(fitLine(setLine("Identification Number and Certification", 72, 100, { family: "Arial", squeeze: 0.98 })).scale).toBe(100);
    // Too little text to tell, and text in a family whose widths are not known here: no scale.
    expect(fitLine(setLine("Page 2", 72, 100, { family: "Arial", squeeze: 0.7 })).scale).toBe(100);
    expect(fitLine(setLine("Identification Number and Certification", 72, 100, { family: "Calibri", squeeze: 0.8 }))).toEqual({ scale: 100, spacing: 0 });
  });

  it("writes a pinned paragraph unjustified in a box with room to spare, so Word cannot wrap or stretch it (AC-1918)", () => {
    const lines = ["a justified paragraph whose lines the maker set tight", "so that each of them fills the measure of the column", "and ends here."].map((t, i) =>
      setLine(t, 72, 100 + 12 * i, { gap: i < 2 ? 1.9 : 2.5, paragraph: 0 }),
    );
    // Both full lines end at the same edge, as justified text does.
    const right = Math.max(lines[0].box.x1, lines[1].box.x1);
    for (const l of lines.slice(0, 2)) {
      const shift = (right - l.box.x1) / (l.words.length - 1);
      l.words = l.words.map((w, k) => ({ ...w, x0: w.x0 + k * shift, x1: w.x1 + k * shift }));
      l.box = { ...l.box, x1: right };
    }
    const doc = model([page(lines)]);
    const [box] = exactBoxes(doc.pages[0]);
    expect(box.align).toBe("both");
    expect(box.pinned).toBe(true);
    const out = writeDocx(doc, "exact");
    expect(checkDocx(out.bytes, doc, "exact")).toEqual({ ok: true });
    const d = openDocx(out.bytes);
    const para = findAll(d.document, "w:txbxContent", d.skip)[0];
    expect(findAll(para, "w:jc").map((j) => j.attrs["w:val"])).toEqual(["left"]);
    // The blanks carry the scale; the text is whole and in order.
    const scaled = textRuns(d).filter((r) => child(child(r, "w:rPr"), "w:w"));
    expect(scaled.length).toBeGreaterThan(0);
    for (const r of scaled) expect(d.textOf(r).trim()).toBe("");
    expect(d.textOf(para)).toBe(lines.map((l) => l.text).join(""));
    // The box is wider than its text: nothing wraps for a hair's difference in a font.
    const extent = findAll(d.document, "wp:extent", d.skip)[0];
    expect(Number(extent.attrs.cx) / 12700).toBeGreaterThan(right - 72 + 1);
  });

  it("gives a line of much larger type than its paragraph a box of its own (AC-1918)", () => {
    const big = line("Form W", 72, 100, { size: 24, bold: true, paragraph: 0 });
    const small = [line("Rev. March of this year", 72, 110, { size: 7, paragraph: 0 }), line("Department of forms", 72, 118, { size: 7, paragraph: 0 })];
    const boxes = exactBoxes(page([big, ...small]));
    expect(boxes.find((b) => b.lines.includes(big))!.lines).toEqual([big]);
  });
});

describe("raised and lowered text (spec §3 step 1)", () => {
  const base = () => line("flow near 40 m a second", 72, 100, { family: "Times New Roman", paragraph: 0 });
  /** A small piece standing right after the word that ends at character `after` of a line. */
  const piece = (of: TextLine, after: number, text: string, dy: number) => {
    const w = of.words.find((x) => x.end === after)!;
    return line(text, w.x1 + 0.2, of.baseline + dy, { size: 6, family: "Times New Roman", paragraph: 1 });
  };

  it("puts an exponent, an index and a footnote mark back into their line as raised and lowered runs (AC-1919)", () => {
    const b = base();
    // The engine leaves room for the exponent between "m" and "a".
    const m = b.words.find((w) => w.text === "m")!;
    b.words = b.words.map((w) => (w.start > m.start ? { ...w, x0: w.x0 + 3.5, x1: w.x1 + 3.5 } : w));
    b.box = { ...b.box, x1: b.box.x1 + 3.5 };
    const exponent = piece(b, m.end, "3", -4);
    const mark = line("1", b.box.x1 + 0.3, 96.5, { size: 6, family: "Times New Roman", paragraph: 2 });
    const [got, ...rest] = attachScripts([b, exponent, mark]);
    expect(rest).toHaveLength(0);
    expect(got.text).toBe("flow near 40 m3 a second1");
    expect(got.runs.filter((r) => r.vert).map((r) => [r.text, r.vert, r.baseSize])).toEqual([
      ["3", "super", 10],
      ["1", "super", 10],
    ]);
    expect(got.runs.find((r) => r.text === "3")!.rise).toBeCloseTo(4, 5);
    // The words are still each word's own, at its place.
    expect(got.words.map((w) => got.text.slice(w.start, w.end))).toEqual(["flow", "near", "40", "m", "3", "a", "second", "1"]);

    const water = line("of H", 72, 200, { family: "Times New Roman", paragraph: 0 });
    const two = line("2", water.box.x1 + 0.2, 201.8, { size: 6, family: "Times New Roman", paragraph: 1 });
    const o = line("O vapour.", two.box.x1 + 0.2, 200, { family: "Times New Roman", paragraph: 2 });
    const [h2o, ...others] = attachScripts([water, two, o]);
    expect(others).toHaveLength(0);
    expect(h2o.text).toBe("of H2O vapour.");
    expect(h2o.runs.filter((r) => r.vert).map((r) => [r.text, r.vert])).toEqual([["2", "sub"]]);
  });

  it("leaves alone what is no script: text of the same size, a line far off, a line one step down (AC-1919)", () => {
    const b = base();
    const same = line("3", b.box.x1 + 0.3, 96, { size: 10, family: "Times New Roman", paragraph: 1 });
    const far = line("3", b.box.x1 + 40, 96, { size: 6, family: "Times New Roman", paragraph: 2 });
    const next = line("3", b.box.x1 + 0.3, 112, { size: 6, family: "Times New Roman", paragraph: 3 });
    expect(attachScripts([b, same, far, next])).toHaveLength(4);
  });

  it("writes them raised by the PDF's own distance in exact layout and as superscript and subscript in flowing text (AC-1919)", async () => {
    const exact = openDocx((await pdfToDocx(fixture("paper"), "exact")).bytes);
    const raised = textRuns(exact).filter((r) => child(child(r, "w:rPr"), "w:position"));
    expect(raised.map((r) => exact.textOf(r).trim()).sort()).toEqual(["1", "2", "2", "3"]);
    for (const r of raised) {
      const rPr = child(r, "w:rPr")!;
      const up = Number(val(rPr, "w:position"));
      expect(up * (exact.textOf(r).trim() === "2" ? -1 : 1)).toBeGreaterThan(0);
      // The size is the small one the PDF drew, not Word's own script size.
      expect(Number(val(rPr, "w:sz"))).toBeLessThan(16);
      expect(child(rPr, "w:vertAlign")).toBeUndefined();
    }
    // The line is one paragraph line in one box: "m", its exponent and the rest.
    const paragraph = findAll(exact.document, "w:p", exact.skip).find((p) => !findAll(p, "wps:txbx").length && exact.textOf(p).includes("CO2 and H2O"))!;
    expect(exact.textOf(paragraph)).toContain("40 m3 a second");

    const flow = openDocx((await pdfToDocx(fixture("paper"), "flow")).bytes);
    const scripts = textRuns(flow).filter((r) => child(child(r, "w:rPr"), "w:vertAlign"));
    expect(scripts.map((r) => [flow.textOf(r).trim(), val(child(r, "w:rPr"), "w:vertAlign")]).sort()).toEqual([
      ["1", "superscript"],
      ["2", "subscript"],
      ["2", "subscript"],
      ["3", "superscript"],
    ]);
    // Word shrinks a script itself: the run carries the size of the text around it.
    for (const r of scripts) expect(val(child(r, "w:rPr"), "w:sz")).toBe("20");
  });
});

describe("pages kept as they are in flowing text (spec §3 step 2)", () => {
  const stats = (o: Partial<PageStats>): PageStats => ({ chars: 2000, turned: 0, sideBySide: 0, stray: 0, aligned: 0, looseRules: 0, shapes: 0, ...o });

  it("keeps a page by what the structure pass measured, and lets running text flow (AC-1920)", () => {
    expect(keepsExact(stats({}))).toBe(false);
    // Running text with a ruled table, a few tabbed lines, a logo.
    expect(keepsExact(stats({ sideBySide: 0.1, stray: 0.05, shapes: 12 }))).toBe(false);
    expect(keepsExact(stats({ looseRules: 40 }))).toBe(false);
    expect(keepsExact(stats({ aligned: 0.6 }))).toBe(false);
    // A form: boxes and rules with labels set at their places.
    expect(keepsExact(stats({ looseRules: KEEP.rules, sideBySide: 0.06 }))).toBe(true);
    // Rows of labels in line with one another over a rule each: a table only by alignment, whose rules flowing text would lose.
    expect(keepsExact(stats({ looseRules: KEEP.rules, aligned: 0.8 }))).toBe(true);
    // A page of labels, a figure with turned axis text, a vector chart.
    expect(keepsExact(stats({ sideBySide: 0.25, stray: 0.2 }))).toBe(true);
    expect(keepsExact(stats({ turned: 0.2 }))).toBe(true);
    expect(keepsExact(stats({ shapes: KEEP.shapes }))).toBe(true);
    // A page with little text always flows: a cover, a short letter.
    expect(keepsExact(stats({ chars: KEEP.minChars - 1, turned: 0.9, shapes: 500 }))).toBe(false);
  });

  it("counts a page of labels beside ruled lines as placed, and a page of paragraphs as not (AC-1920)", () => {
    const labels = Array.from({ length: 16 }, (_, r) => [0, 1, 2].map((c) => line(`Label ${r} ${"abcdefghij".slice(0, 4 + ((r + c) % 5))}`, 72 + 165 * c, 120 + 24 * r, { size: 8, paragraph: 3 * r + c }))).flat();
    const rules = Array.from({ length: 16 }, (_, r) => h(124 + 24 * r, 72, 520));
    const form = page(labels, { rules });
    const prose = page(Array.from({ length: 30 }, (_, i) => line("words that fill the measure of the line right out to its end", 72, 100 + 13 * i, { paragraph: 0, right: 330 })));
    const s = structureDocument(model([prose, form]));
    const [formPage] = [...s.kept.keys()];
    expect(s.kept.size).toBe(1);
    expect(formPage.index).toBe(1);
    expect(s.kept.get(formPage)).toMatchObject({ looseRules: 16, turned: 0 });
    expect(s.kept.get(formPage)!.aligned).toBeGreaterThan(0.9);
    expect(s.sections.map((x) => x.kind)).toEqual(["flow", "exact"]);
  });

  it("writes a kept page in exact layout as a section of its own, with its backdrop, inside the flowing document (AC-1920)", async () => {
    const backdrops: number[][] = [];
    const conversion = await readPdf(fixture("paper"), {
      layout: "flow",
      drawBackdrops: async (_pdf, pages) => {
        backdrops.push(pages);
        return new Map(pages.map((p) => [p, { bytes: encodePng(new Uint8Array(16).fill(255), 2, 2), mime: "image/png" as const, width: 2, height: 2 }]));
      },
    });
    const result = conversion.write("flow");
    expect(result.check).toEqual({ ok: true });
    // Only the kept page (the form, page 4) has its drawing rendered.
    expect(backdrops).toEqual([[3]]);
    const d = openDocx(result.bytes);
    const children = d.bodyChildren;
    const sectionOf = (node: XmlNode) => {
      const at = children.indexOf(node);
      return children.slice(0, at + 1).filter((c) => c.name === "w:sectPr" || (c.name === "w:p" && findAll(c, "w:sectPr").length)).length;
    };
    const boxed = children.filter((c) => findAll(c, "wps:txbx", d.skip).length);
    expect(boxed.length).toBeGreaterThan(0);
    const sections = findAll(d.document, "w:sectPr");
    // Every text box stands in the last section, which has no margins and no columns: the page as it was.
    expect(new Set(boxed.map(sectionOf))).toEqual(new Set([sections.length - 1]));
    const last = sections[sections.length - 1];
    expect(child(last, "w:pgMar")!.attrs).toMatchObject({ "w:top": "0", "w:left": "0" });
    expect(child(last, "w:cols")).toBeUndefined();
    expect(val(last, "w:type")).toBe("nextPage");
    const labels = findAll(d.document, "w:txbxContent", d.skip).map((t) => d.textOf(t));
    for (const label of ["Site name", "Grid reference", "Water temperature", "Filed on", "Field sheet"]) expect(labels.some((t) => t.includes(label))).toBe(true);
    expect(findAll(d.document, "a:blip", d.skip)).toHaveLength(1);
    // The pages before it flow: paragraphs in the body, no boxes.
    expect(children.filter((c) => c.name === "w:p" && !findAll(c, "wps:txbx", d.skip).length && d.textOf(c).length > 200).length).toBeGreaterThan(10);
  });
});

describe("running headers and columns in flowing text (spec §3 step 2)", () => {
  it("starts a running header on the page it first stands on, and never on the pages before it (AC-1921)", async () => {
    const conversion = await readPdf(fixture("paper"));
    const header = "Tidewater Review, volume 12";
    // The PDF: no header on the title page, the header on every page after it.
    expect(conversion.model.pages.map((p) => p.lines.some((l) => l.text === header))).toEqual([false, true, true, true]);
    const result = conversion.write("flow");
    expect(result.check).toEqual({ ok: true });
    const d = openDocx(result.bytes);
    const headerOf = (sect: XmlNode) => {
      const id = child(sect, "w:headerReference")?.attrs["r:id"];
      const rel = findAll(d.xml("word/_rels/document.xml.rels"), "Relationship").find((r) => r.attrs.Id === id);
      return rel ? d.textOf(d.xml(`word/${rel.attrs.Target}`)) : null;
    };
    const sections = findAll(d.document, "w:sectPr");
    const headers = sections.map(headerOf);
    // Every section says which header it has (one without a reference would take the one before it).
    expect(headers.every((x) => x !== null)).toBe(true);
    const from = headers.indexOf(header);
    expect(from).toBeGreaterThan(0);
    expect(headers.slice(0, from).every((x) => x === "")).toBe(true);
    // The section the header starts in starts on a new page: where the PDF's second page starts.
    expect(val(sections[from], "w:type")).toBe("nextPage");
    // The text of page 1 comes before that section's end, the header itself is in no body paragraph of the flowing pages.
    const bodyText = d.bodyChildren.filter((c) => c.name === "w:p" && !findAll(c, "wps:txbx", d.skip).length).map((p) => d.textOf(p));
    expect(bodyText.some((t) => t === header)).toBe(false);
    expect(bodyText[0]).toBe("Silt and salt in the lower estuary");
  });

  it("keeps a header of the first pages only until the page it stops on, and drops no line of text (AC-1921)", () => {
    const body = (n: number) => line(`Body of page ${n} with words of its own to read.`, 72, 200, { paragraph: 1 });
    const head = () => line("Annual report", 72, 40, { size: 9, paragraph: 0 });
    const doc = model([page([body(1)]), page([head(), body(2)]), page([head(), body(3)]), page([head(), body(4)])]);
    const s = structureDocument(doc);
    const flows = flowSections(s);
    expect(flows.map((x) => x.header.length)).toEqual([0, 1]);
    expect(flows[1].newPage).toBe(true);
    const out = writeDocx(doc, "flow");
    expect(checkDocx(out.bytes, doc, "flow", out.structure)).toEqual({ ok: true });
    const d = openDocx(out.bytes);
    expect(Object.keys(d.parts).filter((p) => /word\/header\d+\.xml/.test(p)).map((p) => d.textOf(d.xml(p))).sort()).toEqual(["", "Annual report"]);
  });

  it("leaves a line that only some pages repeat in the flow, on the pages that have it (AC-1921)", () => {
    const body = (n: number) => line(`Table ${n} with words of its own to read on this page.`, 72, 200, { paragraph: 1 });
    const head = () => line("Statistical release", 72, 40, { size: 9, paragraph: 0 });
    const more = () => line("(continued on next page)", 400, 800, { size: 9, paragraph: 2 });
    // Ten pages, all with the header; the note at the foot of pages 2, 3, 5, 6 and 8 only.
    const doc = model(Array.from({ length: 10 }, (_, i) => page([head(), body(i + 1), ...([1, 2, 4, 5, 7].includes(i) ? [more()] : [])])));
    const s = structureDocument(doc);
    expect(s.header.map((p) => p.lines[0].text)).toEqual(["Statistical release"]);
    expect(s.footer).toHaveLength(0);
    const out = writeDocx(doc, "flow");
    expect(checkDocx(out.bytes, doc, "flow", out.structure)).toEqual({ ok: true });
    const d = openDocx(out.bytes);
    // Five times in the body, after the text of the pages that have it; in no footer.
    const texts = d.bodyChildren.filter((c) => c.name === "w:p").map((p) => d.textOf(p)).filter(Boolean);
    expect(texts.filter((t) => t === "(continued on next page)")).toHaveLength(5);
    expect(texts[texts.indexOf("(continued on next page)") - 1]).toBe("Table 2 with words of its own to read on this page.");
    expect(Object.keys(d.parts).filter((p) => /word\/footer\d+\.xml/.test(p)).map((p) => d.textOf(d.xml(p))).join("")).toBe("");
  });

  it("writes the columns of a page as Word columns in a section that goes on in the same page (AC-1922)", async () => {
    const conversion = await readPdf(fixture("paper"));
    const s = structureDocument(conversion.model);
    const flows = flowSections(s);
    // The title across the page, then two columns on page 1; two columns on pages 2 and 3 (a new section, for the header that starts there).
    expect(flows.map((x) => x.columns)).toEqual([1, 2, 2]);
    expect(flows.map((x) => x.newPage)).toEqual([true, false, true]);
    const d = openDocx(conversion.write("flow").bytes);
    const sections = findAll(d.document, "w:sectPr");
    const cols = sections.map((x) => child(x, "w:cols")?.attrs["w:num"] ?? "1");
    expect(cols).toEqual(["1", "2", "2", "1"]);
    expect(val(sections[1], "w:type")).toBe("continuous");
    // The gap between the columns is the PDF's (8 mm), and the text is in reading order: down the first column, then the second.
    expect(Number(child(sections[1], "w:cols")!.attrs["w:space"]) / 20).toBeCloseTo(22.7, 0);
    const text = d.textOf(d.document);
    const first = conversion.model.pages[0].lines.filter((l) => l.box.x1 < 300 && l.size < 11);
    const second = conversion.model.pages[0].lines.filter((l) => l.box.x0 > 300 && l.size < 11);
    expect(first.length).toBeGreaterThan(20);
    expect(second.length).toBeGreaterThan(20);
    const at = (l: TextLine) => text.indexOf(cleanText(l.text).trim().slice(0, 40));
    expect(Math.max(...first.slice(0, 5).map(at))).toBeLessThan(Math.min(...second.slice(0, 5).map(at)));
    // No column of running text is laid out with tabs or a table.
    expect(findAll(d.document, "w:tbl")).toHaveLength(0);
  });

  it("keeps text turned on the page at its place, in a turned box hung on the page's first paragraph, and moves no flowing text for it (AC-1928)", () => {
    const prose = (n: number) => Array.from({ length: 8 }, (_, i) => line(`page ${n} has words that fill the measure of the line right out`, 72, 100 + 13 * i, { paragraph: 0, right: 330 }));
    // A stamp up the left margin of page 2, as a preprint server prints it.
    const stamp = { ...line("preprint 1234.5678 of 2 August", 20, 600, { size: 20, paragraph: 9 }), turn: 270 };
    const doc = model([page(prose(1)), page([...prose(2), stamp])]);
    const out = writeDocx(doc, "flow");
    expect(checkDocx(out.bytes, doc, "flow", out.structure)).toEqual({ ok: true });
    const d = openDocx(out.bytes);
    const boxes = findAll(d.document, "wps:txbx", d.skip);
    expect(boxes.map((b) => d.textOf(b))).toEqual(["preprint 1234.5678 of 2 August"]);
    // Turned a quarter, as on the page.
    expect(findAll(d.document, "wps:bodyPr", d.skip)[0].attrs.vert ?? findAll(d.document, "a:xfrm", d.skip)[0].attrs.rot).toBeTruthy();
    // The body is the two paragraphs of prose and nothing else: the box hangs on the second page's paragraph.
    const paragraphs = d.bodyChildren.filter((c) => c.name === "w:p");
    expect(paragraphs).toHaveLength(2);
    expect(findAll(paragraphs[0], "wps:txbx", d.skip)).toHaveLength(0);
    expect(findAll(paragraphs[1], "wps:txbx", d.skip)).toHaveLength(1);
    expect(findAll(paragraphs[1], "wp:positionH", d.skip)[0].attrs.relativeFrom).toBe("page");
    // It does not push the margins out either: the text starts where the prose does.
    expect(child(findAll(d.document, "w:sectPr")[0], "w:pgMar")!.attrs["w:left"]).toBe("1440");
  });

  it("does not call short side-by-side pieces columns (AC-1922)", () => {
    const rows = Array.from({ length: 4 }, (_, i) => [line(`Left note ${i}`, 72, 100 + 14 * i, { paragraph: i }), line(`Right note ${i}`, 330, 100 + 14 * i, { paragraph: 10 + i })]).flat();
    const s = structureDocument(model([page(rows)]));
    expect(flowSections(s).map((x) => x.columns)).toEqual([1]);
  });
});

describe("fonts, tables and text an XML file cannot carry", () => {
  it("names the one font of paper.pdf that Office does not have by its class (AC-1917)", async () => {
    const conversion = await readPdf(fixture("paper"));
    const listing = conversion.model.pages.flatMap((p) => p.lines).find((l) => l.text.startsWith("gauge --site"))!;
    expect(listing.runs.map((r) => r.family)).toEqual(["Courier New"]);
    expect(new Set(conversion.model.pages.flatMap((p) => p.lines).flatMap((l) => l.runs.map((r) => r.family)))).toEqual(new Set(["Liberation Serif", "Liberation Sans", "Courier New"]));
  });

  it("gives the last column of a table found from aligned text room to the end of the measure (AC-1906)", () => {
    const rows = Array.from({ length: 5 }, (_, r) => [line(`Site ${r}`, 72, 300 + 18 * r, { size: 8, paragraph: 3 * r }), line(`Grid ${r}`, 240, 300 + 18 * r, { size: 8, paragraph: 3 * r + 1 }), line(r === 2 ? "Water temperature" : `Date ${r}`, 400, 300 + 18 * r, { size: 8, paragraph: 3 * r + 2 })]).flat();
    const prose = Array.from({ length: 6 }, (_, i) => line("words that fill the measure of the line right out to its very end and a little further still", 72, 100 + 13 * i, { paragraph: 100, right: 520 }));
    const doc = model([page([...prose, ...rows])]);
    const out = writeDocx(doc, "flow");
    const d = openDocx(out.bytes);
    const grid = findAll(d.document, "w:gridCol").map((g) => Number(g.attrs["w:w"]) / 20);
    expect(grid).toHaveLength(3);
    // The last cell's text ends at 400 pt plus its width; the column runs on to the right margin.
    const longest = Math.max(...rows.filter((l) => l.box.x0 === 400).map((l) => l.box.x1 - l.box.x0));
    expect(grid[2]).toBeGreaterThan(longest + 20);
    expect(72 + grid.reduce((a, b) => a + b, 0)).toBeCloseTo(520, 0);
  });

  it("drops the characters XML cannot carry with one function, in text, in attributes and in the check (AC-1923)", () => {
    const dirty = "a\u0000b\u000bc\td\ne\u{1F600}f\ud83dg￿h￾i<&>\"";
    expect(cleanText(dirty)).toBe('abc\td\ne\u{1F600}fghi<&>"');
    // The writer escapes what the same function left.
    expect(esc(dirty)).toBe("abc\td\ne\u{1F600}fghi&lt;&amp;&gt;&quot;");
    // What it writes parses, and reads back as the cleaned text; the parser refuses what the function would have dropped.
    const tree = parseXml(`<a b="${esc(dirty)}">${esc(dirty)}</a>`);
    expect(tree.children.join("")).toBe(cleanText(dirty));
    expect(tree.attrs.b).toBe(cleanText(dirty));
    for (const bad of ["\u0001", "\u000b", "￿", "\ud83d"]) expect(() => parseXml(`<a>x${bad}y</a>`)).toThrow("forbidden character");
    // A line with such characters converts and passes the read-back check in both layouts.
    const doc = model([page([line(`Total\u0002 due\ud83d: 424.20`, 72, 100)])]);
    for (const layout of ["exact", "flow"] as const) {
      const out = writeDocx(doc, layout);
      expect(checkDocx(out.bytes, doc, layout, out.structure)).toEqual({ ok: true });
      expect(openDocx(out.bytes).textOf(openDocx(out.bytes).document)).toBe("Total due: 424.20");
    }
  });

  it("writes the text of an OCR'd scan as text in both layouts, without the picture of the page (AC-1925)", () => {
    const media = { bytes: encodePng(new Uint8Array(16).fill(255), 2, 2), mime: "image/png" as const, width: 2, height: 2 };
    const ocr = [line("Scanned and read by an OCR tool", 72, 100, { hidden: true, paragraph: 0 }), line("so its words can be edited.", 72, 114, { hidden: true, paragraph: 0 })];
    const doc = model([page(ocr, { pictures: [{ box: { x0: 0, y0: 0, x1: 595, y1: 842 }, media: "m" }] })], [["m", media]]);
    for (const layout of ["exact", "flow"] as const) {
      const out = writeDocx(doc, layout);
      expect(checkDocx(out.bytes, doc, layout, out.structure)).toEqual({ ok: true });
      const d = openDocx(out.bytes);
      expect(d.textOf(d.document).replace(/\s+/g, " ")).toContain("Scanned and read by an OCR tool");
      expect(d.textOf(d.document)).toContain("so its words can be edited.");
      expect(findAll(d.document, "a:blip", d.skip)).toHaveLength(0);
      // Shown text: no run is hidden.
      expect(findAll(d.document, "w:vanish")).toHaveLength(0);
    }
    // Losing that text fails the check.
    const out = writeDocx(doc, "exact");
    const emptied = model([page([], { pictures: doc.pages[0].pictures })], [["m", media]]);
    expect(checkDocx(writeDocx(emptied, "exact").bytes, doc, "exact")).toMatchObject({ ok: false });
    expect(out.bytes.length).toBeGreaterThan(0);
  });
});
