import { describe, expect, it } from "vitest";
import { exactBoxes, paraPieces, paragraphsOf, structureDocument, type Para } from "./structure";
import { line, model, page } from "./test-model";

const paras = (blocks: { kind: string }[]) => blocks.filter((b): b is Para => b.kind === "para");
const textOf = (p: Para) => paraPieces(p).map((x) => `${x.tab ? "\t" : ""}${x.text}`).join("");

/** A column of justified lines from `x` to `right`, one paragraph, 12 pt apart: the longest line fills the measure, the others are stretched to it, the last is left short. */
const column = (texts: string[], x: number, right: number, y: number, paragraph: number) => {
  const advance = (right - x) / (Math.max(...texts.map((t) => t.length)) * 10);
  return texts.map((t, i) => line(t, x, y + 12 * i, { paragraph, advance, ...(i < texts.length - 1 ? { right } : {}) }));
};

describe("flowing text structure (spec f14-pdf-to-office.md §3 step 2; AC-1906)", () => {
  it("reads a two-column page down the first column, then the second (AC-1906)", () => {
    const left = column(["alpha begins a paragraph that is set in a narrow", "column of a page and wraps on to the next line", "and alpha ends."], 72, 280, 200, 1);
    const left2 = column(["beta begins a paragraph that is set in a narrow", "column of a page and wraps on to the next line", "and beta ends."], 72, 280, 250, 2);
    const right = column(["gamma begins a paragraph that is set in a narrow", "column of a page and wraps on to the next line", "and gamma ends."], 310, 520, 200, 3);
    const right2 = column(["delta begins a paragraph that is set in a narrow", "column of a page and wraps on to the next line", "and delta ends."], 310, 520, 250, 4);
    const title = line("A title across both columns", 150, 120, { size: 20, bold: true, paragraph: 0 });
    // Drawn in an order that is not the reading order.
    const s = structureDocument(model([page([right2[0], ...left, title, ...right, ...left2, ...right2.slice(1)])]));
    expect(paras(s.blocks).map((p) => textOf(p).split(" ")[0])).toEqual(["A", "alpha", "beta", "gamma", "delta"]);
  });

  it("makes one paragraph of wrapped lines and separate ones of short lines (AC-1906)", () => {
    const wrapped = column(["The first line of a paragraph runs to the edge", "and its second line does as well, wrapping on", "to a short last line."], 72, 520, 100, 0);
    const address = [line("Ms Priya Raman", 72, 200, { paragraph: 1 }), line("Flat 7, Weaver's Court", 72, 212, { paragraph: 1 }), line("Leeds LS2 9JT", 72, 224, { paragraph: 1 })];
    const got = paragraphsOf([...wrapped, ...address], { x0: 72, x1: 520 });
    expect(got.map((p) => p.lines.length)).toEqual([3, 1, 1, 1]);
    expect(textOf(got[0])).toBe("The first line of a paragraph runs to the edge and its second line does as well, wrapping on to a short last line.");
    expect(got[0].align).toBe("both");
  });

  it("joins a word hyphenated at the line end without a blank", () => {
    const [p] = paragraphsOf(column(["a line that ends in the middle of a hyphen-", "ated word and goes on to the end of line", "then stops."], 72, 300, 100, 0), { x0: 72, x1: 300 });
    expect(textOf(p)).toContain("hyphen-ated word");
  });

  it("marks centred, right-aligned and justified paragraphs (AC-1906)", () => {
    const frame = { x0: 72, x1: 522 };
    const centred = line("A centred heading", 0, 100, { paragraph: 0 });
    const w = centred.box.x1 - centred.box.x0;
    const c = line("A centred heading", 297 - w / 2, 100, { paragraph: 0 });
    const r = line("3 March 2026", 522 - 60, 130, { paragraph: 1 });
    const l = line("Dear reader,", 72, 160, { paragraph: 2 });
    const j = column(["Justified text fills its measure on every line", "but the last one, which is as long as its words", "are."], 72, 522, 190, 3);
    expect(paragraphsOf([c, r, l, ...j], frame).map((p) => p.align)).toEqual(["center", "right", "left", "both"]);
  });

  it("calls a paragraph justified though its first line is set in, or its lines start a hair apart; right-aligned only when ragged on the left (AC-1906)", () => {
    const frame = { x0: 72, x1: 322 };
    const texts = ["as a paper sets its paragraphs, the first line", "set in by a quad and every line but the last one", "filling the measure from the left edge to the right", "and so on."];
    // First line indented 12 pt, as TeX does.
    const indented = column(texts, 72, 322, 100, 0);
    indented[0] = line(texts[0], 84, 100, { paragraph: 0, right: 322 });
    expect(paragraphsOf(indented, frame).map((p) => [p.align, Math.round(p.firstLine)])).toEqual([["both", 12]]);
    // Every line full, the lines starting up to 2 pt apart (a slanted first letter, a bracket): justified, not right-aligned.
    const hair = [0, 1.8, 0.4, 1.6].map((dx, i) => line(texts[i === 3 ? 2 : i], 72 + dx, 200 + 12 * i, { paragraph: 1, right: 322 }));
    expect(paragraphsOf(hair, frame).map((p) => p.align)).toEqual(["both"]);
    // Ragged on the left by whole words, flush on the right: right-aligned.
    const ragged = ["12 Mill Lane", "York", "3 March 2026"].map((t, i) => {
      const l = line(t, 0, 300 + 12 * i, { paragraph: 2 });
      return line(t, 322 - (l.box.x1 - l.box.x0), 300 + 12 * i, { paragraph: 2 });
    });
    expect(paragraphsOf(ragged, frame).every((p) => p.align === "right")).toBe(true);
    // An address block: a long first line, then two that start within a few points of each other.
    const address = ["Northfield Housing Co-operative", "14 Canal Street", "Leeds LS1 4AB"].map((t, i) => {
      const l = line(t, 0, 400 + 12 * i, { paragraph: 3, family: "Liberation Serif" });
      return line(t, 322 - (l.box.x1 - l.box.x0), 400 + 12 * i, { paragraph: 3, family: "Liberation Serif" });
    });
    expect(Math.abs(address[1].box.x0 - address[2].box.x0)).toBeLessThan(6);
    expect(exactBoxes(page(address)).map((b) => b.align)).toEqual(["right"]);
  });

  it("makes bulleted and numbered lists, and leaves a lone number alone (AC-1906)", () => {
    const lines = [
      line("What to bring", 72, 100, { paragraph: 0 }),
      line("• Sturdy shoes", 90, 120, { paragraph: 1 }),
      line("• A water bottle", 90, 132, { paragraph: 1 }),
      line("How it runs", 72, 160, { paragraph: 2 }),
      line("1. Sign in at the shed.", 90, 180, { paragraph: 3 }),
      line("2. Join the briefing.", 90, 192, { paragraph: 3 }),
      line("3. Clean your tools.", 90, 204, { paragraph: 3 }),
      line("7. A line that only starts with a number.", 72, 240, { paragraph: 4 }),
    ];
    const s = structureDocument(model([page(lines)]));
    const got = paras(s.blocks);
    expect(got.map((p) => p.list?.kind ?? "-")).toEqual(["-", "bullet", "bullet", "-", "number", "number", "number", "-"]);
    expect(got[1].list!.list).toBe(got[2].list!.list);
    expect(got[4].list!.list).not.toBe(got[1].list!.list);
    expect(got[4].list!.marker).toMatchObject({ value: 1, format: "decimal", wrap: "." });
    // Word draws the marker: it is not in the paragraph's text. The lone "7." stays.
    expect(paraPieces(got[1], s.markers).map((x) => x.text).join("")).toBe("Sturdy shoes");
    expect(paraPieces(got[5], s.markers).map((x) => x.text).join("")).toBe("Join the briefing.");
    expect(paraPieces(got[7], s.markers).map((x) => x.text).join("")).toBe("7. A line that only starts with a number.");
  });

  it("makes the largest text a heading, by size (AC-1906)", () => {
    const body = (y: number, paragraph: number) => column(["Body text that runs on for a line or two of words", "and then a little more of it to make a paragraph", "of three lines."], 72, 520, y, paragraph);
    const s = structureDocument(model([page([line("The title", 72, 80, { size: 22, paragraph: 0 }), ...body(110, 1), line("A section", 72, 170, { size: 14, paragraph: 2 }), ...body(195, 3)])]));
    expect(paras(s.blocks).map((p) => p.heading ?? 0)).toEqual([1, 0, 2, 0]);
    expect(s.bodySize).toBe(10);
  });

  it("joins lines side by side on one baseline with a tab", () => {
    const [p] = paragraphsOf([line("Name:", 72, 100), line("Ann Lee", 200, 100)], { x0: 72, x1: 520 });
    expect(textOf(p)).toBe("Name:\tAnn Lee");
    expect(p.tabs).toEqual([128]);
  });

  describe("a running line with the page's number in it (AC-2007)", () => {
    /** A deck's slide: its own text, and a footer of three lines on one baseline, the slide's number in the middle one. */
    const slide = (n: number, number: string) => page([line(`Slide ${n} says something of its own.`, 72, 200, { paragraph: 1 }), line("Fei-Fei Li & Justin Johnson", 72, 800, { size: 9, paragraph: 2 }), line(number, 270, 800, { size: 9, paragraph: 3 }), line("April 6, 2017", 460, 800, { size: 9, paragraph: 4 })]);
    const flowed = (s: ReturnType<typeof structureDocument>) => paras(s.blocks).map(textOf);

    it("is a page field wherever it stands in its row, not the first page's number on every page", () => {
      const s = structureDocument(model([1, 2, 3, 4].map((n) => slide(n, `Lecture 2 - ${n}`))));
      expect(s.footer).toHaveLength(1);
      expect(paraPieces(s.footer[0]).map((x) => [x.text, !!x.field, !!x.tab])).toEqual([["Fei-Fei Li & Justin Johnson", false, false], ["Lecture 2 - ", false, true], ["1", true, false], ["April 6, 2017", false, true]]);
      // The "2" of "Lecture 2" is the same on every page: it is not the field.
      expect([...s.footer[0].pageFields!.values()]).toEqual([{ start: 12, end: 13 }]);
      expect(flowed(s)).toEqual([1, 2, 3, 4].map((n) => `Slide ${n} says something of its own.`));
      // Two numbered lines in one row (the number left and right) are two fields.
      const both = structureDocument(model([1, 2, 3].map((n) => page([line(`Body ${n} of the page.`, 72, 200, { paragraph: 1 }), line(`Page ${n}`, 72, 800, { size: 9, paragraph: 2 }), line(`${n}`, 500, 800, { size: 9, paragraph: 3 })]))));
      expect(paraPieces(both.footer[0]).map((x) => [x.text, !!x.field])).toEqual([["Page ", false], ["1", true], ["1", true]]);
    });

    it("stays each page's own text when its number does not go with the pages: no page shows another page's number", () => {
      // The number skips (2, 4, 6, 8), or two numbers change, or it is the same but for one page.
      for (const number of [(n: number) => `Lecture 2 - ${2 * n}`, (n: number) => `Lecture ${n} - ${n}`, (n: number) => `Lecture 2 - ${n === 3 ? 7 : n}`]) {
        const s = structureDocument(model([1, 2, 3, 4].map((n) => slide(n, number(n)))));
        expect(s.footer.map(textOf)).toEqual(["Fei-Fei Li & Justin Johnson\tApril 6, 2017"]);
        expect(s.footer[0].pageFields).toBeUndefined();
        expect(flowed(s)).toEqual([1, 2, 3, 4].flatMap((n) => [`Slide ${n} says something of its own.`, number(n)]));
        expect([...s.furniture].some((l) => l.text.startsWith("Lecture"))).toBe(false);
      }
      // A line with a number that never changes runs as it is.
      const same = structureDocument(model([1, 2, 3, 4].map((n) => slide(n, "Lecture 2"))));
      expect(same.footer.map(textOf)).toEqual(["Fei-Fei Li & Justin Johnson\tLecture 2\tApril 6, 2017"]);
    });

    it("counts from the number the PDF's first page has, where that is not 1", () => {
      const from = (first: number) => structureDocument(model([0, 1, 2, 3].map((i) => slide(i + 1, `Page ${first + i}`))));
      expect(from(1).pageStart).toBeUndefined();
      expect(from(5).pageStart).toBe(5);
      expect(paraPieces(from(5).footer[0]).filter((x) => x.field).map((x) => x.text)).toEqual(["5"]);
      // A cover that is page 0. Word cannot start below that: a number that first shows on the third page as 1 stays in the pages' text.
      expect(from(0).pageStart).toBe(0);
      const late = structureDocument(model([0, 1, 2, 3, 4, 5].map((i) => slide(i + 1, i < 2 ? "" : `Page ${i - 1}`).lines.filter((l) => l.text)).map((lines) => page(lines))));
      expect(late.footer.map(textOf)).toEqual(["Fei-Fei Li & Justin Johnson\tApril 6, 2017"]);
      expect(flowed(late).filter((t) => t.startsWith("Page"))).toEqual(["Page 1", "Page 2", "Page 3", "Page 4"]);
      // Two page numbers that count from different numbers: the first runs, the other stays text.
      const two = structureDocument(model([1, 2, 3].map((n) => page([line(`Body ${n} of the page.`, 72, 200, { paragraph: 1 }), line(`Page ${n}`, 72, 800, { size: 9, paragraph: 2 }), line(`Sheet ${n + 10}`, 400, 800, { size: 9, paragraph: 3 })]))));
      expect(two.footer.map(textOf)).toEqual(["Page 1"]);
      expect(flowed(two).filter((t) => t.startsWith("Sheet"))).toEqual(["Sheet 11", "Sheet 12", "Sheet 13"]);
    });
  });

  it("moves headers, footers and page numbers repeated on three pages out of the flow, once (AC-1910)", () => {
    const pages = [1, 2, 3].map((n) =>
      page([line("Riverside Gazette", 72, 40, { size: 9, paragraph: 0 }), line(`Body of page ${n} with its own words.`, 72, 200, { paragraph: 1 }), line(`Page ${n} of 3`, 270, 800, { size: 9, paragraph: 2 })]),
    );
    const s = structureDocument(model(pages));
    expect(s.header.map(textOf)).toEqual(["Riverside Gazette"]);
    expect(s.footer).toHaveLength(1);
    expect([...s.footer[0].pageFields!.values()]).toEqual([{ start: 5, end: 6 }]);
    expect(s.pageStart).toBeUndefined();
    expect(paraPieces(s.footer[0]).map((x) => [x.text, !!x.field])).toEqual([["Page ", false], ["1", true], [" of 3", false]]);
    expect(paras(s.blocks).map(textOf)).toEqual([1, 2, 3].map((n) => `Body of page ${n} with its own words.`));
    expect(s.furniture.size).toBe(6);
    // Two pages are not enough to call text a running header.
    expect(structureDocument(model(pages.slice(0, 2))).header).toHaveLength(0);
  });

  it("leaves a repeated line in the flow where its pages show nothing else: no section would hold it as a header (AC-1998)", () => {
    // Every page is its number and nothing more.
    const bare = structureDocument(model([1, 2, 3].map((n) => page([line(`Page ${n}`, 72, 82)]))));
    expect(bare.header).toHaveLength(0);
    expect(bare.furniture.size).toBe(0);
    expect(paras(bare.blocks).map(textOf)).toEqual(["Page 1", "Page 2", "Page 3"]);
    // Three pages of text, then three that only say "Back n" at the top: the line starts on a page with nothing to flow.
    const text = (n: number) => line(`Front ${n} has words of its own in the middle of the page.`, 72, 300);
    const mixed = structureDocument(model([...[1, 2, 3].map((n) => page([text(n)])), ...[3, 2, 1].map((n) => page([line(`Back ${n}`, 60, 80)]))]));
    expect(mixed.header).toHaveLength(0);
    expect(paras(mixed.blocks).map(textOf).slice(3)).toEqual(["Back 3", "Back 2", "Back 1"]);
    // With something under it on a later page, the same line runs: the section that page starts holds it.
    const under = structureDocument(model([page([line("Annex 1", 60, 80)]), page([line("Annex 2", 60, 80)]), page([line("Annex 3", 60, 80), text(3)])]));
    expect(under.header.map(textOf)).toEqual(["Annex 1"]);
    expect(under.sections.map((x) => (x.kind === "flow" ? x.header.map(textOf) : []))).toEqual([["Annex 1"]]);
    expect(paras(under.blocks).map(textOf)).toEqual(["Front 3 has words of its own in the middle of the page."]);
  });

  it("carries a paragraph over a page end and breaks the page after one that stopped short (spec §1)", () => {
    const full = Array.from({ length: 50 }, (_, i) => line("words that fill the measure of the line right out", 72, 100 + 13 * i, { paragraph: 0, right: 300 }));
    const rest = [line("and the paragraph ends on the next page.", 72, 100, { paragraph: 0 }), line("A short page.", 72, 130, { paragraph: 1 })];
    const third = [line("Chapter two", 72, 100, { size: 18, paragraph: 0 })];
    const s = structureDocument(model([page(full), page(rest), page(third)]));
    const got = paras(s.blocks);
    expect(got).toHaveLength(3);
    expect(got[0].lines).toHaveLength(51);
    expect(got.map((p) => !!p.pageBreak)).toEqual([false, false, true]);
  });
});

describe("exact boxes (spec f14-pdf-to-office.md §3 step 3; AC-1905)", () => {
  it("places each paragraph's box so its first baseline and left edge are the PDF's (AC-1905)", () => {
    const lines = [...column(["A justified paragraph of three lines in all", "whose lines are twelve points apart on page", "and end."], 72, 400, 100, 0), line("A single line elsewhere", 300, 300, { size: 14, paragraph: 1, family: "Liberation Serif" })];
    const boxes = exactBoxes(page(lines));
    expect(boxes).toHaveLength(2);
    const [a, b] = boxes;
    expect(a.lines).toHaveLength(3);
    expect(a.pitch).toBeCloseTo(12, 5);
    expect(a.align).toBe("both");
    expect(a.box.x0).toBeCloseTo(72, 5);
    // The box's top is one line height above the baseline, less the font's descent (Liberation Sans: 0.212 em).
    expect(a.box.y0 + a.pitch - 0.212 * 10).toBeCloseTo(100, 5);
    expect(b.box.x0).toBeCloseTo(300, 5);
    expect(b.box.y0 + b.pitch - 0.216 * 14).toBeCloseTo(300, 5);
    expect(b.box.x1).toBeGreaterThan(b.lines[0].box.x1);
  });

  it("gives lines that share no edge or step a box each, and leaves hidden text out (AC-1905)", () => {
    const boxes = exactBoxes(page([line("One", 72, 100, { paragraph: 0 }), line("Two is set in", 130, 112, { paragraph: 0 }), line("Three, further", 95, 124, { paragraph: 0 }), line("An OCR layer", 72, 300, { paragraph: 1, hidden: true })]));
    expect(boxes.map((b) => b.lines.map((l) => l.text))).toEqual([["One"], ["Two is set in"], ["Three, further"]]);
  });

  it("keeps a right-to-left line's right edge (AC-1909)", () => {
    const [box] = exactBoxes(page([line("مرحبا بالعالم", 400, 100, { rtl: true })]));
    expect(box.align).toBe("right");
    expect(box.rtl).toBe(true);
    expect(box.box.x1).toBeCloseTo(box.lines[0].box.x1, 5);
  });
});
