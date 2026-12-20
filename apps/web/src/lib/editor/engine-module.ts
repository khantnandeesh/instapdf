/// <reference lib="webworker" />
/**
 * Fetching and compiling berry-engine (WebAssembly, public/engine/, content-hashed paths) inside a
 * worker. One loader for every worker that reads PDFs with the engine: the editor's
 * (engine.worker.ts) and the office converters' (lib/office/office.worker.ts). Each build is
 * loaded once per worker; a failed load can be tried again. The only fetches are the engine's own
 * same-origin files.
 */
import type { BerryDocument as BerryDocumentType } from "./berry-engine";
import { ENGINE_JS, ENGINE_SHAPING_JS, ENGINE_SHAPING_WASM, ENGINE_SHAPING_WASM_BYTES, ENGINE_WASM, ENGINE_WASM_BYTES } from "./engine-assets";
import { countBody, type Progress } from "./engine-load";

export type EngineModule = { default: (opts: { module_or_path: Response | Promise<Response> }) => Promise<unknown>; BerryDocument: typeof BerryDocumentType };
export type EngineVariant = "base" | "shaping";
/** Download progress in whole-percent steps, then once more with `ready` when the module is compiled. */
export type EngineLoadReport = (progress: Progress, ready?: { cached: boolean }) => void;

const FILES: Record<EngineVariant, { js: string; wasm: string; bytes: number }> = {
  base: { js: ENGINE_JS, wasm: ENGINE_WASM, bytes: ENGINE_WASM_BYTES },
  shaping: { js: ENGINE_SHAPING_JS, wasm: ENGINE_SHAPING_WASM, bytes: ENGINE_SHAPING_WASM_BYTES },
};
const engines: Record<EngineVariant, Promise<EngineModule> | null> = { base: null, shaping: null };

export function loadEngineModule(variant: EngineVariant, priority: "low" | "high" = "high", report?: EngineLoadReport): Promise<EngineModule> {
  const files = FILES[variant];
  const loading = (engines[variant] ??= (async () => {
    const origin = (self as unknown as DedicatedWorkerGlobalScope).location.origin;
    const mod = (await import(/* webpackIgnore: true */ new URL(files.js, origin).href)) as EngineModule;
    const res = await fetch(new URL(files.wasm, origin), { priority: priority === "low" ? "low" : "high" } as RequestInit);
    if (!res.ok) throw new Error(`engine ${res.status}`);
    // Still compiled while it streams (instantiateStreaming); each chunk reports progress.
    let last = -1;
    const counted = countBody(res, files.bytes, (p) => {
      const pct = Math.floor((p.loaded / p.total) * 100);
      if (pct === last) return;
      last = pct;
      report?.(p);
    });
    await mod.default({ module_or_path: counted });
    // From the HTTP cache (prefetched or a second visit): nothing came over the network.
    const timing = performance.getEntriesByName(res.url).at(-1) as PerformanceResourceTiming | undefined;
    const cached = !!timing && timing.transferSize === 0 && timing.decodedBodySize > 0;
    report?.({ loaded: files.bytes, total: files.bytes }, { cached });
    return mod;
  })());
  loading.catch(() => (engines[variant] = null));
  return loading;
}
