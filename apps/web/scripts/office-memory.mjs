// Memory and time of writing a long document in PDF to Word and a long presentation in PDF to
// PowerPoint (spec docs/specs/f14-pdf-to-office.md §3 "Size and memory", §5). Dev only, never shipped:
//
//   node apps/web/scripts/office-memory.mjs [--kind word|powerpoint|excel] [--layout exact|flow] [--fixture article] [pages ...]
//
// --kind excel (spec §6): the workbook of a long statement (default fixture: statement, a table that
// goes on over its three pages), planned, written and read back; --format csv for the .csv files.
//
// The fixture (default: src/lib/office/fixtures/article.pdf, three pages of justified text in two
// columns) is read once with the code the browser runs, and its pages are repeated, each a copy of
// its own, until the model has as many pages as asked (default: 40, 200 and 1000). Each size runs in
// a Node process of its own, which reports: the size of word/document.xml (of all the slide parts,
// for a presentation) before it is packed, the size of the file, the time to write it and to check it (the read-back), and the process's peak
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
const kind = flag("--kind", "word");
const layout = flag("--layout", "exact");
const fixtureName = flag("--fixture", kind === "excel" ? "statement" : "article");
const format = flag("--format", "xlsx");
const one = flag("--one", null);
const MB = 1024 * 1024;
/** Peak resident set of this process, MB (Linux reports kilobytes). */
const peak = () => Math.round((process.resourceUsage().maxRSS * 1024) / MB);

if (one === null) {
  const sizes = args.map(Number).filter((n) => n > 0);
  const rows = [];
  for (const pages of sizes.length ? sizes : [40, 200, 1000]) {
    const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--one", String(pages), "--kind", kind, "--layout", layout, "--fixture", fixtureName, "--format", format], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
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
    const { writePptx } = await server.ssrLoadModule("/src/lib/office/pptx.ts");
    const { checkDocx, checkPptx } = await server.ssrLoadModule("/src/lib/office/check.ts");
    const slides = kind === "powerpoint";
    const { fixture } = await server.ssrLoadModule("/src/lib/office/test-model.ts");
    const source = (await readPdf(fixture(fixtureName), { kind })).model;
    const pages = [];
    for (let i = 0; i < Number(one); i++) pages.push({ ...structuredClone(source.pages[i % source.pages.length]), index: i });
    const doc = { pages, media: source.media };
    globalThis.gc?.();
    const model = peak();
    if (kind === "excel") {
      // The workbook is planned, written and read back in one call, as the worker makes it.
      const { writeWorkbook } = await server.ssrLoadModule("/src/lib/office/workbook.ts");
      const t0 = performance.now();
      const made = writeWorkbook(doc, { content: "tables", sheets: "per-table", format });
      console.log(JSON.stringify({ pages: pages.length, kind, format, tables: made.sheets.tables, rows: made.sheets.rows, "sheets MB": +(made.documentBytes / MB).toFixed(1), [`${format} MB`]: +(made.bytes.length / MB).toFixed(2), "plan, write and check s": +((performance.now() - t0) / 1000).toFixed(1), check: made.check.ok ? "ok" : made.check.reason, "peak MB, model built": model, "peak MB, after write and check": peak() }));
    } else {
      let t = performance.now();
      const out = slides ? writePptx(doc) : writeDocx(doc, layout);
      const write = performance.now() - t;
      const written = peak();
      t = performance.now();
      const check = slides ? checkPptx(out.bytes, doc) : checkDocx(out.bytes, doc, layout, out.structure);
      const checked = performance.now() - t;
      console.log(
        JSON.stringify({
          pages: pages.length,
          ...(slides ? { kind } : { layout }),
          [slides ? "slides MB" : "document.xml MB"]: +(out.documentBytes / MB).toFixed(1),
          [slides ? "pptx MB" : "docx MB"]: +(out.bytes.length / MB).toFixed(1),
          "write s": +(write / 1000).toFixed(1),
          "check s": +(checked / 1000).toFixed(1),
          check: check.ok ? "ok" : check.reason,
          "peak MB, model built": model,
          "peak MB, after write": written,
          "peak MB, after check": peak(),
        }),
      );
    }
  } finally {
    await server.close();
  }
}
