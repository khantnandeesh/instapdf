/**
 * Slimmer fonts (spec F6 §2). A PDF often carries a whole font for a few words. Here each such font
 * keeps only the glyphs the file shows: the font program is cut down and a small table tells the
 * reader where each glyph went, so not one byte of the pages changes. Text, its width table and its
 * copy-and-search map stay as they are.
 *
 * Only what can be followed with certainty is touched: TrueType fonts set by glyph number (Type 0,
 * Identity-H or Identity-V, no glyph table of their own yet). A font a form field may still type
 * with, one whose use cannot be read, or one drawn in a stream that cannot be followed is left whole.
 * Worker-only: this module pulls in the PDF library and the font library.
 */
import { decodePDFRawStream, PDFArray, PDFDict, PDFName, PDFRawStream, PDFRef, PDFStream, type PDFDocument, type PDFObject } from "@cantoo/pdf-lib";
import { fontUsage } from "./font-usage";

const N = (s: string) => PDFName.of(s);
/** A font program smaller than this has little to give. */
export const MIN_FONT_BYTES = 20_000;
/** The slim font, with its glyph table, has to be this much smaller to take the whole one's place. */
const WORTH_IT = 0.85;

type Subset = { includeGlyph(gid: number): number; encode(): Uint8Array };
type Fontkit = { create(data: Uint8Array): { numGlyphs: number; createSubset(): Subset } };
/** A font that can be slimmed: its program, and every font dictionary that draws with it. */
type Target = { file: PDFRef; program: PDFRawStream; descendants: PDFDict[]; parents: PDFDict[]; used: Set<number>; ok: boolean };

class Fonts {
  /** Type 0 font dictionary to its target. */
  readonly byFont = new Map<PDFDict, Target>();
  readonly byFile = new Map<PDFRef, Target>();
  private readonly seen = new Set<PDFObject>();
  sound = true;
  constructor(readonly doc: PDFDocument) {}
  look(o: PDFObject | undefined): PDFObject | undefined;
  look<T extends PDFObject>(o: PDFObject | undefined, kind: { prototype: T }): T | undefined;
  look(o: PDFObject | undefined, kind?: { prototype: PDFObject }): PDFObject | undefined {
    const v = o instanceof PDFRef ? this.doc.context.lookup(o) : o;
    return !kind || v instanceof (kind as unknown as new () => PDFObject) ? v : undefined;
  }
  name(o: PDFObject | undefined) {
    return this.look(o, PDFName)?.decodeText();
  }

  /** Finds the fonts that qualify, and rules out every program that something else also draws with. */
  find() {
    const others = new Set<PDFRef>();
    for (const [, o] of this.doc.context.enumerateIndirectObjects()) {
      if (!(o instanceof PDFDict) || this.name(o.get(N("Type"))) !== "Font") continue;
      const subtype = this.name(o.get(N("Subtype")));
      if (subtype === "Type0") {
        const kids = this.look(o.get(N("DescendantFonts")), PDFArray);
        const kid = kids?.size() === 1 ? this.look(kids.get(0), PDFDict) : undefined;
        const file = kid && this.look(kid.get(N("FontDescriptor")), PDFDict)?.get(N("FontFile2"));
        const encoding = this.name(o.get(N("Encoding")));
        const map = kid?.get(N("CIDToGIDMap"));
        const plain = !!kid && this.name(kid.get(N("Subtype"))) === "CIDFontType2" && (encoding === "Identity-H" || encoding === "Identity-V") && (map === undefined || this.name(map) === "Identity");
        const program = file instanceof PDFRef ? this.look(file, PDFRawStream) : undefined;
        if (!(file instanceof PDFRef) || !program) continue;
        let t = this.byFile.get(file);
        if (!t) this.byFile.set(file, (t = { file, program, descendants: [], parents: [], used: new Set([0]), ok: true }));
        if (!plain || !kid) t.ok = false;
        else {
          t.descendants.push(kid);
          t.parents.push(o);
          this.byFont.set(o, t);
        }
      } else if (subtype !== "CIDFontType2" && subtype !== "CIDFontType0") {
        // A simple font names its glyphs through its own tables: its program is never cut.
        const file = this.look(o.get(N("FontDescriptor")), PDFDict)?.get(N("FontFile2"));
        if (file instanceof PDFRef) others.add(file);
      }
    }
    for (const f of others) {
      const t = this.byFile.get(f);
      if (t) t.ok = false;
    }
    // A form field may set any text in the fonts the form lists: those stay whole.
    const form = this.look(this.doc.catalog.get(N("AcroForm")), PDFDict);
    const listed = this.look(this.look(form?.get(N("DR")), PDFDict)?.get(N("Font")), PDFDict);
    for (const [, v] of listed?.entries() ?? []) {
      const t = this.byFont.get(this.look(v, PDFDict)!);
      if (t) t.ok = false;
    }
  }

  /** Reads one content stream with the resources it draws from, and everything it draws in turn. */
  stream(bytes: Uint8Array, resources: PDFDict | undefined) {
    const use = fontUsage(bytes);
    if (!use.sound) this.sound = false;
    const fonts = this.look(resources?.get(N("Font")), PDFDict);
    for (const run of use.runs) {
      const font = this.look(fonts?.get(N(run.font)), PDFDict);
      const t = font && this.byFont.get(font);
      if (!t) continue;
      // Two bytes a glyph; an odd string is one this does not understand.
      if (run.bytes.length % 2) t.ok = false;
      for (let i = 0; i + 1 < run.bytes.length; i += 2) t.used.add((run.bytes[i] << 8) | run.bytes[i + 1]);
    }
    const forms = this.look(resources?.get(N("XObject")), PDFDict);
    for (const name of use.draws) this.form(forms?.get(N(name)), resources);
    const patterns = this.look(resources?.get(N("Pattern")), PDFDict);
    for (const name of use.patterns) this.form(patterns?.get(N(name)), resources);
    // A Type 3 font draws its letters with streams of its own, which may set text in turn.
    for (const [, v] of fonts?.entries() ?? []) {
      const font = this.look(v, PDFDict);
      if (!font || this.seen.has(font) || this.name(font.get(N("Subtype"))) !== "Type3") continue;
      this.seen.add(font);
      const own = this.look(font.get(N("Resources")), PDFDict) ?? resources;
      for (const [, proc] of this.look(font.get(N("CharProcs")), PDFDict)?.entries() ?? []) this.drawn(this.look(proc), own);
    }
  }
  /** A form, a tiling pattern or an appearance: a stream with (usually) resources of its own. */
  form(o: PDFObject | undefined, inherited: PDFDict | undefined) {
    const s = this.look(o);
    if (!(s instanceof PDFStream) || this.seen.has(s)) return;
    const subtype = this.name(s.dict.get(N("Subtype")));
    if (subtype === "Image") return;
    this.seen.add(s);
    this.drawn(s, this.look(s.dict.get(N("Resources")), PDFDict) ?? inherited);
  }
  drawn(s: PDFObject | undefined, resources: PDFDict | undefined) {
    if (!(s instanceof PDFStream)) return;
    let bytes: Uint8Array;
    try {
      bytes = s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents();
    } catch {
      this.sound = false;
      return;
    }
    this.stream(bytes, resources);
  }
  /** Every page, with its annotations' appearances. */
  pages() {
    for (const page of this.doc.getPages()) {
      const node = page.node;
      const resources = node.Resources();
      const contents = this.look(node.get(N("Contents")));
      const parts = contents instanceof PDFArray ? contents.asArray().map((c) => this.look(c)) : [contents];
      // The parts of a page's content read as one stream: an operator may start in one and end in the next.
      const chunks: Uint8Array[] = [];
      for (const part of parts) {
        if (!(part instanceof PDFStream)) continue;
        try {
          chunks.push(part instanceof PDFRawStream ? decodePDFRawStream(part).decode() : part.getContents(), Uint8Array.of(10));
        } catch {
          this.sound = false;
        }
      }
      const whole = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
      let at = 0;
      for (const c of chunks) {
        whole.set(c, at);
        at += c.length;
      }
      this.stream(whole, resources);
      for (const a of this.look(node.get(N("Annots")), PDFArray)?.asArray() ?? []) {
        const looks = this.look(this.look(a, PDFDict)?.get(N("AP")), PDFDict);
        for (const [, v] of looks?.entries() ?? []) {
          const one = this.look(v);
          if (one instanceof PDFStream) this.form(one, resources);
          else if (one instanceof PDFDict) for (const [, state] of one.entries()) this.form(state, resources);
        }
      }
    }
  }
}

/** "ABCDEF+": the mark of a font that holds only some of its glyphs, made from what it holds. */
function tag(used: ReadonlySet<number>): string {
  let h = 2166136261;
  for (const g of [...used].sort((a, b) => a - b)) h = Math.imul(h ^ g, 16777619) >>> 0;
  let out = "";
  for (let i = 0; i < 6; i++) {
    out += String.fromCharCode(65 + (h % 26));
    h = Math.floor(h / 26) + i * 7919;
  }
  return `${out}+`;
}

export type SlimResult = { /** Fonts cut down. */ fonts: number; /** Bytes of font program taken out, before packing. */ saved: number };

/**
 * Cuts each font that qualifies down to the glyphs the file shows. Changes nothing when any
 * content stream could not be followed.
 */
export function slimFonts(doc: PDFDocument, fontkit: Fontkit): SlimResult {
  const fonts = new Fonts(doc);
  fonts.find();
  if (!fonts.byFile.size) return { fonts: 0, saved: 0 };
  fonts.pages();
  if (!fonts.sound) return { fonts: 0, saved: 0 };
  let count = 0;
  let saved = 0;
  for (const t of fonts.byFile.values()) {
    if (!t.ok || !t.descendants.length) continue;
    try {
      const whole = decodePDFRawStream(t.program).decode();
      if (whole.length < MIN_FONT_BYTES) continue;
      const font = fontkit.create(whole);
      const used = [...t.used].filter((g) => g < font.numGlyphs).sort((a, b) => a - b);
      const subset = font.createSubset();
      const top = used.at(-1) ?? 0;
      // Where each glyph went: two bytes for every number up to the last one used.
      const map = new Uint8Array((top + 1) * 2);
      for (const g of used) {
        const now = subset.includeGlyph(g);
        map[g * 2] = now >> 8;
        map[g * 2 + 1] = now & 255;
      }
      const slim = subset.encode();
      if (slim.length + map.length >= whole.length * WORTH_IT) continue;
      const ctx = doc.context;
      const entries = new Map(t.program.dict.entries());
      for (const k of ["Filter", "DecodeParms", "Length"]) entries.delete(N(k));
      const program = ctx.flateStream(slim, { Length1: slim.length });
      for (const [k, v] of entries) if (k !== N("Length1")) program.dict.set(k, v);
      ctx.assign(t.file, program);
      const table = ctx.register(ctx.flateStream(map));
      const mark = tag(t.used);
      const rename = (dict: PDFDict | undefined, key: string) => {
        const name = dict && fonts.name(dict.get(N(key)));
        if (dict && name && !/^[A-Z]{6}\+/.test(name)) dict.set(N(key), N(mark + name));
      };
      for (const kid of t.descendants) {
        kid.set(N("CIDToGIDMap"), table);
        rename(kid, "BaseFont");
        rename(fonts.look(kid.get(N("FontDescriptor")), PDFDict), "FontName");
      }
      for (const parent of t.parents) rename(parent, "BaseFont");
      count++;
      saved += whole.length - slim.length - map.length;
    } catch {
      // A font the library cannot read stays whole.
    }
  }
  return { fonts: count, saved };
}

