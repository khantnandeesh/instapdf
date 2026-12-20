/**
 * The page's side of every office converter (spec docs/specs/f14-pdf-to-office.md §1 to §3, §5): each
 * PDF is read, handed to the office worker page by page, and comes back as one Office file; several
 * come as one ZIP. What differs between Word and PowerPoint is an `OfficeTarget`; word.ts and
 * powerpoint.ts are the tool pages' ways in.
 *
 * The page's thread only talks to pdf.js (operator lists, decoded pictures, drawing a backdrop to a
 * canvas, with the thread given back between pages); the engine, the picture encoding and the writer
 * run in the office worker.
 */
import type { ToolOutput } from "@/components/tool-flow/types";
import { derivedName, uniqueNames } from "@/lib/pdf/naming";
import { openPdf, warmPlainImages } from "@/lib/pdf/pdfjs";
import { USER_ERROR } from "@/lib/pdf/user-error";
import type { ConvertResult, OfficeKind } from "./convert";
import type { WordLayout } from "./docx";
import { callOffice, disposeOffice, OfficeError, warmOffice } from "./office-client";
import type { OpsTable } from "./page-graphics";
import { readPage, type ReadablePage } from "./page-read";
import type { ExcelOptions } from "./sheets";

export type OfficeSource = { name: string; source: Blob; password?: string };

/** What one converter is, on the page's side: the file it makes and the words that name it. */
export type OfficeTarget = {
  /** The writer the worker runs. */
  write: { op: "word"; layout: WordLayout } | { op: "powerpoint" } | { op: "excel"; options: ExcelOptions };
  kind: OfficeKind;
  /** The layout the backdrops are drawn for. */
  layout: WordLayout;
  extension: string;
  mime: ToolOutput["type"];
  zipName: string;
  /** The program the file is for, as the messages name it, and the longest page side it takes. */
  app: string;
  maxInches: number;
  /** One file and several, for the ZIP's lead ("3 documents"). */
  noun: [string, string];
  /** What a person can do when the file made is not sound (after "That is a fault on our side, not in your file."). */
  retry?: string;
  /** The file holds the pages' text only (a workbook): no picture is decoded and no backdrop drawn. */
  textOnly?: boolean;
  /** Makes the result from what was converted, in place of "one file per PDF, several in a ZIP" (a workbook counts tables, and a CSV is a file for each sheet). */
  result?: (outputs: readonly Converted[]) => Promise<ToolOutput>;
};

/** Backdrops are drawn at this resolution: sharp at 100% zoom and in print, a few hundred KB a page. */
const BACKDROP_DPI = 150;
/** A backdrop PNG larger than this is a photo-like page: it is stored as a JPEG instead. */
const PNG_LIMIT = 1_500_000;
/** Share of a file's work done once its pages are read (the rest: backdrops and writing). */
const READ_SHARE = 0.7;

const aborted = () => new DOMException("Cancelled", "AbortError");
/**
 * Hands the page's thread back to the browser for a turn (input, a frame). A backdrop is drawn on
 * this thread: pdf.js draws to a canvas here, in slices of some 15 ms, as every tool that renders
 * pages does (lib/pdf/page-images.ts). Drawing in the worker instead would take a second copy of
 * pdf.js's display code there and an OffscreenCanvas 2D context, which not every browser we serve
 * has. So between two pages the thread is given back, and a click on Cancel is never kept waiting
 * for more than one page.
 */
const breathe = (): Promise<void> => {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  return typeof scheduler?.yield === "function" ? scheduler.yield() : new Promise((done) => setTimeout(done, 0));
};
const unreadable = (name: string) => new Error(`${USER_ERROR}${name} could not be read.`);
/** The file is protected and was not opened: the password given is wrong (`tried`), or none was given. */
const locked = (name: string, tried: boolean) =>
  new Error(`${USER_ERROR}${tried ? `The password did not open ${name}. Remove the file, add it again and enter its password.` : `${name} is protected with a password. Remove the file, add it again and enter its password.`}`);
const TOO_LARGE = `${USER_ERROR}This file is too large to convert on this device. Split it and convert the parts.`;

/** Starts the worker and pdf.js's picture worker ahead of the run (the tool page calls it when a file is picked). */
export function warmConverter(): void {
  warmOffice();
  warmPlainImages();
}

/** One PDF converted. `source`: the PDF's own name. `sheets`: what a workbook found (convert.ts). */
export type Converted = { name: string; source: string; bytes: Uint8Array; pages: number; scanPages: number; lostBackdrops: number; scaledPages: number; fittedPages: number; sheets?: ConvertResult["sheets"] };

async function convertOne(src: OfficeSource, target: OfficeTarget, signal: AbortSignal, onProgress: (fraction: number) => void): Promise<Converted> {
  const { layout } = target;
  const bytes = new Uint8Array(await src.source.arrayBuffer());
  if (signal.aborted) throw aborted();
  // Each reader takes a copy: the worker's is moved to it, pdf.js moves its own.
  const forWorker = bytes.slice();
  // Both readers open the file. pdf.js says why it could not (lib/pdf/pdfjs.ts, as the shared password
  // dialog reads it): a password that does not open the file is named as that, not as a broken file.
  const [pdf, engine] = await Promise.allSettled([openPdf(bytes, src.password, { plainImages: true }), callOffice({ op: "open", bytes: forWorker, password: src.password, kind: target.kind }, [forWorker.buffer])]);
  if (pdf.status === "rejected") throw pdf.reason;
  const opened = pdf.value;
  if (!opened.ok) throw opened.reason === "wrongPassword" || opened.reason === "needPassword" ? locked(src.name, opened.reason === "wrongPassword" && src.password !== undefined) : unreadable(src.name);
  if (engine.status === "rejected") {
    void opened.pdf.task.destroy();
    const e: unknown = engine.reason;
    if (e instanceof OfficeError && e.failure.kind === "encrypted") throw locked(src.name, src.password !== undefined);
    if (e instanceof OfficeError && e.failure.kind !== "memory") throw unreadable(src.name);
    throw e;
  }
  const { doc, task } = opened.pdf;
  try {
    const { OPS } = await (await import("@/lib/pdf/pdfjs")).loadPdfjs();
    const known = new Set<string>();
    for (let i = 0; i < doc.numPages; i++) {
      if (signal.aborted) throw aborted();
      const page = await doc.getPage(i + 1);
      try {
        const input = await readPage(page as unknown as ReadablePage, OPS as unknown as OpsTable, i, signal, known, !target.textOnly);
        const reply = await callOffice({ op: "page", input }, input.images.map((img) => img.data.buffer as ArrayBuffer).filter((b) => b.byteLength > 0));
        for (const ref of reply.held) known.add(ref);
      } finally {
        page.cleanup();
      }
      onProgress((READ_SHARE * (i + 1)) / doc.numPages);
    }
  } finally {
    void task.destroy();
  }

  // Backdrops: every page that draws more than text and pictures in exact layout; in flowing text only the pages kept as they are.
  if (!target.textOnly) {
    const backdrop = await callOffice({ op: "backdropPdf", layout });
    if (backdrop.bytes && backdrop.pages.length) {
      const { canvasBlob, drawPage } = await import("@/lib/pdf/page-images");
      const stripped = await openPdf(backdrop.bytes);
      if (stripped.ok) {
        try {
          for (let k = 0; k < backdrop.pages.length; k++) {
            if (signal.aborted) throw aborted();
            const index = backdrop.pages[k];
            const page = await stripped.pdf.doc.getPage(index + 1);
            let canvas: HTMLCanvasElement | null = null;
            try {
              const drawn = await drawPage(page as never, BACKDROP_DPI, signal, (c) => canvasBlob(c, "image/png"), src.name);
              canvas = drawn.canvas;
              let blob = drawn.blob;
              if (blob.size > PNG_LIMIT) blob = (await canvasBlob(canvas, "image/jpeg", 0.88)) ?? blob;
              const data = new Uint8Array(await blob.arrayBuffer());
              await callOffice({ op: "backdrop", index, media: { bytes: data, mime: blob.type === "image/jpeg" ? "image/jpeg" : "image/png", width: canvas.width, height: canvas.height } }, [data.buffer]);
            } finally {
              if (canvas) canvas.width = canvas.height = 0;
              page.cleanup();
            }
            onProgress(READ_SHARE + (0.25 * (k + 1)) / backdrop.pages.length);
            await breathe();
          }
        } finally {
          void stripped.pdf.task.destroy();
        }
      }
    }
  }
  if (signal.aborted) throw aborted();
  const out: ConvertResult = await callOffice(target.write);
  // A failed read-back is our fault: say so, and hand out nothing (spec §3 step 4).
  if (!out.check.ok) {
    console.error(`[office] read-back check failed: ${out.check.reason}`);
    throw new Error(`${USER_ERROR}We could not make a sound ${target.app} file from ${src.name}. That is a fault on our side, not in your file.${target.retry ? ` ${target.retry}` : ""}`);
  }
  return { name: derivedName(src.name, target.extension), source: src.name, sheets: out.sheets, bytes: out.bytes, pages: out.pageCount, scanPages: out.scanPages, lostBackdrops: out.lostBackdrops ?? 0, scaledPages: out.scaledPages ?? 0, fittedPages: out.fittedPages ?? 0 };
}

/** One Office file per PDF; several come as one ZIP. Throws the shared USER_ERROR messages for files it cannot convert. */
export async function convertPdfs(sources: readonly OfficeSource[], target: OfficeTarget, signal: AbortSignal, onProgress: (fraction: number) => void): Promise<ToolOutput> {
  if (!sources.length) throw new Error(`${USER_ERROR}Add a PDF to convert.`);
  const stop = () => disposeOffice();
  signal.addEventListener("abort", stop, { once: true });
  const outputs: Converted[] = [];
  try {
    for (let s = 0; s < sources.length; s++) {
      if (signal.aborted) throw aborted();
      outputs.push(await convertOne(sources[s], target, signal, (f) => onProgress((s + f) / sources.length)));
    }
    await callOffice({ op: "close" }).catch(() => {});
  } catch (error) {
    if (signal.aborted) throw aborted();
    disposeOffice();
    const memory = (error instanceof OfficeError && error.failure.kind === "memory") || error instanceof RangeError;
    if (memory) throw new Error(TOO_LARGE);
    if (error instanceof OfficeError) throw new Error(`${USER_ERROR}Something went wrong while converting. Please try again.`);
    throw error;
  } finally {
    signal.removeEventListener("abort", stop);
  }
  onProgress(1);
  if (target.result) return target.result(outputs);
  const pagesOf = (n: number) => (n === 1 ? "1 page" : `${n} pages`);
  const scans = outputs.filter((o) => o.scanPages > 0);
  const warnings = scans.map((o) => (o.scanPages === o.pages ? `${o.name}: the pages are scans, so they went in as pictures. Run OCR first to get text you can edit.` : `${o.name}: ${o.scanPages === 1 ? "1 page is a scan and went" : `${o.scanPages} pages are scans and went`} in as ${o.scanPages === 1 ? "a picture" : "pictures"}.`));
  // A page's drawings (its lines, shapes and shading) go in as a picture behind the text, drawn from a copy
  // of the PDF without its text. When that copy cannot be made or opened, the text is all there and the
  // drawings are not: the result says so.
  for (const o of outputs) if (o.lostBackdrops > 0) warnings.push(`${o.name}: the lines, shapes and shading on ${pagesOf(o.lostBackdrops)} could not be kept. The text is all there.`);
  for (const o of outputs) if (o.scaledPages > 0) warnings.push(`${o.name}: ${o.scaledPages === 1 ? "1 page is" : `${o.scaledPages} pages are`} larger than ${target.app} allows (${target.maxInches} inches) and ${o.scaledPages === 1 ? "was" : "were"} made smaller to fit.`);
  // A presentation has one slide size: a page of another size or shape stands whole on its slide, as large as fits.
  for (const o of outputs) if (o.fittedPages > 0) warnings.push(`${o.name}: ${o.fittedPages === 1 ? "1 page has" : `${o.fittedPages} pages have`} another size than the first page and ${o.fittedPages === 1 ? "was" : "were"} scaled to fit the slide.`);
  if (outputs.length === 1) {
    const o = outputs[0];
    const blob = new Blob([o.bytes as Uint8Array<ArrayBuffer>], { type: target.mime });
    return { name: o.name, type: target.mime, blob, size: blob.size, pageCount: o.pages, wasEncrypted: false, warnings: warnings.length ? warnings : undefined };
  }
  const { createZipWriter } = await import("@/lib/pdf/zip");
  const zip = createZipWriter();
  const names = uniqueNames(outputs.map((o) => o.name));
  outputs.forEach((o, i) => zip.add(names[i], o.bytes));
  const blob = zip.finish();
  return {
    name: target.zipName,
    type: "application/zip",
    blob,
    size: blob.size,
    lead: outputs.length === 1 ? `1 ${target.noun[0]}` : `${outputs.length} ${target.noun[1]}`,
    entries: outputs.map((o, i) => ({ name: names[i], pageCount: o.pages, detail: pagesOf(o.pages) })),
    wasEncrypted: false,
    warnings: warnings.length ? warnings : undefined,
  };
}
