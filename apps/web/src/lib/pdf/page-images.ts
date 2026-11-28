/**
 * PDF to image (spec F12 §2): draws the chosen pages with pdf.js at the chosen resolution and
 * encodes them as JPG, PNG or TIFF, in this tab. One page gives one image; more give a ZIP (stored
 * entries, so the result card can hand out single images). Pages are drawn one at a time and each
 * canvas is dropped before the next, so a long document never holds more than one page in memory.
 */
import type { ToolOutput } from "@/components/tool-flow/types";
import { derivedName, pageImageName, uniqueNames } from "./naming";
import { openPdf } from "./pdfjs";
import { USER_ERROR } from "./user-error";

export type PageImageFormat = "jpg" | "png" | "tiff";
export const PAGE_IMAGE_DPI = [75, 150, 220, 300] as const;
export type PageImageDpi = (typeof PAGE_IMAGE_DPI)[number];
export type PageImageOptions = {
  format: PageImageFormat;
  dpi: PageImageDpi;
  grey: boolean;
  /** TIFF only: one file per document holding all its pages. */
  singleTiff: boolean;
};
/** One document and the pages to draw from it (0-based, in output order). */
export type PageImageSource = {
  name: string;
  source: Blob;
  password?: string;
  pageCount: number;
  pages: number[];
};

const MIME = {
  jpg: "image/jpeg",
  png: "image/png",
  tiff: "image/tiff",
} as const;
const JPG_QUALITY = 0.92;
/** The most pixels one page may take (a 300 dpi A2 sheet fits). Larger pages are drawn smaller, with a note. */
export const MAX_PAGE_PIXELS = 40_000_000;
/** The longest canvas side every current engine draws. */
const MAX_SIDE = 16_384;

/** The scale that draws a page of `width` × `height` points at `dpi`, lowered to fit the pixel caps. */
export function pageScale(
  width: number,
  height: number,
  dpi: number,
  maxPixels = MAX_PAGE_PIXELS,
): { scale: number; reduced: boolean } {
  const want = dpi / 72;
  const fit = Math.min(
    want,
    Math.sqrt(maxPixels / (width * height)),
    MAX_SIDE / Math.max(width, height),
  );
  return { scale: fit, reduced: fit < want - 1e-9 };
}

/**
 * The canvas as an uncompressed 8-bit grey picture (binary PGM, "P5"), for the text recogniser (OCR).
 * Tesseract works in grey anyway, and reads PGM with no decoding: a 300 dpi A4 page skips a PNG encode
 * here and a PNG decode in the recogniser (about 9 MB of grey instead of a 35 MB RGBA round trip
 * through zlib). Luma weights are BT.601, as Leptonica's own RGB-to-grey.
 */
export function canvasPgm(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): Blob {
  const { width: w, height: h } = canvas;
  const rgba = ctx.getImageData(0, 0, w, h).data;
  return new Blob([pgmHeader(w, h), rgbaToGrey(rgba)], { type: "image/x-portable-graymap" });
}

/** The PGM header for a w × h 8-bit picture. */
export const pgmHeader = (w: number, h: number) => new TextEncoder().encode(`P5\n${w} ${h}\n255\n`);

/** RGBA bytes to one grey byte per pixel (BT.601 luma, integer weights summing to 256). */
export function rgbaToGrey(rgba: Uint8ClampedArray | Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(rgba.length >> 2);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  return out;
}

export const canvasBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/** A JPG of the canvas no longer than 1,600 px on a side, for the result card. */
async function previewOf(canvas: HTMLCanvasElement): Promise<Blob | undefined> {
  const k = Math.min(1, 1600 / Math.max(canvas.width, canvas.height));
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.round(canvas.width * k));
  small.height = Math.max(1, Math.round(canvas.height * k));
  try {
    small.getContext("2d")?.drawImage(canvas, 0, 0, small.width, small.height);
    return (await canvasBlob(small, "image/jpeg", 0.85)) ?? undefined;
  } finally {
    small.width = small.height = 0;
  }
}

const aborted = () => new DOMException("Cancelled", "AbortError");

function toGrey(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4)
    d[i] =
      d[i + 1] =
      d[i + 2] =
        (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29 + 128) >> 8;
  ctx.putImageData(img, 0, 0);
}

/** The parts of a pdf.js page the drawing needs. */
type DrawablePage = {
  getViewport(o: { scale: number }): { width: number; height: number };
  render(o: { canvas: HTMLCanvasElement; viewport: never }): { promise: Promise<unknown>; cancel(): void };
};
export type DrawnPage = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; blob: Blob; scale: number; reduced: boolean };

/**
 * Draws one page at `dpi` (lowered to the pixel caps) and encodes it. An engine with a smaller
 * canvas limit (iOS) gives no context or no blob: the area is halved and the page drawn again.
 * The caller frees the canvas (`width = height = 0`) when it is done with it.
 */
export async function drawPage(
  page: DrawablePage,
  dpi: number,
  signal: AbortSignal,
  encode: (canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) => Promise<Blob | null>,
  what: string,
  willReadFrequently = false,
): Promise<DrawnPage> {
  const base = page.getViewport({ scale: 1 });
  let { scale, reduced } = pageScale(base.width, base.height, dpi);
  for (let tries = 0; ; tries++) {
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    let keep = false;
    try {
      const ctx = canvas.getContext("2d", { willReadFrequently });
      if (ctx) {
        const render = page.render({ canvas, viewport: viewport as never });
        const stop = () => render.cancel();
        signal.addEventListener("abort", stop, { once: true });
        try {
          await render.promise;
        } catch (e) {
          if (signal.aborted) throw aborted();
          throw e;
        } finally {
          signal.removeEventListener("abort", stop);
        }
        const blob = await encode(canvas, ctx);
        if (blob) {
          keep = true;
          return { canvas, ctx, blob, scale, reduced };
        }
      }
      if (tries >= 3) throw new Error(`${USER_ERROR}${what} is too large to draw on this device.`);
    } finally {
      if (!keep) canvas.width = canvas.height = 0;
    }
    scale /= Math.SQRT2;
    reduced = true;
  }
}

export async function pagesToImages(
  sources: readonly PageImageSource[],
  opts: PageImageOptions,
  signal: AbortSignal,
  onProgress: (fraction: number) => void,
): Promise<ToolOutput> {
  const total = sources.reduce((n, s) => n + s.pages.length, 0);
  if (!total) throw new Error(`${USER_ERROR}Pick at least one page.`);
  const tiff = opts.format === "tiff" ? await import("./tiff-write") : null;
  const perFile = opts.format === "tiff" && opts.singleTiff;
  const outputs: {
    name: string;
    pages: number;
    blob: Blob;
    detail?: string;
  }[] = [];
  let preview: Blob | undefined;
  let reducedPages = 0;
  let done = 0;

  for (const src of sources) {
    if (!src.pages.length) continue;
    if (signal.aborted) throw aborted();
    const opened = await openPdf(
      new Uint8Array(await src.source.arrayBuffer()),
      src.password,
    );
    if (!opened.ok)
      throw new Error(`${USER_ERROR}${src.name} could not be read.`);
    const { doc, task } = opened.pdf;
    const frames: import("./tiff-write").TiffStrip[] = [];
    try {
      for (const index of src.pages) {
        if (signal.aborted) throw aborted();
        const page = await doc.getPage(index + 1);
        try {
          let canvas: HTMLCanvasElement | undefined;
          try {
            const drawn = await drawPage(
              page,
              opts.dpi,
              signal,
              async (c, cx) => {
                if (opts.grey && !tiff) toGrey(cx, c.width, c.height);
                // TIFF is written from the pixels; a small JPG of the canvas still proves the engine drew it.
                return tiff
                  ? canvasBlob(c, "image/jpeg", 0.5)
                  : canvasBlob(
                      c,
                      MIME[opts.format],
                      opts.format === "jpg" ? JPG_QUALITY : undefined,
                    );
              },
              `Page ${index + 1} of ${src.name}`,
              opts.grey || !!tiff,
            );
            canvas = drawn.canvas;
            const { ctx, scale, reduced } = drawn;
            let blob: Blob = drawn.blob;
            if (reduced) reducedPages++;
            const effectiveDpi = Math.round(scale * 72);
            if (tiff) {
              const data = tiff.packPixels(
                ctx.getImageData(0, 0, canvas.width, canvas.height).data,
                opts.grey,
              );
              // Compressed now: a file with every page keeps only the compressed strips.
              const frame = tiff.compressTiffPage({
                width: canvas.width,
                height: canvas.height,
                channels: opts.grey ? 1 : 3,
                data,
                dpi: effectiveDpi,
              });
              if (perFile) frames.push(frame);
              else
                blob = new Blob([tiff.encodeTiff([frame])], {
                  type: MIME.tiff,
                });
            }
            // The result card shows the first image, as a small JPG (a browser cannot draw TIFF, and a print-size PNG is heavy).
            preview ??= await previewOf(canvas);
            if (!perFile)
              outputs.push({
                name: pageImageName(
                  src.name,
                  index + 1,
                  src.pageCount,
                  opts.format,
                ),
                pages: 1,
                blob,
                detail: `${canvas.width} × ${canvas.height} px`,
              });
          } finally {
            if (canvas) canvas.width = canvas.height = 0; // frees the backing store now, not at the next GC
          }
        } finally {
          page.cleanup();
        }
        onProgress(++done / total);
        // Let the pill paint and Cancel land between pages.
        await new Promise((r) => setTimeout(r, 0));
      }
      if (perFile && tiff)
        outputs.push({
          name: derivedName(src.name, ".tiff"),
          pages: frames.length,
          blob: new Blob([tiff.encodeTiff(frames)], { type: MIME.tiff }),
        });
    } finally {
      void task.destroy();
    }
  }

  const warnings = reducedPages
    ? [
        reducedPages === 1
          ? "1 large page was saved at a lower resolution."
          : `${reducedPages} large pages were saved at a lower resolution.`,
      ]
    : undefined;
  const unit = (n: number) => (n === 1 ? "1 image" : `${n} images`);
  if (outputs.length === 1) {
    const o = outputs[0];
    return {
      name: o.name,
      type: MIME[opts.format],
      blob: o.blob,
      size: o.blob.size,
      pageCount: o.pages,
      lead: o.detail ? `1 image, ${o.detail}` : unit(1),
      preview,
      wasEncrypted: false,
      warnings,
    };
  }
  const { createZipWriter } = await import("./zip");
  const zip = createZipWriter();
  const names = uniqueNames(outputs.map((o) => o.name));
  for (let i = 0; i < outputs.length; i++) {
    if (signal.aborted) throw aborted();
    zip.add(names[i], new Uint8Array(await outputs[i].blob.arrayBuffer()));
  }
  const blob = zip.finish();
  const withPages = sources.filter((s) => s.pages.length);
  return {
    name:
      withPages.length === 1
        ? derivedName(withPages[0].name, "-images.zip")
        : "berrypdf-images.zip",
    type: "application/zip",
    blob,
    size: blob.size,
    pageCount: total,
    lead: unit(outputs.length),
    entries: outputs.map((o, i) => ({
      name: names[i],
      pageCount: o.pages,
      detail: o.detail,
    })),
    preview,
    wasEncrypted: false,
    warnings,
  };
}
