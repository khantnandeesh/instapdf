/**
 * The read-back check (spec §3 step 4): before a .docx is handed out it is opened again. Every
 * part must parse as XML, every relationship must point at a part that is there, the document's
 * text must equal the text read from the PDF (order aside in exact layout), and the picture count
 * must match, the pages' backdrops among them. A failed check is our fault: the caller says so and
 * hands out nothing.
 *
 * The package is read part by part and each part piece by piece (package.ts `readPart`,
 * `XmlScanner`): a document of a thousand pages is never held as one string or one tree, and the
 * pictures are not unpacked at all (a relationship only asks that its part is there).
 */
import { expectedBackdrops, expectedPictures, type WordLayout } from "./docx";
import { packageEntries, readPart, XmlScanner, type PartEntry } from "./package";
import { cleanText, shownContent, type DocModel, type TextLine } from "./page-model";
import type { DocStructure } from "./structure";

export type CheckResult = { ok: true } | { ok: false; reason: "not-a-package" | "missing-part" | "bad-xml" | "bad-relationship" | "text-differs" | "picture-count"; detail: string };

const squash = (s: string) => cleanText(s).replace(/\s+/g, "");
/** The VML copy of a text box (for readers older than Word 2010) repeats its text: it is not read. */
const FALLBACK = "mc:Fallback";

/** What the check reads from a part with text: its paragraphs, and the pictures it places. */
type PartText = { paragraphs: string[]; pictures: number; backdrops: number };

/**
 * Reads a part's text as it is scanned. The text of each paragraph, in the order the paragraphs
 * open: `w:t` as written, a tab for `w:tab`, a line end for `w:br`. A paragraph that holds text
 * boxes has its own text and, separately, each box's paragraphs.
 */
function textReader(): { events: ConstructorParameters<typeof XmlScanner>[0]; result: PartText } {
  const result: PartText = { paragraphs: [], pictures: 0, backdrops: 0 };
  const path: string[] = [];
  /** Index in `result.paragraphs` of each open paragraph, innermost last. */
  const open: number[] = [];
  let skipped = 0;
  let inText = 0;
  const add = (s: string) => {
    if (open.length) result.paragraphs[open[open.length - 1]] += s;
  };
  return {
    result,
    events: {
      open(name, attrs) {
        const parent = path[path.length - 1];
        path.push(name);
        if (skipped || name === FALLBACK) return void skipped++;
        if (name === "w:p") open.push(result.paragraphs.push("") - 1);
        else if (name === "w:t") inText++;
        else if (name === "w:tab" && parent === "w:r") add("\t");
        else if (name === "w:br") add("\n");
        else if (name === "a:blip") result.pictures++;
        else if (name === "wp:anchor" && attrs.behindDoc === "1") result.backdrops++;
      },
      close(name) {
        path.pop();
        if (skipped) return void skipped--;
        if (name === "w:p") open.pop();
        else if (name === "w:t") inText--;
      },
      text(text) {
        if (inText && !skipped) add(text);
      },
    },
  };
}

/** The text of each paragraph of a parsed part, in order (see `textReader`); the VML copies of text boxes are left out. */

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

const TEXT_PART = /^word\/(document|header\d+|footer\d+)\.xml$/;

/** Reads the package back and compares it with the model it was written from. */
export function checkDocx(bytes: Uint8Array, doc: DocModel, layout: WordLayout, structure?: DocStructure): CheckResult {
  let entries: Map<string, PartEntry>;
  try {
    entries = packageEntries(bytes);
  } catch {
    return { ok: false, reason: "not-a-package", detail: "not a ZIP" };
  }
  for (const need of ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml"]) if (!entries.has(need)) return { ok: false, reason: "missing-part", detail: need };

  const texts = new Map<string, PartText>();
  const relationships: { from: string; target: string }[] = [];
  for (const [path, entry] of entries) {
    if (!/\.(xml|rels)$/.test(path)) continue;
    const reader = TEXT_PART.test(path) ? textReader() : null;
    const rels = path.endsWith(".rels");
    const scanner = new XmlScanner(
      reader?.events ?? {
        open: (name, attrs) => {
          if (rels && name === "Relationship" && attrs.TargetMode !== "External") relationships.push({ from: path, target: attrs.Target ?? "" });
        },
        close: () => {},
        text: () => {},
      },
    );
    // (`fatal`: bytes that are not UTF-8 are refused. The decoder keeps a character cut by a piece's end for the next piece.)
    const decoder = new TextDecoder("utf-8", { fatal: true });
    try {
      readPart(bytes, entry, (chunk) => scanner.push(decoder.decode(chunk, { stream: true })));
      scanner.push(decoder.decode());
      scanner.end();
    } catch (e) {
      return { ok: false, reason: "bad-xml", detail: `${path}: ${e instanceof Error ? e.message : "not well-formed"}` };
    }
    if (reader) texts.set(path, reader.result);
  }
  for (const { from, target } of relationships) {
    const full = target.startsWith("/") ? target.slice(1) : from.replace(/_rels\/[^/]*$/, "") + target;
    if (!entries.has(full)) return { ok: false, reason: "bad-relationship", detail: `${from} → ${target}` };
  }

  const textParts = [...texts.keys()];
  // A running line that two sections share stands in the header (or footer) part of each: it counts once.
  const running = (kind: string) => [...new Set(textParts.filter((p) => p.startsWith(`word/${kind}`)).flatMap((p) => texts.get(p)!.paragraphs))];
  const written = [...texts.get("word/document.xml")!.paragraphs, ...running("header"), ...running("footer")];
  const count = (what: "pictures" | "backdrops") => textParts.reduce((n, p) => n + texts.get(p)![what], 0);
  const wantPictures = expectedPictures(doc, layout, structure);
  if (count("pictures") !== wantPictures) return { ok: false, reason: "picture-count", detail: `${wantPictures} expected, ${count("pictures")} written` };
  // The pages' backdrops (pictures behind the text) are counted on their own: one lost and another picture doubled must not pass.
  const wantBackdrops = expectedBackdrops(doc, layout, structure);
  if (count("backdrops") !== wantBackdrops) return { ok: false, reason: "picture-count", detail: `${wantBackdrops} page backdrops expected, ${count("backdrops")} written` };

  if (layout === "exact") {
    // Order aside: the same lines, each as the PDF has it.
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

  // Flowing text: every character of the PDF's text once (running headers and footers once for the
  // whole document, list markers drawn by Word aside), and each line of the PDF unbroken.
  const s = structure;
  if (!s) return { ok: false, reason: "text-differs", detail: "no structure to compare with" };
  const kept = new Set<TextLine>([...s.header, ...s.footer].flatMap((p) => p.lines));
  const flowLines: string[] = [];
  for (const page of doc.pages) {
    for (const l of shownContent(page).lines) {
      if (s.furniture.has(l) && !kept.has(l)) continue;
      flowLines.push(squash(l.text.slice(s.markers.get(l) ?? 0)));
    }
  }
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
