/**
 * What keeps a damaged or a nonsense file from being handed out (spec f14-pdf-to-office.md §3
 * "Limits" and step 4, §5): numbers that are not numbers never reach a part, the read-back refuses
 * one that did, every part's bytes are checked against the archive's directory, a document is
 * given no more character styles than Word holds, and a presentation names its theme.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { checkDocx, checkPptx } from "./check";
import { MAX_CHARACTER_STYLES, writeDocx } from "./docx";
import { findAll, packageEntries, parseXml, readPart, REL } from "./package";
import { writePptx } from "./pptx";
import { encodePng } from "./png";
import { child, line, model, openDocx, page } from "./test-model";
import { clamp, emu, finite, twips } from "./units";

const pictured = () =>
  model(
    [page([line("The first line of the letter", 72, 100, { paragraph: 0 }), line("Total due: 424.20", 72, 140, { paragraph: 1 })], { pictures: [{ box: { x0: 72, y0: 200, x1: 172, y1: 260 }, media: "m" }] })],
    [["m", { bytes: encodePng(new Uint8Array(16).fill(255), 2, 2), mime: "image/png", width: 2, height: 2 }]],
  );
function altered(bytes: Uint8Array, path: string, edit: (xml: string) => string): Uint8Array {
  const parts = unzipSync(bytes);
  parts[path] = strToU8(edit(strFromU8(parts[path])));
  return zipSync(parts);
}
const NOT_NUMBERS = /="-?(?:NaN|Infinity)"/;

describe("numbers that are not numbers (spec §3 Limits; AC-1992)", () => {
  it("one guard for every writer: NaN is the value in range nearest zero, an infinite value the end it passed", () => {
    expect(clamp(NaN, 2, 10)).toBe(2);
    expect(clamp(NaN, -10, 10)).toBe(0);
    expect(clamp(NaN, -10, -2)).toBe(-2);
    expect(clamp(Infinity, 2, 10)).toBe(10);
    expect(clamp(-Infinity, 2, 10)).toBe(2);
    expect(clamp(5, 2, 10)).toBe(5);
    expect([finite(NaN), finite(Infinity), finite(-Infinity), finite(1.5)]).toEqual([0, 0, 0, 1.5]);
    expect([emu(NaN), emu(Infinity), emu(1), twips(NaN), twips(-Infinity), twips(1)]).toEqual([0, 0, 12700, 0, 0, 20]);
  });

  it("docx.ts and pptx.ts hold no copy of the guard (CLAUDE.md rule 8)", async () => {
    const { readFileSync } = await import("node:fs");
    for (const file of ["docx.ts", "pptx.ts", "structure.ts"]) {
      const text = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
      expect(text).toMatch(/import \{[^}]*\bclamp\b[^}]*\} from "\.\/units"/);
      expect(text).not.toMatch(/const (clamp|emu) = \(/);
    }
  });

  /** A page whose text has a size, a place, a pitch and a spacing that are not numbers. */
  const broken = (bad: number) => {
    const l = line("A line the engine measured wrongly", 72, 100, { paragraph: 0 });
    l.size = bad;
    l.runs = l.runs.map((r) => ({ ...r, size: bad }));
    l.box = { ...l.box, x1: bad, y0: bad };
    const second = line("A second line, as it should be", 72, 130, { paragraph: 0 });
    return model([{ ...page([l, second]), width: bad }, page([line("Another page", 72, 100)])]);
  };

  it.each([NaN, Infinity, -Infinity])("writes no %s into a Word document or a presentation, in either layout", (bad) => {
    for (const layout of ["exact", "flow"] as const) {
      const parts = unzipSync(writeDocx(broken(bad), layout).bytes);
      for (const [path, bytes] of Object.entries(parts)) if (/\.(xml|rels)$/.test(path)) expect(strFromU8(bytes), `${layout} ${path}`).not.toMatch(NOT_NUMBERS);
    }
    const parts = unzipSync(writePptx(broken(bad)).bytes);
    for (const [path, bytes] of Object.entries(parts)) if (/\.(xml|rels)$/.test(path)) expect(strFromU8(bytes), path).not.toMatch(NOT_NUMBERS);
  });

  it("the read-back refuses a part with NaN or Infinity where a number goes, whichever part it is", () => {
    const d = pictured();
    const word = writeDocx(d, "exact");
    for (const value of ["NaN", "Infinity", "-Infinity"]) {
      expect(checkDocx(altered(word.bytes, "word/document.xml", (xml) => xml.replace(/<w:pgSz w:w="\d+"/, `<w:pgSz w:w="${value}"`)), d, "exact")).toMatchObject({ ok: false, reason: "bad-number" });
      expect(checkDocx(altered(word.bytes, "word/styles.xml", (xml) => xml.replace(/<w:sz w:val="\d+"/, `<w:sz w:val="${value}"`)), d, "exact")).toMatchObject({ ok: false, reason: "bad-number" });
    }
    const slides = writePptx(d);
    expect(checkPptx(altered(slides.bytes, "ppt/slides/slide1.xml", (xml) => xml.replace(/<a:off x="\d+"/, '<a:off x="NaN"')), d)).toMatchObject({ ok: false, reason: "bad-number", detail: expect.stringContaining("ppt/slides/slide1.xml") });
    expect(checkPptx(altered(slides.bytes, "ppt/presentation.xml", (xml) => xml.replace(/<p:sldSz cx="\d+"/, '<p:sldSz cx="Infinity"')), d)).toMatchObject({ ok: false, reason: "bad-number" });
  });

  it("but takes a font, a picture or a link the PDF itself calls NaN or Infinity", () => {
    const d = model([page([line("NaN", 72, 100, { family: "Infinity", paragraph: 0 }), line("Infinity", 72, 140, { family: "NaN", paragraph: 1 })])]);
    for (const layout of ["exact", "flow"] as const) {
      const out = writeDocx(d, layout);
      expect(strFromU8(unzipSync(out.bytes)["word/document.xml"]) + strFromU8(unzipSync(out.bytes)["word/styles.xml"])).toMatch(/w:ascii="(NaN|Infinity)"/);
      expect(checkDocx(out.bytes, d, layout, out.structure)).toEqual({ ok: true });
    }
    expect(checkPptx(writePptx(d).bytes, d)).toEqual({ ok: true });
  });
});

describe("each part against the archive's directory (spec §3 step 4; AC-1996)", () => {
  /** The archive with one byte of a part's packed data changed. */
  const flipped = (bytes: Uint8Array, path: string, at = 0.5): Uint8Array => {
    const entry = packageEntries(bytes).get(path)!;
    const out = bytes.slice();
    out[entry.start + Math.floor(entry.packed * at)] ^= 0x10;
    return out;
  };

  it("reads the checksum and the sizes of every entry, and they are those of the bytes", () => {
    const bytes = writeDocx(pictured(), "exact").bytes;
    const entries = packageEntries(bytes);
    expect(entries.size).toBeGreaterThan(5);
    for (const [, entry] of entries) {
      let size = 0;
      readPart(bytes, entry, (chunk) => void (size += chunk.length));
      expect(size).toBe(entry.size);
      expect(entry.crc).toBeGreaterThan(0);
    }
  });

  it("refuses a picture whose stored bytes changed, though no part names its content", () => {
    const d = pictured();
    for (const [out, check] of [
      [writeDocx(d, "exact").bytes, (b: Uint8Array) => checkDocx(b, d, "exact")],
      [writePptx(d).bytes, (b: Uint8Array) => checkPptx(b, d)],
    ] as const) {
      const media = [...packageEntries(out).keys()].find((p) => /media\//.test(p))!;
      expect(check(out)).toEqual({ ok: true });
      expect(check(flipped(out, media))).toMatchObject({ ok: false, reason: "damaged-part", detail: expect.stringContaining(media) });
    }
  });

  it("refuses an XML part whose checksum or size in the directory is not that of its bytes", () => {
    const d = pictured();
    const out = writeDocx(d, "exact").bytes;
    // The directory is the last thing in the file: the entry of word/document.xml, its CRC at 16 and its size at 24.
    const directoryEntry = (bytes: Uint8Array, path: string): number => {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let at = bytes.length - 46; at >= 0; at--) if (view.getUint32(at, true) === 0x02014b50 && new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + view.getUint16(at + 28, true))) === path) return at;
      throw new Error("no entry");
    };
    const local = (bytes: Uint8Array, at: number) => new DataView(bytes.buffer).getUint32(at + 42, true);
    for (const [central, own] of [[16, 14], [24, 22]]) {
      const bad = out.slice();
      const at = directoryEntry(bad, "word/document.xml");
      // In the directory only: the two headers disagree.
      bad[at + central] ^= 1;
      expect(checkDocx(bad, d, "exact")).toMatchObject({ ok: false, reason: "not-a-package" });
      // In both: the headers agree with each other and not with the bytes.
      bad[local(bad, at) + own] ^= 1;
      expect(checkDocx(bad, d, "exact")).toMatchObject({ ok: false, reason: "damaged-part", detail: expect.stringContaining("word/document.xml") });
    }
    // A flipped bit in deflated data: whatever the inflater makes of it, the part is refused.
    for (const at of [0.2, 0.5, 0.8]) expect(checkDocx(flipped(out, "word/styles.xml", at), d, "exact").ok).toBe(false);
  });
});

describe("character styles (spec §3 step 3; AC-1995)", () => {
  /** A page of `n` words, each in a colour of its own. */
  const coloured = (n: number) => {
    const lines = Array.from({ length: n }, (_, i) => {
      const l = line(`w${i}`, 40 + (i % 20) * 26, 40 + Math.floor(i / 20) * 12, { size: 8, paragraph: i });
      l.runs = l.runs.map((r) => ({ ...r, color: (i + 1).toString(16).padStart(6, "0").toUpperCase() }));
      return l;
    });
    const pages = [];
    for (let i = 0; i < lines.length; i += 1200) pages.push(page(lines.slice(i, i + 1200).map((l, k) => ({ ...l, box: { ...l.box, y0: 40 + Math.floor(k / 20) * 12, y1: 50 + Math.floor(k / 20) * 12 }, base: 48 + Math.floor(k / 20) * 12 }))));
    return model(pages);
  };

  it("names a style for each look up to the cap, and past it writes the look on the run itself", () => {
    const extra = 50;
    const d = coloured(MAX_CHARACTER_STYLES + extra);
    const out = writeDocx(d, "exact");
    const opened = openDocx(out.bytes);
    const styles = findAll(parseXml(strFromU8(unzipSync(out.bytes)["word/styles.xml"])), "w:style").filter((s) => s.attrs["w:type"] === "character");
    expect(styles).toHaveLength(MAX_CHARACTER_STYLES);
    const runs = findAll(opened.document, "w:r", opened.skip).filter((r) => child(r, "w:t"));
    const direct = runs.filter((r) => !findAll(r, "w:rStyle").length);
    expect(runs).toHaveLength(MAX_CHARACTER_STYLES + extra);
    expect(direct).toHaveLength(extra);
    // The run past the cap says all a style would have said: its font, its colour and its size.
    const last = direct[direct.length - 1];
    expect(findAll(last, "w:color")[0].attrs["w:val"]).toBe((MAX_CHARACTER_STYLES + extra).toString(16).padStart(6, "0").toUpperCase());
    expect(findAll(last, "w:sz")[0].attrs["w:val"]).toBe("16");
    expect(findAll(last, "w:rFonts")).toHaveLength(1);
    expect(checkDocx(out.bytes, d, "exact", out.structure)).toEqual({ ok: true });
  }, 30_000);

  it("stays under the 4,079 styles Word holds, with the document's own styles counted", () => {
    const out = writeDocx(coloured(MAX_CHARACTER_STYLES + 5), "exact");
    const all = findAll(parseXml(strFromU8(unzipSync(out.bytes)["word/styles.xml"])), "w:style");
    expect(all.length).toBeLessThanOrEqual(4079);
    expect(all.length).toBeGreaterThan(MAX_CHARACTER_STYLES);
  }, 30_000);
});

describe("a presentation's theme (spec §5 The package; AC-1994)", () => {
  it("is related from the presentation as well as from the master, with the presentation's properties part", () => {
    const d = pictured();
    const out = writePptx(d);
    const parts = unzipSync(out.bytes);
    const rels = (path: string) => findAll(parseXml(strFromU8(parts[path])), "Relationship").map((r) => ({ type: r.attrs.Type, target: r.attrs.Target }));
    const presentation = rels("ppt/_rels/presentation.xml.rels");
    expect(presentation).toContainEqual({ type: REL.theme, target: "theme/theme1.xml" });
    expect(presentation).toContainEqual({ type: REL.presProps, target: "presProps.xml" });
    expect(presentation.filter((r) => r.type === REL.theme)).toHaveLength(1);
    expect(rels("ppt/slideMasters/_rels/slideMaster1.xml.rels")).toContainEqual({ type: REL.theme, target: "../theme/theme1.xml" });
    // One theme part, named by both; the properties part is there, typed, and empty.
    expect(Object.keys(parts).filter((p) => p.startsWith("ppt/theme/"))).toEqual(["ppt/theme/theme1.xml"]);
    expect(parseXml(strFromU8(parts["ppt/presProps.xml"])).name).toBe("p:presentationPr");
    expect(strFromU8(parts["[Content_Types].xml"])).toContain('PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"');
    // Every slide still names its part, and the file passes its own check.
    expect(findAll(parseXml(strFromU8(parts["ppt/presentation.xml"])), "p:sldId")).toHaveLength(1);
    expect(checkPptx(out.bytes, d)).toEqual({ ok: true });
    // No view properties and no table styles: the standard asks for neither.
    expect(Object.keys(parts).filter((p) => /viewProps|tableStyles/.test(p))).toEqual([]);
  });

  it("the read-back refuses a presentation whose theme relationship points nowhere", () => {
    const d = pictured();
    const bad = altered(writePptx(d).bytes, "ppt/_rels/presentation.xml.rels", (xml) => xml.replace('Target="theme/theme1.xml"', 'Target="theme/theme9.xml"'));
    expect(checkPptx(bad, d)).toMatchObject({ ok: false, reason: "bad-relationship" });
  });
});
