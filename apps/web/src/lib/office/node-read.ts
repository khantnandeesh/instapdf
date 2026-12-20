/**
 * Test support: the whole conversion in Node, for the unit tests and scripts/office-roundtrip.mjs.
 * The engine is the WebAssembly build the app ships (public/engine), pdf.js its legacy build; the
 * rest is the same code the browser runs (`Conversion`, `readPage`).
 */
import { readFileSync } from "node:fs";
import type { BerryDocument } from "@/lib/editor/berry-engine";
import { loadForEdit } from "@/lib/pdf/rotate";
import { Conversion, type ConvertResult, type OfficeKind } from "./convert";
import type { WordLayout } from "./docx";
import type { OpsTable } from "./page-graphics";
import type { Media } from "./page-model";
import type { ExcelOptions } from "./sheets";
import { readPage, type ReadablePage } from "./page-read";

const engineDir = new URL("../../../public/engine/", import.meta.url);
type EngineModule = { initSync: (o: { module: BufferSource }) => unknown; BerryDocument: typeof BerryDocument };
let engine: Promise<EngineModule> | null = null;
export function nodeEngine(): Promise<EngineModule> {
  engine ??= (async () => {
    const mod = (await import(/* @vite-ignore */ new URL("berry_engine.js", engineDir).href)) as EngineModule;
    mod.initSync({ module: readFileSync(new URL("berry_engine_bg.wasm", engineDir)) });
    return mod;
  })();
  return engine;
}

/** Draws the listed pages of a PDF (text and placed pictures already cut out) to pictures; the roundtrip script passes one. */
export type BackdropDrawer = (pdf: Uint8Array, pages: number[]) => Promise<Map<number, Media>>;

/** Reads a PDF into a `Conversion` (every page added). With `drawBackdrops`, pages that need a backdrop get one. */
export async function readPdf(bytes: Uint8Array, options: { password?: string; drawBackdrops?: BackdropDrawer; /** The layout the backdrops are for (default: exact, every page that needs one). */ layout?: WordLayout; /** The file to make (default: Word). */ kind?: OfficeKind } = {}): Promise<Conversion> {
  const { BerryDocument } = await nodeEngine();
  const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = new BerryDocument(bytes.slice(), options.password ?? null);
  let editable: ReturnType<typeof loadForEdit> | null = null;
  const conversion = new Conversion(doc, () => (editable ??= loadForEdit(bytes.slice(), options.password)).then((r) => r.doc, () => null), options.kind);
  const task = getDocument({ data: bytes.slice(), password: options.password, verbosity: 0, isOffscreenCanvasSupported: false, isImageDecoderSupported: false });
  const pdf = await task.promise;
  const signal = new AbortController().signal;
  try {
    for (let i = 0; i < pdf.numPages; i++) {
      const page = await pdf.getPage(i + 1);
      await conversion.addPage(await readPage(page as unknown as ReadablePage, OPS as unknown as OpsTable, i, signal, undefined, options.kind !== "excel"));
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  if (options.drawBackdrops) {
    const backdrop = await conversion.backdropPdf(options.layout ?? "exact");
    if (backdrop) for (const [index, media] of await options.drawBackdrops(backdrop.bytes, backdrop.pages)) conversion.setBackdrop(index, media);
  }
  return conversion;
}

export async function pdfToDocx(bytes: Uint8Array, layout: WordLayout, options: { password?: string; drawBackdrops?: BackdropDrawer } = {}): Promise<ConvertResult> {
  return (await readPdf(bytes, { ...options, layout })).write(layout);
}

/** A PDF as a .pptx: one slide per page, as the page looked. */
export async function pdfToPptx(bytes: Uint8Array, options: { password?: string; drawBackdrops?: BackdropDrawer } = {}): Promise<ConvertResult> {
  return (await readPdf(bytes, { ...options, layout: "exact", kind: "powerpoint" })).write();
}

/** A PDF as a workbook: a .xlsx, or a .csv for each sheet (`sheets.files`). */
export async function pdfToExcel(bytes: Uint8Array, excel: ExcelOptions, options: { password?: string } = {}): Promise<ConvertResult> {
  return (await readPdf(bytes, { ...options, kind: "excel" })).write("exact", excel);
}
