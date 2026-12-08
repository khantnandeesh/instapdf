/// <reference lib="webworker" />
/**
 * The office converters' worker (spec §0): the engine's text, the picture encoding, the backdrop
 * PDF and the writers all run here, off the page's thread. The page side (word.ts) reads each page
 * with pdf.js and hands the result over. Files never leave the device: the only fetches are the
 * engine's own same-origin files, through the loader the editor shares (lib/editor/engine-module.ts).
 */
import type { PDFDocument } from "@cantoo/pdf-lib";
import type { BerryDocument, BerryError } from "@/lib/editor/berry-engine";
import { loadEngineModule } from "@/lib/editor/engine-module";
import { Conversion, type ConvertResult, type OfficeKind, type PageInput } from "./convert";
import type { WordLayout } from "./docx";
import type { Media } from "./page-model";
import type { ExcelOptions } from "./sheets";

export type OfficeRequest =
  | { id: number; op: "open"; bytes: Uint8Array; password?: string; /** The file to make (Word when left out). */ kind?: OfficeKind }
  | { id: number; op: "page"; input: PageInput }
  | { id: number; op: "backdropPdf"; layout: WordLayout }
  | { id: number; op: "backdrop"; index: number; media: Media }
  | { id: number; op: "word"; layout: WordLayout }
  | { id: number; op: "powerpoint" }
  | { id: number; op: "excel"; options: ExcelOptions }
  | { id: number; op: "close" };

export type OfficeReply =
  | { op: "open"; pageCount: number }
  | { op: "page"; backdrop: boolean; /** PDF objects whose pictures are now held. */ held: string[] }
  | { op: "backdropPdf"; bytes: Uint8Array | null; pages: number[] }
  | { op: "backdrop" }
  | ({ op: "word" } & ConvertResult)
  | ({ op: "powerpoint" } & ConvertResult)
  | ({ op: "excel" } & ConvertResult)
  | { op: "close" };

/** `kind`: "encrypted" and "parse" come from the engine; "memory" when the file is too large for this device; "internal" for the rest. */
export type OfficeFailure = { kind: "encrypted" | "parse" | "memory" | "internal"; message: string };
export type OfficeResponse = { id: number; ok: true; reply: OfficeReply } | { id: number; ok: false; error: OfficeFailure };

const scope = self as unknown as DedicatedWorkerGlobalScope;
let engineDoc: BerryDocument | null = null;
let conversion: Conversion | null = null;

function close() {
  try {
    engineDoc?.free();
  } catch {
    // already released
  }
  engineDoc = null;
  conversion = null;
}

async function handle(req: OfficeRequest): Promise<{ reply: OfficeReply; transfer?: Transferable[] }> {
  if (req.op === "open") {
    close();
    const { BerryDocument } = await loadEngineModule("base");
    const bytes = req.bytes;
    engineDoc = new BerryDocument(bytes, req.password ?? null);
    let editable: Promise<PDFDocument | null> | null = null;
    conversion = new Conversion(engineDoc, () => {
      // pdf-lib parses the file a second time: only when a stored JPEG or a backdrop needs it.
      editable ??= import("@/lib/pdf/rotate").then(({ loadForEdit }) => loadForEdit(bytes, req.password)).then(
        (r) => r.doc,
        () => null,
      );
      return editable;
    }, req.kind);
    return { reply: { op: "open", pageCount: conversion.pageCount } };
  }
  if (req.op === "close") {
    close();
    return { reply: { op: "close" } };
  }
  if (!conversion) throw new Error("No document");
  if (req.op === "page") {
    const backdrop = await conversion.addPage(req.input);
    const held = req.input.images.filter((i) => i.ref && conversion!.model.media.has(`x${i.ref}`)).map((i) => i.ref!);
    return { reply: { op: "page", backdrop, held } };
  }
  if (req.op === "backdropPdf") {
    const made = await conversion.backdropPdf(req.layout);
    return { reply: { op: "backdropPdf", bytes: made?.bytes ?? null, pages: made?.pages ?? [] }, transfer: made ? [made.bytes.buffer as ArrayBuffer] : [] };
  }
  if (req.op === "backdrop") {
    conversion.setBackdrop(req.index, req.media);
    return { reply: { op: "backdrop" } };
  }
  // The writer is the one of the kind the file was opened for; only Word has layouts.
  const out = conversion.write(req.op === "word" ? req.layout : "exact", req.op === "excel" ? req.options : undefined);
  return { reply: { op: req.op, ...out }, transfer: [out.bytes.buffer as ArrayBuffer] };
}

scope.onmessage = async (event: MessageEvent<OfficeRequest>) => {
  const req = event.data;
  try {
    const { reply, transfer } = await handle(req);
    scope.postMessage({ id: req.id, ok: true, reply } satisfies OfficeResponse, transfer ?? []);
  } catch (error) {
    const berry = error && typeof error === "object" && "kind" in error ? (error as BerryError) : null;
    const message = error instanceof Error ? error.message : berry && "message" in berry ? String(berry.message) : String(error);
    const memory = error instanceof RangeError || (error instanceof WebAssembly.RuntimeError && /memory|unreachable/i.test(message)) || /out of memory|allocation failed|invalid (array|typed array) length/i.test(message);
    const kind: OfficeFailure["kind"] = berry?.kind === "encrypted" ? "encrypted" : berry?.kind === "parse" ? "parse" : memory ? "memory" : "internal";
    // The message can quote the file's text: only the kind crosses to the page.
    scope.postMessage({ id: req.id, ok: false, error: { kind, message: kind === "internal" ? (error instanceof Error ? error.name : "error") : kind } } satisfies OfficeResponse);
  }
};
