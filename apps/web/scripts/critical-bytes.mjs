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
 *
 * 22 Dec 2026, the dark theme (spec U8): each budget moved by the smallest whole kB that holds it,
 * +1 for five routes and +2 for the editor (it had 1.3 kB of room and the theme costs 2.6 kB there).
 * The theme is 1.4 kB of blocking CSS on every page (the dark values of the tokens; the editor's own
 * sheet grew 0.1 kB more, its literals now being token names) and 0.8 to 1.2 kB of HTML (the
 * pre-paint script and the switch with its icon, each once in the markup and once in the page's
 * data, and `theme-color`). No script was added, so the first-load JS budgets did not move. Now:
 * home 84.5, Merge 89.0, Rotate 88.4, Compress 89.8, OCR 89.5, Edit 84.3.
 * Merged with main the same day (the form panel's kit fields, #169, added 0.15 kB of shared CSS): Merge
 * was 144 B over and Compress had 47 B left, so those two move one kB more (Merge 89.1 of 90, Compress
 * 90.0 of 91).
 */
export const CRITICAL_KB = {
  "/": 85,
  "/merge-pdf": 90,
  "/rotate-pdf": 89,
  "/compress-pdf": 91,
  "/ocr-pdf": 90,
  "/edit-pdf": 85,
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
