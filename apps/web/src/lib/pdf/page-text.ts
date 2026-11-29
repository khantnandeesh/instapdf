/**
 * PDF to text (spec F12 §4): reads each page's text with pdf.js, in reading order, and writes one
 * UTF-8 .txt per document (a ZIP for several). Lines follow the page's own line ends; a wider
 * vertical gap becomes a blank line, and pages are separated by a blank line.
 */
import type { ToolOutput } from "@/components/tool-flow/types";
import { derivedName, uniqueNames } from "./naming";
import { openPdf } from "./pdfjs";
import { NOTHING_TO_DO, USER_ERROR } from "./user-error";

/** The part of a pdf.js text item the layout needs. */
export type TextPiece = { str: string; hasEOL?: boolean; transform?: number[]; height?: number; width?: number };

/** One run of pieces as plain text: line ends kept, a gap of more than 1.6 lines becomes a blank line. */
function runText(pieces: readonly TextPiece[]): string {
  let out = "";
  let lastY: number | null = null;
  let lastH = 0;
  for (const p of pieces) {
    const y = p.transform?.[5];
    const h = p.height || lastH;
    if (p.str.trim() && y !== undefined) {
      // A new block further down the page than a normal line step: a paragraph break.
      if (lastY !== null && out.endsWith("\n") && !out.endsWith("\n\n") && h > 0 && Math.abs(lastY - y) > 1.6 * Math.max(h, lastH)) out += "\n";
      lastY = y;
      lastH = h;
    }
    out += p.str;
    if (p.hasEOL) out += "\n";
  }
  return out;
}

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
/** The text matrix does not run left to right along the page's x axis. */
const turned = (t: readonly number[] | undefined) => !!t && !(t[0] > 0 && Math.abs(t[1]) <= 0.2 * t[0] && Math.abs(t[2]) <= 0.2 * Math.abs(t[3] || t[0]));

/** A run of pieces the file draws in reading order (along a line, then down the page), and the box it covers. */
type Block = { pieces: TextPiece[]; left: number; top: number; bottom: number; firstY: number; lastY: number; h: number; /** Starts after a wide gap down from the run before it. */ soft?: boolean };

/**
 * Splits the pieces where the drawing order stops being the reading order: a piece that sits higher on the
 * page than the one before it, or to its left on the same line. Pieces with no ink (spaces, line ends) stay
 * with the run they follow.
 */
function blocksOf(pieces: readonly TextPiece[]): Block[] {
  const blocks: Block[] = [];
  let cur: Block | null = null;
  let lastX = 0;
  let lineRight = 0;
  for (const p of pieces) {
    const x = p.transform?.[4];
    const y = p.transform?.[5];
    if (!p.str.trim() || x === undefined || y === undefined) {
      if (cur) cur.pieces.push(p);
      else blocks.push((cur = { pieces: [p], left: Infinity, top: -Infinity, bottom: Infinity, firstY: NaN, lastY: NaN, h: 0 }));
      continue;
    }
    const h: number = p.height || cur?.h || 0;
    const slack: number = 0.5 * Math.max(h, cur?.h ?? 0, 1);
    // A smaller piece raised or lowered by less than a line, right after the piece before it (a superscript, a
    // footnote mark), is part of its line. Smaller text under a heading is not: it starts back at the left.
    const script: boolean = cur !== null && h > 0 && h < cur.h && Math.abs(y - cur.lastY) <= cur.h && x >= lastX - slack && x <= lineRight + 2 * cur.h;
    const sameLine: boolean = cur !== null && (script || Math.abs(y - cur.lastY) <= slack);
    // Down the page, a new line starts no further right than the last one reached (a jump right is another column).
    const follows: boolean = cur !== null && (Number.isNaN(cur.lastY) || (sameLine ? x >= lastX - slack : y < cur.lastY && x <= lineRight + slack));
    // A wide step down (more than two lines) may be a paragraph, or a footnote drawn before the text above it
    // was finished: it starts a run of its own, joined back below unless the drawing then goes back up past it.
    const gap: boolean = follows && !sameLine && !Number.isNaN(cur!.lastY) && cur!.lastY - y > 2.2 * Math.max(h, cur!.h, 1);
    if (!cur || !follows || gap) blocks.push((cur = { pieces: [], left: x, top: y + h, bottom: y, firstY: y, lastY: y, h, soft: gap || undefined }));
    cur.pieces.push(p);
    if (Number.isNaN(cur.firstY)) cur.firstY = y;
    cur.left = Math.min(cur.left, x);
    cur.top = Math.max(cur.top, y + h);
    cur.bottom = Math.min(cur.bottom, y);
    if (!script || !follows) {
      cur.lastY = y;
      cur.h = h || cur.h;
    }
    const right = x + (p.width ?? p.str.length * (h || 10) * 0.5);
    lineRight = sameLine && follows ? Math.max(lineRight, right) : right;
    lastX = x;
  }
  // Join each run that started at a wide gap back to the run it followed, unless the drawing soon goes back up
  // into the space between the two: then it was drawn out of turn (a footnote before the rest of the page) and
  // is placed by where it sits. A run that starts above both (the next column) changes nothing.
  const joined: Block[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const prev = joined[joined.length - 1];
    let early = false;
    if (b.soft && prev && !Number.isNaN(prev.lastY)) {
      for (let j = i + 1; j < blocks.length && j <= i + 16; j++) {
        const y = blocks[j].firstY;
        if (Number.isNaN(y) || y <= b.firstY) continue; // more text below it (a second footnote, a page number)
        // ...and only when it goes on under the text before (the next column beside a gap is not a return).
        early = y < prev.lastY && Math.abs(blocks[j].left - prev.left) <= 36;
        break;
      }
    }
    if (b.soft && prev && !Number.isNaN(prev.firstY) && !early) {
      prev.pieces.push(...b.pieces);
      prev.left = Math.min(prev.left, b.left);
      prev.top = Math.max(prev.top, b.top);
      prev.bottom = Math.min(prev.bottom, b.bottom);
      prev.lastY = b.lastY;
      prev.h = b.h || prev.h;
    } else joined.push(b);
  }
  return joined.filter((b) => !Number.isNaN(b.firstY) || b.pieces.some((p) => p.str));
}

/**
 * One page's pieces as plain text, in reading order (spec F12 §4, key checks G-2). Most files draw their text
 * in reading order, and that order is kept inside each run (so a table stays row by row and a column stays
 * whole). Runs drawn out of order are put back by where they sit: top to bottom, and side by side runs
 * (columns, pieces of one line) left to right.
 */
export function pageText(pieces: readonly TextPiece[]): string {
  // Where a piece sits says its place only for upright, left-to-right text. A turned page (its text runs up,
  // down or upside down in page space) and right-to-left scripts keep the order the file draws them in.
  if (pieces.some((p) => p.str.trim() && (turned(p.transform) || RTL.test(p.str)))) return runText(pieces);
  const blocks = blocksOf(pieces);
  const placed = blocks.filter((b) => !Number.isNaN(b.firstY)).sort((a, b) => b.top - a.top);
  // Bands: runs that share most of their height sit side by side and read left to right.
  const ordered: Block[] = [];
  for (let i = 0; i < placed.length; ) {
    const band = [placed[i]];
    let top = placed[i].top;
    let bottom = placed[i].bottom;
    let j = i + 1;
    for (; j < placed.length; j++) {
      const b = placed[j];
      const shared = Math.min(top, b.top) - Math.max(bottom, b.bottom);
      if (shared <= 0.5 * Math.min(top - bottom || b.h || 1, b.top - b.bottom || b.h || 1)) break;
      band.push(b);
      top = Math.max(top, b.top);
      bottom = Math.min(bottom, b.bottom);
    }
    ordered.push(...band.sort((a, b) => a.left - b.left));
    i = j;
  }
  let out = "";
  let prev: Block | null = null;
  for (const b of ordered) {
    const text = runText(b.pieces).replace(/\s+$/, "");
    if (!text) continue;
    if (prev) {
      const h = Math.max(b.h, prev.h, 1);
      // The next piece of the same line, a new line, or a new paragraph further down.
      if (Math.abs(prev.lastY - b.firstY) <= 0.5 * h) out += /\s$/.test(out) ? "" : " ";
      else out += prev.lastY - b.firstY > 1.6 * h || b.firstY > prev.lastY ? "\n\n" : "\n";
    }
    out += text;
    prev = b;
  }
  // No trailing spaces on a line, at most one blank line in a row, none at the ends.
  return out
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const countWords = (text: string) => (text.match(/\S+/g) ?? []).length;

export type TextSource = { name: string; source: Blob; password?: string };

const PREVIEW_CHARS = 1500;
const aborted = () => new DOMException("Cancelled", "AbortError");

export async function pdfsToText(sources: readonly TextSource[], signal: AbortSignal, onProgress: (fraction: number) => void): Promise<ToolOutput> {
  const outputs: { name: string; text: string; pages: number }[] = [];
  const empty: string[] = [];
  for (let s = 0; s < sources.length; s++) {
    const src = sources[s];
    if (signal.aborted) throw aborted();
    const opened = await openPdf(new Uint8Array(await src.source.arrayBuffer()), src.password);
    if (!opened.ok) throw new Error(`${USER_ERROR}${src.name} could not be read.`);
    const { doc, task } = opened.pdf;
    try {
      const pages: string[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        if (signal.aborted) throw aborted();
        const page = await doc.getPage(i);
        try {
          const content = await page.getTextContent();
          pages.push(pageText(content.items as TextPiece[]));
        } finally {
          page.cleanup();
        }
        onProgress((s + i / doc.numPages) / sources.length);
      }
      const text = pages.filter(Boolean).join("\n\n");
      if (text) outputs.push({ name: derivedName(src.name, ".txt"), text: `${text}\n`, pages: doc.numPages });
      else empty.push(src.name);
    } finally {
      void task.destroy();
    }
  }
  if (!outputs.length) {
    throw new Error(`${USER_ERROR}${NOTHING_TO_DO}${sources.length === 1 ? "This PDF has" : "These PDFs have"} no text to copy out. Scanned pages are pictures of text and need OCR first.`);
  }
  const warnings = empty.map((name) => `${name} has no text (it may be a scan), so it was skipped.`);
  const words = outputs.reduce((n, o) => n + countWords(o.text), 0);
  const lead = words === 1 ? "1 word" : `${words.toLocaleString("en-US")} words`;
  const previewText = outputs[0].text.slice(0, PREVIEW_CHARS);
  const encoder = new TextEncoder();
  if (outputs.length === 1) {
    const o = outputs[0];
    const blob = new Blob([o.text], { type: "text/plain;charset=utf-8" });
    return { name: o.name, type: "text/plain", blob, size: blob.size, pageCount: o.pages, lead, previewText, copyText: o.text, wasEncrypted: false, warnings: warnings.length ? warnings : undefined };
  }
  const { createZipWriter } = await import("./zip");
  const zip = createZipWriter();
  const names = uniqueNames(outputs.map((o) => o.name));
  outputs.forEach((o, i) => zip.add(names[i], encoder.encode(o.text)));
  const blob = zip.finish();
  return {
    name: "berrypdf-text.zip",
    type: "application/zip",
    blob,
    size: blob.size,
    lead,
    entries: outputs.map((o, i) => ({ name: names[i], pageCount: o.pages, detail: `${countWords(o.text).toLocaleString("en-US")} words` })),
    previewText,
    wasEncrypted: false,
    warnings: warnings.length ? warnings : undefined,
  };
}
