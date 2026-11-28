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
  it("AC-1642: steps over an inline picture, and says when a stream cannot be followed", () => {
    const use = fontUsage(enc("/F1 1 Tf BI /W 1 /H 1 ID (Tj) x EI (ok) Tj"));
    expect(use.runs.map((r) => String.fromCharCode(...r.bytes))).toEqual(["ok"]);
    expect(fontUsage(enc("/F1 1 Tf (never closed Tj")).sound).toBe(false);
    expect(fontUsage(enc("BI /W 1 ID abc")).sound).toBe(false);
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
});
