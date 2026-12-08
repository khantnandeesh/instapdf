import { describe, expect, it } from "vitest";
import type { Line, PageText } from "@/lib/editor/berry-engine";
import { applyLinks, cleanText, colorHex, displayMap, isScanPage, shownContent, markerOf, pageModel, scriptOf, splitAtRules, textLines } from "./page-model";
import { line, v } from "./test-model";

const FONT = { name: "LiberationSans", family: "Liberation Sans", kind: "truetype" as const, embedded: true, subset: true, bold: false, italic: false, serif: false, monospace: false, object: 5, stand_ins: [], complete: false };
const BOLD = { ...FONT, name: "LiberationSans-Bold", bold: true };
const rect = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });
/** An engine line at `x` on the baseline `y` (PDF user space, y up), 5 pt a character. */
function engineLine(text: string, x: number, y: number, runs: [string, number][], extra: Partial<Line> = {}): Line {
  let at = 0;
  const words = [...text.matchAll(/\S+/g)].map((m) => ({ start: m.index, end: m.index + m[0].length, text: m[0], bbox: rect(x + 5 * m.index, y - 2, x + 5 * (m.index + m[0].length), y + 8) }));
  return {
    id: 0,
    text,
    bbox: rect(x, y - 2, x + 5 * text.length, y + 8),
    origin: [x, y],
    angle: 0,
    size: 10,
    direction: "ltr",
    runs: runs.map(([t, font]) => ({ start: at, end: (at += t.length), text: t, font, size: 10, color: [192, 0, 0], bbox: rect(0, 0, 0, 0) })),
    words,
    editable: true,
    paragraph: 0,
    ...extra,
  };
}
const pageText = (lines: Line[], rotation = 0): PageText => ({ page: 0, page_box: [0, 0, 600, 800], rotation, fonts: [FONT, BOLD], lines, paragraphs: [] });

describe("page model (spec f14-pdf-to-office.md §3 step 1)", () => {
  it("maps the engine's lines to display space: top-left origin, y down (AC-1905)", () => {
    const [l] = textLines(pageText([engineLine("Hello there", 72, 700, [["Hello ", 0], ["there", 1]])]));
    expect(l.text).toBe("Hello there");
    expect(l.baseline).toBe(100);
    expect(l.origin).toEqual([72, 100]);
    expect(l.box).toEqual({ x0: 72, x1: 127, y0: 92, y1: 102 });
    expect(l.runs.map((r) => [r.text, r.start, r.end, r.bold, r.family, r.color, r.size])).toEqual([["Hello ", 0, 6, false, "Liberation Sans", "C00000", 10], ["there", 6, 11, true, "Liberation Sans", "C00000", 10]]);
    expect(l.turn).toBe(0);
    expect(l.hidden).toBe(false);
  });

  it("places runs and words by the string, where the engine counted a ligature as one character", () => {
    // "office" drawn with an ffi ligature: the engine's offsets are one short of the string's after it.
    const src = engineLine("office hours", 72, 700, [["office ", 0], ["hours", 1]]);
    src.runs[0].end = 5;
    src.runs[1].start = 5;
    src.runs[1].end = 10;
    src.words[1].start = 5;
    src.words[1].end = 10;
    const [l] = textLines(pageText([src]));
    expect(l.runs.map((r) => l.text.slice(r.start, r.end))).toEqual(["office ", "hours"]);
    expect(l.words.map((w) => l.text.slice(w.start, w.end))).toEqual(["office", "hours"]);
  });

  it("drops the blank a wrapped line ends in, and lines of blanks only", () => {
    const got = textLines(pageText([engineLine("wraps here ", 72, 700, [["wraps here ", 0]]), engineLine("   ", 72, 680, [["   ", 0]])]));
    expect(got).toHaveLength(1);
    expect(got[0].text).toBe("wraps here");
    expect(got[0].runs.map((r) => r.text).join("")).toBe("wraps here");
    expect(got[0].box.x1).toBe(72 + 50);
  });

  it("starts a line at its first inked character: blanks before it are no part of the line (AC-1918)", () => {
    // A form's line as the engine reads it: two blanks, then the text. Its box starts at the blanks.
    const [l] = textLines(pageText([engineLine("  3a Check the box", 62, 700, [["  3a ", 1], ["Check the box", 0]])]));
    expect(l.text).toBe("3a Check the box");
    expect(l.box.x0).toBe(72);
    expect(l.runs.map((r) => [r.text, r.start, r.end, r.bold])).toEqual([["3a ", 0, 3, true], ["Check the box", 3, 16, false]]);
    expect(l.words.map((w) => [l.text.slice(w.start, w.end), w.x0])).toEqual([["3a", 72], ["Check", 87], ["the", 117], ["box", 137]]);
  });

  it("marks invisible text hidden, right-to-left lines, and text turned on the page", () => {
    const got = textLines(pageText([engineLine("ocr layer", 72, 700, [["ocr layer", 0]], { read_only_reason: "invisible-text" }), engineLine("مرحبا", 72, 680, [["مرحبا", 0]], { direction: "rtl" }), engineLine("sideways", 72, 400, [["sideways", 0]], { angle: 90 })]));
    expect(got.map((l) => [l.hidden, l.rtl, l.turn])).toEqual([[true, false, 0], [false, true, 0], [false, false, 270]]);
  });

  it("reads a rotated page as it is shown (AC-1905)", () => {
    const map = displayMap([0, 0, 600, 800], 90);
    expect([map.width, map.height]).toEqual([800, 600]);
    expect(map.point(0, 0)).toEqual([0, 0]);
    expect(map.point(600, 800)).toEqual([800, 600]);
    expect(map.rect({ x0: 10, y0: 20, x1: 30, y1: 60 })).toEqual({ x0: 20, y0: 10, x1: 60, y1: 30 });
    // Text that runs up the unrotated page reads level on the page as shown.
    const [l] = textLines(pageText([engineLine("level", 72, 400, [["level", 0]], { angle: 90 })], 90));
    expect(l.turn).toBe(0);
    const upside = displayMap([0, 0, 600, 800], 180);
    expect(upside.point(600, 0)).toEqual([0, 0]);
    expect(displayMap([0, 0, 600, 800], 270).point(600, 800)).toEqual([0, 0]);
  });

  it("cuts a line where a vertical rule runs between two of its words (AC-1907)", () => {
    const one = line("14,950 New store", 100, 200);
    const gap = (one.words[0].x1 + one.words[1].x0) / 2;
    const got = splitAtRules([one], [v(gap, 150, 250)]);
    expect(got.map((l) => l.text)).toEqual(["14,950", "New store"]);
    expect(got[0].box.x1).toBe(one.words[0].x1);
    expect(got[1].box.x0).toBe(one.words[1].x0);
    expect(got[1].runs.map((r) => r.text).join("")).toBe("New store");
    expect(got[1].words.map((w) => got[1].text.slice(w.start, w.end))).toEqual(["New", "store"]);
    // A rule that does not reach the line leaves it whole.
    expect(splitAtRules([one], [v(gap, 300, 400)])).toEqual([one]);
  });

  it("gives the words under a link its address and leaves the rest of the run alone", () => {
    const l = line("See the works page for dates", 72, 100);
    const [a, b] = [l.words[2], l.words[3]];
    applyLinks([l], [{ url: "https://example.org/works", box: { x0: a.x0 - 1, x1: b.x1 + 1, y0: 90, y1: 104 } }]);
    expect(l.runs.map((r) => [r.text, r.link])).toEqual([["See the ", undefined], ["works page", "https://example.org/works"], [" for dates", undefined]]);
    expect(l.runs.map((r) => r.text).join("")).toBe(l.text);
  });

  it("builds a page from the engine's text and the page's graphics", () => {
    const p = pageModel(2, pageText([engineLine("Hello there", 72, 700, [["Hello there", 0]])]), { width: 600, height: 800, pictures: [], rules: [], links: [{ url: "https://example.org/", box: { x0: 70, x1: 130, y0: 90, y1: 104 } }], drawn: false });
    expect(p.index).toBe(2);
    expect(p.lines[0].runs[0].link).toBe("https://example.org/");
  });

  it("calls a page a scan when it has no text at all and one picture covers it (spec §1 Scanned pages)", () => {
    const full = { box: { x0: 0, y0: 0, x1: 595, y1: 842 }, media: "m" };
    const small = { box: { x0: 0, y0: 0, x1: 200, y1: 200 }, media: "m" };
    expect(isScanPage({ width: 595, height: 842, lines: [], pictures: [full] })).toBe(true);
    expect(isScanPage({ width: 595, height: 842, lines: [line("Seen", 72, 100)], pictures: [full] })).toBe(false);
    expect(isScanPage({ width: 595, height: 842, lines: [], pictures: [small] })).toBe(false);
    expect(isScanPage({ width: 595, height: 842, lines: [], pictures: [] })).toBe(false);
    // A scan that went through OCR has text: it is no "scan that went in as a picture".
    expect(isScanPage({ width: 595, height: 842, lines: [line("ocr", 72, 100, { hidden: true })], pictures: [full] })).toBe(false);
  });

  it("shows the text of an OCR layer as the page's text, and never drops it (AC-1925)", () => {
    const full = { box: { x0: 0, y0: 0, x1: 595, y1: 842 }, media: "m" };
    const logo = { box: { x0: 40, y0: 40, x1: 120, y1: 80 }, media: "m" };
    const ocr = [line("Scanned and read", 72, 100, { hidden: true }), line("by an OCR tool", 72, 114, { hidden: true })];
    // Only unseen text over a picture of the page: the text is shown, the picture of the same words is not.
    const scan = shownContent({ width: 595, height: 842, lines: ocr, pictures: [full, logo] });
    expect(scan.ocr).toBe(true);
    expect(scan.lines.map((l) => l.text)).toEqual(["Scanned and read", "by an OCR tool"]);
    expect(scan.pictures).toEqual([logo]);
    // A page with text one can see keeps its pictures, and its unseen text stays unseen.
    const mixed = shownContent({ width: 595, height: 842, lines: [line("Seen", 72, 60), ...ocr], pictures: [full] });
    expect(mixed).toMatchObject({ ocr: false, pictures: [full] });
    expect(mixed.lines.map((l) => l.text)).toEqual(["Seen"]);
  });

  it("names colours and scripts, and drops what XML cannot carry (AC-1904, AC-1909)", () => {
    expect(colorHex([0, 128, 255])).toBe("0080FF");
    expect([scriptOf("plain"), scriptOf("नमस्ते"), scriptOf("שלום"), scriptOf("a مرحبا")]).toEqual(["plain", "complex", "rtl", "rtl"]);
    expect(cleanText("a\u0000b\u000bc\td\ne😀f\ud83dg￿")).toBe("abc\td\ne😀fg");
  });

  it("reads list markers, and not what only looks like one (AC-1906)", () => {
    expect(markerOf("• Shoes")).toMatchObject({ kind: "bullet", text: "•", length: 2 });
    expect(markerOf("- item")).toMatchObject({ kind: "bullet", length: 2 });
    expect(markerOf("-")).toBeNull();
    expect(markerOf("3. Third")).toMatchObject({ kind: "number", value: 3, format: "decimal", wrap: ".", length: 3 });
    expect(markerOf("(b) second")).toMatchObject({ value: 2, format: "lowerLetter", wrap: "()" });
    expect(markerOf("C) third")).toMatchObject({ value: 3, format: "upperLetter", wrap: ")" });
    for (const not of ["2026 was the year", "3.5 metres", "A word", "(b. odd", "1.No blank"]) expect(markerOf(not), not).toBeNull();
  });
});
