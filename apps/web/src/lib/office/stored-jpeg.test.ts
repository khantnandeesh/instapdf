import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, PDFRawStream, type PDFObject, type PDFRef } from "@cantoo/pdf-lib";
import { zlibSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { jpegPassthrough } from "@/lib/pdf/embedded-images";
import { pdfToDocx, pdfToPptx } from "./node-read";
import { readPackage } from "./package";
import { MAX_STORED, storedJpeg } from "./stored-jpeg";
import { fixture } from "./test-model";

/** Bytes that start and end as a JPEG file does, with every byte value in between (a "z" group of zeros among them). */
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 16, ...Array.from({ length: 700 }, (_, i) => (i * 37) % 256), 0xff, 0xd9]);

const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

/** ASCII85 as a PDF writer makes it: groups of five, "z" for four zero bytes, a line break now and then, "~>" at the end. */
function toAscii85(bytes: Uint8Array): Uint8Array {
  let out = "";
  for (let i = 0; i < bytes.length; i += 4) {
    const n = Math.min(4, bytes.length - i);
    let v = 0;
    for (let k = 0; k < 4; k++) v = v * 256 + (k < n ? bytes[i + k] : 0);
    if (n === 4 && v === 0) out += "z";
    else {
      let group = "";
      for (let k = 0; k < 5; k++) {
        group = String.fromCharCode(33 + (v % 85)) + group;
        v = Math.floor(v / 85);
      }
      out += group.slice(0, n + 1);
    }
    if (i % 60 === 56) out += "\n";
  }
  return text(`${out}~>`);
}
const toHex = (bytes: Uint8Array) => text(`${[...bytes].map((b, i) => b.toString(16).padStart(2, "0") + (i % 32 === 31 ? "\n" : "")).join("")}>`);

/** A document with one image stream: its bytes as stored, under these filters, with these further entries. */
async function imageDoc(stored: Uint8Array, filters: string[], more: Record<string, PDFObject | string | number> = {}): Promise<{ doc: PDFDocument; ref: PDFRef }> {
  const doc = await PDFDocument.create();
  const dict = doc.context.obj({ Type: "XObject", Subtype: "Image", Width: 8, Height: 8, BitsPerComponent: 8, ColorSpace: "DeviceRGB", ...more });
  dict.set(PDFName.of("Filter"), filters.length === 1 ? PDFName.of(filters[0]) : doc.context.obj(filters));
  return { doc, ref: doc.context.register(PDFRawStream.of(dict, stored)) };
}

describe("a JPEG the PDF wraps in a second filter (spec §1 Pictures; AC-1908; key checks D3)", () => {
  it("hands out a bare JPEG as before", async () => {
    const { doc, ref } = await imageDoc(JPEG, ["DCTDecode"]);
    expect(storedJpeg(doc, ref)).toEqual(JPEG);
    expect(storedJpeg(doc, ref)).toEqual(jpegPassthrough(doc, ref));
  });

  it("undoes ASCII85, ASCIIHex and Flate over a JPEG and hands out its bytes, each one", async () => {
    const cases: [string[], Uint8Array][] = [
      [["ASCII85Decode", "DCTDecode"], toAscii85(JPEG)],
      [["A85", "DCT"], toAscii85(JPEG)],
      [["ASCIIHexDecode", "DCTDecode"], toHex(JPEG)],
      [["AHx", "DCTDecode"], toHex(JPEG)],
      [["FlateDecode", "DCTDecode"], zlibSync(JPEG)],
      [["Fl", "DCTDecode"], zlibSync(JPEG)],
      // The filters are undone in the order the PDF names them.
      [["ASCII85Decode", "FlateDecode", "DCTDecode"], toAscii85(zlibSync(JPEG))],
      [["FlateDecode", "ASCIIHexDecode", "DCTDecode"], zlibSync(toHex(JPEG))],
      [["ASCIIHexDecode", "ASCII85Decode", "FlateDecode", "DCTDecode"], toHex(toAscii85(zlibSync(JPEG)))],
    ];
    for (const [filters, stored] of cases) {
      const { doc, ref } = await imageDoc(stored, filters);
      // (Without the unwrapping the picture is not handed out as a JPEG at all.)
      expect(jpegPassthrough(doc, ref), filters.join(" ")).toBeNull();
      expect(storedJpeg(doc, ref), filters.join(" ")).toEqual(JPEG);
    }
  });

  it("reads ASCII85 as pdf-lib does: blanks anywhere, a short last group, groups of zeros", async () => {
    for (const length of [4, 5, 6, 7, 8, 9, 700]) {
      const bytes = Uint8Array.from([0xff, 0xd8, 0xff, ...Array.from({ length }, (_, i) => (i % 9 === 0 ? 0 : i)), 0, 0, 0, 0, 0xff, 0xd9]);
      const stored = toAscii85(bytes);
      const { doc, ref } = await imageDoc(stored, ["ASCII85Decode", "DCTDecode"]);
      // An independent decoder: pdf-lib's own.
      const theirs = decodePDFRawStream(PDFRawStream.of(doc.context.obj({ Filter: "ASCII85Decode" }), stored)).decode();
      expect(storedJpeg(doc, ref), String(length)).toEqual(Uint8Array.from(theirs));
      expect(storedJpeg(doc, ref), String(length)).toEqual(bytes);
    }
  });

  it("leaves the document as it was: no object is added to it, and none of its numbers is used up", async () => {
    const { doc, ref } = await imageDoc(toAscii85(JPEG), ["ASCII85Decode", "DCTDecode"]);
    const before = doc.context.enumerateIndirectObjects().map(([r]) => r.tag);
    const largest = doc.context.largestObjectNumber;
    expect(storedJpeg(doc, ref)).toEqual(JPEG);
    expect(doc.context.enumerateIndirectObjects().map(([r]) => r.tag)).toEqual(before);
    expect(doc.context.largestObjectNumber).toBe(largest);
    const stream = doc.context.lookup(ref) as PDFRawStream;
    expect((stream.dict.lookup(PDFName.of("Filter")) as PDFArray).size()).toBe(2);
    expect(stream.contents).toEqual(toAscii85(JPEG));
  });

  it("hands out nothing where carrying the JPEG over would lose something, or the bytes are not a whole JPEG", async () => {
    const wrapped = toAscii85(JPEG);
    const none = async (stored: Uint8Array, filters: string[], more: Record<string, PDFObject | string | number> = {}, why = filters.join(" ")) => {
      const { doc, ref } = await imageDoc(stored, filters, more);
      expect(storedJpeg(doc, ref), why).toBeNull();
    };
    const blank = await PDFDocument.create();
    // A soft mask, a colour-key mask, a /Decode remap, a stencil, a colour space a JPEG file does not carry by itself.
    await none(wrapped, ["ASCII85Decode", "DCTDecode"], { SMask: blank.context.nextRef() }, "SMask");
    await none(wrapped, ["ASCII85Decode", "DCTDecode"], { Mask: blank.context.obj([0, 0, 0, 0, 0, 0]) }, "Mask");
    await none(wrapped, ["ASCII85Decode", "DCTDecode"], { Decode: blank.context.obj([1, 0, 1, 0, 1, 0]) }, "Decode");
    await none(wrapped, ["ASCII85Decode", "DCTDecode"], { ImageMask: blank.context.obj(true) }, "ImageMask");
    await none(wrapped, ["ASCII85Decode", "DCTDecode"], { ColorSpace: "DeviceCMYK" }, "CMYK");
    // Decode parameters on any filter: a predictor, a colour transform.
    await none(zlibSync(JPEG), ["FlateDecode", "DCTDecode"], { DecodeParms: blank.context.obj([{ Predictor: 12, Columns: 8 }, null]) }, "predictor");
    await none(wrapped, ["ASCII85Decode", "DCTDecode"], { DecodeParms: blank.context.obj([null, { ColorTransform: 0 }]) }, "colour transform");
    await none(wrapped, ["ASCII85Decode", "DCTDecode"], { DecodeParms: blank.context.obj({ ColorTransform: 1 }) }, "parameters");
    // Filters that are not undone here, a JPEG that is not the last filter, too many of them.
    await none(JPEG, ["LZWDecode", "DCTDecode"]);
    await none(JPEG, ["RunLengthDecode", "DCTDecode"]);
    await none(wrapped, ["DCTDecode", "ASCII85Decode"]);
    await none(wrapped, ["ASCII85Decode", "FlateDecode"]);
    await none(toHex(toHex(toHex(toHex(JPEG)))), ["AHx", "AHx", "AHx", "AHx", "DCTDecode"]);
    // Bytes that are not what the filters say, or not a whole JPEG file.
    await none(text("not ascii85 at all: {|}~>"), ["ASCII85Decode", "DCTDecode"], {}, "bad ASCII85");
    await none(text("ffd8ffxx>"), ["ASCIIHexDecode", "DCTDecode"], {}, "bad hex");
    await none(JPEG, ["FlateDecode", "DCTDecode"], {}, "not Flate");
    await none(zlibSync(JPEG).subarray(0, 200), ["FlateDecode", "DCTDecode"], {}, "Flate cut short");
    await none(toAscii85(JPEG.subarray(0, JPEG.length - 2)), ["ASCII85Decode", "DCTDecode"], {}, "no end mark");
    await none(toAscii85(JPEG.subarray(2)), ["ASCII85Decode", "DCTDecode"], {}, "no start mark");
    await none(toAscii85(Uint8Array.from([...JPEG, 10])), ["ASCII85Decode", "DCTDecode"], {}, "bytes after the end mark");
    // A stream that unpacks to many times its size is not a JPEG packed again: it is given up, not held.
    await none(zlibSync(new Uint8Array(8 * 1024 * 1024)), ["FlateDecode", "DCTDecode"], {}, "Flate that grows");
    // A stream whose data is in another file.
    await none(wrapped, ["ASCII85Decode", "DCTDecode"], { F: "photo.jpg" }, "external file");
  });

  describe("no step holds more than the size a wrapped JPEG is looked at up to (review S2)", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("gives up at that size after any filter, however little each one grows", async () => {
      expect(MAX_STORED).toBe(64 * 1024 * 1024);
      // Three Flate layers, each well inside what one filter may grow by: the size of the JPEG alone decides.
      const stored = zlibSync(zlibSync(zlibSync(JPEG)));
      const { doc, ref } = await imageDoc(stored, ["FlateDecode", "FlateDecode", "FlateDecode", "DCTDecode"]);
      expect(stored.length).toBeLessThan(JPEG.length);
      expect(storedJpeg(doc, ref, JPEG.length)).toEqual(JPEG);
      expect(storedJpeg(doc, ref, JPEG.length - 1)).toBeNull();
      // The same for the text filters, and for the bytes as stored.
      const hex = await imageDoc(toHex(toAscii85(JPEG)), ["ASCIIHexDecode", "ASCII85Decode", "DCTDecode"]);
      expect(storedJpeg(hex.doc, hex.ref, 2 * toAscii85(JPEG).length + 80)).toEqual(JPEG);
      expect(storedJpeg(hex.doc, hex.ref, toAscii85(JPEG).length)).toBeNull();
      // ASCII85 that is mostly "z" spells four times its size: given up before its room is asked for.
      const zeros = await imageDoc(text(`${"z".repeat(4096)}~>`), ["ASCII85Decode", "DCTDecode"]);
      expect(storedJpeg(zeros.doc, zeros.ref, 8192)).toBeNull();
    });

    it("hands out nothing, and throws nothing, when the device has no room for the bytes", async () => {
      const cases: [string[], Uint8Array][] = [
        [["FlateDecode", "DCTDecode"], zlibSync(JPEG)],
        [["ASCII85Decode", "DCTDecode"], toAscii85(JPEG)],
        [["ASCIIHexDecode", "DCTDecode"], toHex(JPEG)],
      ];
      const docs = await Promise.all(cases.map(([filters, stored]) => imageDoc(stored, filters)));
      // An engine that cannot give 500 bytes in one piece (as a phone cannot give hundreds of megabytes).
      const Real = Uint8Array;
      vi.stubGlobal("Uint8Array", new Proxy(Real, { construct: (target, args, newTarget) => {
        if (typeof args[0] === "number" && args[0] > 500) throw new RangeError("Array buffer allocation failed");
        return Reflect.construct(target, args, newTarget) as object;
      } }));
      const got = docs.map(({ doc, ref }) => storedJpeg(doc, ref));
      vi.unstubAllGlobals();
      expect(got).toEqual([null, null, null]);
      // (With room, each is the JPEG.)
      expect(docs.map(({ doc, ref }) => storedJpeg(doc, ref))).toEqual([JPEG, JPEG, JPEG]);
    });
  });

  it("carries the JPEG reportlab wraps in ASCII85 into the .docx and the .pptx byte for byte", async () => {
    const pdf = fixture("apps/web/src/lib/office/fixtures/reportlab/marked-list.pdf");
    // The file as reportlab stored it, undone by pdf-lib's own decoder.
    const source = await PDFDocument.load(pdf);
    const image = source.context.enumerateIndirectObjects().map(([, o]) => o).find((o): o is PDFRawStream => o instanceof PDFRawStream && o.dict.lookup(PDFName.of("Subtype")) === PDFName.of("Image"))!;
    expect((image.dict.lookup(PDFName.of("Filter")) as PDFArray).asArray().map(String)).toEqual(["/ASCII85Decode", "/DCTDecode"]);
    const want = Uint8Array.from(decodePDFRawStream(PDFRawStream.of(source.context.obj({ Filter: "ASCII85Decode" }), image.contents)).decode());
    expect([want[0], want[1], want[want.length - 2], want[want.length - 1]]).toEqual([0xff, 0xd8, 0xff, 0xd9]);
    for (const layout of ["exact", "flow"] as const) {
      const made = await pdfToDocx(pdf, layout);
      expect(made.check).toEqual({ ok: true });
      const parts = readPackage(made.bytes);
      expect(Object.keys(parts).filter((p) => p.startsWith("word/media/")), layout).toEqual(["word/media/image1.jpeg"]);
      expect(parts["word/media/image1.jpeg"], layout).toEqual(want);
    }
    const slides = await pdfToPptx(pdf);
    expect(slides.check).toEqual({ ok: true });
    const parts = readPackage(slides.bytes);
    expect(Object.keys(parts).filter((p) => p.startsWith("ppt/media/"))).toEqual(["ppt/media/image1.jpeg"]);
    expect(parts["ppt/media/image1.jpeg"]).toEqual(want);
  });
});
