import { strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { checkDocx } from "./check";
import { writeDocx, scriptSegments, type WordLayout } from "./docx";
import { pdfToDocx, readPdf } from "./node-read";
import { findAll, type XmlNode } from "./package";
import { officeFamily, officeFont } from "./fonts";
import { cleanText, type Media } from "./page-model";
import { descentOf } from "./structure";
import { child, fixture, h, line, model, openDocx, orderErrors, page, v } from "./test-model";
import { encodePng } from "./png";

const EMU = 12700;
/** The fixtures reportlab made (fixtures/reportlab/generate.py). */
const REPORTLAB = "apps/web/src/lib/office/fixtures/reportlab";
const LAYOUTS: WordLayout[] = ["exact", "flow"];
const val = (node: XmlNode | undefined, name: string) => child(node, name)?.attrs["w:val"];
const num = (s: string | undefined) => Number(s);
/** The text boxes of a document: where each stands on its page (points) and its paragraphs. */
function textBoxes(doc: ReturnType<typeof openDocx>) {
  return findAll(doc.document, "wp:anchor", doc.skip)
    .filter((a) => findAll(a, "wps:txbx").length)
    .map((a) => {
      const off = (name: string) => num(findAll(child(a, name)!, "wp:posOffset")[0].children.join("")) / EMU;
      const extent = child(a, "wp:extent")!;
      const paragraphs = findAll(a, "w:p");
      return { x: off("wp:positionH"), y: off("wp:positionV"), w: num(extent.attrs.cx) / EMU, h: num(extent.attrs.cy) / EMU, from: [child(a, "wp:positionH")!.attrs.relativeFrom, child(a, "wp:positionV")!.attrs.relativeFrom], paragraphs, node: a };
    });
}
const png = (w: number, hgt: number): Media => ({ bytes: encodePng(new Uint8Array(w * hgt * 4).fill(255), w, hgt), mime: "image/png", width: w, height: hgt });

describe("the .docx package (spec f14-pdf-to-office.md §3; AC-1904)", () => {
  it.each(LAYOUTS)("writes a package whose parts all parse and whose relationships all resolve, %s layout (AC-1904)", (layout) => {
    const doc = model([page([line("Hello there", 72, 100)]), page([line("Second page", 72, 100)])]);
    const out = writeDocx(doc, layout);
    // A ZIP whose first entry is the content types, as Office expects.
    expect([...out.bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 3, 4]);
    expect(strFromU8(out.bytes.subarray(30, 30 + 19))).toBe("[Content_Types].xml");
    const d = openDocx(out.bytes);
    for (const part of ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml", "word/settings.xml", "word/fontTable.xml"]) expect(Object.keys(d.parts)).toContain(part);
    expect(d.raw("[Content_Types].xml")).toContain("application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml");
    expect(d.raw("_rels/.rels")).toContain('Target="word/document.xml"');
    expect(d.document.name).toBe("w:document");
    expect(checkDocx(out.bytes, doc, layout, out.structure)).toEqual({ ok: true });
  });

  it.each(LAYOUTS)("carries markup characters, astral characters and no control characters, %s layout (AC-1904)", (layout) => {
    const text = `Tom & "Jerry" <b> 'q' ]]> é 漢 😀 \u0001end`;
    const doc = model([page([line(text, 72, 100)])]);
    const out = writeDocx(doc, layout);
    const d = openDocx(out.bytes);
    expect(d.textOf(d.document)).toBe(cleanText(text));
    expect(d.textOf(d.document)).not.toContain("\u0001");
    expect(checkDocx(out.bytes, doc, layout, out.structure)).toEqual({ ok: true });
  });

  it("writes the same bytes for the same model (no clock in the package)", () => {
    const doc = () => model([page([line("Hello there", 72, 100)])]);
    expect(writeDocx(doc(), "exact").bytes).toEqual(writeDocx(doc(), "exact").bytes);
  });
});

describe('"Same as the PDF" layout (spec §3 step 3; AC-1905)', () => {
  it("gives every page its own section of the page's size (AC-1905)", () => {
    const doc = model([page([line("Portrait", 72, 100)]), page([line("Landscape", 72, 100)], { width: 842, height: 595 })]);
    const d = openDocx(writeDocx(doc, "exact").bytes);
    const sections = findAll(d.document, "w:sectPr");
    expect(sections).toHaveLength(2);
    expect(sections.map((s) => [child(s, "w:pgSz")!.attrs["w:w"], child(s, "w:pgSz")!.attrs["w:h"]])).toEqual([["11900", "16840"], ["16840", "11900"]]);
    expect(child(sections[1], "w:pgSz")!.attrs["w:orient"]).toBe("landscape");
  });

  it("keeps each run's font, size, weight, slant and colour (AC-1905)", () => {
    const doc = model([page([line("Bold red serif", 72, 100, { size: 13.5, bold: true, italic: true, color: "C00000", family: "Liberation Serif" }), line("Plain", 72, 200)])]);
    const d = openDocx(writeDocx(doc, "exact").bytes);
    const runs = findAll(d.document, "w:r", d.skip).filter((r) => child(r, "w:t"));
    const styled = d.runProps(runs.find((r) => d.textOf(r) === "Bold red serif")!);
    expect(child(styled, "w:rFonts")!.attrs["w:ascii"]).toBe("Liberation Serif");
    expect(child(styled, "w:b")).toBeDefined();
    expect(child(styled, "w:i")).toBeDefined();
    expect(val(styled, "w:color")).toBe("C00000");
    expect(val(styled, "w:sz")).toBe("27");
    const plain = d.runProps(runs.find((r) => d.textOf(r) === "Plain")!);
    expect(child(plain, "w:b")).toBeUndefined();
    expect(child(plain, "w:i")).toBeUndefined();
    expect(val(plain, "w:sz")).toBe("20");
  });

  it("puts a text box and, for readers without them, its fallback copy (AC-1905)", () => {
    const d = openDocx(writeDocx(model([page([line("Hello there", 72, 100)])]), "exact").bytes);
    const alt = findAll(d.document, "mc:AlternateContent");
    expect(alt).toHaveLength(1);
    expect(child(alt[0], "mc:Choice")!.attrs.Requires).toBe("wps");
    expect(findAll(child(alt[0], "mc:Fallback")!, "v:textbox")).toHaveLength(1);
    expect(findAll(child(alt[0], "mc:Fallback")!, "w:t")[0].children.join("")).toBe("Hello there");
  });

  it.each(["letter", "invoice", "article"])("places every text box of %s.pdf within 1 pt of its PDF line (AC-1905)", async (name) => {
    const conversion = await readPdf(fixture(name));
    const result = conversion.write("exact");
    expect(result.check).toEqual({ ok: true });
    const d = openDocx(result.bytes);
    const sections = findAll(d.document, "w:sectPr");
    expect(sections).toHaveLength(conversion.model.pages.length);
    conversion.model.pages.forEach((p, i) => {
      expect(Math.abs(num(child(sections[i], "w:pgSz")!.attrs["w:w"]) / 20 - p.width)).toBeLessThanOrEqual(0.05);
      expect(Math.abs(num(child(sections[i], "w:pgSz")!.attrs["w:h"]) / 20 - p.height)).toBeLessThanOrEqual(0.05);
    });
    // Each box is found again by its first line; the boxes come page by page, so lines are taken in page order.
    const lines = conversion.model.pages.flatMap((p) => p.lines.filter((l) => !l.hidden && !l.turn));
    const boxes = textBoxes(d);
    expect(boxes.length).toBeGreaterThan(3);
    let checked = 0;
    for (const box of boxes) {
      expect(box.from).toEqual(["page", "page"]);
      const first = box.paragraphs[0];
      const text = firstLineText(first, d);
      const at = lines.findIndex((l) => cleanText(l.text) === text);
      if (at < 0) continue;
      const [l] = lines.splice(at, 1);
      const pPr = child(first, "w:pPr")!;
      const pitch = num(child(pPr, "w:spacing")!.attrs["w:line"]) / 20;
      const descent = Math.max(...l.runs.map((r) => descentOf(r.family) * r.size));
      expect(Math.abs(box.y + pitch - descent - l.baseline), `baseline of "${text}"`).toBeLessThanOrEqual(1);
      const jc = val(pPr, "w:jc");
      const indent = num(child(pPr, "w:ind")?.attrs["w:firstLine"] ?? "0") / 20;
      if (jc === "right") expect(Math.abs(box.x + box.w - l.box.x1), `right edge of "${text}"`).toBeLessThanOrEqual(1);
      else if (jc !== "center") expect(Math.abs(box.x + indent - l.box.x0), `left edge of "${text}"`).toBeLessThanOrEqual(1);
      else expect(Math.abs(box.x + box.w / 2 - (l.box.x0 + l.box.x1) / 2), `centre of "${text}"`).toBeLessThanOrEqual(1);
      checked++;
    }
    expect(checked).toBe(boxes.length);
  });

  it("keeps a link on its words (AC-1905)", async () => {
    const d = openDocx((await pdfToDocx(fixture("letter"), "exact")).bytes);
    const links = findAll(d.document, "w:hyperlink", d.skip);
    expect(links.length).toBeGreaterThan(0);
    expect(d.raw("word/_rels/document.xml.rels")).toMatch(/Target="https:\/\/example\.org\/roof-works"[^>]*TargetMode="External"|TargetMode="External"[^>]*Target="https:\/\/example\.org\/roof-works"/);
    expect(d.textOf(links[0]).length).toBeGreaterThan(0);
  });
});

/** The text of a text box paragraph up to its first line end. */
function firstLineText(p: XmlNode, d: ReturnType<typeof openDocx>): string {
  let s = "";
  const walk = (node: XmlNode): boolean => {
    for (const c of node.children) {
      if (typeof c === "string") continue;
      if (c.name === "w:br") return false;
      if (c.name === "w:tab") s += "\t";
      else if (c.name === "w:t") s += c.children.join("");
      else if (!d.skip.has(c.name) && !walk(c)) return false;
    }
    return true;
  };
  walk(p);
  return s;
}

describe('"Flowing text" layout (spec §3 step 2; AC-1906, AC-1907, AC-1910)', () => {
  it("writes the letter as paragraphs in one section: wrapped lines joined, alignment kept (AC-1906)", async () => {
    const r = await pdfToDocx(fixture("letter"), "flow");
    expect(r.check).toEqual({ ok: true });
    const d = openDocx(r.bytes);
    expect(findAll(d.document, "w:sectPr")).toHaveLength(1);
    expect(findAll(d.document, "wps:txbx")).toHaveLength(0);
    const paragraphs = d.bodyChildren.filter((c) => c.name === "w:p");
    const aligns = new Set(paragraphs.map((p) => val(child(p, "w:pPr"), "w:jc")));
    expect(aligns).toContain("both");
    expect(aligns).toContain("right");
    // A wrapped paragraph is one paragraph with no line ends inside it.
    const longest = paragraphs.reduce((a, b) => (d.textOf(a).length >= d.textOf(b).length ? a : b));
    expect(d.textOf(longest).length).toBeGreaterThan(150);
    expect(findAll(longest, "w:br")).toHaveLength(0);
  });

  it("writes bulleted and numbered lists as Word lists, without the typed markers (AC-1906)", async () => {
    const r = await pdfToDocx(fixture("lists"), "flow");
    expect(r.check).toEqual({ ok: true });
    const d = openDocx(r.bytes);
    const items = d.bodyChildren.filter((p) => child(child(p, "w:pPr"), "w:numPr"));
    expect(items.map((p) => d.textOf(p).slice(0, 12))).toEqual(["Sturdy shoes", "A water bott", "Gloves if yo", "Sign in at t", "Join the sho", "Work on your", "Clean your t"]);
    const ids = items.map((p) => val(child(child(p, "w:pPr"), "w:numPr"), "w:numId"));
    expect(new Set(ids.slice(0, 3)).size).toBe(1);
    expect(new Set(ids.slice(3)).size).toBe(1);
    expect(ids[0]).not.toBe(ids[3]);
    const numbering = d.xml("word/numbering.xml");
    const formats = findAll(numbering, "w:numFmt").map((n) => n.attrs["w:val"]);
    expect(formats).toContain("bullet");
    expect(formats).toContain("decimal");
    expect(d.raw("[Content_Types].xml")).toContain("/word/numbering.xml");
  });

  it("makes Word lists of markers drawn beside their items and of bare numbers in their own font, as reportlab writes them (AC-1906; key checks D1)", async () => {
    const r = await pdfToDocx(fixture(`${REPORTLAB}/marked-list.pdf`), "flow");
    expect(r.check).toEqual({ ok: true });
    const d = openDocx(r.bytes);
    const paragraphs = d.bodyChildren.filter((c) => c.name === "w:p");
    const numPr = (p: XmlNode) => child(child(p, "w:pPr"), "w:numPr");
    const items = paragraphs.filter(numPr);
    expect(items.map((p) => d.textOf(p))).toEqual([
      "Approve the capital plan for 2026.",
      "Agree the new tariff bands from 1 July.",
      "Note the audit report and its three recommendations, which the management accepts in full and will carry out before the end of the second quarter.",
      "Publish the review.",
      "Open the consultation on tariffs.",
      "Report back in September.",
    ]);
    expect(items.every((p) => val(child(p, "w:pPr"), "w:pStyle") === "ListParagraph" && val(child(p, "w:pPr"), "w:jc") === "left")).toBe(true);
    // No paragraph holds a marker alone, and none is centred.
    expect(paragraphs.map((p) => d.textOf(p).trim()).filter((t) => t === "•" || /^\d$/.test(t))).toEqual([]);
    expect(paragraphs.some((p) => d.textOf(p) && val(child(p, "w:pPr"), "w:jc") === "center")).toBe(false);
    // Two lists: bullets, then numbers written as the PDF has them, with no dot.
    const ids = items.map((p) => val(numPr(p), "w:numId"));
    expect([new Set(ids.slice(0, 3)).size, new Set(ids.slice(3)).size, ids[0] === ids[3]]).toEqual([1, 1, false]);
    const levels = findAll(d.xml("word/numbering.xml"), "w:lvl").map((l) => [val(l, "w:numFmt"), val(l, "w:lvlText"), val(l, "w:start")]);
    expect(levels).toEqual([["bullet", "•", "1"], ["decimal", "%1", "1"]]);
    // Sentences that start with a number stay as they read.
    const plain = paragraphs.filter((p) => !numPr(p)).map((p) => d.textOf(p));
    expect(plain).toContain("3 people spoke against the plan at the hearing.");
    expect(plain).toContain("2024 was the driest year on record in the eastern districts.");
    // "Same as the PDF" places the markers where they stood, as before.
    const exact = await pdfToDocx(fixture(`${REPORTLAB}/marked-list.pdf`), "exact");
    expect(exact.check).toEqual({ ok: true });
    expect(findAll(openDocx(exact.bytes).document, "w:numPr")).toHaveLength(0);
  });

  it("writes a table without rules that runs over three pages as one table whose header row Word repeats (AC-1907; key checks D2)", async () => {
    const r = await pdfToDocx(fixture(`${REPORTLAB}/running-table.pdf`), "flow");
    expect(r.check).toEqual({ ok: true });
    const d = openDocx(r.bytes);
    const tables = findAll(d.document, "w:tbl");
    expect(tables).toHaveLength(1);
    expect(findAll(tables[0], "w:gridCol")).toHaveLength(6);
    const rows = findAll(tables[0], "w:tr");
    const cells = (row: XmlNode) => findAll(row, "w:tc").map((c) => d.textOf(c));
    // The header row and 3 × 38 rows, each of six cells with its amount in a cell of its own.
    expect(rows).toHaveLength(115);
    expect(rows.every((row) => cells(row).length === 6)).toBe(true);
    expect(cells(rows[0])).toEqual(["Date", "Reference", "Details", "Withdrawal", "Deposit", "Balance"]);
    expect(rows.map((row) => !!child(child(row, "w:trPr"), "w:tblHeader")).indexOf(true)).toBe(0);
    expect(rows.filter((row) => child(child(row, "w:trPr"), "w:tblHeader"))).toHaveLength(1);
    const data = rows.slice(1).map(cells);
    expect(data.every((c) => /^\d\d\/\d\d\/2026$/.test(c[0]) && /^\d{12}$/.test(c[1]) && c[2].length > 0 && /^[\d,]+\.\d\d$/.test(c[5]))).toBe(true);
    // One of withdrawal and deposit a row, never both in one cell.
    expect(data.every((c) => [c[3], c[4]].filter(Boolean).length === 1 && [c[3], c[4]].every((v) => !v || /^[\d,]+\.\d\d$/.test(v)))).toBe(true);
    // The header is in the document once, and nothing of the table stands outside it.
    expect(d.textOf(d.document).match(/Withdrawal/g)).toHaveLength(1);
    expect(d.bodyChildren.filter((c) => c.name === "w:p").map((p) => d.textOf(p)).join("")).toBe("");
    expect(findAll(d.document, "w:pageBreakBefore")).toHaveLength(0);
    // The rows keep their step a hair under the PDF's (17 pt), so a page holds the rows it held.
    const heights = rows.slice(1, 38).map((row) => num(child(child(row, "w:trPr"), "w:trHeight")!.attrs["w:val"]));
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(335);
    expect(Math.max(...heights)).toBeLessThanOrEqual(340);
    // The paragraph a section needs after a table is next to nothing high: it must not make a page of its own.
    const last = d.bodyChildren.filter((c) => c.name === "w:p").at(-1)!;
    expect(child(child(last, "w:pPr"), "w:spacing")!.attrs).toMatchObject({ "w:line": "20", "w:lineRule": "exact" });
  });

  it("reads the two-column article in reading order, with headings as heading styles (AC-1906)", async () => {
    const r = await pdfToDocx(fixture("article"), "flow");
    expect(r.check).toEqual({ ok: true });
    const d = openDocx(r.bytes);
    const styleOf = (p: XmlNode) => val(child(p, "w:pPr"), "w:pStyle");
    const headings = d.bodyChildren.filter((p) => /^Heading/.test(styleOf(p) ?? ""));
    expect(headings.map((p) => [styleOf(p), d.textOf(p)])).toEqual([
      ["Heading1", "News from the riverside"],
      ["Heading2", "Bridge plan moves ahead"],
      ["Heading2", "Market hall to reopen"],
      ["Heading2", "Trees counted street by street"],
      ["Heading2", "Festival grows again"],
      ["Heading2", "Water works on Mill Road"],
      ["Heading2", "Library hours extended"],
    ]);
    // Four paragraphs under each heading: a column's lines are never interleaved with its neighbour's.
    const kinds = d.bodyChildren.filter((c) => c.name === "w:p" && d.textOf(c)).map((p) => (styleOf(p) ? "h" : "p"));
    expect(kinds.join("")).toBe("h" + "hpppp".repeat(6));
    expect(d.raw("word/styles.xml")).toContain('w:styleId="Heading1"');
  });

  it("moves the running header and footer into the section's header and footer, once, with a page field (AC-1910)", async () => {
    const conversion = await readPdf(fixture("article"));
    const d = openDocx(conversion.write("flow").bytes);
    const section = findAll(d.document, "w:sectPr")[0];
    expect(child(section, "w:headerReference")).toBeDefined();
    expect(child(section, "w:footerReference")).toBeDefined();
    const header = d.textOf(d.xml("word/header1.xml"));
    const footer = d.xml("word/footer1.xml");
    expect(header.length).toBeGreaterThan(3);
    // Each page of the PDF repeats the header; the body of the document does not hold it at all.
    expect(conversion.model.pages.length).toBeGreaterThanOrEqual(3);
    expect(conversion.model.pages.every((p) => p.lines.some((l) => cleanText(l.text) === header))).toBe(true);
    expect(d.textOf(d.document)).not.toContain(header);
    expect(d.raw("word/footer1.xml")).toMatch(/<w:instrText[^>]*> ?PAGE ?<\/w:instrText>|w:instr=" ?PAGE ?"/);
    expect(findAll(footer, "w:p").length).toBeGreaterThan(0);
  });

  it("writes a slide number that stands between two other footer lines as a page field, and the first page's number where it is not 1 (AC-2007)", () => {
    const slide = (n: number, number: string) => page([line(`Slide ${n} says something of its own.`, 72, 200, { paragraph: 1 }), line("Fei-Fei Li & Justin Johnson", 72, 800, { size: 9, paragraph: 2 }), line(number, 270, 800, { size: 9, paragraph: 3 }), line("April 6, 2017", 460, 800, { size: 9, paragraph: 4 })]);
    const write = (number: (n: number) => string) => {
      const doc = model([1, 2, 3, 4].map((n) => slide(n, number(n))));
      const out = writeDocx(doc, "flow");
      expect(checkDocx(out.bytes, doc, "flow", out.structure)).toEqual({ ok: true });
      return openDocx(out.bytes);
    };
    const d = write((n) => `Lecture 2 - ${n}`);
    // One footer for every page: the name, "Lecture 2 - " and the field, the date. Before, "Lecture 2 - 1" stood on every page as text.
    expect(Object.keys(d.parts).filter((name) => /^word\/footer\d+\.xml$/.test(name))).toEqual(["word/footer1.xml"]);
    const footer = d.xml("word/footer1.xml");
    const field = findAll(footer, "w:fldSimple");
    expect(field.map((f) => [f.attrs["w:instr"].trim(), d.textOf(f)])).toEqual([["PAGE", "1"]]);
    expect(d.textOf(footer)).toBe("Fei-Fei Li & Justin JohnsonLecture 2 - 1April 6, 2017");
    expect(d.textOf(d.document)).not.toContain("Lecture");
    expect(d.raw("word/document.xml")).not.toContain("w:pgNumType");
    // Numbers that skip are no page numbers: each page keeps its own in its text, and the footer has no field.
    const skips = write((n) => `Lecture 2 - ${2 * n}`);
    expect(findAll(skips.xml("word/footer1.xml"), "w:fldSimple")).toEqual([]);
    expect(skips.textOf(skips.xml("word/footer1.xml"))).toBe("Fei-Fei Li & Justin JohnsonApril 6, 2017");
    for (const n of [2, 4, 6, 8]) expect(skips.textOf(skips.document)).toContain(`Lecture 2 - ${n}`);
    // Pages numbered from 5: Word counts from 5, said once, in the first section, where the schema has it.
    const from5 = write((n) => `Page ${n + 4}`);
    const sections = findAll(from5.document, "w:sectPr");
    expect(sections.map((x) => child(x, "w:pgNumType")?.attrs["w:start"])).toEqual(["5", ...sections.slice(1).map(() => undefined)]);
    expect(orderErrors(from5.document)).toEqual([]);
  });

  it("writes the ruled table of report.pdf as a table with its merged cell (AC-1907)", async () => {
    const r = await pdfToDocx(fixture("report"), "flow");
    expect(r.check).toEqual({ ok: true });
    const d = openDocx(r.bytes);
    const tables = findAll(d.document, "w:tbl");
    expect(tables).toHaveLength(1);
    const rows = findAll(tables[0], "w:tr").map((tr) => findAll(tr, "w:tc").map((tc) => [d.textOf(tc), val(child(tc, "w:tcPr"), "w:gridSpan") ?? "1"]));
    expect(rows).toEqual([
      [["Region", "1"], ["Q1", "1"], ["Q2", "1"], ["Notes", "1"]],
      [["North", "1"], ["12,400", "1"], ["14,950", "1"], ["New store in Leeds", "1"]],
      [["South", "1"], ["9,870", "1"], ["10,120", "1"], ["Flat; one store closed for refit", "1"]],
      [["Online", "1"], ["21,300", "1"], ["26,480", "1"], ["Free delivery trial", "1"]],
      [["Total", "1"], ["95,120 for both quarters", "2"], ["Up 14% on last year", "1"]],
    ]);
    expect(findAll(child(tables[0], "w:tblGrid")!, "w:gridCol")).toHaveLength(4);
    // A ruled table keeps its rules.
    expect(findAll(tables[0], "w:tblBorders").length + findAll(tables[0], "w:tcBorders").length).toBeGreaterThan(0);
  });

  it("writes the unruled columns of invoice.pdf as a table, numbers to the right (AC-1907)", async () => {
    const r = await pdfToDocx(fixture("invoice"), "flow");
    expect(r.check).toEqual({ ok: true });
    const d = openDocx(r.bytes);
    const [table] = findAll(d.document, "w:tbl");
    const rows = findAll(table, "w:tr").map((tr) => findAll(tr, "w:tc").map((tc) => d.textOf(tc)));
    expect(rows).toEqual([
      ["Item", "Qty", "Unit price", "Amount"],
      ["Flour, strong white, 16 kg", "12", "14.50", "174.00"],
      ["Butter, unsalted, 5 kg", "6", "31.20", "187.20"],
      ["Yeast, fresh, 1 kg", "10", "4.80", "48.00"],
      ["Delivery", "1", "15.00", "15.00"],
    ]);
    const aligns = findAll(findAll(table, "w:tr")[1], "w:tc").map((tc) => val(child(findAll(tc, "w:p")[0], "w:pPr"), "w:jc"));
    expect(aligns).toEqual(["left", "right", "right", "right"]);
  });

  it("writes a hand-made ruled grid with a cell merged down (AC-1907)", () => {
    const rules = [h(100, 72, 372), h(130, 172, 372), h(160, 72, 372), v(72, 100, 160), v(172, 100, 160), v(272, 100, 160), v(372, 100, 160)];
    const lines = [line("Tall", 80, 132, { paragraph: 0 }), line("B1", 180, 118, { paragraph: 1 }), line("C1", 280, 118, { paragraph: 2 }), line("B2", 180, 148, { paragraph: 3 }), line("C2", 280, 148, { paragraph: 4 })];
    const doc = model([page(lines, { rules })]);
    const out = writeDocx(doc, "flow");
    expect(checkDocx(out.bytes, doc, "flow", out.structure)).toEqual({ ok: true });
    const d = openDocx(out.bytes);
    const rows = findAll(d.document, "w:tr").map((tr) => findAll(tr, "w:tc").map((tc) => `${d.textOf(tc)}|${child(child(tc, "w:tcPr"), "w:vMerge")?.attrs["w:val"] ?? (child(child(tc, "w:tcPr"), "w:vMerge") ? "continue" : "")}`));
    expect(rows).toEqual([["Tall|restart", "B1|", "C1|"], ["|continue", "B2|", "C2|"]]);
  });
});

describe("pictures (spec §1 Pictures; AC-1908)", () => {
  it("keeps a JPEG byte for byte and writes other pictures as PNG, each once (AC-1908)", async () => {
    const pdf = fixture("report");
    const r = await pdfToDocx(pdf, "flow");
    const d = openDocx(r.bytes);
    const media = Object.keys(d.parts).filter((p) => p.startsWith("word/media/")).sort();
    expect(media).toEqual(["word/media/image1.jpeg", "word/media/image2.png"]);
    const jpeg = d.parts["word/media/image1.jpeg"];
    expect([jpeg[0], jpeg[1], jpeg[jpeg.length - 2], jpeg[jpeg.length - 1]]).toEqual([0xff, 0xd8, 0xff, 0xd9]);
    // The same bytes as the PDF's own picture stream.
    expect(Buffer.from(pdf).indexOf(Buffer.from(jpeg))).toBeGreaterThan(0);
    expect([...d.parts["word/media/image2.png"].subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(d.raw("[Content_Types].xml")).toMatch(/Extension="jpeg" ContentType="image\/jpeg"/);
    expect(d.raw("[Content_Types].xml")).toMatch(/Extension="png" ContentType="image\/png"/);
    expect(findAll(d.document, "a:blip", d.skip)).toHaveLength(2);
  });

  it("anchors each picture at its place and size on the page in exact layout (AC-1908)", async () => {
    const conversion = await readPdf(fixture("report"));
    const d = openDocx(conversion.write("exact").bytes);
    const anchors = findAll(d.document, "wp:anchor", d.skip).filter((a) => findAll(a, "pic:pic").length);
    const want = conversion.model.pages.flatMap((p) => p.pictures.map((x) => x.box));
    expect(anchors).toHaveLength(2);
    expect(want).toHaveLength(2);
    anchors.forEach((a, i) => {
      const off = (name: string) => num(findAll(child(a, name)!, "wp:posOffset")[0].children.join("")) / EMU;
      const extent = child(a, "wp:extent")!;
      const got = [off("wp:positionH"), off("wp:positionV"), num(extent.attrs.cx) / EMU, num(extent.attrs.cy) / EMU];
      const box = want[i];
      [box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0].forEach((n, k) => expect(Math.abs(got[k] - n)).toBeLessThanOrEqual(0.5));
      expect(child(a, "wp:positionH")!.attrs.relativeFrom).toBe("page");
    });
  });

  it("sets a picture in the text at its size in flowing layout, and one picture used twice is stored once (AC-1908)", () => {
    const pic = { x0: 72, y0: 150, x1: 272, y1: 250 };
    const doc = model([page([line("Above the picture", 72, 100, { paragraph: 0 }), line("Below the picture", 72, 300, { paragraph: 1 })], { pictures: [{ box: pic, media: "m" }] }), page([line("Again", 72, 100)], { pictures: [{ box: pic, media: "m" }] })], [["m", png(4, 2)]]);
    const out = writeDocx(doc, "flow");
    expect(checkDocx(out.bytes, doc, "flow", out.structure)).toEqual({ ok: true });
    const d = openDocx(out.bytes);
    const inline = findAll(d.document, "wp:inline");
    expect(inline).toHaveLength(2);
    expect(child(inline[0], "wp:extent")!.attrs).toMatchObject({ cx: String(200 * EMU), cy: String(100 * EMU) });
    expect(Object.keys(d.parts).filter((p) => p.startsWith("word/media/"))).toHaveLength(1);
    // The picture comes between the two paragraphs.
    const order = d.bodyChildren.map((c) => (findAll(c, "wp:inline").length ? "picture" : d.textOf(c))).filter(Boolean);
    expect(order.slice(0, 3)).toEqual(["Above the picture", "picture", "Below the picture"]);
  });

  it("puts the page's drawing behind the text boxes as a backdrop picture (AC-1905, AC-1908)", () => {
    const doc = model([page([line("Over a drawing", 72, 100)], { drawn: true, backdrop: "b" })], [["b", png(8, 8)]]);
    const out = writeDocx(doc, "exact");
    expect(checkDocx(out.bytes, doc, "exact", out.structure)).toEqual({ ok: true });
    const d = openDocx(out.bytes);
    const [anchor] = findAll(d.document, "wp:anchor", d.skip).filter((a) => findAll(a, "pic:pic").length);
    expect(anchor.attrs.behindDoc).toBe("1");
    expect(child(anchor, "wp:extent")!.attrs).toMatchObject({ cx: String(595 * EMU), cy: String(842 * EMU) });
  });
});

describe("fonts and scripts (spec §1 Fonts; AC-1909)", () => {
  const font = (family: string, name: string, stand_ins: string[] = [], serif = false, monospace = false) => ({ family, name, stand_ins, serif, monospace });

  it("names the PDF's own family when Office knows it, else a true metric-compatible stand-in (AC-1909)", () => {
    expect(officeFamily(font("Arial", "ABCDEF+Arial-BoldMT"))).toBe("Arial");
    expect(officeFamily(font("Times", "Times-Roman"))).toBe("Times New Roman");
    expect(officeFamily(font("Helvetica", "Helvetica-Bold"))).toBe("Arial");
    expect(officeFamily(font("Liberation Serif", "LiberationSerif"))).toBe("Liberation Serif");
    expect(officeFamily(font("Noto Sans Devanagari", "NotoSansDevanagari-Regular"))).toBe("Noto Sans Devanagari");
    // The engine's list reads [own name, stand-ins…, the generic face of its class, "Noto Sans"]: only a name before the generic face is a stand-in of the same widths.
    expect(officeFamily(font("Frobnitz Office", "FrobnitzOffice-Regular", ["Frobnitz Office", "Carlito", "Liberation Sans", "Noto Sans"]))).toBe("Carlito");
  });

  it("names a font Office does not know by its class: serif Times New Roman, sans Arial, monospace Courier New (AC-1917)", () => {
    // The engine's flags, where the name says nothing. A lone generic face in the list is the class again, not a stand-in.
    expect(officeFamily(font("Frobnitz Grotesk", "FrobnitzGrotesk-Regular", ["Frobnitz Grotesk", "Liberation Sans", "Noto Sans"]))).toBe("Arial");
    expect(officeFamily(font("Frobnitz", "Frobnitz", [], true))).toBe("Times New Roman");
    expect(officeFamily(font("Frobnitz", "Frobnitz", [], false, true))).toBe("Courier New");
    expect(officeFamily(font("Frobnitz", "Frobnitz"))).toBe("Arial");
    // The name, where the flags are not set (TeX and URW fonts leave them so): the faces of an arXiv paper.
    const unflagged = (name: string) => officeFont(font(name.replace(/-.*/, ""), `ABCDEF+${name}`, [name.replace(/-.*/, ""), "Liberation Sans", "Noto Sans"]));
    expect(unflagged("NimbusRomNo9L-Regu")).toEqual({ family: "Times New Roman", bold: false, italic: false });
    expect(unflagged("NimbusRomNo9L-Medi")).toEqual({ family: "Times New Roman", bold: true, italic: false });
    expect(unflagged("NimbusRomNo9L-ReguItal")).toEqual({ family: "Times New Roman", bold: false, italic: true });
    expect(unflagged("NimbusSanL-Bold")).toEqual({ family: "Arial", bold: true, italic: false });
    expect(unflagged("NimbusMonL-Regu")).toEqual({ family: "Courier New", bold: false, italic: false });
    expect(unflagged("CMR10")).toEqual({ family: "Times New Roman", bold: false, italic: false });
    expect(unflagged("CMBX12")).toEqual({ family: "Times New Roman", bold: true, italic: false });
    expect(unflagged("CMTI10")).toEqual({ family: "Times New Roman", bold: false, italic: true });
    expect(unflagged("CMMI10")).toEqual({ family: "Times New Roman", bold: false, italic: true });
    expect(unflagged("CMTT10")).toEqual({ family: "Courier New", bold: false, italic: false });
    expect(unflagged("CMSS10")).toEqual({ family: "Arial", bold: false, italic: false });
    // A symbol face leans without being italic text; "-Roman" is a style, not a serif.
    expect(officeFont({ ...font("CMSY10", "ABCDEF+CMSY10"), italic: true })).toEqual({ family: "Times New Roman", bold: false, italic: false });
    expect(unflagged("HelveticaNeueLTStd-Roman").family).toBe("Arial");
    expect(unflagged("HelveticaNeueLTStd-BlkCn")).toMatchObject({ bold: true, italic: false });
    expect(unflagged("MinionPro-BoldIt")).toEqual({ family: "Times New Roman", bold: true, italic: true });
    // Book faces a slide deck embeds without the serif flag.
    expect(unflagged("Granjon").family).toBe("Times New Roman");
    expect(unflagged("LucidaGrande-Bold")).toEqual({ family: "Arial", bold: true, italic: false });
    expect(unflagged("LucidaSansTypewriter").family).toBe("Courier New");
  });

  it("cuts text where the script changes (AC-1909)", () => {
    expect(scriptSegments("Total: مرحبا 12 नमस्ते ok")).toEqual([
      { text: "Total: ", script: "plain" },
      { text: "مرحبا 12 ", script: "rtl" },
      { text: "नमस्ते ", script: "complex" },
      { text: "ok", script: "plain" },
    ]);
  });

  it.each(LAYOUTS)("marks Hindi runs complex-script and Arabic runs and paragraphs right-to-left, %s layout (AC-1909)", async (layout) => {
    const r = await pdfToDocx(fixture("tests/parity/editor/scripts-libreoffice.pdf"), layout);
    expect(r.check).toEqual({ ok: true });
    const d = openDocx(r.bytes);
    const runs = findAll(d.document, "w:r", d.skip).filter((x) => child(x, "w:t"));
    const hindi = runs.filter((x) => /[ऀ-ॿ]/.test(d.textOf(x)));
    const arabic = runs.filter((x) => /[؀-ۿ]/.test(d.textOf(x)));
    expect(hindi.length).toBeGreaterThan(0);
    expect(arabic.length).toBeGreaterThan(0);
    for (const x of hindi) {
      const rPr = d.runProps(x);
      expect(child(rPr, "w:cs")).toBeDefined();
      expect(child(rPr, "w:rFonts")!.attrs["w:cs"]).toBeTruthy();
      expect(child(rPr, "w:szCs")).toBeDefined();
    }
    for (const x of arabic) expect(child(child(x, "w:rPr"), "w:rtl")).toBeDefined();
    const arabicParagraphs = findAll(d.document, "w:p", d.skip).filter((p) => !findAll(p, "wps:txbx").length && /^[^A-Za-z]*[؀-ۿ]/.test(d.textOf(p)));
    expect(arabicParagraphs.length).toBeGreaterThan(0);
    for (const p of arabicParagraphs) expect(child(child(p, "w:pPr"), "w:bidi")).toBeDefined();
    // Latin runs are not marked.
    const latin = runs.filter((x) => /^[\x20-\x7e]+$/.test(d.textOf(x)) && /[A-Za-z]/.test(d.textOf(x)));
    expect(latin.length).toBeGreaterThan(0);
    for (const x of latin) expect(child(child(x, "w:rPr"), "w:rtl")).toBeUndefined();
  });

  it("lists every family the document names in the font table (AC-1909)", async () => {
    const d = openDocx((await pdfToDocx(fixture("letter"), "exact")).bytes);
    const named = new Set(findAll(d.document, "w:r", d.skip).filter((r) => child(r, "w:t")).map((r) => child(d.runProps(r), "w:rFonts")!.attrs["w:ascii"]));
    const table = new Set(findAll(d.xml("word/fontTable.xml"), "w:font").map((f) => f.attrs["w:name"]));
    expect(named.size).toBeGreaterThan(0);
    for (const n of named) expect(table).toContain(n);
  });
});
