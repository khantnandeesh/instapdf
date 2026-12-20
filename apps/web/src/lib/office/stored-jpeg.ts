/**
 * A picture's own JPEG file, for the Office writers to carry over byte for byte (spec §3, AC-1908).
 *
 * `jpegPassthrough` (lib/pdf/embedded-images.ts) takes a JPEG the PDF stores under `/DCTDecode`
 * alone. Many makers wrap the same file once more, as text or packed again: reportlab writes
 * `[/ASCII85Decode /DCTDecode]`. The JPEG is still there whole, under the outer filters. Here those
 * are undone, and the picture is asked the same question as a bare JPEG, by the same function
 * (`showsAsJpeg`): one rule says which pictures a viewer shows as the PDF does (grey or RGB, no
 * mask, no soft mask, no `/Decode` remap). Its dictionary is asked before anything is undone.
 *
 * Only what can be undone cheaply and surely: ASCII85, ASCIIHex and Flate, with no decode
 * parameters on any filter (a predictor, a colour transform), a stream held in the file itself, and
 * bytes that start and end as a JPEG file does. Anything else is left to the caller, which writes
 * the decoded picture as a PNG, as before.
 */
import { PDFArray, PDFDict, PDFName, PDFNull, PDFRawStream, PDFRef, type PDFDocument } from "@cantoo/pdf-lib";
import { Unzlib } from "fflate";
import { jpegPassthrough, showsAsJpeg } from "@/lib/pdf/embedded-images";

/** Undoes one filter. Null when the bytes are not what the filter says, or come to more than `most` bytes: nothing larger is asked of memory. */
type Undo = (bytes: Uint8Array, most: number) => Uint8Array | null;

const WHITE = new Set([0, 9, 10, 12, 13, 32]);

/** ASCII85 (PDF 32000-1 §7.4.3): five characters "!" to "u" are four bytes, "z" is four zero bytes, "~>" ends the data. */
const ascii85: Undo = (bytes, most) => {
  // (Every character gives at most four bytes: "z" does, and the others less than one each.)
  let zeros = 0;
  for (let i = 0; i < bytes.length; i++) if (bytes[i] === 0x7a) zeros++;
  const room = 4 * zeros + Math.ceil((bytes.length - zeros) / 5) * 4 + 4;
  // (Data that is mostly "z" spells four times its size in zeros: no JPEG.)
  if (room > most + 8) return null;
  const out = new Uint8Array(room);
  let at = 0;
  let group = 0;
  let count = 0;
  const flush = (n: number): boolean => {
    // (Five characters may spell more than four bytes hold: not ASCII85.)
    if (group > 0xffffffff) return false;
    for (let k = 0; k < n; k++) out[at++] = (group / 2 ** (8 * (3 - k))) & 0xff;
    group = count = 0;
    return true;
  };
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i];
    if (WHITE.has(c)) continue;
    if (c === 0x7e) break; // "~": the end mark
    if (c === 0x7a && count === 0) {
      at += 4;
      continue;
    }
    if (c < 0x21 || c > 0x75) return null;
    group = group * 85 + (c - 0x21);
    if (++count === 5 && !flush(4)) return null;
  }
  if (count === 1) return null;
  if (count) {
    // A last group of n characters is n - 1 bytes: filled up with "u", the bytes over are dropped.
    const n = count - 1;
    for (let k = count; k < 5; k++) group = group * 85 + 84;
    if (!flush(n)) return null;
  }
  return out.subarray(0, at);
};

/** ASCIIHex (§7.4.2): two hex digits a byte, ">" ends the data, a last odd digit is followed by 0. */
const asciiHex: Undo = (bytes) => {
  const out = new Uint8Array((bytes.length + 1) >> 1);
  let at = 0;
  let high = -1;
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i];
    if (WHITE.has(c)) continue;
    if (c === 0x3e) break;
    const v = c >= 0x30 && c <= 0x39 ? c - 0x30 : c >= 0x41 && c <= 0x46 ? c - 0x37 : c >= 0x61 && c <= 0x66 ? c - 0x57 : -1;
    if (v < 0) return null;
    if (high < 0) high = v;
    else {
      out[at++] = (high << 4) | v;
      high = -1;
    }
  }
  if (high >= 0) out[at++] = high << 4;
  return out.subarray(0, at);
};

const FLATE_STEP = 65536;

/** Flate (§7.4.4), unpacked piece by piece and given up past `most` bytes: a JPEG does not pack, so a stream that grows many times over is not one. */
const flate: Undo = (bytes, most) => {
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    const inflater = new Unzlib((chunk) => {
      size += chunk.length;
      if (size > most) throw new Error("too large");
      chunks.push(chunk);
    });
    for (let i = 0; i < bytes.length || i === 0; i += FLATE_STEP) inflater.push(bytes.subarray(i, i + FLATE_STEP), i + FLATE_STEP >= bytes.length);
    const out = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  } catch {
    // (Not Flate, more than `most`, or more than this device has room for.)
    return null;
  }
};

/** The filters undone here, by their names and the short ones a PDF may use. */
const OUTER: ReadonlyMap<string, Undo> = new Map([["ASCII85Decode", ascii85], ["A85", ascii85], ["ASCIIHexDecode", asciiHex], ["AHx", asciiHex], ["FlateDecode", flate], ["Fl", flate]]);
/** At most this many filters lie over the JPEG. */
const MAX_OUTER = 3;
/**
 * A wrapped JPEG is looked at up to this size, as stored and after each filter is undone (a larger
 * picture is written from its pixels, as before): however the filters are stacked, no step holds more.
 */
export const MAX_STORED = 64 * 1024 * 1024;
/** Undoing a filter gives at most this many times its input, and this much on top (and never more than the size above): text filters shrink, and a JPEG packed again hardly grows. */
const MOST_GROWTH = 4;
const GROWTH_ROOM = 65536;

const FILTER = PDFName.of("Filter");
const PARMS = PDFName.of("DecodeParms");

/**
 * The JPEG file of the picture at `ref`, byte for byte as it was put into the PDF, or null when the
 * PDF does not hold one that can be handed out as it is: a bare `/DCTDecode` stream
 * (`jpegPassthrough`), or one under ASCII85, ASCIIHex or Flate filters, which are undone first.
 * `most`: the size no step goes over (`MAX_STORED`; a test asks for less).
 */
export function storedJpeg(doc: PDFDocument, ref: PDFRef, most = MAX_STORED): Uint8Array | null {
  const bare = jpegPassthrough(doc, ref);
  if (bare) return bare;
  const context = doc.context;
  const stream = context.lookup(ref);
  if (!(stream instanceof PDFRawStream)) return null;
  const dict = stream.dict;
  const filter = dict.lookup(FILTER);
  if (!(filter instanceof PDFArray) || filter.size() < 2 || filter.size() > MAX_OUTER + 1) return null;
  const names = filter.asArray().map((f) => {
    const name = f instanceof PDFRef ? context.lookup(f) : f;
    return name instanceof PDFName ? name.decodeText() : "";
  });
  const last = names.pop();
  if ((last !== "DCTDecode" && last !== "DCT") || !names.every((n) => OUTER.has(n))) return null;
  // No decode parameters at all: a predictor would change the bytes, a colour transform how the JPEG is read.
  const parms = dict.lookup(PARMS);
  const none = (v: unknown) => v === undefined || v === PDFNull || (v instanceof PDFDict && v.entries().length === 0);
  if (!(none(parms) || (parms instanceof PDFArray && parms.asArray().every((v) => none(v instanceof PDFRef ? context.lookup(v) : v))))) return null;
  // (A stream whose data is in another file has none of its own.)
  if (dict.has(PDFName.of("F")) || dict.has(PDFName.of("FFilter"))) return null;
  // The one rule that says which JPEGs show as the PDF shows them, asked of the dictionary before any byte is undone (a picture with a soft mask, or in CMYK, costs nothing).
  if (!showsAsJpeg(doc, dict)) return null;
  let bytes: Uint8Array | null = stream.contents;
  if (bytes.length > most) return null;
  try {
    for (const name of names) {
      bytes = OUTER.get(name)!(bytes, Math.min(most, MOST_GROWTH * bytes.length + GROWTH_ROOM));
      if (!bytes) return null;
    }
  } catch {
    // (No room for the bytes: the picture is written from its pixels, as it would be were it no JPEG.)
    return null;
  }
  // A JPEG file ends with its end mark: bytes cut short, or with something after them, are not handed out as one.
  const n = bytes.length;
  if (n < 4 || bytes[n - 2] !== 0xff || bytes[n - 1] !== 0xd9) return null;
  // And it starts as one: the same rule again, with the bytes at hand.
  return showsAsJpeg(doc, dict, bytes) ? bytes : null;
}
