#!/usr/bin/env node
/**
 * Critical-path budget (docs/perf/loading.md): what a key page must download before its first paint
 * on a slow phone link, from the prerendered build. Run after `pnpm build` (CI checks job):
 *
 *   node scripts/critical-bytes.mjs [apps/web dir]
 *
 * Per route: the HTML (gzip), every render-blocking stylesheet it links (gzip) and every font it
 * preloads (already compressed, counted as is). Scripts are not here: they are async and covered by
 * scripts/first-load-budget.mjs. On Slow 4G (1.6 Mbps, 150 ms) every 10 kB is about 50 ms of paint.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

/**
 * Route → the most its critical path may weigh, in kB (1000 B), about 2 kB over what it weighs now.
 * Measured 29 Nov, after the SEO pass (#105) added about 2 kB of guide HTML to each tool page:
 * home 81.5, Merge 85.5, Rotate 85.1, Compress 87.1, OCR 86.9, Edit 80.6 (fonts 20.4 of each).
 */
export const CRITICAL_KB = {
  "/": 84,
  "/merge-pdf": 88,
  "/rotate-pdf": 88,
  "/compress-pdf": 89,
  "/ocr-pdf": 89,
  "/edit-pdf": 83,
};

/** Stylesheets a page blocks on and the fonts it preloads, as /_next/ paths. */
export function criticalFiles(html) {
  const css = new Set();
  const fonts = new Set();
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const href = tag.match(/\bhref="([^"]+)"/i)?.[1];
    if (!href?.startsWith("/_next/static/")) continue;
    if (/\brel="stylesheet"/i.test(tag) && !/\bmedia="print"/i.test(tag)) css.add(href);
    else if (/\brel="preload"/i.test(tag) && /\bas="font"/i.test(tag)) fonts.add(href);
  }
  return { css: [...css], fonts: [...fonts] };
}

const here = dirname(fileURLToPath(import.meta.url));

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = process.argv[2] ?? join(here, "..");
  const read = (p) => readFileSync(join(dir, ".next", p.replace(/^\/_next\//, "")));
  const gz = (buf) => gzipSync(buf, { level: 9 }).length;
  let failed = 0;
  console.log("Critical path (HTML + blocking CSS gzip + preloaded fonts):");
  for (const [route, budget] of Object.entries(CRITICAL_KB)) {
    const file = join(dir, ".next/server/app", `${route === "/" ? "index" : route.slice(1)}.html`);
    let html;
    try {
      html = readFileSync(file);
    } catch {
      console.error(`${route}: no prerendered HTML at ${file}`);
      failed++;
      continue;
    }
    const { css, fonts } = criticalFiles(html.toString("utf8"));
    const h = gz(html);
    const c = css.reduce((s, p) => s + gz(read(p)), 0);
    const f = fonts.reduce((s, p) => s + read(p).length, 0);
    const total = h + c + f;
    const ok = total <= budget * 1000;
    if (!ok) failed++;
    console.log(
      `${ok ? "ok  " : "OVER"} ${route.padEnd(14)} ${String(total).padStart(6)} B (budget ${budget} kB, room ${budget * 1000 - total} B): ` +
        `HTML ${h}, CSS ${c} (${css.length}), fonts ${f} (${fonts.length})`,
    );
  }
  if (failed) {
    console.error(`Critical path: ${failed} route(s) over. Keep CSS per tool in its own file, fonts subset (docs/perf/loading.md).`);
    process.exit(1);
  }
}
