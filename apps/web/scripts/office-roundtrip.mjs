// The LibreOffice oracle for PDF to Word (spec docs/specs/f14-pdf-to-office.md §3, AC-1915). Dev and CI
// where LibreOffice is present, never shipped:
//
//   node apps/web/scripts/office-roundtrip.mjs [file.pdf ...] [--out dir] [--no-png] [--lines]
//
// --lines names each line that moved more than the tolerance or was not found.
//
// Each fixture (default: src/lib/office/fixtures/*.pdf) is converted in both layouts with the code the
// browser runs (lib/office/node-read.ts), printed back to PDF with `soffice`, and read again with the
// engine (`page_text`, what `berry text` prints). It reports, per fixture and layout: page count, whether
// the text is the same, and in exact layout how far each line start moved. Exact layout must keep the
// page count and the text, with every line start within 3 pt, or the script exits 1.
//
// Backdrops and the PNGs for a look by eye are drawn with pypdfium2 (the engine oracle's renderer,
// crates/oracle) when Python has it; without it, backdrops are left out and no PNG is written.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// Vite comes with Vitest (the unit-test runner): it loads the TypeScript the browser runs, with the "@/" alias.
import { createViteServer as createServer } from "vitest/node";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return null;
  const [, value] = args.splice(i, 2);
  return value ?? "";
};
const outDir = resolve(flag("--out") ?? join(tmpdir(), "office-roundtrip"));
const noPng = args.includes("--no-png");
const verbose = args.includes("--lines");
const files = args.filter((a) => !a.startsWith("--"));
const fixtureDir = join(web, "src/lib/office/fixtures");
const inputs = files.length ? files.map((f) => resolve(f)) : readdirSync(fixtureDir).filter((f) => f.endsWith(".pdf")).sort().map((f) => join(fixtureDir, f));
const TOLERANCE = 3;

const soffice = ["soffice", "libreoffice"].find((bin) => spawnSync(bin, ["--version"], { stdio: "ignore" }).status === 0);
if (!soffice) {
  console.log("LibreOffice (soffice) is not installed: the roundtrip oracle is skipped.");
  process.exit(0);
}
const DRAW = `
import sys, pypdfium2 as pdfium
pdf, prefix, scale = sys.argv[1], sys.argv[2], float(sys.argv[3])
doc = pdfium.PdfDocument(pdf)
pages = [int(p) for p in sys.argv[4:]] or range(len(doc))
for i in pages:
    doc[i].render(scale=scale).to_pil().convert("RGB").save(f"{prefix}{i}.png")
`;
const canDraw = spawnSync("python3", ["-c", "import pypdfium2"], { stdio: "ignore" }).status === 0;
const draw = (pdf, prefix, scale, pages = []) => execFileSync("python3", ["-c", DRAW, pdf, prefix, String(scale), ...pages.map(String)], { stdio: "inherit" });

mkdirSync(outDir, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "office-rt-"));
const server = await createServer({ root: web, configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] }, resolve: { alias: { "@": join(web, "src") } } });
let failed = false;
try {
  const { pdfToDocx, nodeEngine } = await server.ssrLoadModule("/src/lib/office/node-read.ts");
  const { displayMap } = await server.ssrLoadModule("/src/lib/office/page-model.ts");
  const { BerryDocument } = await nodeEngine();
  const squash = (s) => s.replace(/\s+/g, "");
  /** Every line of a PDF: page, text without blanks, start of its baseline (points from the page's top-left). */
  const linesOf = (bytes) => {
    const doc = new BerryDocument(bytes);
    const out = [];
    for (let p = 0; p < doc.pageCount; p++) {
      const t = doc.pageText(p);
      // On the page as it is shown (its own rotation applied): where the line's box starts, and its baseline.
      const map = displayMap(t.page_box, t.rotation);
      // A right-to-left line starts at its right end.
      for (const l of t.lines) if (squash(l.text)) out.push({ page: p, text: squash(l.text), x: l.direction === "rtl" ? map.rect(l.bbox).x1 : map.rect(l.bbox).x0, y: map.point(l.origin[0], l.origin[1])[1] });
    }
    const pages = doc.pageCount;
    doc.free();
    return { pages, lines: out };
  };
  const drawBackdrops = canDraw
    ? async (pdf, pages) => {
        const file = join(work, "stripped.pdf");
        writeFileSync(file, pdf);
        draw(file, join(work, "bd"), 150 / 72, pages);
        return new Map(
          pages.map((i) => {
            const bytes = new Uint8Array(readFileSync(join(work, `bd${i}.png`)));
            const view = new DataView(bytes.buffer, bytes.byteOffset);
            return [i, { bytes, mime: "image/png", width: view.getUint32(16), height: view.getUint32(20) }];
          }),
        );
      }
    : undefined;

  const rows = [];
  for (const input of inputs) {
    const name = basename(input, ".pdf");
    const bytes = new Uint8Array(readFileSync(input));
    const source = linesOf(bytes);
    if (canDraw && !noPng) draw(input, join(outDir, `${name}-source-p`), 1, [0]);
    for (const layout of ["exact", "flow"]) {
      const made = await pdfToDocx(bytes, layout, { drawBackdrops });
      const docx = join(outDir, `${name}-${layout}.docx`);
      writeFileSync(docx, made.bytes);
      execFileSync(soffice, ["--headless", "--convert-to", "pdf", "--outdir", outDir, docx], { stdio: "ignore" });
      const printed = join(outDir, `${name}-${layout}.pdf`);
      if (!existsSync(printed)) throw new Error(`LibreOffice did not print ${docx}`);
      const back = linesOf(new Uint8Array(readFileSync(printed)));
      if (canDraw && !noPng) draw(printed, join(outDir, `${name}-${layout}-p`), 1, [0]);
      // Text: the same characters (blanks aside). Flowing text reflows, so its lines are not compared one by one.
      const count = (lines) => {
        const m = new Map();
        for (const l of lines) for (const ch of l.text) m.set(ch, (m.get(ch) ?? 0) + 1);
        return m;
      };
      const a = count(source.lines);
      const b = count(back.lines);
      let differing = 0;
      for (const ch of new Set([...a.keys(), ...b.keys()])) differing += Math.abs((a.get(ch) ?? 0) - (b.get(ch) ?? 0));
      const total = [...a.values()].reduce((n, v) => n + v, 0);
      // Line starts (exact layout): each source line against the nearest printed line with the same text on its page.
      let worst = 0;
      let moved = 0;
      let unmatched = 0;
      if (layout === "exact") {
        const used = new Set();
        for (const l of source.lines) {
          let best = null;
          let bestD = Infinity;
          back.lines.forEach((m, k) => {
            if (used.has(k) || m.page !== l.page || m.text !== l.text) return;
            const d = Math.hypot(m.x - l.x, m.y - l.y);
            if (d < bestD) [best, bestD] = [k, d];
          });
          if (best === null) {
            // A line with a wide gap prints with a tab, and reads back as two lines: its first part is its start.
            back.lines.forEach((m, k) => {
              if (used.has(k) || m.page !== l.page || !l.text.startsWith(m.text)) return;
              const d = Math.hypot(m.x - l.x, m.y - l.y);
              if (d < bestD) [best, bestD] = [k, d];
            });
          }
          if (best === null) {
            unmatched++;
            if (verbose) console.log(`${name} ${layout}: page ${l.page + 1} line not found: ${JSON.stringify(l.text.slice(0, 40))}`);
            continue;
          }
          used.add(best);
          const m = back.lines[best];
          const d = Math.max(Math.abs(m.x - l.x), Math.abs(m.y - l.y));
          worst = Math.max(worst, d);
          if (d > TOLERANCE) {
            moved++;
            if (verbose) console.log(`${name} ${layout}: page ${l.page + 1} ${JSON.stringify(l.text.slice(0, 40))} moved by ${(m.x - l.x).toFixed(1)}, ${(m.y - l.y).toFixed(1)} pt`);
          }
        }
      }
      const ok = made.check.ok && (layout === "flow" || (back.pages === source.pages && differing === 0 && unmatched === 0 && moved === 0));
      if (!ok && layout === "exact") failed = true;
      if (!made.check.ok) failed = true;
      rows.push({ fixture: name, layout, check: made.check.ok ? "ok" : made.check.reason, pages: `${source.pages} → ${back.pages}`, text: differing === 0 ? "same" : `${differing} of ${total} characters differ`, "lines not found": layout === "exact" ? unmatched : "", "max line-start offset (pt)": layout === "exact" ? worst.toFixed(2) : "", [`lines over ${TOLERANCE} pt`]: layout === "exact" ? moved : "", kb: (made.bytes.length / 1024).toFixed(1) });
    }
  }
  console.table(rows);
  console.log(`Word files, their prints${canDraw && !noPng ? " and first-page PNGs (<fixture>-source-p0.png, <fixture>-<layout>-p0.png)" : ""}: ${outDir}`);
  if (!canDraw) console.log("pypdfium2 is not installed: backdrops were left out and no PNGs were drawn.");
} finally {
  await server.close();
  rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
