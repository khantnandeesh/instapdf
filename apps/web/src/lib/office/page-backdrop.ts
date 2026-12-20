/**
 * The page backdrop (spec §0, §3): a copy of the PDF whose pages draw everything except their text
 * and the pictures the document places on its own. pdf.js draws those pages to pictures that sit
 * behind the text in Word's exact layout and on PowerPoint slides.
 *
 * Content streams are not rebuilt: the shared scanner (lib/pdf/content-scan.ts) finds the
 * text-showing operators (`Tj`, `TJ`, `'`, `"`) and the `Do` of each placed picture, and only those
 * are cut out. Form XObjects are rewritten the same way, once each.
 */
import { decodePDFRawStream, PDFArray, PDFDict, PDFName, PDFRawStream, PDFRef, type PDFDocument, type PDFObject } from "@cantoo/pdf-lib";
import { applyPatches, scanContent, type Patch } from "@/lib/pdf/content-scan";

const SHOW = new Set(["Tj", "TJ", "'", '"']);
const NONE = new Uint8Array(0);

/** A content stream without its text-showing operators and without `Do` for the names in `drop`. */
export function stripContent(src: Uint8Array, drop: ReadonlySet<string> = new Set()): Uint8Array {
  const patches: Patch[] = [];
  scanContent(src, {
    operator(op, operands, opStart, opEnd) {
      if (SHOW.has(op)) patches.push({ start: operands.length ? operands[0].start : opStart, end: opEnd, bytes: NONE });
      else if (op === "Do" && drop.has(operands[operands.length - 1]?.name ?? "")) patches.push({ start: operands[operands.length - 1].start, end: opEnd, bytes: NONE });
    },
  });
  return applyPatches(src, patches);
}

const N = (s: string) => PDFName.of(s);
/** pdf.js writes an object reference as "12R" or, with a generation, "12R1" (lib/pdf/embedded-images.ts parseRef). */
const refKey = (ref: PDFRef) => `${ref.objectNumber}R${ref.generationNumber || ""}`;

/**
 * Rewrites the listed pages of `doc` in place. `dropImages`: the pictures placed on their own, as
 * pdf.js reference keys ("12R"). The caller saves the document and has pdf.js draw the pages.
 */
export function stripPages(doc: PDFDocument, pages: readonly number[], dropImages: ReadonlySet<string>): void {
  const ctx = doc.context;
  const look = (o: PDFObject | undefined) => (o instanceof PDFRef ? ctx.lookup(o) : o);
  const decode = (s: PDFRawStream): Uint8Array | null => {
    try {
      return decodePDFRawStream(s).decode();
    } catch {
      return null;
    }
  };
  const doneForms = new Set<string>();

  /** The names in these resources to cut from the stream that uses them; forms among them are rewritten on the way. */
  const dropNames = (res: PDFDict | undefined, depth: number): Set<string> => {
    const names = new Set<string>();
    const xobjects = look(res?.get(N("XObject")));
    if (!(xobjects instanceof PDFDict)) return names;
    for (const [name, raw] of xobjects.entries()) {
      const stream = look(raw);
      if (!(stream instanceof PDFRawStream)) continue;
      const subtype = stream.dict.get(N("Subtype"));
      if (subtype === N("Image")) {
        if (raw instanceof PDFRef && dropImages.has(refKey(raw))) names.add(name.decodeText());
      } else if (subtype === N("Form") && raw instanceof PDFRef && depth < 12 && !doneForms.has(raw.tag)) {
        doneForms.add(raw.tag);
        const own = look(stream.dict.get(N("Resources")));
        const inner = dropNames(own instanceof PDFDict ? own : res, depth + 1);
        const data = decode(stream);
        if (!data) continue;
        const out = stripContent(data, inner);
        if (out !== data) {
          const entries: Record<string, PDFObject> = {};
          for (const [k, v] of stream.dict.entries()) {
            const key = k.decodeText();
            if (key !== "Length" && key !== "Filter" && key !== "DecodeParms") entries[key] = v;
          }
          ctx.assign(raw, ctx.flateStream(out, entries as never));
        }
      }
    }
    return names;
  };

  const all = doc.getPages();
  for (const index of pages) {
    const node = all[index]?.node;
    if (!node) continue;
    const res = node.Resources();
    const drop = dropNames(res, 0);
    const raw = node.get(N("Contents"));
    const list = look(raw);
    const refs = list instanceof PDFArray ? list.asArray() : raw ? [raw] : [];
    // Several streams are one stream cut between two words: join them, rewrite, write one.
    const parts: Uint8Array[] = [];
    let readable = true;
    for (const r of refs) {
      const s = look(r);
      const data = s instanceof PDFRawStream ? decode(s) : null;
      if (!data) {
        readable = false;
        break;
      }
      parts.push(data, new Uint8Array([10]));
    }
    // A page whose content cannot be read keeps nothing drawable: an empty backdrop is better than doubled text.
    const joined = new Uint8Array(readable ? parts.reduce((n, p) => n + p.length, 0) : 0);
    let at = 0;
    if (readable) {
      for (const p of parts) {
        joined.set(p, at);
        at += p.length;
      }
    }
    node.set(N("Contents"), ctx.register(ctx.flateStream(stripContent(joined, drop))));
  }
}
