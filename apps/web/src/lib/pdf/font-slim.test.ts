import { readFile } from "node:fs/promises";
import fontkit from "@cantoo/fontkit";
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, type PDFRef } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { slimFonts } from "./font-slim";
import { fontUsage } from "./font-usage";

const N = PDFName.of;
const enc = (s: string) => new TextEncoder().encode(s);
type Kit = Parameters<typeof slimFonts>[1];
const kit = fontkit as unknown as Kit;
type Glyphs = { numGlyphs: number; getGlyph(g: number): { advanceWidth: number; path: { commands: unknown[] } } };

/** Two pages set in one whole font; the second also draws through a form. */
async function sample() {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit as never);
  const ttf = new Uint8Array(await readFile("src/lib/seo/fonts/fredoka-600.ttf"));
  const font = await doc.embedFont(ttf, { subset: false });
  doc.addPage([300, 200]).drawText("Slim fonts", { x: 20, y: 150, size: 18, font });
  doc.addPage([300, 200]).drawText("stay sharp!", { x: 20, y: 150, size: 18, font });
  return { doc, ttf };
}
async function texts(bytes: Uint8Array) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const out: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map((it) => ("str" in it ? it.str : "")).join(""));
  await doc.loadingTask.destroy();
  return out;
}
function fontParts(doc: PDFDocument) {
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFDict) || o.get(N("Subtype")) !== N("CIDFontType2")) continue;
    const descriptor = o.lookup(N("FontDescriptor"), PDFDict);
    return { kid: o, descriptor, program: descriptor.lookup(N("FontFile2")) as PDFRawStream };
  }
  throw new Error("no font");
}

describe("fontUsage (F6 slimmer fonts)", () => {
  it("AC-1640: lists each shown string with the font in force, through q and Q", () => {
    const use = fontUsage(enc("BT /F1 12 Tf (ab) Tj q /F2 9 Tf <0041 00 42> Tj Q [(c) -20 (d)] TJ (e) ' 1 2 (f) \" ET /Fm0 Do /P1 scn"));
    expect(use.sound).toBe(true);
    expect(use.runs.map((r) => [r.font, [...r.bytes]])).toEqual([
      ["F1", [97, 98]],
      ["F2", [0, 65, 0, 66]],
      ["F1", [99]],
      ["F1", [100]],
      ["F1", [101]],
      ["F1", [102]],
    ]);
    expect(use.draws).toEqual(["Fm0"]);
    expect(use.patterns).toEqual(["P1"]);
  });
  it("AC-1641: undoes string escapes, nested brackets, odd hex and names with #", () => {
    const use = fontUsage(enc("/A#20B 1 Tf (a\\(b\\051\\\\ (in) \\101\\n\\\nz) Tj <4> Tj"));
    expect(use.runs[0].font).toBe("A B");
    expect(String.fromCharCode(...use.runs[0].bytes)).toBe("a(b)\\ (in) A\nz");
    expect([...use.runs[1].bytes]).toEqual([0x40]);
  });
  it("AC-1642: says when a stream cannot be followed with certainty", () => {
    expect(fontUsage(enc("/F1 1 Tf (ok) Tj")).sound).toBe(true);
    // An inline picture's data may hold anything, the letters that end it too.
    expect(fontUsage(enc("/F1 1 Tf BI /W 1 /H 1 ID (Tj) x EI (ok) Tj")).sound).toBe(false);
    expect(fontUsage(enc("/F1 1 Tf (never closed Tj")).sound).toBe(false);
    expect(fontUsage(enc("BI /W 1 ID abc")).sound).toBe(false);
    // A word that is no operator, a number no reader should accept, an operator inside an array.
    expect(fontUsage(enc("/F1 1 Tf (a) Tj foo")).sound).toBe(false);
    expect(fontUsage(enc("/F1 1 Tf [(A) --5 (B)] TJ")).sound).toBe(false);
    expect(fontUsage(enc("/F1 1 Tf [(A) Tj (B)] TJ")).sound).toBe(false);
    expect(fontUsage(enc(`/${"N".repeat(120)} 1 Tf (a) Tj`)).runs[0].font).toHaveLength(120);
    expect(fontUsage(enc("q 1 0 0 1 5 5 cm BT /F1 9 Tf 1 0 0 1 0 0 Tm 0 g (a) Tj T* [(b)] TJ ET Q /GS1 gs 0 0 5 5 re f* W n /Tag <</MCID 0>> BDC EMC")).sound).toBe(true);
  });
});

describe("slimFonts (F6)", () => {
  it("AC-1643: a whole font keeps only the glyphs shown; every glyph left draws and measures as before; text reads the same", async () => {
    const { doc, ttf } = await sample();
    const before = await texts(await doc.save());
    const again = await PDFDocument.load(await doc.save());
    const r = slimFonts(again, kit);
    expect(r.fonts).toBe(1);
    const out = await again.save();
    const { kid, descriptor, program } = fontParts(await PDFDocument.load(out));
    const slim = decodePDFRawStream(program).decode();
    expect(slim.length).toBeLessThan(ttf.length / 4);
    expect(r.saved).toBeGreaterThan(ttf.length / 2);
    expect(String(program.dict.get(N("Length1")))).toBe(String(slim.length));
    expect(String(kid.get(N("BaseFont")))).toMatch(/^\/[A-Z]{6}\+/);
    expect(String(descriptor.get(N("FontName")))).toBe(String(kid.get(N("BaseFont"))));
    const map = decodePDFRawStream(kid.lookup(N("CIDToGIDMap")) as PDFRawStream).decode();
    const whole = fontkit.create(ttf as never) as unknown as Glyphs & { glyphsForString(s: string): { id: number }[] };
    const cut = fontkit.create(slim as never) as unknown as Glyphs;
    const used = new Set(whole.glyphsForString("Slim fontsstay sharp!").map((g) => g.id));
    expect(used.size).toBeGreaterThan(10);
    for (const g of used) {
      const now = (map[g * 2] << 8) | map[g * 2 + 1];
      expect(now, `glyph ${g}`).toBeGreaterThan(0);
      expect(cut.getGlyph(now).advanceWidth).toBe(whole.getGlyph(g).advanceWidth);
      expect(JSON.stringify(cut.getGlyph(now).path.commands)).toBe(JSON.stringify(whole.getGlyph(g).path.commands));
    }
    expect(cut.numGlyphs).toBeLessThan(used.size + 8);
    expect(await texts(out)).toEqual(before);
  });
  it("AC-1644: a font a form field may type with stays whole", async () => {
    const { doc } = await sample();
    const again = await PDFDocument.load(await doc.save());
    const type0 = again.context.enumerateIndirectObjects().find(([, o]) => o instanceof PDFDict && o.get(N("Subtype")) === N("Type0"))![0];
    again.catalog.set(N("AcroForm"), again.context.obj({ Fields: [], DR: { Font: { F1: type0 } } }));
    expect(slimFonts(again, kit)).toEqual({ fonts: 0, saved: 0 });
    expect(fontParts(again).kid.has(N("CIDToGIDMap")) && String(fontParts(again).kid.get(N("CIDToGIDMap")))).toBe("/Identity");
  });
  it("AC-1645: nothing is touched when a page cannot be followed, or a string is not whole glyph numbers", async () => {
    const { doc } = await sample();
    const base = await doc.save();
    const broken = await PDFDocument.load(base);
    const page = broken.getPage(0).node;
    const first = page.get(N("Contents"))!;
    page.set(N("Contents"), broken.context.obj([...(first instanceof PDFArray ? first.asArray() : [first as PDFRef]), broken.context.register(broken.context.stream("BT (never closed Tj"))]));
    expect(slimFonts(broken, kit).fonts).toBe(0);

    const odd = await PDFDocument.load(base);
    const p = odd.getPage(0).node;
    const name = (p.Resources()!.lookup(N("Font"), PDFDict).keys()[0] as PDFName).toString();
    const c = p.get(N("Contents"))!;
    p.set(N("Contents"), odd.context.obj([...(c instanceof PDFArray ? c.asArray() : [c as PDFRef]), odd.context.register(odd.context.stream(`BT ${name} 9 Tf <004100> Tj ET`))]));
    expect(slimFonts(odd, kit).fonts).toBe(0);
  });
  it("AC-1646: glyphs shown only inside a form or an annotation's appearance are kept", async () => {
    const { doc, ttf } = await sample();
    const again = await PDFDocument.load(await doc.save());
    const p = again.getPage(0).node;
    const fonts = p.Resources()!.lookup(N("Font"), PDFDict);
    const name = (fonts.keys()[0] as PDFName).toString();
    const whole = fontkit.create(ttf as never) as unknown as { glyphsForString(s: string): { id: number }[] };
    const hex = (s: string) => whole.glyphsForString(s).map((g) => g.id.toString(16).padStart(4, "0")).join("");
    const ctx = again.context;
    const form = ctx.register(ctx.stream(`BT ${name} 9 Tf <${hex("QZ")}> Tj ET`, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 100], Resources: { Font: fonts } }));
    p.Resources()!.set(N("XObject"), ctx.obj({ Fm0: form }));
    const c = p.get(N("Contents"))!;
    p.set(N("Contents"), ctx.obj([...(c instanceof PDFArray ? c.asArray() : [c as PDFRef]), ctx.register(ctx.stream("q /Fm0 Do Q"))]));
    const look = ctx.register(ctx.stream(`BT ${name} 9 Tf <${hex("W")}> Tj ET`, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 50, 20], Resources: { Font: fonts } }));
    p.set(N("Annots"), ctx.obj([ctx.obj({ Type: "Annot", Subtype: "Stamp", Rect: [0, 0, 50, 20], AP: { N: look } })]));
    expect(slimFonts(again, kit).fonts).toBe(1);
    const map = decodePDFRawStream(fontParts(again).kid.lookup(N("CIDToGIDMap")) as PDFRawStream).decode();
    for (const g of whole.glyphsForString("QZW")) expect((map[g.id * 2] << 8) | map[g.id * 2 + 1], `glyph ${g.id}`).toBeGreaterThan(0);
  });

  /** The sample, with the first page's font name, its fonts and a way to add content to that page. */
  async function open() {
    const { doc, ttf } = await sample();
    const again = await PDFDocument.load(await doc.save());
    const p = again.getPage(0).node;
    const fonts = p.Resources()!.lookup(N("Font"), PDFDict);
    const name = (fonts.keys()[0] as PDFName).toString();
    const whole = fontkit.create(ttf as never) as unknown as { glyphsForString(s: string): { id: number }[] };
    const hex = (s: string) => whole.glyphsForString(s).map((g) => g.id.toString(16).padStart(4, "0")).join("");
    const ctx = again.context;
    const draw = (src: string) => {
      const c = p.get(N("Contents"))!;
      p.set(N("Contents"), ctx.obj([...(c instanceof PDFArray ? c.asArray() : [c as PDFRef]), ctx.register(ctx.stream(src))]));
    };
    const kept = (text: string) => {
      const map = decodePDFRawStream(fontParts(again).kid.lookup(N("CIDToGIDMap")) as PDFRawStream).decode();
      return whole.glyphsForString(text).every((g) => ((map[g.id * 2] << 8) | map[g.id * 2 + 1]) > 0);
    };
    return { again, p, fonts, name, hex, ctx, draw, kept };
  }
  it("AC-1649: glyphs shown only inside a soft mask are kept", async () => {
    const { again, p, fonts, name, hex, ctx, draw, kept } = await open();
    const group = ctx.register(ctx.stream(`BT ${name} 9 Tf <${hex("QZ")}> Tj ET`, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 100], Resources: { Font: fonts } }));
    p.Resources()!.set(N("ExtGState"), ctx.obj({ GS1: { SMask: { Type: "Mask", S: "Luminosity", G: group } } }));
    draw("/GS1 gs 0 0 10 10 re f");
    expect(slimFonts(again, kit).fonts).toBe(1);
    expect(kept("QZ")).toBe(true);
  });
  it("AC-1650: text in a font no operator of its stream names leaves every font whole", async () => {
    // A form that shows text with the font its caller set.
    const one = await open();
    one.p.Resources()!.set(N("XObject"), one.ctx.obj({ Fm0: one.ctx.register(one.ctx.stream(`BT <${one.hex("Q")}> Tj ET`, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 100] })) }));
    one.draw(`${one.name} 9 Tf /Fm0 Do`);
    expect(slimFonts(one.again, kit).fonts).toBe(0);
    // A graphics state that sets the font.
    const two = await open();
    two.p.Resources()!.set(N("ExtGState"), two.ctx.obj({ GS1: { Font: [two.fonts.get(two.fonts.keys()[0])!, 9] } }));
    expect(slimFonts(two.again, kit).fonts).toBe(0);
  });
  it("AC-1651: a form with no resources of its own is read again for each page that draws it", async () => {
    const { again, p, name, hex, ctx, draw, kept } = await open();
    const form = ctx.register(ctx.stream(`BT ${name} 9 Tf <${hex("Q")}> Tj ET`, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 100] }));
    // The second page draws the form first, under resources where that name is another font (not one to slim).
    const second = again.getPage(1).node;
    const other = ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" });
    second.set(N("Resources"), ctx.obj({ Font: { [name.slice(1)]: other }, XObject: { Fm0: form } }));
    second.set(N("Contents"), ctx.register(ctx.stream("/Fm0 Do")));
    again.catalog.lookup(N("Pages"), PDFDict).set(N("Kids"), ctx.obj([again.getPage(1).ref, again.getPage(0).ref]));
    p.Resources()!.set(N("XObject"), ctx.obj({ Fm0: form }));
    draw("/Fm0 Do");
    const reloaded = await PDFDocument.load(await again.save());
    expect(slimFonts(reloaded, kit).fonts).toBe(1);
    const map = decodePDFRawStream(fontParts(reloaded).kid.lookup(N("CIDToGIDMap")) as PDFRawStream).decode();
    void kept;
    const whole = fontkit.create(new Uint8Array(await readFile("src/lib/seo/fonts/fredoka-600.ttf")) as never) as unknown as { glyphsForString(s: string): { id: number }[] };
    const g = whole.glyphsForString("Q")[0].id;
    expect((map[g * 2] << 8) | map[g * 2 + 1]).toBeGreaterThan(0);
  });
  it("AC-1652: a program that a font written inside a resources dictionary also draws with stays whole", async () => {
    const { again, p, ctx } = await open();
    const { descriptor } = fontParts(again);
    const file = descriptor.get(N("FontFile2"))!;
    p.Resources()!.lookup(N("Font"), PDFDict).set(N("Plain"), ctx.obj({ Subtype: "TrueType", BaseFont: "Other", FontDescriptor: { Type: "FontDescriptor", FontName: "Other", FontFile2: file } }));
    expect(slimFonts(again, kit).fonts).toBe(0);
  });
});
