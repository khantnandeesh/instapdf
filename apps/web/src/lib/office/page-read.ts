/**
 * Reading one page with pdf.js for the converters: its operator list (pictures, ruled lines, what
 * else is drawn), the decoded pictures and the link annotations, as the input `Conversion.addPage`
 * takes. The same code runs on pdf.js in the browser and on its legacy build in Node tests.
 */
import { resolveImage, type Objs } from "@/lib/pdf/pdfjs-images";
import type { PageInput, RawImage } from "./convert";
import { readGraphics, readLinks, type FontFacts, type FontLookup, type OperatorList, type OpsTable } from "./page-graphics";

/** The parts of a pdf.js page this reads. */
export type ReadablePage = {
  getViewport(o: { scale: number }): { width: number; height: number; transform: number[] };
  getOperatorList(): Promise<OperatorList>;
  getAnnotations(): Promise<{ subtype?: string; url?: string; rect?: number[]; hasAppearance?: boolean }[]>;
  objs: Objs;
  commonObjs: Objs;
};

type Decoded = { width: number; height: number; kind?: number; data?: Uint8Array | Uint8ClampedArray; ref?: unknown };

/**
 * `known`: PDF objects whose picture the conversion already holds, so its pixels are not sent again
 * (a logo on every page is encoded once). `pictures` false: the file to make holds none (a
 * workbook), so none is decoded.
 */
export async function readPage(page: ReadablePage, OPS: OpsTable, index: number, signal: AbortSignal, known?: ReadonlySet<string>, pictures = true): Promise<PageInput> {
  const viewport = page.getViewport({ scale: 1 });
  const [list, annotations] = await Promise.all([page.getOperatorList(), page.getAnnotations().catch(() => [])]);
  // A font the operator list names is resolved by the time the list is: pdf.js throws for one that is not, and its text is then not followed.
  const fonts = page.commonObjs as unknown as { get(id: string): unknown };
  const fontOf: FontLookup = (name) => {
    try {
      const font = fonts.get(name);
      return font && typeof font === "object" ? (font as FontFacts) : null;
    } catch {
      return null;
    }
  };
  const graphics = readGraphics(list, OPS, viewport.transform, viewport, fontOf);
  const images: RawImage[] = [];
  const refOf = (img: Decoded | null) => (img && typeof img.ref === "string" ? img.ref : null);
  const seen = new Set<string>();
  for (const place of pictures ? graphics.placements : []) {
    if (!place.id || seen.has(place.id)) continue;
    seen.add(place.id);
    const img = (await resolveImage(page, place.id, signal)) as Decoded | null;
    if (!img || !(img.width > 0 && img.height > 0)) continue;
    const ref = refOf(img);
    const have = !!ref && !!known?.has(ref);
    if (!img.data && !have) continue; // decoded to a bitmap only: it stays in the backdrop
    images.push({ id: place.id, ref, width: img.width, height: img.height, kind: img.kind, data: have || !img.data ? new Uint8Array(0) : img.data });
  }
  const keptRefs: string[] = [];
  for (const id of pictures ? graphics.unplaced : []) {
    const ref = refOf((await resolveImage(page, id, signal)) as Decoded | null);
    if (ref) keptRefs.push(ref);
  }
  return {
    index,
    width: viewport.width,
    height: viewport.height,
    graphics: { placements: graphics.placements.map((p) => ({ box: p.box, id: p.id })), rules: graphics.rules, drawn: graphics.drawn, shapes: graphics.shapes, overdrawn: graphics.overdrawn },
    links: readLinks(annotations, viewport.transform),
    images,
    keptRefs,
    annotated: annotations.some((a) => a.subtype !== "Link" && a.subtype !== "Popup" && a.hasAppearance !== false),
  };
}
