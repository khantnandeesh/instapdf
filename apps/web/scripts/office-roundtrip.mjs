// The LibreOffice oracle for PDF to Word (spec docs/specs/f14-pdf-to-office.md §3, AC-1915). Dev and CI
// where LibreOffice is present, never shipped:
//
//   node apps/web/scripts/office-roundtrip.mjs [file.pdf ...] [--kind word|powerpoint] [--out dir] [--no-png] [--lines] [--pages 1,4,9] [--tolerance 3]
//
// --kind powerpoint runs the oracle for PDF to PowerPoint (spec §5, AC-1949): each file becomes a .pptx
// (one slide per page), which must print back with the page count, the text and every line start kept.
// --lines names each line that moved more than the tolerance or was not found.
// --pages draws these pages (counted from 1) of the source and of each print for a look by eye; the first page when left out.
//
// Each fixture (default: src/lib/office/fixtures/*.pdf) is converted in both layouts with the code the
// browser runs (lib/office/node-read.ts), printed back to PDF with `soffice`, and read again with the
// engine (`page_text`, what `berry text` prints). It reports, per fixture and layout: page count, whether
// the text is the same, and in exact layout how far each line start moved. Exact layout must keep the
// page count and the text, with every line start within 3 pt, or the script exits 1. A line's start is
// where its first inked word starts on its baseline (for turned text: where its baseline starts).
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
const kind = flag("--kind") ?? "word";
const outDir = resolve(flag("--out") ?? join(tmpdir(), kind === "word" ? "office-roundtrip" : `office-roundtrip-${kind}`));
const pngPages = (flag("--pages") ?? "1").split(",").map((p) => Number(p) - 1).filter((p) => Number.isInteger(p) && p >= 0);
// (A smaller --tolerance with --lines names the lines that moved less than the bar: for a closer look, never for the verdict in CI.)
const TOLERANCE = Number(flag("--tolerance") ?? 3);
const noPng = args.includes("--no-png");
const verbose = args.includes("--lines");
const files = args.filter((a) => !a.startsWith("--"));
const fixtureDir = join(web, "src/lib/office/fixtures");
const inputs = files.length ? files.map((f) => resolve(f)) : readdirSync(fixtureDir).filter((f) => f.endsWith(".pdf")).sort().map((f) => join(fixtureDir, f));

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
  const { pdfToDocx, pdfToPptx, nodeEngine } = await server.ssrLoadModule("/src/lib/office/node-read.ts");
  // What is made of each file: Word's two layouts, or the slides. A print is held to the source line by line where the pages are kept as they looked.
  const targets = kind === "powerpoint" ? [{ layout: "slides", ext: "pptx", exact: true, make: (bytes) => pdfToPptx(bytes, { drawBackdrops }) }] : ["exact", "flow"].map((layout) => ({ layout, ext: "docx", exact: layout === "exact", make: (bytes) => pdfToDocx(bytes, layout, { drawBackdrops }) }));
  const { mergeRepeats, nameBullets, textLines } = await server.ssrLoadModule("/src/lib/office/page-model.ts");
  const { BerryDocument } = await nodeEngine();
  const squash = (s) => s.replace(/\s+/g, "");
  /**
   * Every line of a PDF: page, text without blanks, where its first inked word starts on its baseline
   * (points from the page's top-left), and where each later word starts (`starts`: offset in the text
   * without blanks → x). A blank the line begins with is no part of where its text starts.
   */
  const linesOf = (bytes) => {
    const doc = new BerryDocument(bytes);
    const out = [];
    for (let p = 0; p < doc.pageCount; p++) {
      // The page's lines as the converters take them: on the page as it is shown (its own rotation applied),
      // and text the page draws several times at one place once (page-model.ts `mergeRepeats`, `nameBullets`).
      for (const l of nameBullets(mergeRepeats(textLines(doc.pageText(p))))) {
        if (!squash(l.text)) continue;
        const inked = l.words.filter((w) => squash(w.text));
        const starts = [];
        let at = 0;
        // Word starts are told for upright left-to-right lines; other lines are placed by their box.
        if (!l.rtl && !l.turn) for (const w of inked) {
          starts.push([at, w.x0]);
          at += squash(w.text).length;
        }
        const exact = starts.length && at === squash(l.text).length;
        // A right-to-left line starts at its right end. A turned line is placed by where its baseline starts:
        // its box is as wide as its font's ascent and descent, which differ from one font file to the next.
        out.push({ page: p, text: squash(l.text), x: l.turn ? l.origin[0] : l.rtl ? l.box.x1 : exact ? starts[0][1] : l.box.x0, y: l.origin[1], starts: exact ? starts : [] });
      }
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
    const look = (count) => pngPages.filter((p) => p < count);
    if (canDraw && !noPng) draw(input, join(outDir, `${name}-source-p`), 1, look(source.pages));
    for (const { layout, ext, exact, make } of targets) {
      const made = await make(bytes);
      const docx = join(outDir, `${name}-${layout}.${ext}`);
      writeFileSync(docx, made.bytes);
      execFileSync(soffice, ["--headless", "--convert-to", "pdf", "--outdir", outDir, docx], { stdio: "ignore" });
      const printed = join(outDir, `${name}-${layout}.pdf`);
      if (!existsSync(printed)) throw new Error(`LibreOffice did not print ${docx}`);
      const back = linesOf(new Uint8Array(readFileSync(printed)));
      if (canDraw && !noPng) draw(printed, join(outDir, `${name}-${layout}-p`), 1, look(back.pages));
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
      if (exact) {
        // Each source line against the nearest place its text stands in the print, on its page. The engine
        // groups text into lines by the gaps it sees, and a gap a fraction of a point wider or narrower in
        // the print can end a line elsewhere: so a source line may be a whole printed line, the part of
        // one from a word's start on (its place is then that word's), or go on past a printed line's end
        // (a wide gap prints as a tab and reads back as two lines; its first part is its start).
        const used = new Set();
        for (const l of source.lines) {
          let best = null;
          let bestD = Infinity;
          const offer = (key, x, y) => {
            if (used.has(key)) return;
            const d = Math.hypot(x - l.x, y - l.y);
            if (d < bestD) [best, bestD] = [{ key, x, y }, d];
          };
          back.lines.forEach((m, k) => {
            if (m.page !== l.page) return;
            if (m.text === l.text) offer(`${k}:0`, m.x, m.y);
            else if (m.text.length > l.text.length) {
              for (const [at, x] of m.starts) if (m.text.startsWith(l.text, at)) offer(`${k}:${at}`, x, m.y);
            } else if (l.text.startsWith(m.text)) offer(`${k}:0`, m.x, m.y);
          });
          if (best === null) {
            unmatched++;
            if (verbose) console.log(`${name} ${layout}: page ${l.page + 1} line not found: ${JSON.stringify(l.text.slice(0, 40))}`);
            continue;
          }
          used.add(best.key);
          const d = Math.max(Math.abs(best.x - l.x), Math.abs(best.y - l.y));
          worst = Math.max(worst, d);
          if (d > TOLERANCE) {
            moved++;
            if (verbose) console.log(`${name} ${layout}: page ${l.page + 1} ${JSON.stringify(l.text.slice(0, 40))} moved by ${(best.x - l.x).toFixed(1)}, ${(best.y - l.y).toFixed(1)} pt`);
          }
        }
      }
      const ok = made.check.ok && (!exact || (back.pages === source.pages && differing === 0 && unmatched === 0 && moved === 0));
      if (!ok && exact) failed = true;
      if (!made.check.ok) failed = true;
      rows.push({ fixture: name, layout, check: made.check.ok ? "ok" : made.check.reason, pages: `${source.pages} → ${back.pages}`, text: differing === 0 ? "same" : `${differing} of ${total} characters differ`, "lines not found": exact ? unmatched : "", "max line-start offset (pt)": exact ? worst.toFixed(2) : "", [`lines over ${TOLERANCE} pt`]: exact ? moved : "", kb: (made.bytes.length / 1024).toFixed(1) });
    }
  }
  console.table(rows);
  console.log(`${kind === "powerpoint" ? "PowerPoint" : "Word"} files, their prints${canDraw && !noPng ? " and page PNGs (<fixture>-source-p<n>.png, <fixture>-<layout>-p<n>.png, n from 0)" : ""}: ${outDir}`);
  if (!canDraw) console.log("pypdfium2 is not installed: backdrops were left out and no PNGs were drawn.");
} finally {
  await server.close();
  rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
