/**
 * One PDF's way from pages to a .docx, without a word about where it runs: the converter's worker
 * (office.worker.ts) and the Node test support (node-read.ts) both drive this class.
 *
 * The caller reads each page's graphics with pdf.js and hands them over with the decoded pictures;
 * the engine's text, the stored JPEGs (kept byte for byte) and the PNGs are added here. If a page
 * draws more than text and placed pictures, `backdropPdf` gives the PDF to draw its backdrop from.
 */
import type { PDFDocument } from "@cantoo/pdf-lib";
import type { BerryDocument } from "@/lib/editor/berry-engine";
import { jpegPassthrough, parseRef } from "@/lib/pdf/embedded-images";
import { toRgba } from "@/lib/pdf/pdfjs-images";
import { checkDocx, type CheckResult } from "./check";
import { writeDocx, type WordLayout } from "./docx";
import type { GraphicsRead } from "./page-graphics";
import { isScanPage, pageModel, type DocModel, type Media, type PageLink, type PageModel, type Picture } from "./page-model";
import { encodePng } from "./png";
import { structureDocument, type DocStructure } from "./structure";

/** A decoded picture from pdf.js: `id` as the operator list names it, `ref` its PDF object ("12R") when it has one. */
export type RawImage = { id: string; ref: string | null; width: number; height: number; kind?: number; data: Uint8Array | Uint8ClampedArray };

export type PageInput = {
  index: number;
  width: number;
  height: number;
  graphics: Pick<GraphicsRead, "placements" | "rules" | "drawn"> & Partial<Pick<GraphicsRead, "shapes">>;
  links: PageLink[];
  images: RawImage[];
  /** Pictures (PDF object keys) this page also paints turned or clipped: no backdrop may lose them. */
  keptRefs?: string[];
  /** The page has annotations with a look of their own (stamps, notes, form fields): they are drawn in the backdrop. */
  annotated?: boolean;
};

export type ConvertResult = {
  bytes: Uint8Array;
  pageCount: number;
  check: CheckResult;
  /** Pages that are scans: no text, one picture over the page. */
  scanPages: number;
  /** Pages this layout draws a backdrop for (lines, shapes, shadings) that have none: their drawings are not in the document. */
  lostBackdrops: number;
  /** Pages larger than Word allows, scaled down to fit. */
  scaledPages: number;
  /** Bytes of the document part before it is packed (for measuring). */
  documentBytes: number;
};

/** More pixels than this are not turned into a PNG here; the picture stays in the backdrop. */
const MAX_PIXELS = 50_000_000;

export class Conversion {
  readonly model: DocModel = { pages: [], media: new Map() };
  /** Pages that need a backdrop, and the pictures to cut from it because they are placed on their own. */
  private backdropPages = new Set<number>();
  private placedRefs = new Set<string>();
  private keptRefs = new Set<string>();
  /** What "Flowing text" is built from: made once, for the backdrops and for the writer, and again only after a page is added. */
  private structured: DocStructure | null = null;

  constructor(
    private engine: Pick<BerryDocument, "pageText" | "pageCount">,
    /** The PDF opened for editing (decrypted); loaded on first use. Null when it cannot be opened that way. */
    private editable: () => Promise<PDFDocument | null>,
  ) {}

  get pageCount(): number {
    return this.engine.pageCount;
  }

  /** Adds a page. Returns whether it needs a backdrop. */
  async addPage(input: PageInput): Promise<boolean> {
    const byId = new Map(input.images.map((i) => [i.id, i]));
    const pictures: Picture[] = [];
    let drawn = input.graphics.drawn || !!input.annotated;
    for (const ref of input.keptRefs ?? []) this.keptRefs.add(ref);
    for (const place of input.graphics.placements) {
      const img = place.id ? byId.get(place.id) : undefined;
      const key = img ? (img.ref ? `x${img.ref}` : `p${input.index}_${img.id}`) : null;
      if (!img || !key || !img.ref) {
        // An inline picture, or one that could not be decoded: it stays where the page draws it.
        drawn = true;
        continue;
      }
      if (!this.model.media.has(key)) {
        const media = await this.media(img);
        if (!media) {
          drawn = true;
          this.keptRefs.add(img.ref);
          continue;
        }
        this.model.media.set(key, media);
      }
      this.placedRefs.add(img.ref);
      pictures.push({ box: place.box, media: key });
    }
    const text = this.engine.pageText(input.index);
    const page = pageModel(input.index, text, { width: input.width, height: input.height, pictures, rules: input.graphics.rules, links: input.links, drawn, shapes: input.graphics.shapes ?? 0 });
    this.model.pages[input.index] = page;
    this.structured = null;
    if (drawn) this.backdropPages.add(input.index);
    else this.backdropPages.delete(input.index);
    return drawn;
  }

  private async media(img: RawImage): Promise<Media | null> {
    const ref = parseRef(img.ref);
    const doc = ref ? await this.editable() : null;
    const jpeg = ref && doc ? jpegPassthrough(doc, ref) : null;
    // A stored JPEG is kept byte for byte; everything else becomes a PNG.
    if (jpeg) return { bytes: jpeg.slice(), mime: "image/jpeg", width: img.width, height: img.height };
    if (!img.data || img.width * img.height > MAX_PIXELS) return null;
    return { bytes: encodePng(toRgba({ width: img.width, height: img.height, kind: img.kind, data: img.data }), img.width, img.height), mime: "image/png", width: img.width, height: img.height };
  }

  /** The pages that need a backdrop drawn for a layout, and the PDF to draw them from (their text and placed pictures cut out). Null when no page needs one. */
  async backdropPdf(layout: WordLayout = "exact"): Promise<{ bytes: Uint8Array; pages: number[] } | null> {
    const pages = this.backdropsFor(layout);
    if (!pages.length) return null;
    const doc = await this.editable();
    if (!doc) return null;
    const { stripPages } = await import("./page-backdrop");
    // A picture that one page places and another keeps in its drawing is cut from neither.
    const drop = new Set([...this.placedRefs].filter((r) => !this.keptRefs.has(r)));
    stripPages(doc, pages, drop);
    return { bytes: await doc.save({ useObjectStreams: false, updateFieldAppearances: false }), pages };
  }

  setBackdrop(index: number, media: Media): void {
    const page = this.model.pages[index];
    if (!page) return;
    const key = `backdrop${index}`;
    this.model.media.set(key, media);
    page.backdrop = key;
  }

  private document(): DocModel {
    return { pages: this.model.pages.filter((p): p is PageModel => !!p), media: this.model.media };
  }

  private structure(): DocStructure {
    return (this.structured ??= structureDocument(this.document()));
  }

  /** The pages (by index) a layout draws a backdrop for: every page that draws more than text and placed pictures; in flowing text only those among the pages kept as they are. */
  private backdropsFor(layout: WordLayout): number[] {
    const pages = [...this.backdropPages].sort((a, b) => a - b);
    if (layout !== "flow" || !pages.length) return pages;
    const kept = new Set([...this.structure().kept.keys()].map((p) => p.index));
    return pages.filter((p) => kept.has(p));
  }

  /** Writes the document and reads it back. */
  write(layout: WordLayout): ConvertResult {
    const doc = this.document();
    const out = writeDocx(doc, layout, layout === "flow" ? this.structure() : undefined);
    return {
      bytes: out.bytes,
      pageCount: doc.pages.length,
      check: checkDocx(out.bytes, doc, layout, out.structure),
      scanPages: doc.pages.filter(isScanPage).length,
      lostBackdrops: this.backdropsFor(layout).filter((p) => !this.model.pages[p]?.backdrop).length,
      scaledPages: doc.pages.filter((p) => p.scaled).length,
      documentBytes: out.documentBytes,
    };
  }
}
