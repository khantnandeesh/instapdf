/**
 * Text a page draws more than once at one place (spec f14-pdf-to-office.md §5 "What the page model
 * now puts right for every writer"; AC-1980 to AC-1982): it is shown once only on evidence that a
 * glyph was drawn again on the same glyph, which pdf.js's operator list gives (page-graphics.ts).
 * Type set narrow, where "1100" is as wide as "10" would be, is never such evidence.
 */
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { pdfToDocx, pdfToExcel, pdfToPptx, readPdf } from "./node-read";
import { readGraphics, type FontLookup } from "./page-graphics";
import { attachScripts, mergeRepeats, nameBullets, type TextLine } from "./page-model";
import { line, tinyPdf } from "./test-model";

const { OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
const BASE = [1, 0, 0, -1, 0, 800];
const PAGE = { width: 600, height: 800 };
type Op = [number, ...unknown[]];
/** A font of 1000 units to the em, as nearly all are. */
const fonts: FontLookup = (name) => (name === "vertical" ? { vertical: true } : name === "unknown" ? null : name === "type3" ? { fontMatrix: [0.01, 0, 0, 0.01, 0, 0] } : { fontMatrix: [0.001, 0, 0, 0.001, 0, 0] });
const read = (ops: Op[]) => readGraphics({ fnArray: ops.map((o) => o[0]), argsArray: ops.map((o) => o.slice(1)) }, OPS as unknown as Record<string, number>, BASE, PAGE, fonts).overdrawn;
/** The glyphs of a string, every character `width` units wide (pdf.js gives a glyph its width in the font's units). */
const glyphs = (text: string, width = 500) => [...text].map((ch) => ({ unicode: ch, width, isSpace: ch === " " }));
/** "BT /F 10 Tf x y Td (text) Tj ET". */
const show = (text: string, x: number, y: number, o: { font?: string; size?: number; width?: number; scale?: number } = {}): Op[] => [[OPS.beginText], [OPS.setFont, o.font ?? "g_d0_f1", o.size ?? 10], ...(o.scale ? [[OPS.setHScale, o.scale] as Op] : []), [OPS.moveText, x, y], [OPS.showText, glyphs(text, o.width)], [OPS.endText]];
/** The redraws as "x,y" in display space, to a tenth of a point. */
const places = (overdrawn: number[]) => Array.from({ length: overdrawn.length / 2 }, (_, i) => `${Math.round(10 * overdrawn[2 * i]) / 10},${Math.round(10 * overdrawn[2 * i + 1]) / 10}`);

describe("where a page draws a glyph again on itself (page-graphics.ts; AC-1982)", () => {
  it("finds a string drawn twice at one place, glyph for glyph, and none in a string drawn once", () => {
    expect(read(show("1100", 72, 700))).toEqual([]);
    // 5 pt a glyph at 10 pt; y 700 is 100 from the top.
    expect(places(read([...show("10", 72, 700), ...show("10", 72, 700)]))).toEqual(["72,100", "77,100"]);
    // Three times: two redraws of each glyph. A blank is not ink.
    expect(read([...show("a b", 72, 700), ...show("a b", 72, 700), ...show("a b", 72, 700)])).toHaveLength(2 * 4);
    // A hair off (a bold made by drawing twice, a shadow) is the same place; a letter's width off is the next letter.
    expect(read([...show("10", 72, 700), ...show("10", 72.6, 700.4)])).toHaveLength(2 * 2);
    expect(read([...show("11", 72, 700), ...show("11", 77, 700)])).toHaveLength(2 * 1);
    // Another glyph at the same place is not a redraw, nor the same glyph on another line.
    expect(read([...show("10", 72, 700), ...show("23", 72, 700), ...show("10", 72, 688)])).toEqual([]);
  });

  it("never takes the next letter of narrow type for a redraw: \"ll\", a row of dots, type squeezed to half its width", () => {
    // Letters 2.2 pt wide at 10 pt, squeezed to 70% and to 50%: the next one stands 1.5 pt and 1.1 pt on.
    for (const scale of [100, 70, 50, 30]) {
      expect(read(show("llll....iiii", 72, 700, { width: 222, scale })), `${scale}%`).toEqual([]);
      expect(read(show("1100 2200 4455", 72, 700, { width: 556, scale })), `${scale}%`).toEqual([]);
    }
    // Drawn twice it is still found, squeezed or not.
    expect(read([...show("ll", 72, 700, { width: 222, scale: 70 }), ...show("ll", 72, 700, { width: 222, scale: 70 })])).toHaveLength(2 * 2);
  });

  it("follows the text state as pdf.js draws it: matrix, leading, spacing, kerning, rise, the page's own transform", () => {
    const twice = (ops: Op[]) => read([...ops, ...ops]);
    // Td moves from the line's start; T* by the leading; Tm sets the place anew.
    const lines: Op[] = [[OPS.beginText], [OPS.setFont, "f", 10], [OPS.setLeading, 12], [OPS.moveText, 72, 700], [OPS.showText, glyphs("ab")], [OPS.nextLine], [OPS.showText, glyphs("c")], [OPS.setTextMatrix, [2, 0, 0, 2, 300, 500]], [OPS.showText, glyphs("d")], [OPS.endText]];
    expect(places(twice(lines))).toEqual(["72,100", "77,100", "72,112", "300,300"]);
    // Character and word spacing and a TJ's kerning move what follows; two shows in a row go on where the first ended.
    const spaced: Op[] = [[OPS.beginText], [OPS.setFont, "f", 10], [OPS.setCharSpacing, 1], [OPS.setWordSpacing, 3], [OPS.moveText, 72, 700], [OPS.showSpacedText, [...glyphs("a b"), -200, ...glyphs("c")]], [OPS.showText, glyphs("d")], [OPS.endText]];
    expect(places(twice(spaced))).toEqual(["72,100", "87,100", "95,100", "101,100"]);
    // A rise lifts the glyph; the matrix in force (a form's, a scaled page's) places it.
    const raised: Op[] = [[OPS.save], [OPS.transform, 0.5, 0, 0, 0.5, 10, 20], [OPS.beginText], [OPS.setFont, "f", 10], [OPS.setTextRise, 4], [OPS.moveText, 100, 200], [OPS.showText, glyphs("x")], [OPS.endText], [OPS.restore]];
    expect(places(twice(raised))).toEqual(["60,678"]);
  });

  it("says nothing about text it cannot place: an unknown font, a vertical one, a glyph with no width", () => {
    for (const font of ["unknown", "vertical"]) expect(read([...show("10", 72, 700, { font }), ...show("10", 72, 700, { font })]), font).toEqual([]);
    // A font of another unit (a Type 3 font's matrix) is placed by its own matrix, not by a thousand to the em:
    // glyphs 50 units wide at 0.01 are 5 pt apart, and "11" is two letters, not one drawn twice.
    expect(read(show("1111", 72, 700, { font: "type3", width: 50 }))).toEqual([]);
    // Without a width nothing after the glyph has a place, in this show and in the next on the line.
    const broken: Op[] = [[OPS.beginText], [OPS.setFont, "f", 10], [OPS.moveText, 72, 700], [OPS.showText, [{ unicode: "1" }, ...glyphs("1")]], [OPS.showText, glyphs("11")], [OPS.endText]];
    expect(read([...broken, ...broken])).toEqual([]);
    // No font told at all (the caller gave no lookup): nothing.
    expect(readGraphics({ fnArray: show("10", 72, 700).concat(show("10", 72, 700)).map((o) => o[0]), argsArray: show("10", 72, 700).concat(show("10", 72, 700)).map((o) => o.slice(1)) }, OPS as unknown as Record<string, number>, BASE, PAGE).overdrawn).toEqual([]);
  });
});

/** A line whose every character stands `k` times in a row, in the width `squeeze` × its characters side by side: what the engine reads both for text drawn k times and for real doubled letters set narrow. */
function kFold(text: string, k: number, x: number, y: number, size = 12): TextLine {
  const once = line(text, x, y, { size });
  const folded = [...text].map((ch) => ch.repeat(k)).join("");
  const at = (i: number) => i * k;
  return { ...once, text: folded, runs: once.runs.map((r) => ({ ...r, start: at(r.start), end: at(r.end), text: folded })), words: once.words.map((w) => ({ ...w, start: at(w.start), end: at(w.end), text: folded.slice(at(w.start), at(w.end)) })) };
}
/** `n` redraws of each inked character of the line as it reads once (`text`), spread over its box on its baseline. */
const redrawn = (l: TextLine, text: string, n = 1, dy = 0): number[] => Array.from({ length: n }, () => [...text].flatMap((ch, i) => (ch.trim() ? [l.box.x0 + (i * (l.box.x1 - l.box.x0)) / text.length, l.baseline + dy] : []))).flat();

describe("text drawn again is shown once only on evidence (page-model.ts `mergeRepeats`; AC-1980)", () => {
  it("never folds doubled characters by a line's width: type set narrow stays as it reads", () => {
    // "1100" in Helvetica at 70% (`70 Tz`) and at 50%, where it is exactly as wide as "10": the engine's box cannot tell the two apart.
    for (const text of ["1100", "2200", "11", "4455", "aabb", "ssaavvee", "1100  2200", "0000"]) {
      const wide = line(text, 72, 100, { size: 12 });
      for (const squeeze of [0.7, 0.6, 0.5, 0.3]) {
        const narrow = { ...wide, box: { ...wide.box, x1: wide.box.x0 + squeeze * (wide.box.x1 - wide.box.x0) }, words: wide.words.map((w) => ({ ...w, x0: 72 + squeeze * (w.x0 - 72), x1: 72 + squeeze * (w.x1 - 72) })) };
        expect(mergeRepeats([narrow])[0].text, `${text} at ${squeeze}`).toBe(text);
        expect(mergeRepeats([narrow], [])[0], `${text} at ${squeeze}`).toBe(narrow);
      }
    }
    // The line as the engine reads "10" drawn twice, with nothing to show it was: it stays "1100".
    expect(mergeRepeats([kFold("10", 2, 72, 100)])[0].text).toBe("1100");
  });

  it("folds where the page drew each glyph again, to the number of times it drew it", () => {
    const twice = kFold("10", 2, 72, 100);
    expect(mergeRepeats([twice], redrawn(twice, "10"))[0]).toMatchObject({ text: "10", words: [{ text: "10", start: 0, end: 2 }] });
    // A redraw seen for one character only is not enough for two.
    expect(mergeRepeats([twice], redrawn(twice, "1 "))[0].text).toBe("1100");
    // Redraws on another line, or beside the line, are not this line's.
    expect(mergeRepeats([twice], redrawn(twice, "10", 1, 14))[0].text).toBe("1100");
    expect(mergeRepeats([twice], redrawn(twice, "10").map((v, i) => (i % 2 ? v : v + 200)))[0].text).toBe("1100");
    // "11110000" with one redraw of each of four glyphs is "1100" drawn twice, not "10" drawn four times;
    // with three redraws of each of two glyphs it is "10" drawn four times.
    const four = kFold("10", 4, 72, 100);
    expect(mergeRepeats([four], redrawn(four, "1100"))[0].text).toBe("1100");
    expect(mergeRepeats([four], redrawn(four, "10", 3))[0].text).toBe("10");
    // Seven of the eight redraws of a word drawn three times are enough (a glyph the two readers name differently).
    const null3 = kFold("null", 3, 72, 100);
    expect(mergeRepeats([null3], redrawn(null3, "null", 2).slice(2))[0].text).toBe("null");
    expect(mergeRepeats([null3], redrawn(null3, "null", 1))[0].text).toBe("nnnuuullllll");
    // A line that is not k-fold is never touched, whatever was redrawn on it.
    const plain = line("1100 and 2200", 72, 100);
    expect(mergeRepeats([plain], redrawn(plain, "1100 and 2200", 2))[0]).toBe(plain);
  });

  it("reads our own PDFs so: squeezed type keeps its doubled digits in Word, PowerPoint and Excel; text drawn twice shows once", async () => {
    const squeezed = tinyPdf("BT /F1 12 Tf 70 Tz 72 760 Td 14 TL (1100) Tj T* (2200) Tj T* (11) Tj T* (4455) Tj T* (Total 1100) Tj ET BT /F1 12 Tf 50 Tz 72 600 Td (aabb 1100) Tj ET");
    const want = ["1100", "2200", "11", "4455", "Total 1100", "aabb 1100"];
    for (const kind of ["word", "powerpoint", "excel"] as const) expect((await readPdf(squeezed, { kind })).model.pages[0].lines.map((l) => l.text), kind).toEqual(want);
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
    const again = (s: string, y: number, n: number) => Array.from({ length: n }, () => `BT /F1 12 Tf 72 ${y} Td (${s}) Tj ET`).join(" ");
    const inTurn = `BT /F1 12 Tf 72 700 Td [${[..."by 22"].map((ch) => `(${ch}) ${ch === " " ? 278 : 556} (${ch})`).join(" ")}] TJ ET`;
    const drawn = tinyPdf(`${again("save a link 1100", 760, 2)} ${again("three times", 730, 3)} ${inTurn} BT /F1 12 Tf 72 640 Td (plain 1100 aabb) Tj ET`);
    for (const kind of ["word", "powerpoint", "excel"] as const) expect((await readPdf(drawn, { kind })).model.pages[0].lines.map((l) => l.text), kind).toEqual(["save a link 1100", "three times", "by 22", "plain 1100 aabb"]);
    expect((await pdfToPptx(drawn)).check).toEqual({ ok: true });
  });
});

describe("the page model's passes stay quick on a page of very many lines (AC-1981)", () => {
  const LINES = 50_000;
  const timed = (work: () => void) => {
    const start = performance.now();
    work();
    return performance.now() - start;
  };

  it("mergeRepeats: 50,000 lines, all different, all the same text, and each drawn twice", () => {
    const different = Array.from({ length: LINES }, (_, i) => line(`Line ${i}`, 72 + (i % 7), 20 + i * 0.5));
    const same = Array.from({ length: LINES }, (_, i) => line("Total", 72 + (i % 50) * 9, 20 + Math.floor(i / 50) * 12));
    const doubled = different.flatMap((l) => [l, { ...l }]);
    let out: TextLine[][] = [];
    const ms = timed(() => (out = [mergeRepeats(different), mergeRepeats(same), mergeRepeats(doubled)]));
    expect(out.map((o) => o.length)).toEqual([LINES, LINES, LINES]);
    expect(out[2]).toEqual(different);
    // (12 s for the first alone before; about a second for the three now.)
    expect(ms).toBeLessThan(4000);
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
