/**
 * Text a page draws more than once at one place (spec f14-pdf-to-office.md §5 "What the page model
 * now puts right for every writer"; AC-1980 to AC-1982, AC-1999 to AC-2003): it is shown once only
 * on the page's own evidence, glyph for glyph, that it drew the same glyph on the same glyph
 * (page-graphics.ts `GlyphTrack`). What a fold takes out is such a glyph and nothing else; what it
 * leaves is the line's distinct glyph places. Type set narrow, where "1100" is as wide as "10" would
 * be, is never such evidence, and no fold ever loses a digit.
 */
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { pdfToDocx, pdfToExcel, pdfToPptx, readPdf } from "./node-read";
import { GLYPH_HIDDEN, GLYPH_SHOWN, GLYPH_TURNED, readGraphics, type FontLookup, type GlyphTrack } from "./page-graphics";
import { attachScripts, mergeRepeats, nameBullets, type TextLine } from "./page-model";
import { line, tinyPdf } from "./test-model";

const { OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
const BASE = [1, 0, 0, -1, 0, 800];
const PAGE = { width: 600, height: 800 };
type Op = [number, ...unknown[]];
/** A font of 1000 units to the em, as nearly all are. */
const fonts: FontLookup = (name) => (name === "vertical" ? { vertical: true } : name === "unknown" ? null : name === "type3" ? { fontMatrix: [0.01, 0, 0, 0.01, 0, 0] } : { fontMatrix: [0.001, 0, 0, 0.001, 0, 0] });
/** The page's glyph track: null when it drew nothing again, or could not follow all of its text. */
const read = (ops: Op[]) => readGraphics({ fnArray: ops.map((o) => o[0]), argsArray: ops.map((o) => o.slice(1)) }, OPS as unknown as Record<string, number>, BASE, PAGE, fonts).glyphs;
/** The glyphs of a string, every character `width` units wide (pdf.js gives a glyph its width in the font's units). */
const glyphs = (text: string, width = 500) => [...text].map((ch) => ({ unicode: ch, width, isSpace: ch === " " }));
type ShowOptions = { font?: string; size?: number; width?: number; scale?: number; mode?: number };
/** "BT /F 10 Tf x y Td (text) Tj ET". */
const show = (text: string, x: number, y: number, o: ShowOptions = {}): Op[] => [[OPS.beginText], [OPS.setFont, o.font ?? "g_d0_f1", o.size ?? 10], [OPS.setTextRenderingMode, o.mode ?? 0], [OPS.setHScale, o.scale ?? 100], [OPS.moveText, x, y], [OPS.showText, glyphs(text, o.width)], [OPS.endText]];
/** The drawings that lie on an earlier one, as "x,y" in display space, to a tenth of a point. */
const redrawn = (track: GlyphTrack | null) => (track ? track.place.flatMap((p, i) => (p === i ? [] : [`${Math.round(10 * track.at[2 * i]) / 10},${Math.round(10 * track.at[2 * i + 1]) / 10}`])) : []);

describe("where a page draws a glyph again on itself (page-graphics.ts; AC-1982, AC-2000)", () => {
  it("finds a string drawn twice at one place, glyph for glyph, and none in a string drawn once", () => {
    expect(read(show("1100", 72, 700))).toBeNull();
    // 5 pt a glyph at 10 pt; y 700 is 100 from the top.
    const twice = read([...show("10", 72, 700), ...show("10", 72, 700)])!;
    expect(redrawn(twice)).toEqual(["72,100", "77,100"]);
    // Every drawing is told, with its character and the first drawing at its place.
    expect(twice).toEqual({ at: [72, 100, 77, 100, 72, 100, 77, 100], ch: ["1", "0", "1", "0"], place: [0, 1, 0, 1], kind: [GLYPH_SHOWN, GLYPH_SHOWN, GLYPH_SHOWN, GLYPH_SHOWN] });
    // Three times: two redraws of each glyph, all on the first. A blank is not ink.
    const thrice = read([...show("a b", 72, 700), ...show("a b", 72, 700), ...show("a b", 72, 700)])!;
    expect(thrice.place).toEqual([0, 1, 0, 1, 0, 1]);
    // A hair off (a bold made by drawing twice, a shadow) is the same place; a letter's width off is the next letter.
    expect(redrawn(read([...show("10", 72, 700), ...show("10", 72.6, 700.4)]))).toHaveLength(2);
    expect(redrawn(read([...show("11", 72, 700), ...show("11", 77, 700)]))).toEqual(["77,100"]);
    // Another glyph at the same place is not a redraw, nor the same glyph on another line.
    expect(read([...show("10", 72, 700), ...show("23", 72, 700), ...show("10", 72, 688)])).toBeNull();
  });

  it("never takes the next letter of narrow type for a redraw: \"ll\", a row of dots, type squeezed to half its width", () => {
    // Letters 2.2 pt wide at 10 pt, squeezed to 70% and to 50%: the next one stands 1.5 pt and 1.1 pt on.
    for (const scale of [100, 70, 50, 30]) {
      expect(read(show("llll....iiii", 72, 700, { width: 222, scale })), `${scale}%`).toBeNull();
      expect(read(show("1100 2200 4455", 72, 700, { width: 556, scale })), `${scale}%`).toBeNull();
      // Shown letter by letter, and pair by pair ("ll" after "ll" stands its whole length on): still the next letters.
      const pitch = (2.22 * scale) / 100;
      expect(read([0, 1, 2, 3].flatMap((i) => show("l", 72 + i * pitch, 700, { width: 222, scale }))), `${scale}% by letter`).toBeNull();
      expect(read([0, 1, 2].flatMap((i) => show("ll", 72 + 2 * i * pitch, 700, { width: 222, scale }))), `${scale}% by pair`).toBeNull();
    }
    // Drawn twice it is still found, squeezed or not.
    expect(redrawn(read([...show("ll", 72, 700, { width: 222, scale: 70 }), ...show("ll", 72, 700, { width: 222, scale: 70 })]))).toHaveLength(2);
  });

  it("puts a whole string shown again a hair off on its first showing, narrow letters too; a lone narrow letter that far off is another letter (AC-2000)", () => {
    // "ill" at 10 pt: letters 2.2 pt wide, the copy 1.5 pt right and down (a shadow). Each letter is over half its width from its twin.
    const shadow = read([...show("ill", 72, 700, { width: 222 }), ...show("ill", 73.5, 698.5, { width: 222 })])!;
    expect(shadow.place).toEqual([0, 1, 2, 0, 1, 2]);
    // One "i" shown again 1.5 pt on is not on the first: nothing tells it from the next letter.
    expect(read([...show("i", 72, 700, { width: 222 }), ...show("i", 73.5, 700, { width: 222 })])).toBeNull();
    // Further off than a fifth of the size, or with other letters, or other distances between them: not the same string.
    expect(read([...show("ill", 72, 700, { width: 222 }), ...show("ill", 72, 697.9, { width: 222 })])).toBeNull();
    expect(read([...show("ill", 72, 700, { width: 222 }), ...show("lli", 72, 698.5, { width: 222 })])).toBeNull();
    expect(redrawn(read([...show("ill", 72, 700, { width: 222 }), ...show("ill", 73.5, 700, { width: 222, scale: 90 })]))).toEqual([]);
    // The third showing lies on the first when it is near the first, not when it is only near the second.
    expect(read([0, 1.5, 3].flatMap((d) => show("1100", 72 + d, 700, { width: 556 })))!.place).toEqual([0, 1, 2, 3, 0, 1, 2, 3, 8, 9, 10, 11]);
  });

  it("keeps text the page does not show, and turned text, apart from the rest: neither is drawn \"on\" shown text (AC-2000)", () => {
    // An invisible copy (`3 Tr`, an OCR layer) over shown text is no redraw of it.
    expect(read([...show("1100", 72, 700), ...show("1100", 72, 700, { mode: 3 })])).toBeNull();
    // Hidden text drawn twice is, among the hidden.
    const hidden = read([...show("10", 72, 700), ...show("10", 72, 700, { mode: 3 }), ...show("10", 72, 700, { mode: 3 })])!;
    expect(hidden.kind).toEqual([GLYPH_SHOWN, GLYPH_SHOWN, GLYPH_HIDDEN, GLYPH_HIDDEN, GLYPH_HIDDEN, GLYPH_HIDDEN]);
    expect(hidden.place).toEqual([0, 1, 2, 3, 2, 3]);
    // Stroked and filled (`2 Tr`) is one drawing of shown text.
    expect(read(show("1100", 72, 700, { mode: 2 }))).toBeNull();
    expect(read([...show("10", 72, 700, { mode: 2 }), ...show("10", 72, 700)])!.kind).toEqual([GLYPH_SHOWN, GLYPH_SHOWN, GLYPH_SHOWN, GLYPH_SHOWN]);
    // Text turned by a degree is of its own kind.
    const turn: Op = [OPS.transform, Math.cos(0.02), Math.sin(0.02), -Math.sin(0.02), Math.cos(0.02), 0, 0];
    const turned = read([...show("10", 72, 700), [OPS.save], turn, ...show("10", 72, 700), ...show("10", 72, 700), [OPS.restore]])!;
    expect(turned.kind).toEqual([GLYPH_SHOWN, GLYPH_SHOWN, GLYPH_TURNED, GLYPH_TURNED, GLYPH_TURNED, GLYPH_TURNED]);
    expect(turned.place).toEqual([0, 1, 2, 3, 2, 3]);
  });

  it("follows the text state as pdf.js draws it: matrix, leading, spacing, kerning, rise, the page's own transform", () => {
    const twice = (ops: Op[]) => redrawn(read([...ops, ...ops]));
    // Td moves from the line's start; T* by the leading; Tm sets the place anew.
    const lines: Op[] = [[OPS.beginText], [OPS.setFont, "f", 10], [OPS.setLeading, 12], [OPS.moveText, 72, 700], [OPS.showText, glyphs("ab")], [OPS.nextLine], [OPS.showText, glyphs("c")], [OPS.setTextMatrix, [2, 0, 0, 2, 300, 500]], [OPS.showText, glyphs("d")], [OPS.endText]];
    expect(twice(lines)).toEqual(["72,100", "77,100", "72,112", "300,300"]);
    // Character and word spacing and a TJ's kerning move what follows; two shows in a row go on where the first ended.
    const spaced: Op[] = [[OPS.beginText], [OPS.setFont, "f", 10], [OPS.setCharSpacing, 1], [OPS.setWordSpacing, 3], [OPS.moveText, 72, 700], [OPS.showSpacedText, [...glyphs("a b"), -200, ...glyphs("c")]], [OPS.showText, glyphs("d")], [OPS.endText]];
    expect(twice(spaced)).toEqual(["72,100", "87,100", "95,100", "101,100"]);
    // A rise lifts the glyph; the matrix in force (a form's, a scaled page's) places it.
    const raised: Op[] = [[OPS.save], [OPS.transform, 0.5, 0, 0, 0.5, 10, 20], [OPS.beginText], [OPS.setFont, "f", 10], [OPS.setTextRise, 4], [OPS.moveText, 100, 200], [OPS.showText, glyphs("x")], [OPS.endText], [OPS.restore]];
    expect(twice(raised)).toEqual(["60,678"]);
    // The rendering mode is part of the graphics state: `Q` brings back the one before.
    const state: Op[] = [[OPS.save], [OPS.setTextRenderingMode, 3], [OPS.restore], ...show("x", 72, 700).filter((o) => o[0] !== OPS.setTextRenderingMode)];
    expect(read([...state, ...state])!.kind).toEqual([GLYPH_SHOWN, GLYPH_SHOWN]);
  });

  it("says nothing at all about a page with text it cannot place: an unknown font, a vertical one, a glyph with no width (AC-2000)", () => {
    const again = [...show("10", 72, 600), ...show("10", 72, 600)];
    expect(redrawn(read(again))).toHaveLength(2);
    // Such text anywhere on the page, and the page gives no evidence, for the text it could follow either.
    for (const font of ["unknown", "vertical"]) expect(read([...again, ...show("10", 72, 700, { font }), ...show("10", 72, 700, { font })]), font).toBeNull();
    // A font of another unit (a Type 3 font's matrix) is placed by its own matrix, not by a thousand to the em:
    // glyphs 50 units wide at 0.01 are 5 pt apart, and "11" is two letters, not one drawn twice.
    expect(read(show("1111", 72, 700, { font: "type3", width: 50 }))).toBeNull();
    expect(redrawn(read([...show("11", 72, 700, { font: "type3", width: 50 }), ...show("11", 72, 700, { font: "type3", width: 50 })]))).toEqual(["72,100", "77,100"]);
    // Without a width nothing after the glyph has a place, in this show and in the next on the line.
    const broken: Op[] = [[OPS.beginText], [OPS.setFont, "f", 10], [OPS.moveText, 72, 700], [OPS.showText, [{ unicode: "1" }, ...glyphs("1")]], [OPS.showText, glyphs("11")], [OPS.endText]];
    expect(read([...again, ...broken])).toBeNull();
    // A glyph with no advance (an accent on its letter) is counted, and is a redraw only as part of its string shown again.
    const accent = (x: number): Op[] => [[OPS.beginText], [OPS.setFont, "f", 10], [OPS.moveText, x, 700], [OPS.showText, [...glyphs("e"), { unicode: "́", width: 0 }]], [OPS.endText]];
    expect(read([...accent(72), ...accent(72)])!.place).toEqual([0, 1, 0, 1]);
    const lone = (x: number): Op[] => [[OPS.beginText], [OPS.setFont, "f", 10], [OPS.moveText, x, 700], [OPS.showText, [{ unicode: "́", width: 0 }]], [OPS.endText]];
    expect(read([...again, ...lone(72), ...lone(72)])!.place).toEqual([0, 1, 0, 1, 4, 5]);
    // No font told at all (the caller gave no lookup): nothing.
    expect(readGraphics({ fnArray: again.map((o) => o[0]), argsArray: again.map((o) => o.slice(1)) }, OPS as unknown as Record<string, number>, BASE, PAGE).glyphs).toBeNull();
  });
});

/** A line as the model has it for `text` at `x` on the baseline `y` (from the top), every character half its size wide. */
const lineAt = (text: string, x: number, y: number, size = 12) => line(text, x, y, { size, advance: 0.5 });
/** The same text as the page draws it there: every glyph half the size wide, `dx` right and `dy` down. */
const drawAt = (text: string, x: number, y: number, o: ShowOptions & { dx?: number; dy?: number } = {}) => show(text, x + (o.dx ?? 0), 800 - y - (o.dy ?? 0), { size: 12, ...o });
/** A line whose every character stands `k` times in a row, in the width of the text once: what the engine reads both for text drawn k times and for real doubled letters set narrow. */
function kFold(text: string, k: number, x: number, y: number, size = 12): TextLine {
  const once = lineAt(text, x, y, size);
  const folded = [...text].map((ch) => ch.repeat(k)).join("");
  const at = (i: number) => i * k;
  return { ...once, text: folded, runs: once.runs.map((r) => ({ ...r, start: at(r.start), end: at(r.end), text: folded })), words: once.words.map((w) => ({ ...w, start: at(w.start), end: at(w.end), text: folded.slice(at(w.start), at(w.end)) })) };
}
const times = <T,>(n: number, of: T[]): T[] => Array.from({ length: n }, () => of).flat();

describe("text drawn again is shown once only on the page's evidence (page-model.ts `mergeRepeats`; AC-1980, AC-1999)", () => {
  it("never folds doubled characters by a line's width: type set narrow stays as it reads", () => {
    // "1100" in Helvetica at 70% (`70 Tz`) and at 50%, where it is exactly as wide as "10": the engine's box cannot tell the two apart.
    for (const text of ["1100", "2200", "11", "4455", "aabb", "ssaavvee", "1100  2200", "0000"]) {
      const wide = line(text, 72, 100, { size: 12 });
      for (const squeeze of [0.7, 0.6, 0.5, 0.3]) {
        const narrow = { ...wide, box: { ...wide.box, x1: wide.box.x0 + squeeze * (wide.box.x1 - wide.box.x0) }, words: wide.words.map((w) => ({ ...w, x0: 72 + squeeze * (w.x0 - 72), x1: 72 + squeeze * (w.x1 - 72) })) };
        expect(mergeRepeats([narrow])[0], `${text} at ${squeeze}`).toBe(narrow);
        expect(mergeRepeats([narrow], null)[0], `${text} at ${squeeze}`).toBe(narrow);
        // Text drawn again elsewhere on the page says nothing about this line.
        expect(mergeRepeats([narrow], read(times(2, drawAt("10", 72, 300))))[0], `${text} at ${squeeze}`).toBe(narrow);
      }
    }
    // The line as the engine reads "10" drawn twice, with nothing to show it was: it stays "1100".
    expect(mergeRepeats([kFold("10", 2, 72, 100)])[0].text).toBe("1100");
  });

  it("folds where the page drew each glyph again, to the number of times it drew it: that number is counted, never chosen", () => {
    const twice = kFold("10", 2, 72, 100);
    expect(mergeRepeats([twice], read(times(2, drawAt("10", 72, 100))))[0]).toMatchObject({ text: "10", words: [{ text: "10", start: 0, end: 2 }] });
    // "11110000" over four places is "1100" drawn twice; over two it is "10" drawn four times.
    const four = kFold("10", 4, 72, 100);
    expect(mergeRepeats([{ ...kFold("1100", 2, 72, 100) }], read(times(2, drawAt("1100", 72, 100))))[0].text).toBe("1100");
    expect(mergeRepeats([four], read(times(4, drawAt("10", 72, 100))))[0].text).toBe("10");
    // One repeated character: "111111" is "111" drawn twice, or "11" drawn three times, or "1" six times, as the page drew it.
    for (const [once, k] of [["111", 2], ["11", 3], ["1", 6], ["000", 2], ["555", 2], ["...", 2], ["1", 2]] as const) {
      expect(mergeRepeats([kFold(once, k, 72, 100)], read(times(k, drawAt(once, 72, 100))))[0].text, `${once} × ${k}`).toBe(once);
    }
    // A bold or an outline made by drawing again a hair off, on the baseline or beside it.
    const outline = [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5], [0, 0]].flatMap(([dx, dy]) => drawAt("1100", 72, 100, { dx, dy }));
    expect(mergeRepeats([kFold("1100", 5, 71.5, 100)], read(outline))[0].text).toBe("1100");
    expect(mergeRepeats([kFold("111", 2, 72, 100)], read([...drawAt("111", 72, 100), ...drawAt("111", 72, 100, { dx: 0.3 })]))[0].text).toBe("111");
  });

  it("leaves a line as it reads when the drawing does not account for every one of its glyphs", () => {
    const twice = kFold("10", 2, 72, 100);
    const stays = (track: GlyphTrack | null, why: string, l: TextLine = twice) => expect(mergeRepeats([l], track)[0], why).toBe(l);
    // One glyph drawn again and the other not; one drawing too many in the line's region; one too few.
    stays(read([...drawAt("10", 72, 100), ...drawAt("1", 72, 100)]), "one of two");
    stays(read([...times(2, drawAt("10", 72, 100)), ...drawAt("x", 74, 100)]), "one more");
    stays(read(times(3, drawAt("10", 72, 100))), "a third drawing the text does not read");
    // Redraws on another line, or beside the line, are not this line's.
    stays(read(times(2, drawAt("10", 72, 114))), "another baseline");
    stays(read(times(2, drawAt("10", 272, 100))), "beside");
    // Other characters at its place; the same characters the other way round.
    stays(read(times(2, drawAt("20", 72, 100))), "other glyphs");
    stays(read(times(2, drawAt("01", 72, 100))), "other order");
    // Places drawn an unequal number of times: "1" twice and "0" three times is not the text twice.
    stays(read([...times(2, drawAt("10", 72, 100)), ...drawAt("0", 78, 100)]), "unequal", { ...twice, text: "11000" });
    stays(read([...drawAt("10", 72, 100), ...times(2, drawAt("1", 72, 100))]), "unequal, as many drawings as the line reads");
    // Text of another kind at its place: an invisible layer, turned text.
    stays(read(times(2, drawAt("10", 72, 100, { mode: 3 }))), "hidden glyphs");
    stays(read(times(2, drawAt("10", 72, 100))), "hidden line", { ...twice, hidden: true });
    stays(read(times(2, drawAt("10", 72, 100))), "turned", { ...twice, turn: 90 });
    stays(read(times(2, drawAt("10", 72, 100))), "right to left", { ...twice, rtl: true });
    // A line that is not k-fold is never touched, whatever was redrawn on it.
    const plain = lineAt("1100 and 2200", 72, 100);
    stays(read(times(3, drawAt("1100 and 2200", 72, 100))), "not k-fold", plain);
    // No slack: of the eight redraws of a word drawn three times, seven are not enough.
    const null3 = kFold("null", 3, 72, 100);
    expect(mergeRepeats([null3], read(times(3, drawAt("null", 72, 100))))[0].text).toBe("null");
    stays(read([...times(2, drawAt("null", 72, 100)), ...drawAt("ull", 78, 100)]), "seven of eight", null3);
  });

  it("takes a line's glyphs from its own baselines only, and gives up where two sets of baselines could be the line", () => {
    // A copy the engine cut off as a line of its own, a point below four on one baseline (Keynote's shadows): four and one, each read once, the copy left out.
    const five = read([...times(4, drawAt("or", 72, 100)), ...drawAt("or", 72, 100, { dy: 1 })]);
    const four = kFold("or", 4, 72, 100);
    const one = lineAt("or", 72, 101);
    expect(mergeRepeats([four, one], five).map((l) => l.text)).toEqual(["or"]);
    expect(mergeRepeats([one, four], five).map((l) => l.text)).toEqual(["or"]);
    // "1100" between a copy of "10" half a point above and one half a point below: two of the three baselines hold four glyphs either way. No fold.
    const between = read([-0.5, 0, 0.5].flatMap((dy) => drawAt("10", 72, 100, { dy })));
    const twice = kFold("10", 2, 72, 100);
    expect(mergeRepeats([twice], between)[0]).toBe(twice);
    // With the third copy as a line of its own next to it, the first two cannot be told from the last two either.
    expect(mergeRepeats([twice, lineAt("10", 72, 100.5)], between).map((l) => l.text)).toEqual(["1100", "10"]);
  });

  it("leaves out a line drawn again on a line before it, on the same evidence, and keeps the look of the one on top (AC-2001)", () => {
    const grey = { ...lineAt("Agenda 11", 73.5, 101.5), runs: lineAt("Agenda 11", 73.5, 101.5).runs.map((r) => ({ ...r, color: "999999" })) };
    const black = lineAt("Agenda 11", 72, 100);
    const below = lineAt("Agenda 11", 72, 300);
    // A grey shadow a point and a half off, then the text in black: the engine reads two lines.
    const shadow = read([...drawAt("Agenda 11", 73.5, 101.5), ...drawAt("Agenda 11", 72, 100), ...drawAt("Agenda 11", 72, 300)]);
    expect(mergeRepeats([black, grey, below], shadow)).toEqual([black, below]);
    expect(mergeRepeats([grey, black, below], shadow)).toEqual([black, below]);
    // Without the page's word for it, two lines that read the same at nearly one place are two lines.
    expect(mergeRepeats([black, grey, below])).toEqual([black, grey, below]);
    // Nor are two lines further apart than a fifth of their size, whatever else the page drew twice.
    const far = lineAt("Agenda 11", 72, 103);
    expect(mergeRepeats([black, far], read([...drawAt("Agenda 11", 72, 100), ...drawAt("Agenda 11", 72, 103), ...times(2, drawAt("x", 400, 300))]))).toEqual([black, far]);
    // The copy doubled on its own baseline, over the shadow: once.
    const bold = kFold("Agenda 11", 2, 72, 100);
    const both = read([...drawAt("Agenda 11", 73.5, 101.5), ...drawAt("Agenda 11", 72, 100), ...drawAt("Agenda 11", 72.3, 100)]);
    expect(mergeRepeats([{ ...bold, box: { ...bold.box, x1: bold.box.x1 + 0.3 } }, grey], both).map((l) => l.text)).toEqual(["Agenda 11"]);
    // A hidden copy on shown text is not that text again: both stay.
    const hidden = { ...black, hidden: true };
    expect(mergeRepeats([black, hidden], read([...drawAt("Agenda 11", 72, 100), ...times(2, drawAt("Agenda 11", 72, 100, { mode: 3 }))]))).toEqual([black, hidden]);
  });

  it("folds a line's words and runs with it, and a blank the engine put between two words once", () => {
    const once = lineAt("save a link", 72, 100);
    // Blanks drawn (and doubled) with the text, and blanks the engine set once where the page moved on.
    for (const blank of [2, 1]) {
      const text = "ssaavvee" + " ".repeat(blank) + "aa" + " ".repeat(blank) + "lliinnkk";
      const starts = [0, 8 + blank, 10 + 2 * blank];
      const drawn: TextLine = { ...once, text, runs: [{ ...once.runs[0], start: 0, end: text.length, text }], words: once.words.map((w, i) => ({ ...w, start: starts[i], end: starts[i] + 2 * w.text.length, text: [...w.text].map((ch) => ch + ch).join("") })) };
      const [merged] = mergeRepeats([drawn], read(times(2, drawAt("save a link", 72, 100))));
      expect(merged.text).toBe("save a link");
      expect(merged.words.map((w) => [w.text, w.start, w.end])).toEqual([["save", 0, 4], ["a", 5, 6], ["link", 7, 11]]);
      expect(merged.runs).toEqual([{ ...once.runs[0], start: 0, end: 11, text: "save a link" }]);
    }
    // Of the drawings of a character the last one is on top: its look is the one kept.
    const two = kFold("10", 2, 72, 100);
    const looks: TextLine = { ...two, runs: [0, 1, 2, 3].map((i) => ({ ...two.runs[0], start: i, end: i + 1, text: two.text[i], bold: i % 2 === 1 })) };
    expect(mergeRepeats([looks], read(times(2, drawAt("10", 72, 100))))[0].runs.map((r) => [r.text, r.bold, r.start, r.end])).toEqual([["1", true, 0, 1], ["0", true, 1, 2]]);
  });
});

/** "BT /F1 12 Tf x y Td (text) Tj ET" in a page's content, with operators before the place (`3 Tr`, `70 Tz`). */
const bt = (text: string, x: number, y: number, o: { before?: string; font?: string; size?: number } = {}) => `BT /${o.font ?? "F1"} ${o.size ?? 12} Tf ${o.before ?? ""} ${x} ${y} Td (${text}) Tj ET`;
/** The text again `n` times in all, each `d` points right of the one before, and as far down when `down`. */
const again = (text: string, x: number, y: number, n: number, d = 0, down = false) => Array.from({ length: n }, (_, i) => bt(text, x + i * d, down ? y - i * d : y)).join(" ");
/** A grey copy `d` points right and down, then the text in black. */
const shadowed = (text: string, x: number, y: number, d = 1.5) => `0.6 g ${bt(text, x + d, y - d)} 0 g ${bt(text, x, y)}`;
/** The five drawings of an outlined text: half a point left, right, up and down, then the text itself. */
const outlined = (text: string, x: number, y: number) => [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5], [0, 0]].map(([dx, dy]) => bt(text, x + dx, y + dy)).join(" ");
const KINDS = ["word", "powerpoint", "excel"] as const;
/** The lines the three tools read from a page, with "[hidden]" on text the page does not show: the same for all three. */
async function linesOf(content: string, form?: string): Promise<string[]> {
  const read = await Promise.all(KINDS.map(async (kind) => (await readPdf(tinyPdf(content, form), { kind })).model.pages[0].lines.map((l) => l.text + (l.hidden ? " [hidden]" : ""))));
  expect(read[1]).toEqual(read[0]);
  expect(read[2]).toEqual(read[0]);
  return read[0];
}

describe("whole PDFs through the engine and pdf.js: no drawing again ever costs a digit (AC-1980, AC-1999, AC-2001)", () => {
  it("squeezed type keeps its doubled digits in Word, PowerPoint and Excel; text drawn twice shows once", async () => {
    const squeezed = tinyPdf("BT /F1 12 Tf 70 Tz 72 760 Td 14 TL (1100) Tj T* (2200) Tj T* (11) Tj T* (4455) Tj T* (Total 1100) Tj ET BT /F1 12 Tf 50 Tz 72 600 Td (aabb 1100) Tj ET");
    const want = ["1100", "2200", "11", "4455", "Total 1100", "aabb 1100"];
    for (const kind of KINDS) expect((await readPdf(squeezed, { kind })).model.pages[0].lines.map((l) => l.text), kind).toEqual(want);
    const text = (bytes: Uint8Array, part: RegExp) => Object.entries(unzipSync(bytes)).filter(([name]) => part.test(name)).map(([, data]) => strFromU8(data).replace(/<[^>]+>/g, " ")).join(" ");
    const docx = await pdfToDocx(squeezed, "exact");
    const pptx = await pdfToPptx(squeezed);
    expect(docx.check).toEqual({ ok: true });
    expect(pptx.check).toEqual({ ok: true });
    for (const [got, name] of [[text(docx.bytes, /^word\/document\.xml$/), "docx"], [text(pptx.bytes, /^ppt\/slides\/slide1\.xml$/), "pptx"]] as const) for (const w of ["1100", "2200", "4455"]) expect(got, `${name} ${w}`).toContain(w);
    const sheet = await pdfToExcel(squeezed, { content: "page", sheets: "one", format: "csv" });
    expect(sheet.check).toEqual({ ok: true });
    expect(new TextDecoder().decode(sheet.bytes).replace(/^﻿/, "").trim().split("\r\n")).toEqual(["1100", "2200", "11", "4455", "Total 1100", "", "aabb 1100"]);

    // A line drawn twice at one origin, one drawn three times, and one whose glyphs are each drawn twice in turn.
    const inTurn = (s: string, y: number) => `BT /F1 12 Tf 72 ${y} Td [${[...s].map((ch) => `(${ch}) ${ch === " " ? 278 : 556} (${ch})`).join(" ")}] TJ ET`;
    const drawn = `${again("save a link 1100", 72, 760, 2)} ${again("three times", 72, 730, 3)} ${inTurn("by 22", 700)} ${inTurn("111", 670)} BT /F1 12 Tf 72 640 Td (plain 1100 aabb) Tj ET`;
    expect(await linesOf(drawn)).toEqual(["save a link 1100", "three times", "by 22", "111", "plain 1100 aabb"]);
    expect((await pdfToPptx(tinyPdf(drawn))).check).toEqual({ ok: true });
  });

  it("one repeated character drawn again keeps every one: \"111\" twice is \"111\", \"11\" three times is \"11\" (AC-1999)", async () => {
    const rows: [content: string, want: string][] = [
      [again("111", 72, 760, 2), "111"],
      [again("111", 72, 730, 2, 0.3), "111"],
      [again("000", 72, 700, 2), "000"],
      [again("555", 72, 670, 2), "555"],
      [again("...", 72, 640, 2), "..."],
      [again("11", 72, 610, 3), "11"],
      [again("1", 72, 580, 2), "1"],
      [again("111111", 72, 550, 3), "111111"],
      // In a row with other text, as a table's cell.
      [`${bt("Total", 72, 520)} ${again("000", 300, 520, 2)}`, "Total|000"],
    ];
    expect(await linesOf(rows.map((r) => r[0]).join(" "))).toEqual(rows.flatMap((r) => r[1].split("|")));
  });

  it("a shadow or an outline the engine reads as lines of its own leaves the text once and whole (AC-2001)", async () => {
    const rows: [content: string, want: string][] = [
      [shadowed("1100", 72, 760), "1100"],
      [shadowed("2200", 72, 730), "2200"],
      [shadowed("3355", 72, 700), "3355"],
      [shadowed("111", 72, 670), "111"],
      [shadowed("1100", 72, 640, 2), "1100"],
      [outlined("1100", 72, 610), "1100"],
      [outlined("111", 72, 580), "111"],
      // Narrow letters, each further from its shadow than from the next letter's edge.
      [shadowed("ill will 11", 72, 550), "ill will 11"],
      // A title with a 3 pt shadow at 28 pt (one line to the engine), and a slide number.
      [`0.6 g ${bt("Q3 2200", 103, 497, { size: 28 })} 0 g ${bt("Q3 2200", 100, 500, { size: 28 })}`, "Q3 2200"],
      [shadowed("11", 500, 40), "11"],
    ];
    expect(await linesOf(rows.map((r) => r[0]).join(" "))).toEqual(rows.map((r) => r[1]));
    // The text on top is the one kept: black, not the shadow's grey.
    const page = (await readPdf(tinyPdf(shadowed("1100", 72, 760)))).model.pages[0];
    expect(page.lines.map((l) => [l.text, l.runs[0].color])).toEqual([["1100", "000000"]]);

    // As a table: every cell shadowed, and every cell made bold by a second drawing 0.3 pt on.
    const cells: [string, number, number][] = [["Year", 72, 760], ["Count", 300, 760], ["2019", 72, 740], ["1100", 300, 740], ["2020", 72, 720], ["2200", 300, 720], ["2021", 72, 700], ["3355", 300, 700], ["Units", 72, 680], ["111", 300, 680], ["Open", 72, 660], ["000", 300, 660]];
    const csv = async (content: string) => {
      const sheet = await pdfToExcel(tinyPdf(content), { content: "page", sheets: "one", format: "csv" });
      expect(sheet.check).toEqual({ ok: true });
      return new TextDecoder().decode(sheet.bytes).replace(/^﻿/, "").trim().split("\r\n");
    };
    const want = ["Year,Count", "2019,1100", "2020,2200", "2021,3355", "Units,111", "Open,000"];
    expect(await csv(cells.map(([s, x, y]) => shadowed(s, x, y)).join(" "))).toEqual(want);
    expect(await csv(cells.map(([s, x, y]) => again(s, x, y, 2, 0.3)).join(" "))).toEqual(want);
    for (const content of [cells.map(([s, x, y]) => shadowed(s, x, y)).join(" "), cells.map(([s, x, y]) => again(s, x, y, 2, 0.3)).join(" ")]) {
      expect((await pdfToDocx(tinyPdf(content), "flow")).check).toEqual({ ok: true });
      expect((await pdfToPptx(tinyPdf(content))).check).toEqual({ ok: true });
    }
  });

  it("an invisible copy on shown text (an OCR layer) is not the text drawn twice: both stay whole (AC-2000)", async () => {
    const hidden = (text: string, x: number, y: number) => `q ${bt(text, x, y, { before: "3 Tr" })} Q`;
    expect(await linesOf(`${bt("1100", 72, 760)} ${hidden("1100", 72, 760)}`)).toEqual(["1100", "1100 [hidden]"]);
    expect(await linesOf(`${bt("Total 1100", 72, 760)} ${hidden("Total 1100", 72, 760)}`)).toEqual(["Total 1100", "Total 1100 [hidden]"]);
    // Shown text drawn twice under the layer is read once; the layer drawn twice is read once.
    expect(await linesOf(`${again("1100", 72, 760, 2)} ${hidden("1100", 72, 760)}`)).toEqual(["1100", "1100 [hidden]"]);
    expect(await linesOf(`${bt("1100", 72, 760)} ${hidden("1100", 72, 760)} ${hidden("1100", 72, 760)}`)).toEqual(["1100", "1100 [hidden]"]);
    // A table with the layer on every cell: the sheet has the shown text, every digit.
    const cells: [string, number, number][] = [["Year", 72, 760], ["Count", 300, 760], ["2019", 72, 740], ["1100", 300, 740], ["2020", 72, 720], ["3355", 300, 720]];
    const sheet = await pdfToExcel(tinyPdf(cells.map(([s, x, y]) => `${bt(s, x, y)} ${hidden(s, x, y)}`).join(" ")), { content: "page", sheets: "one", format: "csv" });
    expect(sheet.check).toEqual({ ok: true });
    expect(new TextDecoder().decode(sheet.bytes).replace(/^﻿/, "").trim().split("\r\n")).toEqual(["Year,Count", "2019,1100", "2020,3355"]);
  });

  it("what the page really drew twice at one place is read once: a form used twice, two fonts, two sizes, a clipped copy", async () => {
    const form = bt("1100", 72, 700);
    // The same form twice at one place; again 40 pt lower (two texts); once, with the same text drawn on it by the page.
    expect(await linesOf("/X1 Do /X1 Do", form)).toEqual(["1100"]);
    expect(await linesOf("/X1 Do q 1 0 0 1 0 -40 cm /X1 Do Q", form)).toEqual(["1100", "1100"]);
    expect(await linesOf(`/X1 Do ${bt("1100", 72, 700)}`, form)).toEqual(["1100"]);
    // Regular and bold at one place; 12 pt and 12.1 pt at one place.
    expect(await linesOf(`${bt("1100", 72, 760)} ${bt("1100", 72, 760, { font: "F2" })}`, form)).toEqual(["1100"]);
    expect(await linesOf(`${bt("1100", 72, 760)} ${bt("1100", 72, 760, { size: 12.1 })}`)).toEqual(["1100"]);
    // A copy cut away by a clip is still a drawing of the same glyphs.
    expect(await linesOf(`${bt("1100", 72, 760)} q 0 0 10 10 re W n ${bt("1100", 72, 760)} Q`)).toEqual(["1100"]);
    // Stroked and filled (`2 Tr`) is one drawing.
    expect(await linesOf(`q ${bt("1100", 72, 760, { before: "2 Tr" })} Q`)).toEqual(["1100"]);
    // A bold made by drawing the line again 0.3 pt on reads once, with every digit.
    expect(await linesOf(`${again("Total 1100", 72, 760, 2, 0.3)} ${again("2200 11 000", 72, 730, 2, 0.3)}`)).toEqual(["Total 1100", "2200 11 000"]);
  });

  it("what only looks like it stays as it reads: \"ll\", dot leaders, type at 30% of its width, other text at the same place", async () => {
    expect(await linesOf(`${bt("llll all ill", 72, 760)} ${bt("Chapter ........ 11", 72, 730)} ${bt("1100 llll .... 0000", 72, 700, { before: "30 Tz" })}`)).toEqual(["llll all ill", "Chapter ........ 11", "1100 llll .... 0000"]);
    // "1100" with "11" drawn on its first two digits, and with an "x" drawn twice between its digits: not the line twice. Every glyph is kept.
    expect(await linesOf(`${bt("1100", 72, 760)} ${bt("11", 72, 760)}`)).toEqual(["111100"]);
    expect(await linesOf(`${bt("1100", 72, 760)} ${again("x", 80, 760, 2)}`)).toEqual(["11xx00"]);
    // Two fonts whose letters do not stand at the same places ("Total" in regular and in bold): the letters part, and the line stays doubled.
    const [both] = await linesOf(`${bt("Total 1100", 72, 760)} ${bt("Total 1100", 72, 760, { font: "F2" })}`, "");
    expect(both.replace(/\s/g, "")).toBe("TToottaall11110000");
  });

  it("any digits, drawn once, twice or three times, on the spot or 0.3, 1.5 or 2 pt off: never a shorter text, and one text where the drawings lie on each other (AC-1999)", async () => {
    // (A small generator with a fixed seed: the same strings every run.)
    let seed = 0x2f6e2b1;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const digits = () => {
      const length = 1 + Math.floor(random() * 12);
      // One digit over and over, runs of one digit, or any digits.
      const shape = Math.floor(random() * 3);
      const one = String(Math.floor(random() * 10));
      let s = "";
      while (s.length < length) s += shape === 0 ? one : shape === 1 ? String(Math.floor(random() * 10)).repeat(1 + Math.floor(random() * 4)) : String(Math.floor(random() * 10));
      return s.slice(0, length);
    };
    type Case = { text: string; n: number; d: number; down: boolean; x: number; y: number };
    const cases: Case[] = [];
    for (const n of [1, 2, 3]) for (const d of [0, 0.3, 1.5, 2]) for (const down of [false, true]) for (let k = 0; k < 6; k++) cases.push({ text: digits(), n, d, down, x: 0, y: 0 });
    // The longest run of one digit, and the shortest text, in every way of drawing.
    for (const text of ["111111111111", "1", "11", "000", "1100"]) for (const n of [2, 3]) for (const d of [0, 0.3, 1.5, 2]) for (const down of [false, true]) cases.push({ text, n, d, down, x: 0, y: 0 });
    // Helvetica's digits are 0.556 of the size wide; a drawing lies on the first within a fifth of the size (2.4 pt at 12 pt).
    const SAME = 2.4;
    const stutter = (text: string, n: number) => [...text].map((ch) => ch.repeat(n)).join("");
    const PER_PAGE = 46;
    for (let from = 0; from < cases.length; from += PER_PAGE) {
      const page = cases.slice(from, from + PER_PAGE);
      page.forEach((c, i) => {
        c.x = 72 + (i % 2) * 260;
        c.y = 780 - Math.floor(i / 2) * 32;
      });
      const lines = (await readPdf(tinyPdf(page.map((c) => again(c.text, c.x, c.y, c.n, c.d, c.down)).join(" ")))).model.pages[0].lines;
      for (const c of page) {
        const got = lines.filter((l) => Math.abs(l.box.x0 - c.x) < 20 && l.baseline > 842 - c.y - 8 && l.baseline < 842 - c.y + 8).map((l) => l.text);
        const name = `"${c.text}" × ${c.n}, ${c.d} pt ${c.down ? "right and down" : "right"}`;
        // Never shorter, never another value: each line read is the text, or the text with every glyph the page drew.
        for (const t of got) expect([1, 2, 3].map((n) => stutter(c.text, n)), name).toContain(t);
        // Every drawing within reach of the first lies on it, and the text is read once. Further off, the drawings
        // that do not lie on the first stay: as characters of the line where they share its baseline, as a line of their own below it.
        const on = Array.from({ length: c.n }, (_, i) => i * c.d).filter((off) => off <= SAME).length;
        const apart = c.n - on;
        const sameLine = !c.down || (c.n - 1) * c.d <= 1.44;
        expect(got, name).toEqual(apart === 0 ? [c.text] : sameLine ? [stutter(c.text, c.n)] : [c.text, ...Array.from({ length: apart }, () => c.text)]);
      }
    }
  });
});

describe("the page model's passes stay quick on a page of very many lines (AC-1981)", () => {
  const LINES = 50_000;
  const timed = (work: () => void) => {
    const start = performance.now();
    work();
    return performance.now() - start;
  };

  it("mergeRepeats: 50,000 lines, all different, all the same text, and each with a shadow the engine read as a line", () => {
    const different = Array.from({ length: LINES }, (_, i) => lineAt(`Line ${i}`, 72 + (i % 7), 20 + i * 12));
    const same = Array.from({ length: LINES }, (_, i) => lineAt("Total", 72 + (i % 50) * 40, 20 + Math.floor(i / 50) * 12));
    // (A page's glyphs are followed up to 400,000: 20,000 of the lines have a shadow.)
    const some = different.slice(0, 20_000);
    const shadowed = some.flatMap((l) => [l, lineAt(l.text, l.box.x0 + 1.5, l.baseline + 1.5)]);
    // (The shadow is drawn first, the line on it.)
    const track = read(shadowed.toReversed().flatMap((l) => drawAt(l.text, l.box.x0, l.baseline)))!;
    expect(track.ch).toHaveLength(2 * some.reduce((n, l) => n + l.text.length - 1, 0));
    let out: TextLine[][] = [];
    const ms = timed(() => (out = [mergeRepeats(different, track), mergeRepeats(same, track), mergeRepeats(shadowed, track)]));
    expect(out.map((o) => o.length)).toEqual([LINES, LINES, some.length]);
    expect(out[2]).toEqual(some);
    // (12 s for the first alone at one time; about a second for the three now.)
    expect(ms).toBeLessThan(4000);
  });

  it("mergeRepeats: 20,000 lines over a row of 100,000 redraws are counted by halving, not walked (AC-2002)", () => {
    // 50,000 places along one baseline, each drawn three times, and 20,000 lines of every length on it.
    const row = "x".repeat(1000);
    const track = read(Array.from({ length: 50 }, (_, i) => times(3, show(row, i * 5000, 700))).flat())!;
    expect(track.place.filter((p, i) => p !== i)).toHaveLength(100_000);
    const lines = Array.from({ length: 20_000 }, (_, i) => {
      const l = kFold("xx", 3, (i % 50) * 5000, 100, 10);
      return { ...l, box: { ...l.box, x1: l.box.x0 + 5 + (i % 400) * 12 } };
    });
    let out: TextLine[] = [];
    const ms = timed(() => (out = mergeRepeats(lines, track)));
    // (2.6 s when every line walked its row.) The 50 lines whose region holds their own two places and no more are read once,
    // and being the same line drawn at one place, are one line; the others stay as they read.
    expect(out).toHaveLength(lines.length - 49);
    expect(out.filter((l) => l.text === "xx")).toHaveLength(1);
    expect(out.filter((l) => l.text === "xxxxxx")).toHaveLength(lines.length - 50);
    expect(ms).toBeLessThan(1000);
  });

  it("nameBullets: 50,000 unmapped bullets at one place down the page", () => {
    const bullets = Array.from({ length: LINES }, (_, i) => line("�", 72, 20 + i * 12, { size: 12 }));
    let out: TextLine[] = [];
    const ms = timed(() => (out = nameBullets(bullets)));
    expect(out.every((l) => l.text === "•")).toBe(true);
    expect(ms).toBeLessThan(2000);
  });

  it("attachScripts: 20,000 close-set lines under one large heading", () => {
    // One 200 pt line made every small line a candidate for every other (its reach was the page's largest size): 105 s.
    const small = Array.from({ length: 20_000 }, (_, i) => line(`Entry ${i} of the list`, 72 + (i % 4) * 130, 300 + Math.floor(i / 4) * 2, { size: 6, paragraph: i }));
    const heading = line("Contents", 72, 200, { size: 200, paragraph: -1 });
    const base = line("x", 1200, 250, { size: 12, paragraph: -2 });
    const exponent = line("2", base.box.x1 + 0.2, 245, { size: 7, paragraph: -3 });
    let out: TextLine[] = [];
    const ms = timed(() => (out = attachScripts([heading, base, exponent, ...small])));
    // The exponent is still attached; the list's lines are left as they are.
    expect(out).toHaveLength(20_002);
    expect(out.find((l) => l.text === "x2")?.runs[1]).toMatchObject({ vert: "super", text: "2" });
    expect(ms).toBeLessThan(4000);
  });
});
