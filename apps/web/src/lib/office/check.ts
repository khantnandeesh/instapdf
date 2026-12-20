/**
 * The read-back check (spec §3 step 4, §5): before a .docx or a .pptx is handed out it is opened again. Every
 * part must parse as XML, every relationship must point at a part that is there, the document's
 * text must equal the text read from the PDF (order aside in exact layout), and the picture count
 * must match, the pages' backdrops among them. A failed check is our fault: the caller says so and
 * hands out nothing.
 *
 * The package is read part by part and each part piece by piece (package.ts `readPart`,
 * `XmlScanner`): a document of a thousand pages is never held as one string or one tree, and the
 * pictures are not unpacked at all (a relationship only asks that its part is there).
 */
import { csvRows, parseCsv } from "./csv";
import { expectedBackdrops, expectedPictures, runningLines, type WordLayout } from "./docx";
import { packageEntries, readPart, XmlScanner, type PartEntry, type XmlEvents } from "./package";
import { cleanText, shownContent, type DocModel, type TextLine } from "./page-model";
import { slideLines } from "./pptx";
import { mergesOf, type Workbook } from "./sheets";
import type { DocStructure } from "./structure";
import { columnName, XLSX_PARTS } from "./xlsx";

export type CheckResult = { ok: true } | { ok: false; reason: "not-a-package" | "missing-part" | "bad-xml" | "damaged-part" | "bad-number" | "bad-relationship" | "text-differs" | "picture-count" | "sheet-count" | "cell-differs"; detail: string };

const squash = (s: string) => cleanText(s).replace(/\s+/g, "");
/** The VML copy of a text box (for readers older than Word 2010) repeats its text: it is not read. */
const FALLBACK = "mc:Fallback";

/** What the check reads from a part with text: its paragraphs, and the pictures it places. */
type PartText = { paragraphs: string[]; pictures: number; backdrops: number; /** The tables (Word: `w:tbl`) in the order they open: of each, what the rows marked as its header say (`rowSaid`), top to bottom. */ tables: string[][] };

/**
 * What a table's row says, column by column: each cell that holds text, with the column of the
 * table it starts in. The same for a header row as written and for the row of the PDF that says it
 * again on a later page, and for no row that says the same words in other columns.
 */
const rowSaid = (cells: readonly { col: number; text: string }[]) => cells.flatMap((c) => (squash(c.text) ? [`${c.col}:${squash(c.text)}`] : [])).sort().join("|");

/** The elements one kind of Office file writes its text and pictures in. */
type Dialect = { paragraph: string; text: string; lineBreak: string; /** A tab as an element of its own (in a run). */ tab?: string; /** An element whose content is a second copy of text, not read. */ skip?: string; /** Whether an element is a page's backdrop. */ backdrop: (name: string, attrs: Record<string, string>) => boolean };
/** The VML copy of a text box (`skip`) repeats its text; a backdrop is the anchor behind the text. */
const WORD: Dialect = { paragraph: "w:p", text: "w:t", lineBreak: "w:br", tab: "w:tab", skip: FALLBACK, backdrop: (name, attrs) => name === "wp:anchor" && attrs.behindDoc === "1" };
/** DrawingML text (a tab is a character of its `a:t`); a backdrop is the picture the writer names "Page n" (pptx.ts). */
const SLIDE: Dialect = { paragraph: "a:p", text: "a:t", lineBreak: "a:br", backdrop: (name, attrs) => name === "p:cNvPr" && /^Page \d+$/.test(attrs.name ?? "") };

/**
 * Reads a part's text as it is scanned. The text of each paragraph, in the order the paragraphs
 * open: `w:t` as written, a tab for `w:tab`, a line end for `w:br`. A paragraph that holds text
 * boxes has its own text and, separately, each box's paragraphs.
 */
function textReader(d: Dialect): { events: ConstructorParameters<typeof XmlScanner>[0]; result: PartText } {
  const result: PartText = { paragraphs: [], pictures: 0, backdrops: 0, tables: [] };
  /** The open rows (Word: `w:tr`), innermost last: the table each is a row of, the text of each cell so far with the column it starts in, the columns the open cell spans, and whether the row is marked as a header row. */
  const rows: { table: number; cells: { col: number; text: string }[]; next: number; span: number; header: boolean }[] = [];
  /** The open tables, innermost last: the index of each in `result.tables`. */
  const tables: number[] = [];
  const path: string[] = [];
  /** Index in `result.paragraphs` of each open paragraph, innermost last. */
  const open: number[] = [];
  let skipped = 0;
  let inText = 0;
  const add = (s: string) => {
    if (open.length) result.paragraphs[open[open.length - 1]] += s;
    const row = rows[rows.length - 1];
    if (row?.cells.length) row.cells[row.cells.length - 1].text += s;
  };
  return {
    result,
    events: {
      open(name, attrs) {
        const parent = path[path.length - 1];
        path.push(name);
        if (skipped || name === d.skip) return void skipped++;
        if (name === d.paragraph) open.push(result.paragraphs.push("") - 1);
        else if (name === d.text) inText++;
        else if (name === d.tab && parent === "w:r") add("\t");
        else if (name === d.lineBreak) add("\n");
        else if (name === "a:blip") result.pictures++;
        else if (d.backdrop(name, attrs)) result.backdrops++;
        else if (name === "w:tbl") tables.push(result.tables.push([]) - 1);
        else if (name === "w:tr") rows.push({ table: tables[tables.length - 1] ?? -1, cells: [], next: 0, span: 1, header: false });
        else if (name === "w:tc") {
          const row = rows[rows.length - 1];
          if (row) {
            row.cells.push({ col: row.next, text: "" });
            row.span = 1;
          }
        } else if (name === "w:gridSpan" && parent === "w:tcPr" && rows.length) rows[rows.length - 1].span = Math.max(1, Math.trunc(Number(attrs["w:val"])) || 1);
        else if (name === "w:tblHeader" && parent === "w:trPr" && rows.length && attrs["w:val"] !== "0" && attrs["w:val"] !== "false") rows[rows.length - 1].header = true;
      },
      close(name) {
        path.pop();
        if (skipped) return void skipped--;
        if (name === d.paragraph) open.pop();
        else if (name === d.text) inText--;
        else if (name === "w:tbl") tables.pop();
        else if (name === "w:tc") {
          const row = rows[rows.length - 1];
          if (row) row.next += row.span;
        } else if (name === "w:tr") {
          const row = rows.pop();
          if (row?.header) result.tables[row.table]?.push(rowSaid(row.cells));
        }
      },
      text(text) {
        if (inText && !skipped) add(text);
      },
    },
  };
}

function histogram(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const ch of s) m.set(ch, (m.get(ch) ?? 0) + 1);
  return m;
}
function sameCounts(a: Map<string, number>, b: Map<string, number>): string | null {
  for (const [ch, n] of a) if (b.get(ch) !== n) return `"${ch}" ${n} in the PDF, ${b.get(ch) ?? 0} in the document`;
  for (const [ch, n] of b) if (!a.has(ch)) return `"${ch}" 0 in the PDF, ${n} in the document`;
  return null;
}

/** A number that is not one, as JavaScript writes it into a string. */
const NOT_A_NUMBER = /^-?(?:NaN|Infinity)$/;
/** The attributes that hold a name the PDF or the reader gave (a font called Infinity, a sheet called NaN, a link): never a number of ours. */
const NAMED = new Set(["w:ascii", "w:hAnsi", "w:eastAsia", "w:cs", "typeface", "name", "descr", "title", "Target", "w:name", "w:anchor", "tooltip", "w:tooltip", "location", "display"]);
/** A style or a font's name is the `w:val` (or `val`) of these elements. */
const NAMING = new Set(["w:name", "w:aliases", "w:rFonts", "w:altName", "w:lvlText", "w:numFmt"]);

/** `events`, refusing an attribute whose value is `NaN` or `Infinity`: a number the writer failed to guard (units.ts). */
function guarded(events: XmlEvents): XmlEvents {
  return {
    close: (name) => events.close(name),
    text: (text) => events.text(text),
    open(name, attrs) {
      for (const key in attrs) if (NOT_A_NUMBER.test(attrs[key]) && !NAMED.has(key) && !NAMING.has(name)) throw new BadNumber(`<${name} ${key}="${attrs[key]}">`);
      events.open(name, attrs);
    },
  };
}
class BadNumber extends Error {}

const TEXT_PART = /^word\/(document|header\d+|footer\d+)\.xml$/;

type Read = { ok: true; texts: Map<string, PartText> } | Extract<CheckResult, { ok: false }>;

/**
 * Opens a package again: the parts in `required` are there, every part unpacks to the size and the
 * CRC-32 the archive's directory gives it, every XML part is well-formed and holds no `NaN` or
 * `Infinity` where a number goes, and every relationship points at a part that is there. Gives what the parts with text (`textPart`) hold.
 * `own`: a reader of the caller's for a part (a workbook's sheets hold cells, not paragraphs).
 */
function readBack(bytes: Uint8Array, required: readonly string[], textPart: RegExp, dialect: Dialect, own?: (path: string) => XmlEvents | null): Read {
  let entries: Map<string, PartEntry>;
  try {
    entries = packageEntries(bytes);
  } catch {
    return { ok: false, reason: "not-a-package", detail: "not a ZIP" };
  }
  for (const need of required) if (!entries.has(need)) return { ok: false, reason: "missing-part", detail: need };

  const texts = new Map<string, PartText>();
  const relationships: { from: string; target: string }[] = [];
  for (const [path, entry] of entries) {
    if (!/\.(xml|rels)$/.test(path)) {
      // A picture is not opened, but its bytes are those the directory names (stored, so nothing is unpacked).
      try {
        readPart(bytes, entry);
      } catch (e) {
        return { ok: false, reason: "damaged-part", detail: `${path}: ${e instanceof Error ? e.message : "unreadable"}` };
      }
      continue;
    }
    const reader = textPart.test(path) ? textReader(dialect) : null;
    const rels = path.endsWith(".rels");
    const scanner = new XmlScanner(
      guarded(
        own?.(path) ??
          reader?.events ?? {
            open: (name, attrs) => {
              if (rels && name === "Relationship" && attrs.TargetMode !== "External") relationships.push({ from: path, target: attrs.Target ?? "" });
            },
            close: () => {},
            text: () => {},
          },
      ),
    );
    // (`fatal`: bytes that are not UTF-8 are refused. The decoder keeps a character cut by a piece's end for the next piece.)
    const decoder = new TextDecoder("utf-8", { fatal: true });
    try {
      readPart(bytes, entry, (chunk) => scanner.push(decoder.decode(chunk, { stream: true })));
      scanner.push(decoder.decode());
      scanner.end();
    } catch (e) {
      const message = e instanceof Error ? e.message : "not well-formed";
      return { ok: false, reason: e instanceof BadNumber ? "bad-number" : message.startsWith("ZIP:") ? "damaged-part" : "bad-xml", detail: `${path}: ${message}` };
    }
    if (reader) texts.set(path, reader.result);
  }
  for (const { from, target } of relationships) {
    const full = target.startsWith("/") ? target.slice(1) : resolvePath(from.replace(/_rels\/[^/]*$/, "") + target);
    if (!entries.has(full)) return { ok: false, reason: "bad-relationship", detail: `${from} → ${target}` };
  }
  return { ok: true, texts };
}

/** A relationship's target as a part's path: "ppt/slides/../media/image1.png" is "ppt/media/image1.png". */
function resolvePath(path: string): string {
  const out: string[] = [];
  for (const step of path.split("/")) {
    if (step === "..") out.pop();
    else if (step !== ".") out.push(step);
  }
  return out.join("/");
}

/** The pictures and the page backdrops written against those the model asks for (counted apart: one lost and another picture doubled must not pass). */
function samePictures(texts: ReadonlyMap<string, PartText>, wantPictures: number, wantBackdrops: number): CheckResult {
  const count = (what: "pictures" | "backdrops") => [...texts.values()].reduce((n, t) => n + t[what], 0);
  if (count("pictures") !== wantPictures) return { ok: false, reason: "picture-count", detail: `${wantPictures} expected, ${count("pictures")} written` };
  if (count("backdrops") !== wantBackdrops) return { ok: false, reason: "picture-count", detail: `${wantBackdrops} page backdrops expected, ${count("backdrops")} written` };
  return { ok: true };
}

/** Order aside: the same lines, each as the PDF has it (`written`: paragraphs, their lines ended by a line end). */
function sameLines(doc: DocModel, written: readonly string[]): CheckResult {
  const want: string[] = [];
  for (const p of doc.pages) for (const l of shownContent(p).lines) want.push(squash(l.text));
  const got: string[] = [];
  for (const p of written) for (const l of p.split("\n")) got.push(squash(l));
  const lines = (list: string[]) => list.filter(Boolean).sort();
  const a = lines(want);
  const b = lines(got);
  if (a.length !== b.length) return { ok: false, reason: "text-differs", detail: `${a.length} lines in the PDF, ${b.length} in the document` };
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return { ok: false, reason: "text-differs", detail: `line ${i + 1} of ${a.length} differs` };
  return { ok: true };
}

const SLIDE_PART = /^ppt\/slides\/slide\d+\.xml$/;

/**
 * Reads a .pptx back and compares it with the model it was written from (spec §5): a slide for
 * every page, the slides' text the PDF's text line for line, the pictures and backdrops all there.
 */
export function checkPptx(bytes: Uint8Array, doc: DocModel): CheckResult {
  const read = readBack(bytes, ["[Content_Types].xml", "_rels/.rels", "ppt/presentation.xml", "ppt/slideMasters/slideMaster1.xml", "ppt/theme/theme1.xml"], SLIDE_PART, SLIDE);
  if (!read.ok) return read;
  if (read.texts.size !== doc.pages.length) return { ok: false, reason: "missing-part", detail: `${doc.pages.length} slides expected, ${read.texts.size} written` };
  // A slide is its page in exact layout: the same pictures and backdrops.
  const pictures = samePictures(read.texts, expectedPictures(doc, "exact"), expectedBackdrops(doc, "exact"));
  if (!pictures.ok) return pictures;
  // (A slide sets the pieces of a line with wide gaps as lines of their own: pptx.ts `slideLines`.)
  return sameLines({ pages: doc.pages.map(slideLines), media: doc.media }, [...read.texts.values()].flatMap((t) => t.paragraphs));
}

/** Reads the package back and compares it with the model it was written from. */
export function checkDocx(bytes: Uint8Array, doc: DocModel, layout: WordLayout, structure?: DocStructure): CheckResult {
  const read = readBack(bytes, ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml"], TEXT_PART, WORD);
  if (!read.ok) return read;
  const { texts } = read;

  // Every part with text is read whole: a header or footer part is written once for the sections that share it.
  const written = [...texts.keys()].sort((a, b) => Number(b === "word/document.xml") - Number(a === "word/document.xml")).flatMap((p) => texts.get(p)!.paragraphs);
  const pictures = samePictures(texts, expectedPictures(doc, layout, structure), expectedBackdrops(doc, layout, structure));
  if (!pictures.ok) return pictures;
  if (layout === "exact") return sameLines(doc, written);

  // Flowing text: every character of the PDF's text once (list markers drawn by Word aside), and
  // each line of the PDF unbroken. A running header or footer is not in the flow: each of its lines
  // stands once in every different header or footer the sections have (docx.ts `runningLines`), and
  // every running line the structure names is in at least one of them.
  const s = structure;
  if (!s) return { ok: false, reason: "text-differs", detail: "no structure to compare with" };
  // A header row that a table joined over pages says again on a later page is not written again: Word
  // repeats the table's header rows. Each such row must say, column by column, what the header row
  // it stands for says in the document, a row marked as a header row (`w:tblHeader`) of its own
  // table: the tables of the document are the structure's, in its order. Its lines are then not
  // looked for a second time. A row left out that no table accounts for so is text that was lost.
  const notHeader: CheckResult = { ok: false, reason: "text-differs", detail: "a table row left out as a repeated header is not a header row of the document" };
  const tables = texts.get("word/document.xml")?.tables ?? [];
  const accounted = new Set<TextLine[][]>();
  const tableBlocks = s.sections.flatMap((x) => (x.kind === "flow" ? x.blocks.filter((b) => b.kind === "table") : []));
  for (const [k, block] of tableBlocks.entries()) {
    if (!block.repeated?.length) continue;
    if (tables.length !== tableBlocks.length) return notHeader;
    for (const r of block.repeated) {
      const header = r.header < (block.header ?? 0) ? tables[k][r.header] : undefined;
      if (r.cols.length !== r.row.length || !header || header !== rowSaid(r.row.map((cell, c) => ({ col: r.cols[c], text: cell.map((l) => l.text).join(" ") })))) return notHeader;
      accounted.add(r.row);
    }
  }
  const repeated = new Set<TextLine>();
  for (const row of s.repeats) {
    if (!accounted.has(row)) return notHeader;
    for (const cell of row) for (const l of cell) repeated.add(l);
  }
  const flowLines: string[] = [];
  for (const page of doc.pages) {
    for (const l of shownContent(page).lines) {
      if (s.furniture.has(l) || repeated.has(l)) continue;
      flowLines.push(squash(l.text.slice(s.markers.get(l) ?? 0)));
    }
  }
  const running = runningLines(s).flat();
  const placed = new Set<TextLine>(running);
  if ([...s.header, ...s.footer].some((p) => p.lines.some((l) => !placed.has(l)))) return { ok: false, reason: "text-differs", detail: "a running line of the PDF is in no header or footer" };
  for (const l of running) flowLines.push(squash(l.text));
  const got = squash(written.join("\n"));
  const diff = sameCounts(histogram(flowLines.join("")), histogram(got));
  if (diff) return { ok: false, reason: "text-differs", detail: diff };
  let cursor = 0;
  for (const line of flowLines) {
    if (!line) continue;
    let at = got.indexOf(line, cursor);
    if (at < 0) at = got.indexOf(line);
    if (at < 0) return { ok: false, reason: "text-differs", detail: "a line of the PDF is not in the document as written" };
    cursor = at + line.length;
  }
  return { ok: true };
}

const NO_PART = /(?!)/;

/**
 * Reads a .xlsx back and compares it with the workbook it was written from (spec §6): a sheet for
 * every planned sheet, under its name; every cell at its place, a number or a date the same number,
 * a text the same text (through the shared strings); the merged cells all there. The sheets are
 * read as they are scanned and never held.
 */
export function checkXlsx(bytes: Uint8Array, book: Workbook): CheckResult {
  const strings: string[] = [];
  /** The text each shared string must be, by the cells that point at it. */
  const wanted = new Map<number, string>();
  const names: string[] = [];
  const seen = new Set<number>();
  let fault: string | null = null;
  const fail = (detail: string) => void (fault ??= detail);
  const sheetReader = (index: number): XmlEvents => {
    const sheet = book.sheets[index];
    seen.add(index);
    let row = 0;
    let at = 0;
    let cell: { ref: string; type: string; value: string } | null = null;
    let inValue = false;
    let merges = 0;
    const next = (): { ref: string; cell: Workbook["sheets"][number]["rows"][number][number] } | null => {
      while (sheet && row < sheet.rows.length && at >= sheet.rows[row].length) {
        row++;
        at = 0;
      }
      if (!sheet || row >= sheet.rows.length) return null;
      const c = sheet.rows[row][at++];
      return { ref: `${columnName(c.col)}${row + 1}`, cell: c };
    };
    return {
      open(name, attrs) {
        if (name === "c") cell = { ref: attrs.r ?? "", type: attrs.t ?? "n", value: "" };
        else if (name === "v") inValue = true;
        else if (name === "f") fail(`${sheet?.name}: a formula at ${cell?.ref}`);
        else if (name === "mergeCell") merges++;
      },
      close(name) {
        if (name === "v") inValue = false;
        else if (name === "c" && cell) {
          const want = next();
          const got = cell;
          cell = null;
          if (!want || want.ref !== got.ref) return fail(`${sheet?.name}: ${got.ref} written, ${want?.ref ?? "no cell"} planned`);
          const v = want.cell.value;
          if (v.kind === "text") {
            if (!v.text) return void (got.value && fail(`${sheet.name}: ${got.ref} is not empty`));
            const id = Number(got.value);
            if (got.type !== "s" || !Number.isInteger(id)) return fail(`${sheet.name}: ${got.ref} is not a text cell`);
            const had = wanted.get(id);
            if (had === undefined) wanted.set(id, v.text);
            else if (had !== v.text) fail(`${sheet.name}: ${got.ref} holds another cell's text`);
          } else if (got.type !== "n" || got.value === "" || Number(got.value) !== (v.kind === "number" ? v.value : v.serial)) fail(`${sheet.name}: ${got.ref} is not the number planned`);
        } else if (name === "worksheet") {
          if (next()) fail(`${sheet?.name}: cells are missing`);
          if (sheet && merges !== mergesOf(sheet).length) fail(`${sheet.name}: ${mergesOf(sheet).length} merged cells planned, ${merges} written`);
        }
      },
      text(text) {
        if (inValue && cell) cell.value += text;
      },
    };
  };
  let inString = false;
  let inRun = 0;
  const own = (path: string): XmlEvents | null => {
    const sheet = /^xl\/worksheets\/sheet(\d+)\.xml$/.exec(path);
    if (sheet) return sheetReader(Number(sheet[1]) - 1);
    if (path === XLSX_PARTS.strings)
      return {
        open(name) {
          if (name === "si") strings.push("");
          else if (name === "t") inString = true;
          else if (name === "rPh") inRun++;
        },
        close(name) {
          if (name === "t") inString = false;
          else if (name === "rPh") inRun--;
        },
        text(text) {
          if (inString && !inRun && strings.length) strings[strings.length - 1] += text;
        },
      };
    if (path === XLSX_PARTS.workbook) return { open: (name, attrs) => void (name === "sheet" && names.push(attrs.name ?? "")), close: () => {}, text: () => {} };
    return null;
  };
  const read = readBack(bytes, ["[Content_Types].xml", "_rels/.rels", XLSX_PARTS.workbook, XLSX_PARTS.styles, XLSX_PARTS.strings], NO_PART, WORD, own);
  if (!read.ok) return read;
  if (seen.size !== book.sheets.length || names.length !== book.sheets.length) return { ok: false, reason: "sheet-count", detail: `${book.sheets.length} sheets planned, ${seen.size} written` };
  const misnamed = book.sheets.findIndex((s, i) => s.name !== names[i]);
  if (misnamed >= 0) return { ok: false, reason: "sheet-count", detail: `sheet ${misnamed + 1} is named otherwise than planned` };
  if (fault) return { ok: false, reason: "cell-differs", detail: fault };
  for (const [id, text] of wanted) if (strings[id] !== cleanText(text)) return { ok: false, reason: "cell-differs", detail: `shared string ${id} is not the text of its cells` };
  return { ok: true };
}

/** Reads the .csv of each sheet back (RFC 4180) and compares its fields with the sheet's values. */
export function checkCsv(files: readonly Uint8Array[], book: Workbook): CheckResult {
  if (files.length !== book.sheets.length) return { ok: false, reason: "sheet-count", detail: `${book.sheets.length} sheets planned, ${files.length} written` };
  for (let i = 0; i < files.length; i++) {
    const name = book.sheets[i].name;
    const got = parseCsv(files[i]);
    if (!got) return { ok: false, reason: "bad-xml", detail: `${name}: not a well-formed CSV` };
    const want = csvRows(book.sheets[i]);
    if (got.length !== want.length) return { ok: false, reason: "cell-differs", detail: `${name}: ${want.length} rows planned, ${got.length} written` };
    for (let r = 0; r < want.length; r++) {
      if (got[r].length !== want[r].length) return { ok: false, reason: "cell-differs", detail: `${name}: row ${r + 1} has ${got[r].length} fields, ${want[r].length} planned` };
      for (let c = 0; c < want[r].length; c++) if (got[r][c] !== want[r][c]) return { ok: false, reason: "cell-differs", detail: `${name}: ${columnName(c)}${r + 1} differs` };
    }
  }
  return { ok: true };
}
