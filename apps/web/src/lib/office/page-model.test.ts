import { describe, expect, it } from "vitest";
import type { Line, PageText } from "@/lib/editor/berry-engine";
import { applyLinks, bareNumberOf, cleanText, colorHex, displayMap, isScanPage, joinMarkers, shownContent, markerOf, pageModel, scriptOf, splitAtRules, textLines, type TextLine } from "./page-model";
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

/** A marker as reportlab and many other makers draw it: a line of its own in another font, with a box of no width. */
const mark = (text: string, x: number, y: number): TextLine => {
  const l = line(text, x, y, { family: "Arial", size: 12 });
  return { ...l, box: { ...l.box, x1: x }, words: l.words.map((w) => ({ ...w, x1: x })) };
};
/** A line whose first `n` characters are a run in Arial, the rest in the line's own font. */
const ownRun = (l: TextLine, n: number): TextLine => ({ ...l, runs: [{ ...l.runs[0], end: n, text: l.text.slice(0, n), family: "Arial" }, { ...l.runs[0], start: n, text: l.text.slice(n) }] });

describe("list markers drawn apart from their items (spec §3 step 2; AC-1906; key checks D1)", () => {
  const serif = { family: "Times New Roman", size: 12 };

  it("joins a line that is nothing but a marker to the line beside it on nearly the same baseline", () => {
    const heading = line("Decisions asked of the board", 76.9, 364.5, { size: 14, paragraph: 0 });
    // The bullet stands a point under its item's baseline, in another font, 18 pt left of the text.
    const bullets = [mark("•", 76.9, 386.5), mark("•", 76.9, 407.5)];
    const items = [line("Approve the capital plan.", 94.9, 385.5, { ...serif, paragraph: 4 }), line("Agree the new tariff bands.", 94.9, 406.5, { ...serif, paragraph: 6 })];
    const wrapped = line("and carry them out.", 94.9, 421.5, { ...serif, paragraph: 6 });
    const { lines, joined } = joinMarkers([heading, bullets[0], items[0], bullets[1], items[1], wrapped]);
    expect(lines.map((l) => l.text)).toEqual(["Decisions asked of the board", "• Approve the capital plan.", "• Agree the new tariff bands.", "and carry them out."]);
    const first = lines[1];
    // The joined line is the item's line with the marker before it: the item's baseline and paragraph, the marker's run, word and left edge.
    expect(first).toMatchObject({ baseline: 385.5, paragraph: 4, size: 12 });
    expect(first.box.x0).toBe(76.9);
    expect(first.box.x1).toBe(items[0].box.x1);
    expect(first.runs.map((r) => [r.start, r.end, r.text, r.family])).toEqual([[0, 2, "• ", "Arial"], [2, first.text.length, "Approve the capital plan.", "Times New Roman"]]);
    expect(first.words.slice(0, 2).map((w) => [w.start, w.end, w.text, w.x0])).toEqual([[0, 1, "•", 76.9], [2, 9, "Approve", 94.9]]);
    expect(markerOf(first.text)).toMatchObject({ kind: "bullet", length: 2 });
    expect(joined.get(first)).toBe(bullets[0]);
    expect(joined.size).toBe(2);
    // The lines it was made of are as they were, and a line with no marker beside it is the same object.
    expect(items[0].text).toBe("Approve the capital plan.");
    expect(lines[0]).toBe(heading);
    expect(lines[3]).toBe(wrapped);
  });

  it("joins numbers, letters and dashes that stand alone the same way", () => {
    const got = joinMarkers([mark("1.", 72, 100), line("Sign in.", 96, 100, serif), mark("(b)", 72, 120), line("Join in.", 96, 120, serif), mark("-", 72, 140), line("Clean up.", 96, 140, serif)]);
    expect(got.lines.map((l) => l.text)).toEqual(["1. Sign in.", "(b) Join in.", "- Clean up."]);
  });

  it("leaves a marker alone when in doubt: a cell before it, another marker beside it, text far off or on another line", () => {
    const same = (lines: TextLine[]) => {
      const got = joinMarkers(lines);
      expect(got.joined.size).toBe(0);
      expect(got.lines).toEqual(lines);
    };
    // A table's row: the dash is a cell with a cell before it.
    same([line("Total", 72, 100), mark("-", 200, 100), line("12.50", 260, 100)]);
    same([line("Backups", 72, 100), mark("•", 200, 100), line("nightly", 230, 100)]);
    // Two marks side by side are a row of marks.
    same([mark("•", 72, 100), mark("•", 110, 100)]);
    // Text more than a few ems off is not the marker's item.
    same([mark("•", 72, 100), line("A note at the far side.", 300, 100)]);
    // The next line down is not beside it.
    same([mark("•", 72, 100), line("A line below the bullet.", 90, 114)]);
    // A line of text is no marker, nor is a number with nothing after it.
    same([line("Note", 72, 100), line("this well.", 110, 100)]);
    same([mark("1", 72, 100), line("Publish the review.", 90, 100)]);
    // Turned text keeps out of it.
    same([{ ...mark("•", 72, 100), turn: 90 }, line("Up the margin.", 90, 100)]);
    // A dash or a star with two cells after it is the first cell of a table's row ("-" for none).
    same([mark("-", 72, 100), line("South", 90, 100), line("550", 300, 100)]);
    same([mark("*", 72, 100), line("South", 90, 100), line("550", 300, 100)]);
  });

  it("leaves a marker alone in a drawn table: a rule between it and the text, or a cell of a grid (review M2)", () => {
    // No. | Item | Price, with a rule down between the columns.
    const row = (n: string, y: number) => [mark(n, 76, y), line("Paper cups", 114, y, serif), line("4.50", 334, y, serif)];
    const lines = [...row("1.", 134), ...row("2.", 154), ...row("(a)", 174), ...row("-", 194), ...row("•", 214)];
    const rules = [v(72, 120, 220), v(110, 120, 220), v(330, 120, 220)];
    const parted = joinMarkers(lines, rules);
    expect(parted.joined.size).toBe(0);
    expect(parted.lines).toEqual(lines);
    // Without the rule the numbers and the bullet would join (the dash has two cells after it): the rule is what keeps them.
    expect(joinMarkers(lines).joined.size).toBe(4);
    // A rule that ends above the row, or stands left of the marker or right of the text's start, parts nothing.
    expect(joinMarkers(lines, [v(110, 20, 100), v(60, 120, 220), v(200, 120, 220)]).joined.size).toBe(4);
    // The lines in the cells of a drawn grid are named by the caller: none of them joins or is joined.
    let asked = 0;
    const cells = () => (asked++, new Set(lines.slice(0, 6)));
    const kept = joinMarkers(lines, [], cells);
    expect(asked).toBe(1);
    expect(kept.lines.slice(0, 6)).toEqual(lines.slice(0, 6));
    expect(kept.joined.size).toBe(2);
    // (A page with no marker line does not ask for its grids at all.)
    joinMarkers([line("No marker here.", 72, 100)], rules, cells);
    expect(asked).toBe(1);
  });

  it("takes each line for one marker only, and a hidden marker only for hidden text", () => {
    const got = joinMarkers([mark("•", 60, 100), mark("-", 72, 100), line("One item.", 90, 100)]);
    expect(got.joined.size).toBe(0);
    const hidden = joinMarkers([{ ...mark("•", 72, 100), hidden: true }, line("Shown text.", 90, 100)]);
    expect(hidden.joined.size).toBe(0);
  });

  it("takes a bare number for a marker only where the line draws it in a look of its own, before text with a letter in it", () => {
    // "1 " in Arial before text in Times: as reportlab numbers a list.
    const own = ownRun(line("1 Publish the review.", 76.9, 494.5, serif), 2);
    expect(bareNumberOf(own)).toEqual({ kind: "number", text: "1", length: 2, value: 1, format: "decimal", wrap: "" });
    expect(bareNumberOf(ownRun(line("12 Report back.", 72, 100, serif), 3))).toMatchObject({ value: 12, length: 3 });
    // A sentence that starts with a number is set in one font with a word space after it.
    for (const text of ["3 people spoke against the plan.", "1 Publish the review.", "2024 was the driest year.", "24 hours a day"]) expect(bareNumberOf(line(text, 72, 100, serif)), text).toBeNull();
    // Not a number alone, not one Word would write otherwise, not a decimal, not a marker `markerOf` reads.
    for (const text of ["1", "01 Publish", "007 Bond", "3.5 metres", "1. Publish", "1234 Main Street"]) expect(bareNumberOf(ownRun(line(text, 72, 100, serif), 2)), text).toBeNull();
    // The number in bold, the text not: a look of its own too.
    const bold = line("2 Open the consultation.", 72, 100, serif);
    expect(bareNumberOf({ ...bold, runs: [{ ...bold.runs[0], end: 2, text: "2 ", bold: true }, { ...bold.runs[0], start: 2, text: bold.text.slice(2) }] })).toMatchObject({ value: 2 });
    // One font, the text well clear of the number: a gap alone is no evidence (review S1: "1    250.00", "1    Introduction").
    const gap = line("3 Report back in September.", 72, 100, serif);
    const moved = { ...gap, words: gap.words.map((w, i) => (i ? { ...w, x0: w.x0 + 12, x1: w.x1 + 12 } : w)) };
    expect(bareNumberOf(moved)).toBeNull();
    const stretched = { ...gap, words: gap.words.map((w, i) => ({ ...w, x0: w.x0 + 12 * i, x1: w.x1 + 12 * i })) };
    expect(bareNumberOf(stretched)).toBeNull();
    // A number in its own font before a value is a reading, not an item: no letter follows it.
    for (const text of ["1 250.00", "2 (300.00)", "3 12/01/2026"]) expect(bareNumberOf(ownRun(line(text, 72, 100, serif), 2)), text).toBeNull();
    expect(bareNumberOf(ownRun(line("3 Écrire au conseil.", 72, 100, serif), 2))).toMatchObject({ value: 3 });
    expect(bareNumberOf({ ...own, rtl: true })).toBeNull();
  });
});
