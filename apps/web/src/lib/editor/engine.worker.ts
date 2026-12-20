/// <reference lib="webworker" />
/**
 * Editor engine worker (F16). Loads berry-engine (WebAssembly, public/engine/, served from
 * content-hashed paths) on the first message: an idle prefetch on /edit-pdf, or opening a file.
 * Bytes stay in memory on this device: the only fetches are the engine's own same-origin files.
 *
 * Two builds with one interface: each "open" says which (`shaping`). The page side starts the
 * shaping build in a fresh worker (engine-client openInShapingEngine), so in practice a worker
 * holds one build; a worker asked for both keeps their separate memories side by side.
 */
import type { BerryDocument as BerryDocumentType, BerryError, EditResult, FontInfo, FontProgram, LinePreview, PageText } from "./berry-engine";

import type { Progress } from "./engine-load";
import { loadEngineModule, type EngineModule, type EngineVariant } from "./engine-module";
import { MadeAfterTrust, fingerprint } from "./engine-trust";

export type EngineRequest =
  /** Fetches and compiles the engine ahead of a file (`low`: idle prefetch). */
  | { id: number; op: "load"; priority: "low" | "high" }
  /** `shaping`: open in the shaping build (downloading it first); later calls use it. */
  | { id: number; op: "open"; bytes: Uint8Array; shaping?: boolean }
  | { id: number; op: "text"; page: number }
  | { id: number; op: "replace"; page: number; line: number; text: string }
  /** How a complex-script line would look with `text`; nothing is changed. */
  | { id: number; op: "preview"; page: number; line: number; text: string }
  | { id: number; op: "save" }
  /** Every font of the open document (F24). */
  | { id: number; op: "fonts" }
  /** A document font's embedded program, for the font matcher. */
  | { id: number; op: "program"; font: number; chars: string }
  /** Which of `text`'s characters a document font can draw. */
  | { id: number; op: "coverage"; font: number; text: string }
  /** Registers a font file the engine may use for characters a document font lacks. */
  | { id: number; op: "addFont"; family: string; bold: boolean; italic: boolean; bytes: Uint8Array }
  /** Forgets the registered fonts (the person chose another font for the same job). */
  | { id: number; op: "clearFonts" };

export type EngineReply =
  | { op: "load" }
  | { op: "open"; pageCount: number }
  | { op: "text"; page: PageText }
  /** `appended`: the output starts with the bytes before the edit (undo can keep just a length). */
  | { op: "replace"; result: EditResult; bytes: Uint8Array; appended: boolean }
  | { op: "save"; bytes: Uint8Array }
  | { op: "preview"; preview: LinePreview }
  | { op: "fonts"; fonts: FontInfo[] }
  | { op: "program"; program: FontProgram }
  | { op: "coverage"; covered: string }
  /** `ok` false: the engine can't use this file (not TrueType outlines). */
  | { op: "addFont"; ok: boolean }
  | { op: "clearFonts" };

export type EngineResponse =
  | { id: number; ok: true; reply: EngineReply }
  /** Download progress of a WebAssembly file (id 0), and `ready` once it is compiled. */
  | { id: 0; progress: Progress; ready?: boolean; cached?: boolean; variant: EngineVariant }
  /** `crashed`: the module aborted (WebAssembly.RuntimeError); the worker must be recreated. */
  | { id: number; ok: false; error: BerryError | { kind: "crashed" } | { kind: "internal"; message: string } };

export type { EngineVariant };

const scope = self as unknown as DedicatedWorkerGlobalScope;
/** The build `doc` belongs to, and later calls use. */
let active: EngineVariant = "base";
let doc: BerryDocumentType | null = null;
/** The bytes `doc` was opened from: an edit that fails after replaceLine is undone by reopening them. */
let current: Uint8Array | null = null;
/** Fonts registered so far. A document is reopened after every edit, so they are added again each time. */
let added: { family: string; bold: boolean; italic: boolean; bytes: Uint8Array }[] = [];
/** Restores BerryDocument.madeAfter when the worker reopens bytes it saved (engine-trust.ts). */
const trust = new MadeAfterTrust();
function open(BerryDocument: EngineModule["BerryDocument"], bytes: Uint8Array, print = fingerprint(bytes)): BerryDocumentType {
  const d = new BerryDocument(bytes);
  trust.restore(print, d);
  for (const f of added) d.addFont(f.family, f.bold, f.italic, f.bytes);
  return d;
}

/** The shared loader (engine-module.ts), with its progress posted to the page for the load ring. */
const loadEngine = (variant: EngineVariant, priority: "low" | "high" = "high"): Promise<EngineModule> =>
  loadEngineModule(variant, priority, (progress, ready) =>
    scope.postMessage((ready ? { id: 0, progress, ready: true, cached: ready.cached, variant } : { id: 0, progress, variant }) satisfies EngineResponse),
  );

/** Frees the document without ever leaving a freed object in `doc` (a second free throws). */
function dropDoc() {
  const old = doc;
  doc = null;
  try {
    old?.free();
  } catch {
    // Already unusable; nothing to release.
  }
}

/**
 * After a failure that may have left changes in the engine: reopen the last good bytes.
 * A RuntimeError means the instance is unusable, so it is not touched: the client drops the
 * worker. If reopening fails, `doc` stays null and the reply reports a crash (see onmessage).
 */
function rollback(BerryDocument: EngineModule["BerryDocument"], error: unknown): never {
  if (error instanceof WebAssembly.RuntimeError) throw error;
  dropDoc();
  if (current) doc = open(BerryDocument, current);
  throw error;
}

async function handle(req: EngineRequest): Promise<EngineReply> {
  if (req.op === "load") {
    await loadEngine("base", req.priority);
    return { op: "load" };
  }
  if (req.op === "open") {
    // A download failure leaves the open document as it was.
    const variant: EngineVariant = req.shaping ? "shaping" : "base";
    const { BerryDocument } = await loadEngine(variant);
    dropDoc();
    current = null;
    active = variant;
    const print = fingerprint(req.bytes);
    doc = open(BerryDocument, req.bytes, print);
    // Bytes this worker did not save (the person's file) start the trust; its own keep it.
    trust.opened(print, doc);
    current = req.bytes;
    return { op: "open", pageCount: doc.pageCount };
  }
  const { BerryDocument } = await loadEngine(active);
  if (req.op === "clearFonts") {
    added = [];
    if (doc && current) {
      dropDoc();
      doc = open(BerryDocument, current);
    }
    return { op: "clearFonts" };
  }
  if (!doc) throw { kind: "internal", message: "No document" };
  if (req.op === "fonts") return { op: "fonts", fonts: doc.fonts() };
  if (req.op === "coverage") return { op: "coverage", covered: doc.coverage(req.font, req.text).covered };
  if (req.op === "program") return { op: "program", program: doc.fontProgram(req.font, req.chars) };
  if (req.op === "addFont") {
    const ok = doc.addFont(req.family, req.bold, req.italic, req.bytes);
    if (ok) added.push({ family: req.family, bold: req.bold, italic: req.italic, bytes: req.bytes });
    return { op: "addFont", ok };
  }
  if (req.op === "text") return { op: "text", page: doc.pageText(req.page) };
  if (req.op === "preview") return { op: "preview", preview: doc.previewLine(req.page, req.line, req.text) };
  if (req.op === "replace") {
    const result = doc.replaceLine(req.page, req.line, req.text); // rolls back on its own errors
    const before = current!;
    let saved: { bytes: Uint8Array; report: { original_preserved: boolean } };
    try {
      // The engine has no render of its own: the page is redrawn by pdf.js from the saved
      // bytes (an incremental save: the previous bytes plus one appended revision).
      saved = doc.save();
    } catch (error) {
      // save() does not roll back: drop the edit the UI will report as not made.
      return rollback(BerryDocument, error);
    }
    try {
      // Reopen from the output so the next save appends to it, and undo states stay prefixes.
      // The output is this worker's own, made from bytes of the current trust epoch.
      const print = fingerprint(saved.bytes);
      trust.saved(print);
      dropDoc();
      doc = open(BerryDocument, saved.bytes, print);
      current = saved.bytes.slice();
    } catch (error) {
      return rollback(BerryDocument, error);
    }
    // original_preserved is the engine's full byte comparison of the prefix.
    return { op: "replace", result, bytes: saved.bytes, appended: saved.report.original_preserved && saved.bytes.length >= before.length };
  }
  return { op: "save", bytes: doc.save().bytes };
}

scope.onmessage = async (event: MessageEvent<EngineRequest>) => {
  const req = event.data;
  try {
    const reply = await handle(req);
    const transfer = "bytes" in reply ? [reply.bytes.buffer as ArrayBuffer] : "program" in reply ? [reply.program.bytes.buffer as ArrayBuffer] : [];
    scope.postMessage({ id: req.id, ok: true, reply } satisfies EngineResponse, transfer);
  } catch (error) {
    let out: Extract<EngineResponse, { ok: false }>["error"];
    // No usable document after a failure (a reopen failed): only a fresh worker can recover.
    if (error instanceof WebAssembly.RuntimeError || (req.op !== "open" && !doc)) out = { kind: "crashed" };
    else if (error && typeof error === "object" && "kind" in error) out = error as BerryError;
    else out = { kind: "internal", message: error instanceof Error ? error.message : String(error) };
    scope.postMessage({ id: req.id, ok: false, error: out } satisfies EngineResponse);
  }
};
