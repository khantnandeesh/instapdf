// Memory and time of writing a long document in PDF to Word (spec docs/specs/f14-pdf-to-office.md §3
// "Size and memory"). Dev only, never shipped:
//
//   node apps/web/scripts/office-memory.mjs [--layout exact|flow] [--fixture article] [pages ...]
//
// The fixture (default: src/lib/office/fixtures/article.pdf, three pages of justified text in two
// columns) is read once with the code the browser runs, and its pages are repeated, each a copy of
// its own, until the model has as many pages as asked (default: 40, 200 and 1000). Each size runs in
// a Node process of its own, which reports: the size of word/document.xml before it is packed, the
// size of the .docx, the time to write it and to check it (the read-back), and the process's peak
// memory (resident set) once the model is built and after the write and the check.
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const layout = flag("--layout", "exact");
const fixtureName = flag("--fixture", "article");
const one = flag("--one", null);
const MB = 1024 * 1024;
/** Peak resident set of this process, MB (Linux reports kilobytes). */
const peak = () => Math.round((process.resourceUsage().maxRSS * 1024) / MB);

if (one === null) {
  const sizes = args.map(Number).filter((n) => n > 0);
  const rows = [];
  for (const pages of sizes.length ? sizes : [40, 200, 1000]) {
    const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--one", String(pages), "--layout", layout, "--fixture", fixtureName], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
    if (run.status !== 0) {
      rows.push({ pages, result: `failed (exit ${run.status ?? run.signal})` });
      continue;
    }
    rows.push(JSON.parse(run.stdout.trim().split("\n").pop()));
  }
  console.table(rows);
} else {
  // Vite comes with Vitest (the unit-test runner): it loads the TypeScript the browser runs, with the "@/" alias.
  const { createViteServer } = await import("vitest/node");
  const server = await createViteServer({ root: web, configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] }, resolve: { alias: { "@": join(web, "src") } } });
  try {
    const { readPdf } = await server.ssrLoadModule("/src/lib/office/node-read.ts");
    const { writeDocx } = await server.ssrLoadModule("/src/lib/office/docx.ts");
    const { checkDocx } = await server.ssrLoadModule("/src/lib/office/check.ts");
    const { fixture } = await server.ssrLoadModule("/src/lib/office/test-model.ts");
    const source = (await readPdf(fixture(fixtureName))).model;
    const pages = [];
    for (let i = 0; i < Number(one); i++) pages.push({ ...structuredClone(source.pages[i % source.pages.length]), index: i });
    const doc = { pages, media: source.media };
    globalThis.gc?.();
    const model = peak();
    let t = performance.now();
    const out = writeDocx(doc, layout);
    const write = performance.now() - t;
    const written = peak();
    t = performance.now();
    const check = checkDocx(out.bytes, doc, layout, out.structure);
    const checked = performance.now() - t;
    console.log(
      JSON.stringify({
        pages: pages.length,
        layout,
        "document.xml MB": +(out.documentBytes / MB).toFixed(1),
        "docx MB": +(out.bytes.length / MB).toFixed(1),
        "write s": +(write / 1000).toFixed(1),
        "check s": +(checked / 1000).toFixed(1),
        check: check.ok ? "ok" : check.reason,
        "peak MB, model built": model,
        "peak MB, after write": written,
        "peak MB, after check": peak(),
      }),
    );
  } finally {
    await server.close();
  }
}
