/**
 * Images as Merge input (spec F3 §2, §6). Pure functions, unit tested:
 * header sniffing (format and pixel size without decoding), the A4 page an
 * image becomes and where the image sits on it.
 * Kept free of heavy imports: the shared flow reads headers on the main thread.
 */
import type { PageSize } from "../page-list";
import type { ImageFormat } from "./image-names";

// The name check is its own tiny module: the flow needs it on every pick, the rest only for pictures.
export { imageFormatOfName, type ImageFormat } from "./image-names";

/** Decode cap per image (memory): 50 megapixels. */
export const MAX_IMAGE_PIXELS = 50_000_000;
/** Margin around an image on its page, in points. */
export const IMAGE_MARGIN = 36;

/** `width` and `height` are the picture as shown (a photo's stored turn applied); `orientation` is the turn stored in a JPEG (EXIF, 1 to 8; 1 = none). */
export type ImageProbe = { format: ImageFormat; width: number; height: number; orientation?: number };

const u16be = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u16le = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u24le = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
const u32be = (b: Uint8Array, o: number) => ((b[o] << 24) >>> 0) + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
const i32le = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24);
const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));

/** Format from the first bytes (the content decides, not the name). */
export function sniffFormat(b: Uint8Array): ImageFormat | null {
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 3) === "PNG") return "png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 6 && (ascii(b, 0, 6) === "GIF87a" || ascii(b, 0, 6) === "GIF89a")) return "gif";
  if (b.length >= 2 && ascii(b, 0, 2) === "BM") return "bmp";
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "webp";
  if (b.length >= 4 && ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 42 && b[3] === 0) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0 && b[3] === 42))) return "tiff";
  return null;
}

function jpegSize(b: Uint8Array): { width: number; height: number } | null {
  let o = 2;
  while (o + 9 < b.length) {
    if (b[o] !== 0xff) return null;
    const marker = b[o + 1];
    if (marker === 0xff) {
      o++;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      o += 2;
      continue;
    }
    const len = u16be(b, o + 2);
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) return { height: u16be(b, o + 5), width: u16be(b, o + 7) };
    o += 2 + len;
  }
  return null;
}

/**
 * The orientation a camera stored in a JPEG (EXIF tag 0x0112): 1 = as stored, 3 = upside down, 6 and 8 = on
 * its side, 2, 4, 5 and 7 = the same mirrored. 1 when there is none or it cannot be read.
 */
export function jpegOrientation(b: Uint8Array): number {
  let o = 2;
  while (o + 4 < b.length && b[o] === 0xff) {
    const marker = b[o + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const len = u16be(b, o + 2);
    if (marker === 0xe1 && o + 10 < b.length && ascii(b, o + 4, 4) === "Exif") {
      const t = o + 10; // the TIFF header inside the segment
      if (t + 8 > b.length) return 1;
      const le = b[t] === 0x49;
      const u16 = (at: number) => (le ? u16le(b, at) : u16be(b, at));
      const u32 = (at: number) => (le ? (u16le(b, at) | (u16le(b, at + 2) << 16)) >>> 0 : u32be(b, at));
      const dir = t + u32(t + 4);
      if (dir + 2 > b.length) return 1;
      const count = u16(dir);
      for (let i = 0; i < count; i++) {
        const e = dir + 2 + i * 12;
        if (e + 12 > b.length) return 1;
        if (u16(e) === 0x0112) {
          const v = u16(e + 8);
          return v >= 1 && v <= 8 ? v : 1;
        }
      }
      return 1;
    }
    o += 2 + len;
  }
  return 1;
}

/**
 * Pixel size from the header, without decoding. Null when the bytes are not
 * an image we can read. TIFF needs its decoder (multi-frame): see `tiff.ts`.
 */
export function probeImage(b: Uint8Array): ImageProbe | null {
  const format = sniffFormat(b);
  let size: { width: number; height: number } | null = null;
  switch (format) {
    case "png":
      if (b.length >= 24 && ascii(b, 12, 4) === "IHDR") size = { width: u32be(b, 16), height: u32be(b, 20) };
      break;
    case "jpeg": {
      size = jpegSize(b);
      // A photo taken on its side is shown turned (as every viewer does): its page is the turned shape.
      const orientation = jpegOrientation(b);
      if (size && orientation > 1) {
        if (size.width < 1 || size.height < 1) return null;
        return { format: "jpeg", orientation, ...(orientation >= 5 ? { width: size.height, height: size.width } : size) };
      }
      break;
    }
    case "gif":
      if (b.length >= 10) size = { width: u16le(b, 6), height: u16le(b, 8) };
      break;
    case "bmp":
      if (b.length >= 26) {
        const header = b[14] | (b[15] << 8);
        size = header === 12 ? { width: u16le(b, 18), height: u16le(b, 20) } : { width: Math.abs(i32le(b, 18)), height: Math.abs(i32le(b, 22)) };
      }
      break;
    case "webp": {
      const chunk = b.length >= 16 ? ascii(b, 12, 4) : "";
      if (chunk === "VP8 " && b.length >= 30) size = { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
      else if (chunk === "VP8L" && b.length >= 25) {
        const b1 = b[22], b2 = b[23], b3 = b[24];
        size = { width: 1 + (b[21] | ((b1 & 0x3f) << 8)), height: 1 + ((b1 >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10)) };
      } else if (chunk === "VP8X" && b.length >= 30) size = { width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) };
      break;
    }
    default:
      return null;
  }
  if (!format || !size || size.width < 1 || size.height < 1) return null;
  return { format, ...size };
}

export const exceedsPixelCap = (width: number, height: number) => width * height > MAX_IMAGE_PIXELS;

/**
 * The matrix that draws a JPEG's stored pixels upright in a box, for its EXIF orientation: [a b c d e f] of a
 * PDF `cm` (the unit square of the image mapped into the box). The JPEG's bytes are kept as they are.
 */
export function orientationMatrix(orientation: number, b: { x: number; y: number; width: number; height: number }): [number, number, number, number, number, number] {
  const { x, y, width: w, height: h } = b;
  switch (orientation) {
    case 2:
      return [-w, 0, 0, h, x + w, y];
    case 3:
      return [-w, 0, 0, -h, x + w, y + h];
    case 4:
      return [w, 0, 0, -h, x, y + h];
    case 5:
      return [0, -h, -w, 0, x + w, y + h];
    case 6:
      return [0, -h, w, 0, x, y + h];
    case 7:
      return [0, h, w, 0, x, y];
    case 8:
      return [0, h, -w, 0, x + w, y];
    default:
      return [w, 0, 0, h, x, y];
  }
}

/** Page sizes Image to PDF offers, in points, portrait. "fit" makes the page the size of the image. */
export const IMAGE_PAGE_SIZES = {
  a4: { width: 595, height: 842 },
  a3: { width: 842, height: 1191 },
  a5: { width: 420, height: 595 },
  a2: { width: 1191, height: 1684 },
  a1: { width: 1684, height: 2384 },
  letter: { width: 612, height: 792 },
  legal: { width: 612, height: 1008 },
  tabloid: { width: 792, height: 1224 },
  executive: { width: 522, height: 756 },
} as const;
export type ImagePageSizeName = "fit" | "custom" | keyof typeof IMAGE_PAGE_SIZES;
/** A page size of the maker's own, in millimetres a side. */
export const CUSTOM_PAGE_MM = { min: 10, max: 5080 } as const;
const MM = 72 / 25.4;
/** How Image to PDF lays an image on its page (spec F12 §3). `margin` is in points on every side. */
export type ImageLayout = { size: ImagePageSizeName; orientation: "auto" | "portrait" | "landscape"; margin: number; /** For "custom": the page in millimetres, used as given. */ custom?: { width: number; height: number } };
/** The longest page side a PDF may have (PDF 1.7, Annex C): 200 inches. */
const MAX_PAGE_SIDE = 14_400;

/**
 * The layout the page grid previews with on this thread, when a call names none. Image to PDF sets
 * it while its page is open (tiles then show each image as its own page); every other tool leaves it
 * unset and gets Merge's layout: A4, auto orientation, a 36pt margin, never enlarged. A job in the
 * worker never reads it: the tool sends its layout with the job.
 */
let previewLayout: ImageLayout | undefined;
export function setImagePreviewLayout(layout: ImageLayout | undefined) {
  previewLayout = layout;
}

function layoutPage(width: number, height: number, layout: ImageLayout): PageSize {
  if (layout.size === "fit") {
    const k = Math.min(1, (MAX_PAGE_SIDE - 2 * layout.margin) / Math.max(width, height));
    return { width: width * k + 2 * layout.margin, height: height * k + 2 * layout.margin };
  }
  if (layout.size === "custom") {
    const side = (mm: number | undefined, or: number) => Math.min(CUSTOM_PAGE_MM.max, Math.max(CUSTOM_PAGE_MM.min, mm || or)) * MM;
    return { width: side(layout.custom?.width, 210), height: side(layout.custom?.height, 297) };
  }
  const p = IMAGE_PAGE_SIZES[layout.size];
  const landscape = layout.orientation === "landscape" || (layout.orientation === "auto" && width > height);
  return landscape ? { width: p.height, height: p.width } : { width: p.width, height: p.height };
}

/** The page an image becomes: by default A4, portrait for portrait or square images, landscape for landscape ones. */
export function imagePageSize(width: number, height: number, layout: ImageLayout | undefined = previewLayout): PageSize {
  if (layout) return layoutPage(width, height, layout);
  return width > height ? { width: 842, height: 595 } : { width: 595, height: 842 };
}

/**
 * Where the image is drawn on its page: centered, inside the margin, aspect ratio kept. By default
 * (Merge) it is never larger than its size at 72 dpi (1 px = 1 pt); with a layout (Image to PDF) it
 * fills the space inside the margin.
 */
export function imagePlacement(width: number, height: number, layout: ImageLayout | undefined = previewLayout): { page: PageSize; x: number; y: number; width: number; height: number } {
  const page = imagePageSize(width, height, layout);
  const margin = layout ? layout.margin : IMAGE_MARGIN;
  // On a very small page of the maker's own the margin gives way, so the picture always has room.
  const inside = Math.min((page.width - 2 * margin) / width, (page.height - 2 * margin) / height);
  const fit = layout?.size === "custom" ? Math.max(inside, Math.min(page.width / width, page.height / height) / 2) : inside;
  const scale = layout ? fit : Math.min(1, fit);
  const w = width * scale;
  const h = height * scale;
  return { page, width: w, height: h, x: (page.width - w) / 2, y: (page.height - h) / 2 };
}
