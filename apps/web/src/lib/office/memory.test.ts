/**
 * Size and memory of a long document in "Same as the PDF" (spec f14-pdf-to-office.md §3 "Size and
 * memory", AC-1932): character styles in place of a full set of properties on every run, runs
 * joined wherever the words are set alike, the fallback for old readers as words only, the document
 * part written and packed page by page, and the read-back done part by part without a tree.
 */
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { checkDocx } from "./check";
import { crc32 } from "./crc32";
import { writeDocx } from "./docx";
import { readPdf } from "./node-read";
import { findAll, OfficePackage, packageEntries, parseXml, readPart, XmlScanner, type XmlNode } from "./package";
import type { DocModel } from "./page-model";
import { child, fixture, line, model, openDocx, page } from "./test-model";
import { encodePng } from "./png";

const textRuns = (d: ReturnType<typeof openDocx>, root: XmlNode = d.document) => findAll(root, "w:r", d.skip).filter((r) => child(r, "w:t"));
const names = (node: XmlNode | undefined) => (node?.children ?? []).map((c) => (typeof c === "string" ? "#text" : c.name));

describe("character styles and joined runs in exact layout (AC-1932)", () => {
  it("writes one character style for each font, size, weight, slant and colour, and names it on the run", () => {
    const doc = model([
      page([
        line("Body text in one style", 72, 100, { paragraph: 0 }),
        line("More body text, the same style", 72, 130, { paragraph: 1 }),
        line("Bold", 72, 160, { bold: true, paragraph: 2 }),
        line("Slanted", 72, 190, { italic: true, paragraph: 3 }),
        line("Larger", 72, 220, { size: 14, paragraph: 4 }),
        line("Red", 72, 250, { color: "C00000", paragraph: 5 }),
        line("Serif", 72, 280, { family: "Liberation Serif", paragraph: 6 }),
      ]),
      page([line("Body text again on the next page", 72, 100)]),
    ]);
    const d = openDocx(writeDocx(doc, "exact").bytes);
    const styles = findAll(d.xml("word/styles.xml"), "w:style").filter((s) => s.attrs["w:type"] === "character");
    // Six different looks, six styles: the three lines of body text share one.
    expect(styles).toHaveLength(6);
    expect(new Set(styles.map((s) => s.attrs["w:styleId"])).size).toBe(6);
    for (const s of styles) expect(names(child(s, "w:rPr")).filter((n) => !["w:b", "w:bCs", "w:i", "w:iCs"].includes(n))).toEqual(["w:rFonts", "w:color", "w:sz", "w:szCs"]);
    const runs = textRuns(d);
    expect(runs).toHaveLength(8);
    // A run carries the style's name and nothing the style already says.
    for (const r of runs) expect(names(child(r, "w:rPr"))).toEqual(["w:rStyle"]);
    const styleOf = (text: string) => child(child(runs.find((r) => d.textOf(r) === text), "w:rPr"), "w:rStyle")!.attrs["w:val"];
    expect(styleOf("More body text, the same style")).toBe(styleOf("Body text in one style"));
    expect(styleOf("Body text again on the next page")).toBe(styleOf("Body text in one style"));
    expect(new Set(["Body text in one style", "Bold", "Slanted", "Larger", "Red", "Serif"].map(styleOf)).size).toBe(6);
    // And what the reader resolves is what the PDF had.
    const bold = d.runProps(runs.find((r) => d.textOf(r) === "Bold")!);
    expect(child(bold, "w:b")).toBeDefined();
    expect(child(d.runProps(runs.find((r) => d.textOf(r) === "Larger")!), "w:sz")!.attrs["w:val"]).toBe("28");
    expect(child(d.runProps(runs.find((r) => d.textOf(r) === "Red")!), "w:color")!.attrs["w:val"]).toBe("C00000");
  });

  it("keeps flowing text free of them: its runs say their font and size themselves", () => {
    const d = openDocx(writeDocx(model([page([line("A paragraph of flowing text", 72, 100)])]), "flow").bytes);
    expect(findAll(d.xml("word/styles.xml"), "w:style").filter((s) => s.attrs["w:type"] === "character")).toHaveLength(0);
    for (const r of textRuns(d)) expect(names(child(r, "w:rPr"))).toEqual(["w:rFonts", "w:color", "w:sz", "w:szCs"]);
  });

  it("writes a line whose words stand where Word sets them as one run, whatever pieces the PDF had it in", () => {
    const l = line("Seven words that keep their own places", 72, 100);
    // The PDF's maker wrote the line in three pieces of one font.
    const cut = (from: number, to: number) => ({ ...l.runs[0], start: from, end: to, text: l.text.slice(from, to) });
    l.runs = [cut(0, 6), cut(6, 22), cut(22, l.text.length)];
    const d = openDocx(writeDocx(model([page([l])]), "exact").bytes);
    const runs = textRuns(d);
    expect(runs).toHaveLength(1);
    expect(d.textOf(runs[0])).toBe("Seven words that keep their own places");
  });

  it("starts a new run only where the scale or the style changes: a justified line is a run for each word and each stretched blank", () => {
    // Four words set to a measure wider than their own widths: every blank is stretched.
    const justified = line("four words set wide", 72, 100, { right: 175 });
    const bold = line("one bold word here", 72, 130, { paragraph: 1 });
    const part = (from: number, to: number, isBold: boolean) => ({ ...bold.runs[0], start: from, end: to, text: bold.text.slice(from, to), bold: isBold });
    bold.runs = [part(0, 4, false), part(4, 8, true), part(8, bold.text.length, false)];
    const d = openDocx(writeDocx(model([page([justified, bold])]), "exact").bytes);
    const paras = findAll(d.document, "w:p", d.skip).filter((p) => !findAll(p, "wps:txbx").length && d.textOf(p));
    const runsOf = (text: string) => textRuns(d, paras.find((p) => d.textOf(p) === text)!);
    const wide = runsOf("four words set wide");
    expect(wide.map((r) => d.textOf(r))).toEqual(["four", " ", "words", " ", "set", " ", "wide"]);
    // The words carry no scale; each blank carries the one that holds the next word at its place.
    for (const r of wide) expect(names(child(r, "w:rPr"))).toEqual(d.textOf(r) === " " ? ["w:rStyle", "w:w"] : ["w:rStyle"]);
    expect(runsOf("one bold word here").map((r) => d.textOf(r))).toEqual(["one ", "bold", " word here"]);
  });

  it("marks blanks to keep only where a reader would drop them", () => {
    const d = openDocx(writeDocx(model([page([line("plain words", 72, 100), line("two  blanks", 72, 130, { paragraph: 1 })])]), "exact").bytes);
    const tags = textRuns(d).map((r) => [d.textOf(r), child(r, "w:t")!.attrs["xml:space"]]);
    expect(tags).toContainEqual(["plain words", undefined]);
    expect(tags).toContainEqual(["two  blanks", "preserve"]);
  });

  it("gives readers older than Word 2010 the box's words at its place, not a second copy of its runs", () => {
    const doc = model([page([line("First line of the box", 72, 100, { bold: true }), line("and its second line", 72, 112, { bold: true })])]);
    const d = openDocx(writeDocx(doc, "exact").bytes);
    const alt = findAll(d.document, "mc:AlternateContent");
    expect(alt).toHaveLength(1);
    expect(child(alt[0], "mc:Choice")!.attrs.Requires).toBe("wps");
    const fallback = child(alt[0], "mc:Fallback")!;
    const rect = findAll(fallback, "v:rect")[0];
    expect(rect.attrs.style).toMatch(/position:absolute;margin-left:72pt;margin-top:[\d.]+pt;width:[\d.]+pt;height:[\d.]+pt/);
    // The words, a line break between the lines, and no properties at all.
    expect(findAll(fallback, "w:t").map((t) => t.children.join(""))).toEqual(["First line of the box", "and its second line"]);
    expect(findAll(fallback, "w:br")).toHaveLength(1);
    expect(findAll(fallback, "w:rPr")).toHaveLength(0);
    expect(findAll(fallback, "w:pPr")).toHaveLength(0);
    // The shape Word 2010 and later read has the runs with their style.
    expect(findAll(child(alt[0], "mc:Choice")!, "w:rStyle").length).toBeGreaterThan(0);
  });

  it("writes article.pdf in a fifth of what it took: under 150 KB of document.xml a page (it was 527 KB)", async () => {
    const conversion = await readPdf(fixture("article"));
    const out = writeDocx(conversion.model, "exact");
    const xml = openDocx(out.bytes).raw("word/document.xml");
    expect(out.documentBytes).toBe(new TextEncoder().encode(xml).length);
    expect(out.documentBytes / conversion.model.pages.length).toBeLessThan(150_000);
    // The fallbacks are a small part of it, not half.
    const fallbacks = [...xml.matchAll(/<mc:Fallback>.*?<\/mc:Fallback>/g)].reduce((n, m) => n + m[0].length, 0);
    expect(fallbacks / xml.length).toBeLessThan(0.12);
  });

  it("writes and checks 200 pages of article.pdf, the document part never larger than its pages", async () => {
    const source = (await readPdf(fixture("article"))).model;
    const pages = Array.from({ length: 200 }, (_, i) => ({ ...structuredClone(source.pages[i % source.pages.length]), index: i }));
    const doc: DocModel = { pages, media: source.media };
    const out = writeDocx(doc, "exact");
    expect(out.documentBytes).toBeLessThan(200 * 150_000);
    expect(checkDocx(out.bytes, doc, "exact")).toEqual({ ok: true });
    // The same character styles as three pages have: a style is written once, however long the document.
    const three = openDocx(writeDocx(source, "exact").bytes);
    const count = (xml: string) => (xml.match(/<w:style w:type="character"/g) ?? []).length;
    expect(count(strFromU8(unzipSync(out.bytes, { filter: (f) => f.name === "word/styles.xml" })["word/styles.xml"]))).toBe(count(three.raw("word/styles.xml")));
  }, 120_000);
});

describe("a part written and read in pieces (AC-1932)", () => {
  it("packs a part written piece by piece into the same archive as one written whole", () => {
    const pieces = ["<a>", ...Array.from({ length: 500 }, (_, i) => `<b n="${i}">text ${i} é\u{1F600}</b>`), "</a>"];
    const whole = new OfficePackage();
    whole.addXml("word/document.xml", pieces.join(""), "application/x-main");
    const streamed = new OfficePackage();
    const part = streamed.openXml("word/document.xml", "application/x-main");
    for (const p of pieces) part.write(p);
    const size = part.size;
    part.end();
    const a = unzipSync(whole.toBytes());
    const b = unzipSync(streamed.toBytes());
    expect(Object.keys(b)).toEqual(Object.keys(a));
    expect(strFromU8(b["word/document.xml"])).toBe(strFromU8(a["word/document.xml"]));
    expect(size).toBe(a["word/document.xml"].length);
    expect(() => part.write("<late/>")).toThrow();
    // A part that was opened and never ended is a fault, not a short file.
    const open = new OfficePackage();
    open.openXml("word/document.xml").write("<a>");
    expect(() => open.toBytes()).toThrow(/not ended/);
  });

  it("writes a plain ZIP: sizes and checksums in each entry's header, pictures stored, the content types first", () => {
    const pkg = new OfficePackage();
    pkg.addXml("word/document.xml", "<a>hello</a>", "application/x-main");
    const png = encodePng(new Uint8Array(16).fill(255), 2, 2);
    pkg.addMedia("word/media/", "k", png, "image/png");
    const bytes = pkg.toBytes();
    const entries = packageEntries(bytes);
    expect([...entries.keys()]).toEqual(["[Content_Types].xml", "word/document.xml", "word/media/image1.png"]);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let at = 0;
    for (const [name, entry] of entries) {
      expect(view.getUint32(at, true), name).toBe(0x04034b50);
      // No data descriptor (bit 3): the header itself has the checksum and both sizes.
      expect(view.getUint16(at + 6, true) & 8).toBe(0);
      expect(view.getUint32(at + 18, true)).toBe(entry.packed);
      expect(view.getUint32(at + 22, true)).toBe(entry.size);
      const chunks: Uint8Array[] = [];
      readPart(bytes, entry, (c) => chunks.push(c.slice()));
      const data = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
      chunks.reduce((o, c) => (data.set(c, o), o + c.length), 0);
      expect(data.length).toBe(entry.size);
      expect(view.getUint32(at + 14, true)).toBe(crc32(data));
      at = entry.start + entry.packed;
    }
    expect(entries.get("word/media/image1.png")).toMatchObject({ method: 0, packed: png.length, size: png.length });
    expect([...unzipSync(bytes)["word/media/image1.png"]]).toEqual([...png]);
    expect(() => packageEntries(bytes.subarray(0, bytes.length - 30))).toThrow();
  });

  it("reads a long part in pieces of a bounded size", () => {
    const pkg = new OfficePackage();
    const part = pkg.openXml("word/document.xml");
    part.write("<a>");
    for (let i = 0; i < 20_000; i++) part.write(`<w:p><w:r><w:t>paragraph number ${i} of a long document</w:t></w:r></w:p>`);
    part.write("</a>");
    part.end();
    const bytes = pkg.toBytes();
    const entry = packageEntries(bytes).get("word/document.xml")!;
    let total = 0;
    let largest = 0;
    let pieces = 0;
    readPart(bytes, entry, (c) => {
      total += c.length;
      largest = Math.max(largest, c.length);
      pieces++;
    });
    expect(total).toBe(entry.size);
    expect(pieces).toBeGreaterThan(1);
    expect(largest).toBeLessThan(entry.size / 2);
  });

  it("scans XML to the same events however the text is cut into pieces", () => {
    const xml = `﻿<?xml version="1.0"?><!-- head --><w:doc xmlns:w="w" a='1 &gt; 0'><w:p><w:r><w:t xml:space="preserve"> a &amp; b &#x1F600; </w:t></w:r><w:br/></w:p><?pi x?><!-- c --><w:t>tail > end</w:t></w:doc>\n`;
    const events = (cut: (s: string) => string[]) => {
      const out: string[] = [];
      const scanner = new XmlScanner({ open: (n, a) => out.push(`<${n} ${JSON.stringify(a)}`), close: (n) => out.push(`>${n}`), text: (t) => out.push(`"${t}`) });
      for (const piece of cut(xml)) scanner.push(piece);
      scanner.end();
      // Text may come in more pieces than one: what counts is what it says, and between which tags.
      return out.reduce<string[]>((acc, e) => (e[0] === '"' && acc.length && acc[acc.length - 1][0] === '"' ? [...acc.slice(0, -1), acc[acc.length - 1] + e.slice(1)] : [...acc, e]), []);
    };
    const whole = events((s) => [s]);
    expect(whole).toContain('" a & b \u{1F600} ');
    expect(whole).toContain('<w:doc {"xmlns:w":"w","a":"1 > 0"}');
    for (const size of [1, 2, 3, 5, 7, 16, 64]) {
      // (Cut by code point: a piece never ends inside a surrogate pair, as a streaming decoder's never does.)
      const cut = (s: string) => {
        const chars = [...s];
        return Array.from({ length: Math.ceil(chars.length / size) }, (_, i) => chars.slice(i * size, (i + 1) * size).join(""));
      };
      expect(events(cut), `pieces of ${size}`).toEqual(whole);
    }
    // The tree reader is the same scanner.
    expect(findAll(parseXml(xml), "w:t").map((t) => t.children.join(""))).toEqual([" a & b \u{1F600} ", "tail > end"]);
  });

  it("refuses XML that is not well-formed, in pieces as in one piece", () => {
    for (const bad of ["<a><b></a>", "<a>", "<a></a><b/>", "<a x=1/>", '<a x="1" x="2"/>', "<a>&nope;</a>", "<a>a & b</a>", "<a>\u0001</a>", "text", '<a x="<"/>', "<a>&#1;</a>", "<1a/>", "<a><!-- open</a>", "<a/>trailing", "<a>]]></a>", '<a x="1', "<?xml version='1.0'"]) {
      for (const size of [1, 4, 1000]) {
        const scan = () => {
          const scanner = new XmlScanner({ open: () => {}, close: () => {}, text: () => {} });
          for (let i = 0; i < bad.length; i += size) scanner.push(bad.slice(i, i + size));
          scanner.end();
        };
        expect(scan, `${bad} in pieces of ${size}`).toThrow();
      }
    }
  });

  it("checks a document without unpacking its pictures, and still misses none of them nor a changed byte in one", () => {
    const png = { bytes: encodePng(new Uint8Array(4 * 64 * 64).fill(200), 64, 64), mime: "image/png" as const, width: 64, height: 64 };
    const doc = model([page([line("Text beside a picture", 72, 100)], { pictures: [{ box: { x0: 72, y0: 200, x1: 172, y1: 260 }, media: "m" }] })], [["m", png]]);
    const out = writeDocx(doc, "exact");
    expect(checkDocx(out.bytes, doc, "exact")).toEqual({ ok: true });
    // A picture is stored, not deflated: the check unpacks nothing of it, and takes its checksum where it lies.
    const entry = packageEntries(out.bytes).get("word/media/image1.png")!;
    expect(entry.method).toBe(0);
    expect(entry.packed).toBe(png.bytes.length);
    // Its bytes damaged where they lie in the archive: the check never decodes the picture, but the
    // archive's directory gives its CRC-32, and a reader of the whole archive would refuse it. So does the check (AC-1996).
    const damaged = out.bytes.slice();
    damaged[entry.start + 20] ^= 0xff;
    expect(checkDocx(damaged, doc, "exact")).toMatchObject({ ok: false, reason: "damaged-part" });
    // A relationship to a picture that is not in the archive is still refused (check.test.ts), and so is a lost page backdrop.
    const withBackdrop = model([page([line("Text over a drawing", 72, 100)], { backdrop: "b", drawn: true })], [["b", png]]);
    const written = writeDocx(withBackdrop, "exact");
    expect(checkDocx(written.bytes, withBackdrop, "exact")).toEqual({ ok: true });
    const lost = model([page([line("Text over a drawing", 72, 100)], { drawn: true })]);
    expect(checkDocx(writeDocx(lost, "exact").bytes, withBackdrop, "exact")).toMatchObject({ ok: false, reason: "picture-count" });
  });
});
