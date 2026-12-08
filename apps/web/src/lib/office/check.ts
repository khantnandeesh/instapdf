/**
 * The read-back check (spec §3 step 4): before a .docx is handed out it is opened again. Every
 * part must parse as XML, every relationship must point at a part that is there, the document's
 * text must equal the text read from the PDF (order aside in exact layout), and the picture count
 * must match. A failed check is our fault: the caller says so and hands out nothing.
 */
import { expectedPictures, type WordLayout } from "./docx";
import { findAll, parseXml, readPackage, type XmlNode } from "./package";
import { cleanText, shownContent, type DocModel, type TextLine } from "./page-model";
import type { DocStructure } from "./structure";

export type CheckResult = { ok: true } | { ok: false; reason: "not-a-package" | "missing-part" | "bad-xml" | "bad-relationship" | "text-differs" | "picture-count"; detail: string };

const squash = (s: string) => cleanText(s).replace(/\s+/g, "");
const SKIP = new Set(["mc:Fallback"]);

/** The text of each paragraph of a part, in order: `w:t` as written, a tab for `w:tab`, a line end for `w:br`. The VML copies of text boxes are left out. */
export function partParagraphs(root: XmlNode): string[] {
  const out: string[] = [];
  const text = (node: XmlNode): string => {
    let s = "";
    for (const c of node.children) {
      if (typeof c === "string") continue;
      if (SKIP.has(c.name)) continue;
      if (c.name === "w:t") s += c.children.filter((x): x is string => typeof x === "string").join("");
      else if (c.name === "w:tab" && node.name === "w:r") s += "\t";
      else if (c.name === "w:br") s += "\n";
      else if (c.name === "w:p") continue; // a paragraph inside (a text box): listed on its own
      else s += text(c);
    }
    return s;
  };
  // A paragraph that holds text boxes has its own text and, separately, each box's paragraphs.
  for (const p of findAll(root, "w:p", SKIP)) out.push(text(p));
  return out;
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

/** Reads the package back and compares it with the model it was written from. */
export function checkDocx(bytes: Uint8Array, doc: DocModel, layout: WordLayout, structure?: DocStructure): CheckResult {
  let parts: Record<string, Uint8Array>;
  try {
    parts = readPackage(bytes);
  } catch {
    return { ok: false, reason: "not-a-package", detail: "not a ZIP" };
  }
  for (const need of ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml"]) if (!parts[need]) return { ok: false, reason: "missing-part", detail: need };
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const trees = new Map<string, XmlNode>();
  for (const [path, data] of Object.entries(parts)) {
    if (!/\.(xml|rels)$/.test(path)) continue;
    try {
      trees.set(path, parseXml(decoder.decode(data)));
    } catch (e) {
      return { ok: false, reason: "bad-xml", detail: `${path}: ${e instanceof Error ? e.message : "not well-formed"}` };
    }
  }
  for (const [path, tree] of trees) {
    if (!path.endsWith(".rels")) continue;
    const base = path.replace(/_rels\/[^/]*$/, "");
    for (const rel of findAll(tree, "Relationship")) {
      if (rel.attrs.TargetMode === "External") continue;
      const target = rel.attrs.Target ?? "";
      const full = target.startsWith("/") ? target.slice(1) : base + target;
      if (!parts[full]) return { ok: false, reason: "bad-relationship", detail: `${path} → ${target}` };
    }
  }

  const textParts = [...trees.keys()].filter((p) => /^word\/(document|header\d+|footer\d+)\.xml$/.test(p));
  // A running line that two sections share stands in the header (or footer) part of each: it counts once.
  const running = (kind: string) => [...new Set(textParts.filter((p) => p.startsWith(`word/${kind}`)).flatMap((p) => partParagraphs(trees.get(p)!)))];
  const written = [...partParagraphs(trees.get("word/document.xml")!), ...running("header"), ...running("footer")];
  const pictures = textParts.reduce((n, p) => n + findAll(trees.get(p)!, "a:blip", SKIP).length, 0);
  const wantPictures = expectedPictures(doc, layout, structure);
  if (pictures !== wantPictures) return { ok: false, reason: "picture-count", detail: `${wantPictures} expected, ${pictures} written` };

  if (layout === "exact") {
    // Order aside: the same lines, each as the PDF has it.
    const want = doc.pages.flatMap((p) => shownContent(p).lines.map((l) => squash(l.text))).filter(Boolean).sort();
    const got = written.flatMap((p) => p.split("\n").map(squash)).filter(Boolean).sort();
    if (want.length !== got.length) return { ok: false, reason: "text-differs", detail: `${want.length} lines in the PDF, ${got.length} in the document` };
    for (let i = 0; i < want.length; i++) if (want[i] !== got[i]) return { ok: false, reason: "text-differs", detail: `line ${i + 1} of ${want.length} differs` };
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
