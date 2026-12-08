// The LibreOffice oracle for PDF to Excel (spec docs/specs/f14-pdf-to-office.md §6, AC-1969). Dev and CI
// where LibreOffice is present, never shipped:
//
//   node apps/web/scripts/office-tables.mjs [file.pdf ...] [--out dir] [--content tables|page] [--sheets per-table|per-page|one] [--png] [--cells]
//
// Each PDF (default: the table fixtures in src/lib/office/fixtures) is converted to .xlsx with the code
// the browser runs (lib/office/node-read.ts). LibreOffice then opens the workbook and saves every sheet
// as CSV twice: with the cells as they are shown, and with their plain values. Per file the script
// reports the tables found (against the number a person counts, for our own fixtures), the rows and
// cells, how many cells are numbers and dates, and compares every cell with the sheet model:
//
//   - a text cell reads the same text;
//   - a number reads the same number (plain value);
//   - a number or a date is shown as the PDF wrote it ("12,44,959.80", "(1,365.00)", "02/04/2025"):
//     the number format is right.
//
// A value or a text that differs, a failed read-back check, or a fixture with another number of tables
// than expected exits 1. A cell only shown otherwise is counted and, with --cells, named.
// --png prints each workbook to PDF and draws its pages for a look by eye (needs pypdfium2).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// Vite comes with Vitest (the unit-test runner): it loads the TypeScript the browser runs, with the "@/" alias.
import { createViteServer as createServer } from "vitest/node";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name, fallback = null) => {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  const [, value] = args.splice(i, 2);
  return value ?? "";
};
const outDir = resolve(flag("--out") ?? join(tmpdir(), "office-tables"));
const content = flag("--content", "tables");
const sheets = flag("--sheets", "per-table");
const png = args.includes("--png");
const verbose = args.includes("--cells");
const files = args.filter((a) => !a.startsWith("--"));
const fixtureDir = join(web, "src/lib/office/fixtures");
/** Our own table fixtures, and the tables a person counts in each. */
const FIXTURES = { ledger: 1, statement: 1, totals: 2, "side-by-side": 2, "prices-eu": 1 };
const inputs = files.length ? files.map((f) => resolve(f)) : Object.keys(FIXTURES).map((f) => join(fixtureDir, `${f}.pdf`));

const soffice = ["soffice", "libreoffice"].find((bin) => spawnSync(bin, ["--version"], { stdio: "ignore" }).status === 0);
if (!soffice) {
  console.log("LibreOffice (soffice) is not installed: the tables oracle is skipped.");
  process.exit(0);
}
const DRAW = `
import sys, pypdfium2 as pdfium
doc = pdfium.PdfDocument(sys.argv[1])
for i in range(min(len(doc), 6)):
    doc[i].render(scale=1.3).to_pil().convert("RGB").save(f"{sys.argv[2]}{i}.png")
`;
const canDraw = png && spawnSync("python3", ["-c", "import pypdfium2"], { stdio: "ignore" }).status === 0;

/** A CSV as LibreOffice writes it: fields in quotes where they need them, lines ended by a line feed. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let i = 0;
  while (i < text.length) {
    let value = "";
    if (text[i] === '"') {
      i++;
      for (;;) {
        const end = text.indexOf('"', i);
        value += text.slice(i, end < 0 ? text.length : end);
        i = end < 0 ? text.length : end + 1;
        if (text[i] !== '"') break;
        value += '"';
        i++;
      }
    } else {
      let to = i;
      while (to < text.length && text[to] !== "," && text[to] !== "\n" && text[to] !== "\r") to++;
      value = text.slice(i, to);
      i = to;
    }
    row.push(value);
    if (text[i] === ",") i++;
    else {
      if (text[i] === "\r") i++;
      i++;
      rows.push(row);
      row = [];
    }
  }
  if (row.length) rows.push(row);
  return rows;
}

mkdirSync(outDir, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "office-tb-"));
const server = await createServer({ root: web, configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] }, resolve: { alias: { "@": join(web, "src") } } });
let failed = false;
try {
  const { readPdf } = await server.ssrLoadModule("/src/lib/office/node-read.ts");
  const { planWorkbook } = await server.ssrLoadModule("/src/lib/office/sheets.ts");
  const squash = (s) => s.replace(/\s+/g, "");
  /** Every sheet of a workbook as rows of fields, by LibreOffice: `shown` as the cells look, or their plain values. */
  const readBack = (xlsx, shown) => {
    const dir = join(work, shown ? "shown" : "plain");
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    // Tokens: separator, quote, UTF-8, first line, column formats, language, quoted as text, detect numbers, as shown, formulas, trim, every sheet.
    execFileSync(soffice, ["--headless", "--convert-to", `csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,${shown},false,false,-1`, "--outdir", dir, xlsx], { stdio: "ignore" });
    const base = basename(xlsx, ".xlsx");
    const out = new Map();
    for (const f of readdirSync(dir)) if (f.startsWith(`${base}-`) && f.endsWith(".csv")) out.set(f.slice(base.length + 1, -4), parseCsv(readFileSync(join(dir, f), "utf8").replace(/^﻿/, "")));
    return out;
  };

  const rows = [];
  for (const input of inputs) {
    const name = basename(input, ".pdf");
    const conversion = await readPdf(new Uint8Array(readFileSync(input)), { kind: "excel" });
    const made = conversion.write("exact", { content, sheets, format: "xlsx" });
    const found = made.sheets;
    const row = { file: name, pages: made.pageCount, tables: found.tables, expected: !files.length || FIXTURES[name] !== undefined ? (FIXTURES[name] ?? "") : "", sheets: found.sheets, rows: found.rows, check: made.check.ok ? "ok" : `${made.check.reason}: ${made.check.detail}` };
    if (!made.check.ok) failed = true;
    if (typeof row.expected === "number" && content === "tables" && row.expected !== found.tables) failed = true;
    if (!found.sheets) {
      rows.push({ ...row, cells: 0 });
      continue;
    }
    const xlsx = join(outDir, `${name}.xlsx`);
    writeFileSync(xlsx, made.bytes);
    const book = planWorkbook(conversion.model, { content, sheets });
    const shown = readBack(xlsx, true);
    const plain = readBack(xlsx, false);
    let cells = 0;
    let numbers = 0;
    let dates = 0;
    let wrong = 0;
    let lookOther = 0;
    const say = (what, sheet, r, c, want, got) => verbose && console.log(`${name} / ${sheet} ${String.fromCharCode(65 + (c % 26))}${r + 1}: ${what}: ${JSON.stringify(want)} planned, ${JSON.stringify(got)} read`);
    for (const sheet of book.sheets) {
      const a = shown.get(sheet.name);
      const b = plain.get(sheet.name);
      if (!a || !b) {
        failed = true;
        console.log(`${name}: LibreOffice gave no sheet "${sheet.name}"`);
        continue;
      }
      sheet.rows.forEach((cellsOfRow, r) => {
        for (const cell of cellsOfRow) {
          const v = cell.value;
          if (!v.text) continue;
          cells++;
          const seen = a[r]?.[cell.col] ?? "";
          const raw = b[r]?.[cell.col] ?? "";
          if (v.kind === "text") {
            if (squash(seen) !== squash(v.text)) {
              wrong++;
              say("text", sheet.name, r, cell.col, v.text, seen);
            }
            continue;
          }
          if (v.kind === "number") {
            numbers++;
            // (A percentage's plain value is written as a percentage: 21%.)
            const got = raw.endsWith("%") ? Number(raw.slice(0, -1)) / 100 : Number(raw);
            if (raw === "" || Math.abs(got - v.value) > 1e-9 * Math.max(1, Math.abs(v.value))) {
              wrong++;
              say("number", sheet.name, r, cell.col, v.value, raw);
            }
          } else dates++;
          if (squash(seen) !== squash(v.text)) {
            lookOther++;
            say("shown", sheet.name, r, cell.col, v.text, seen);
          }
        }
      });
    }
    if (wrong) failed = true;
    rows.push({ ...row, cells, numbers, dates, "cells that differ": wrong, "numbers and dates shown otherwise": lookOther });
    if (canDraw) {
      execFileSync(soffice, ["--headless", "--convert-to", "pdf", "--outdir", outDir, xlsx], { stdio: "ignore" });
      if (existsSync(join(outDir, `${name}.pdf`))) execFileSync("python3", ["-c", DRAW, join(outDir, `${name}.pdf`), join(outDir, `${name}-p`)], { stdio: "inherit" });
    }
  }
  console.table(rows);
  console.log(`Workbooks${canDraw ? ", their prints and page PNGs (<file>-p<n>.png)" : ""}: ${outDir}`);
} finally {
  await server.close();
  rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
