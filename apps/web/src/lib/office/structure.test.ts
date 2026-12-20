import { describe, expect, it } from "vitest";
import { checkDocx } from "./check";
import { writeDocx } from "./docx";
import type { TextLine } from "./page-model";
import { exactBoxes, paraPieces, paragraphsOf, structureDocument, type Para, type TableBlock } from "./structure";
import { h, line, model, openDocx, page, statement, STATEMENT_HEAD, v } from "./test-model";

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

/** A marker drawn as a line of its own in another font, with a box of no width (reportlab's bullets). */
const mark = (text: string, x: number, y: number, paragraph: number): TextLine => {
  const l = line(text, x, y, { family: "Arial", size: 12, paragraph });
  return { ...l, box: { ...l.box, x1: x }, words: l.words.map((w) => ({ ...w, x1: x })) };
};
/** A line whose first `n` characters are a run in Arial: a bare number set in its own font. */
const ownRun = (l: TextLine, n: number): TextLine => ({ ...l, runs: [{ ...l.runs[0], end: n, text: l.text.slice(0, n), family: "Arial" }, { ...l.runs[0], start: n, text: l.text.slice(n) }] });
const serif = { family: "Times New Roman", size: 12 };
const kinds = (s: ReturnType<typeof structureDocument>) => paras(s.blocks).map((p) => p.list?.kind ?? "-");

describe("lists whose markers the page draws apart (spec §3 step 2; AC-1906; key checks D1)", () => {
  /** The page of the report: a body paragraph, three bullets beside their items (one wraps), three items numbered with a bare number in another font. */
  const report = () => {
    const body = column(["The board supplied treated water during the year and", "losses in the network fell for the third year running", "in the eastern districts."], 76.9, 518.4, 200, 0);
    const bullets = [mark("•", 76.9, 386.5, 3), mark("•", 76.9, 407.5, 5), mark("•", 76.9, 428.5, 7)];
    const items = [
      line("Approve the capital plan of 12.5 million for 2026.", 94.9, 385.5, { ...serif, paragraph: 4 }),
      line("Agree the new tariff bands from 1 July 2026.", 94.9, 406.5, { ...serif, paragraph: 6 }),
      line("Note the audit report and its three recommendations, which the management accepts in full and", 94.9, 427.5, { ...serif, paragraph: 8, right: 518.4 }),
      line("will carry out before the end of the second quarter.", 94.9, 442.5, { ...serif, paragraph: 8 }),
    ];
    const numbered = ["1 Publish the review.", "2 Open the consultation on tariffs.", "3 Report back in September."].map((t, i) => ownRun(line(t, 76.9, 494.5 + 21 * i, { ...serif, paragraph: 10 + i }), 2));
    const heading = line("Next steps", 76.9, 472.5, { size: 14, bold: true, paragraph: 9 });
    return { body, bullets, items, numbered, heading, lines: [...body, bullets[0], items[0], bullets[1], items[1], bullets[2], items[2], items[3], heading, ...numbered] };
  };

  it("makes list paragraphs of bullets drawn beside their items and of items numbered with a bare number in its own font", () => {
    const r = report();
    const doc = model([page(r.lines)]);
    const s = structureDocument(doc);
    const got = paras(s.blocks);
    expect(kinds(s)).toEqual(["-", "bullet", "bullet", "bullet", "-", "number", "number", "number"]);
    // No paragraph is a marker alone, and none is centred or tabbed.
    expect(got.map(textOf).filter((t) => t.trim() === "•")).toEqual([]);
    expect(got.every((p) => p.align !== "center" && p.tabs.length === 0)).toBe(true);
    expect(s.blocks.every((b) => b.kind === "para")).toBe(true);
    // One list of bullets, one of numbers; the wrapped item is one paragraph of two lines, hung from its marker.
    expect(new Set(got.slice(1, 4).map((p) => p.list!.list)).size).toBe(1);
    expect(new Set(got.slice(5).map((p) => p.list!.list)).size).toBe(1);
    expect(got[3].lines).toHaveLength(2);
    expect(got[3]).toMatchObject({ firstLine: -18, indent: 18 });
    expect(got[5].list!.marker).toMatchObject({ value: 1, format: "decimal", wrap: "" });
    // Word draws the marker: the text is the item's alone, as the PDF has it.
    const text = (p: Para) => paraPieces(p, s.markers).map((x) => `${x.tab ? "\t" : ""}${x.text}`).join("");
    expect(text(got[1])).toBe("Approve the capital plan of 12.5 million for 2026.");
    expect(text(got[3])).toBe("Note the audit report and its three recommendations, which the management accepts in full and will carry out before the end of the second quarter.");
    expect(got.slice(5).map(text)).toEqual(["Publish the review.", "Open the consultation on tariffs.", "Report back in September."]);
    // The marker lines of the page are named as markers, whole: the read-back counts on it.
    for (const b of r.bullets) expect(s.markers.get(b)).toBe(1);
    for (const n of r.numbered) expect(s.markers.get(n)).toBe(2);
    // The page's own lines are untouched (exact layout and the slide writer place them as they are).
    expect(doc.pages[0].lines).toEqual(r.lines);
    expect(exactBoxes(doc.pages[0]).flatMap((b) => b.lines).filter((l) => l.text === "•")).toHaveLength(3);
    // The document reads back as the PDF's text, with numbered paragraphs and a number format that writes "1", not "1.".
    const made = writeDocx(doc, "flow", s);
    expect(checkDocx(made.bytes, doc, "flow", made.structure)).toEqual({ ok: true });
  });

  it("does not keep a page as it is for the gap between a marker and its item", () => {
    // Enough text to be judged (300 characters and more), most of it in list items with their markers 30 pt off.
    const items = Array.from({ length: 12 }, (_, i) => [mark("•", 72, 100 + 20 * i, 2 * i), line(`Item ${i + 1} of the list says what is to be done next.`, 102, 100 + 20 * i, { ...serif, paragraph: 2 * i + 1 })]).flat();
    const s = structureDocument(model([page(items)]));
    expect(s.kept.size).toBe(0);
    expect(kinds(s)).toEqual(Array.from({ length: 12 }, () => "bullet"));
  });

  it("leaves numbers alone without the evidence: one font, a list that does not start at 1, a gap in the count, another place, rows", () => {
    const at = (texts: string[], own: boolean, x = 72) => texts.map((t, i) => (own ? ownRun(line(t, x, 100 + 21 * i, { ...serif, paragraph: i }), t.indexOf(" ") + 1) : line(t, x, 100 + 21 * i, { ...serif, paragraph: i })));
    const plain = (lines: TextLine[]) => {
      const s = structureDocument(model([page(lines)]));
      expect(kinds(s).filter((k) => k !== "-")).toEqual([]);
      expect(s.markers.size).toBe(0);
      // Every word of the page is still in its paragraph's text.
      expect(paras(s.blocks).map((p) => paraPieces(p, s.markers).map((x) => x.text).join("")).join("\n")).toBe(lines.map((l) => l.text).join("\n"));
    };
    // Sentences that start with numbers, in the text's own font.
    plain(at(["1 person spoke for the plan.", "2 people spoke against it.", "3 people said nothing at all."], false));
    plain(at(["2024 was the driest year on record.", "2025 was wetter than the year before."], true));
    // Numbers in their own font that do not count up from 1.
    plain(at(["3 Report back in September.", "4 Close the consultation."], true));
    plain(at(["1 Publish the review.", "3 Report back in September."], true));
    plain(at(["1 Publish the review."], true));
    // A paragraph between them: not items that follow one another.
    const apart = at(["1 Publish the review.", "A sentence of its own in between.", "2 Open the consultation."], true);
    plain([apart[0], line(apart[1].text, 72, apart[1].baseline, { ...serif, paragraph: 1 }), apart[2]]);
    // The second starts elsewhere.
    const moved = at(["1 Publish the review.", "2 Open the consultation."], true);
    plain([moved[0], ownRun(line(moved[1].text, 120, moved[1].baseline, { ...serif, paragraph: 1 }), 2)]);
    // A gap after the number is no evidence: a row of readings and a line of a contents list stand clear of their numbers too (review S1).
    const gapped = (text: string, y: number, paragraph: number) => {
      const l = line(text, 76, y, { ...serif, paragraph });
      const cut = text.indexOf(" ") + 1;
      return { ...l, box: { ...l.box, x1: l.box.x1 + 30 }, words: l.words.map((w) => (w.start >= cut ? { ...w, x0: w.x0 + 30, x1: w.x1 + 30 } : w)) };
    };
    for (const texts of [["1 250.00", "2 300.00", "3 410.00"], ["1 Introduction", "2 Methods", "3 Results"]]) {
      const s = structureDocument(model([page(texts.map((t, i) => gapped(t, 134 + 20 * i, i)))]));
      expect(kinds(s), texts[0]).toEqual(["-", "-", "-"]);
      expect(s.markers.size).toBe(0);
      expect(paras(s.blocks).map((p) => paraPieces(p, s.markers).map((x) => `${x.tab ? "\t" : ""}${x.text}`).join("")), texts[0]).toEqual(texts.map((t) => t.replace(" ", "\t")));
    }
    // A number in a font of its own before a value is a reading with its number, not an item: an item's text has a letter.
    plain(at(["1 250.00", "2 300.00", "3 410.00"], true));
    // The existing rule still holds beside the new one: "1." and "2." need no evidence.
    const dotted = structureDocument(model([page(at(["1. Publish the review.", "2. Open the consultation."], false))]));
    expect(kinds(dotted)).toEqual(["number", "number"]);
    expect(paras(dotted.blocks)[0].list!.marker.wrap).toBe(".");
  });

  it("keeps a table's rows that start with numbers as rows", () => {
    const row = (n: number, name: string, amount: string, y: number) => [ownRun(line(`${n} ${name}`, 72, y, serif), 2), line(amount, 300, y, serif)];
    const s = structureDocument(model([page([...row(1, "Apples", "4.50", 100), ...row(2, "Pears", "3.20", 118), ...row(3, "Plums", "5.10", 136)])]));
    expect(s.blocks.map((b) => b.kind)).toEqual(["table"]);
    expect(s.markers.size).toBe(0);
    // Two rows are no table: lines side by side, joined with a tab, and no list.
    const two = structureDocument(model([page([...row(1, "Apples", "4.50", 100), ...row(2, "Pears", "3.20", 118)])]));
    expect(kinds(two)).toEqual(["-", "-"]);
    expect(paras(two.blocks).map(textOf)).toEqual(["1 Apples\t4.50", "2 Pears\t3.20"]);
  });
});

describe("a table that goes on over pages (spec §3 step 2, §6 \"Tables found well\"; AC-1907; key checks D2)", () => {
  const HEAD = STATEMENT_HEAD;
  const tables = (s: ReturnType<typeof structureDocument>) => s.blocks.filter((b): b is TableBlock => b.kind === "table");
  const rowText = (t: TableBlock, r: number) => t.table.cells.filter((c) => c.row === r).sort((a, b) => a.col - b.col).map((c) => c.lines.map((l) => l.text).join(" "));

  it("is one table with every row once, its header row in it and said again by Word, not by the document", () => {
    const doc = model([statement(1, 38), statement(2, 38), statement(3, 38)]);
    const s = structureDocument(doc);
    expect(s.blocks.map((b) => b.kind)).toEqual(["table"]);
    const [t] = tables(s);
    // Four columns, the header row and 3 × 38 rows; the rows follow each other down the table.
    expect(t.table.cols).toHaveLength(5);
    expect(t.table.rows).toHaveLength(1 + 114 + 1);
    expect(t.header).toBe(1);
    expect(rowText(t, 0)).toEqual(HEAD);
    expect(rowText(t, 1)).toEqual(["15/01/2026", "0187973100", "Transfer in", "100.50"]);
    expect(rowText(t, 38)).toEqual(["16/01/2026", "0187973137", "Utility bill", "137.50"]);
    expect(rowText(t, 39)).toEqual(["20/01/2026", "0187973200", "Cash machine", "200.50"]);
    expect(rowText(t, 114)).toEqual(["26/01/2026", "0187973337", "Standing order", "337.50"]);
    expect(t.table.rows.every((y, r) => r === 0 || y > t.table.rows[r - 1])).toBe(true);
    expect(new Set(t.table.cells.map((c) => `${c.row}:${c.col}`)).size).toBe(t.table.cells.length);
    expect(t.cells).toHaveLength(t.table.cells.length);
    expect(t.lift).toHaveLength(115);
    // No row is the header a second time, no page break stands in the table, and nothing is left beside it.
    expect(t.table.cells.filter((c) => c.lines.some((l) => l.text === "Date"))).toHaveLength(1);
    expect(s.blocks.some((b) => b.pageBreak)).toBe(false);
    // The header rows of pages 2 and 3 are left to Word: two rows of four cells, named as repeats (the running lines are the 3 × 2 at the top of the page).
    expect(s.furniture.size).toBe(6);
    expect(s.repeats.map((row) => row.map((cell) => cell.map((l) => l.text).join(" ")))).toEqual([HEAD, HEAD]);
    expect(s.repeats.flat(2).every((l) => !doc.pages[0].lines.includes(l))).toBe(true);
    expect(s.header.map(textOf)).toEqual(["Account statement\tPage 1 of 3"]);
    // Written and read back: the table's first row is marked to repeat, and the text is the PDF's.
    const made = writeDocx(doc, "flow", s);
    expect(checkDocx(made.bytes, doc, "flow", made.structure)).toEqual({ ok: true });
  });

  it("stays a table a page where joining is not sound: a page that stopped short, text between, other columns", () => {
    // The first page's table ends half way down: what follows on the next page starts anew.
    const short = structureDocument(model([statement(1, 12), statement(2, 38), statement(3, 38)]));
    expect(tables(short).map((t) => t.table.rows.length - 1)).toEqual([13, 77]);
    expect(tables(short).map((t) => t.header)).toEqual([undefined, 1]);
    expect(tables(short)[1].pageBreak).toBe(true);
    // A line of text under the table on its page: the table ended there.
    const note = line("Balance carried forward to the next page of this statement.", 56.7, 790, { size: 9 });
    const noted = structureDocument(model([statement(1, 38, [note]), statement(2, 38), statement(3, 38)]));
    expect(tables(noted).map((t) => t.table.rows.length - 1)).toEqual([39, 77]);
    // Another table altogether on the next page (two columns elsewhere on the page) is not its continuation.
    const other = page([...Array.from({ length: 38 }, (_, r) => [line(`Name ${r}`, 300, 124.7 + 17 * r, { size: 9 }), line(`${r}.00`, 500, 124.7 + 17 * r, { size: 9 })]).flat()]);
    const unlike = structureDocument(model([statement(1, 38), other, statement(3, 38)]));
    expect(tables(unlike)).toHaveLength(3);
    expect(tables(unlike).every((t) => t.header === undefined)).toBe(true);
  });

  it("leaves nothing out where the next page does not say the header again", () => {
    // The next page starts with other rows: nothing is said again, nothing is left out.
    const plainPage = (n: number) => {
      const p = statement(n, 39);
      return { ...p, lines: p.lines.filter((l) => !HEAD.includes(l.text)).map((l) => (l.baseline > 110 ? { ...l, baseline: l.baseline - 17, origin: [l.origin[0], l.origin[1] - 17] as [number, number], box: { ...l.box, y0: l.box.y0 - 17, y1: l.box.y1 - 17 } } : l)) };
    };
    const doc = model([statement(1, 38), plainPage(2), plainPage(3)]);
    const s = structureDocument(doc);
    const [t] = tables(s);
    expect(tables(s)).toHaveLength(1);
    expect(t.header).toBe(0);
    expect(t.table.rows.length - 1).toBe(39 + 39 + 39);
    expect(s.furniture.size).toBe(6);
    const made = writeDocx(doc, "flow", s);
    expect(checkDocx(made.bytes, doc, "flow", made.structure)).toEqual({ ok: true });
  });
});

describe("a drawn table stays the table it draws (review M1, M2)", () => {
  const f = { family: "Times New Roman", size: 10 };
  const table = (s: ReturnType<typeof structureDocument>) => s.blocks.filter((b): b is TableBlock => b.kind === "table");
  const rowsOf = (t: TableBlock) => Array.from({ length: t.table.rows.length - 1 }, (_, r) => Array.from({ length: t.table.cols.length - 1 }, (_, c) => t.table.cells.find((x) => x.row === r && x.col === c)?.lines.map((l) => l.text).join(" ") ?? ""));

  it("keeps a grid whose row has two cells of six lines each: one bordered table, each long cell one paragraph", () => {
    const xs = [72, 220, 370, 520];
    const ys = [100, 120, 200, 220];
    const rules = [...ys.map((y) => h(y, 72, 520)), ...xs.map((x) => v(x, 100, 220))];
    const lines = [line("Risk", 76, 114, f), line("Mitigation", 224, 114, f), line("Owner", 374, 114, f)];
    for (let i = 0; i < 6; i++) lines.push(line(`Supplier delay line ${i} of it`, 76, 132 + 12 * i, { ...f, paragraph: 3 }), line(`Hold stock for weeks ${i} more`, 224, 132 + 12 * i, { ...f, paragraph: 4 }));
    lines.push(line("Operations", 374, 132, f), line("Cost", 76, 214, f), line("Low", 224, 214, f), line("Finance", 374, 214, f));
    const doc = model([page(lines, { rules })]);
    const s = structureDocument(doc);
    expect(s.blocks.map((b) => b.kind)).toEqual(["table"]);
    const [t] = table(s);
    expect(t.table.ruled).toBe(true);
    expect([t.table.rows.length - 1, t.table.cols.length - 1]).toEqual([3, 3]);
    expect(t.table.cells).toHaveLength(9);
    // The long cells hold their six lines, as one paragraph each.
    const long = t.table.cells.findIndex((c) => c.row === 1 && c.col === 0);
    expect(t.table.cells[long].lines).toHaveLength(6);
    expect(t.cells[long]).toHaveLength(1);
    expect(t.cells[long + 1]).toHaveLength(1);
    expect(textOf(t.cells[long][0])).toBe(Array.from({ length: 6 }, (_, i) => `Supplier delay line ${i} of it`).join(" "));
    // Written with its borders, three rows of three cells, and read back.
    const made = writeDocx(doc, "flow", s);
    expect(checkDocx(made.bytes, doc, "flow", made.structure)).toEqual({ ok: true });
    const xml = openDocx(made.bytes).raw("word/document.xml");
    expect(xml.match(/<w:tbl>/g)).toHaveLength(1);
    expect(xml.match(/<w:tr>/g)).toHaveLength(3);
    expect(xml.match(/<w:tc>/g)).toHaveLength(9);
    expect(xml).toContain("<w:tblBorders>");
  });

  it("keeps a first column of numbers, letters or dashes in its column: a marker in a drawn cell joins nothing", () => {
    const xs = [72, 110, 330, 520];
    const grid = (rows: number, y0: number) => [...Array.from({ length: rows + 1 }, (_, r) => h(y0 + 20 * r, 72, 520)), ...xs.map((x) => v(x, y0, y0 + 20 * rows))];
    const row = (cells: string[], y: number) => cells.flatMap((t, c) => (t ? [line(t, xs[c] + 4, y, f)] : []));
    const first = [["No.", "Item", "Price"], ["1.", "Paper cups", "4.50"], ["2.", "Lids", "5.50"], ["(a)", "Straws", "6.50"]];
    const second = [["Change", "Region", "Sales"], ["-", "North", "450"], ["•", "South", "550"]];
    const lines = [...first.flatMap((cells, r) => row(cells, 114 + 20 * r)), ...second.flatMap((cells, r) => row(cells, 314 + 20 * r))];
    const doc = model([page(lines, { rules: [...grid(4, 100), ...grid(3, 300)] })]);
    const s = structureDocument(doc);
    expect(table(s).map(rowsOf)).toEqual([first, second]);
    expect(s.markers.size).toBe(0);
    const made = writeDocx(doc, "flow", s);
    expect(checkDocx(made.bytes, doc, "flow", made.structure)).toEqual({ ok: true });
  });

  it("reads a table without rules whose first column is numbers with the numbers in their column", () => {
    const rows = [["No.", "Item", "Price"], ["1.", "Paper cups", "4.50"], ["2.", "Lids", "5.50"], ["3.", "Straws", "6.50"], ["4.", "Napkins", "7.50"], ["5.", "Plates", "8.50"]];
    const s = structureDocument(model([page(rows.flatMap((cells, r) => cells.map((t, c) => line(t, [76, 114, 334][c], 114 + 20 * r, f))))]));
    expect(table(s).map(rowsOf)).toEqual([rows]);
    expect(s.markers.size).toBe(0);
  });
});

describe("rows a table says again at the top of a page (review M3)", () => {
  const X = [56.7, 226.8, 400];
  /** A page of a table of three columns without rules: its header row in bold (or none), then `n` rows. */
  const tablePage = (rowsOf: (r: number) => string[], n = 38, head = true) => {
    const lines: TextLine[] = [];
    if (head) ["Test", "Result", "Checked by"].forEach((t, c) => lines.push(line(t, X[c], 107.7, { size: 9, bold: true })));
    for (let r = 0; r < n; r++) rowsOf(r).forEach((t, c) => lines.push(line(t, X[c], 124.7 + 17 * r, { size: 9 })));
    return page(lines);
  };
  const only = (s: ReturnType<typeof structureDocument>) => {
    expect(s.blocks.map((b) => b.kind)).toEqual(["table"]);
    return s.blocks[0] as TableBlock;
  };
  const NOT_A_HEADER = "a table row left out as a repeated header is not a header row of the document";
  const headerRows = (bytes: Uint8Array) => openDocx(bytes).raw("word/document.xml").match(/<w:tblHeader\/>/g)?.length ?? 0;

  it("leaves out the header row only: rows of the body that read the same on two pages are rows", () => {
    // Under the header, the first four rows of each page say the same thing.
    const rows = (pg: number) => (r: number) => (r < 4 ? ["Pressure hold", "Pass", "QA"] : [`Sample ${pg}-${r}`, r % 2 ? "Pass" : "Fail", "QA"]);
    const doc = model([tablePage(rows(1)), tablePage(rows(2))]);
    const s = structureDocument(doc);
    const t = only(s);
    expect(t.table.rows.length - 1).toBe(1 + 2 * 38);
    expect(t.header).toBe(1);
    expect(t.table.cells.filter((c) => c.lines.some((l) => l.text === "Pressure hold"))).toHaveLength(8);
    expect(s.repeats.map((row) => row.map((cell) => cell.map((l) => l.text).join(" ")))).toEqual([["Test", "Result", "Checked by"]]);
    expect(s.furniture.size).toBe(0);
    const made = writeDocx(doc, "flow", s);
    expect(checkDocx(made.bytes, doc, "flow", made.structure)).toEqual({ ok: true });
    expect(headerRows(made.bytes)).toBe(1);
  });

  it("keeps every row of a table with no header: a first row the next page says again is a row said twice", () => {
    const rows = (pg: number) => (r: number) => (r === 0 ? ["Pressure hold", "Pass", "QA"] : [`Sample ${pg}-${r}`, r % 2 ? "Pass" : "Fail", "QA"]);
    const doc = model([tablePage(rows(1), 39, false), tablePage(rows(2), 39, false)]);
    const s = structureDocument(doc);
    const t = only(s);
    expect(t.table.rows.length - 1).toBe(78);
    expect(t.header).toBe(0);
    expect(s.repeats).toEqual([]);
    expect(t.table.cells.filter((c) => c.lines.some((l) => l.text === "Pressure hold"))).toHaveLength(2);
    const made = writeDocx(doc, "flow", s);
    expect(checkDocx(made.bytes, doc, "flow", made.structure)).toEqual({ ok: true });
    expect(headerRows(made.bytes)).toBe(0);
  });

  it("is checked on reading back: a row left out must say what a header row of the document says", () => {
    const rows = (pg: number) => (r: number) => [`Sample ${pg}-${r}`, r % 2 ? "Pass" : "Fail", "QA"];
    const doc = model([tablePage(rows(1)), tablePage(rows(2))]);
    const s = structureDocument(doc);
    const made = writeDocx(doc, "flow", s);
    expect(checkDocx(made.bytes, doc, "flow", made.structure)).toEqual({ ok: true });
    // A row of the body named as a repeat (as the code once did by text alone) is a row lost: the check says so.
    const t = only(s);
    const body = (r: number) => t.table.cells.filter((c) => c.row === r).map((c) => c.lines);
    for (const lost of [body(40), body(1)]) {
      const wrong = { ...made.structure!, repeats: [lost] };
      expect(checkDocx(made.bytes, doc, "flow", wrong)).toEqual({ ok: false, reason: "text-differs", detail: NOT_A_HEADER });
    }
    // And a header row that is named, but was not left to Word (no row of the document is marked): the same.
    const unmarked = writeDocx(doc, "flow", { ...s, blocks: s.blocks.map((b) => (b === t ? { ...t, header: 0 } : b)), sections: s.sections.map((x) => (x.kind === "flow" ? { ...x, blocks: x.blocks.map((b) => (b === t ? { ...t, header: 0 } : b)) } : x)) });
    expect(headerRows(unmarked.bytes)).toBe(0);
    expect(checkDocx(unmarked.bytes, doc, "flow", unmarked.structure)).toEqual({ ok: false, reason: "text-differs", detail: NOT_A_HEADER });
  });
  /** A page of the table whose header row (at the top, when it has one) is set as `head` says: its cells, and how they look. */
  const headed = (pg: number, head: { cells: string[]; look: Parameters<typeof line>[3] } | null, first?: { cells: string[]; look?: Parameters<typeof line>[3] }, value: (r: number) => string = (r) => (r % 2 ? "Pass" : "Fail")) => {
    const lines: TextLine[] = [];
    if (head) head.cells.forEach((t, c) => t && lines.push(line(t, X[c], 107.7, { size: 9, ...head.look })));
    // (Without a header row the rows start where it would stand: every page is full.)
    const y0 = head ? 124.7 : 107.7;
    for (let r = 0; r < (head ? 38 : 39); r++) {
      const cells = r === 0 && first ? first.cells : [`Sample ${pg}-${r}`, value(r), "QA"];
      cells.forEach((t, c) => t && lines.push(line(t, X[c], y0 + 17 * r, { size: 9, ...(r === 0 && first ? first.look : {}) })));
    }
    return page(lines);
  };
  const BOLD = { bold: true };
  const HEADER = ["Test", "Result", "Checked by"];

  it("leaves out only a row that looks as the header does: the header's words in the body's type are a row (review r2, K2b)", () => {
    // The header is bold over plain rows. The next page prints no header, and its first row says the header's words: in plain,
    // in another size, in another colour, in italics. Each is a row of the table.
    for (const look of [{}, { bold: true, size: 11 }, { bold: true, color: "CC0000" }, { bold: true, italic: true }]) {
      const doc = model([headed(1, { cells: HEADER, look: BOLD }), headed(2, null, { cells: HEADER, look })]);
      const s = structureDocument(doc);
      const t = only(s);
      expect(t.table.rows.length - 1).toBe(1 + 38 + 39);
      expect(t.header).toBe(0);
      expect(s.repeats).toEqual([]);
      expect(t.repeated).toBeUndefined();
      expect(t.table.cells.filter((c) => c.lines.some((l) => l.text === "Checked by")).map((c) => c.row)).toEqual([0, 39]);
      const made = writeDocx(doc, "flow", s);
      expect(checkDocx(made.bytes, doc, "flow", made.structure)).toEqual({ ok: true });
      expect(headerRows(made.bytes)).toBe(0);
    }
    // Set as the header is, the same row is the header said again.
    const again = structureDocument(model([headed(1, { cells: HEADER, look: BOLD }), headed(2, { cells: HEADER, look: BOLD })]));
    expect(only(again).table.rows.length - 1).toBe(1 + 38 + 38);
    expect(only(again).header).toBe(1);
  });

  it("leaves out only a row that says the header column by column: its words in other columns are a row (review r2, K7)", () => {
    const amount = (r: number) => `${r}.50`;
    // The header names the first and the third column. The next page's first row, set as the header is, says the same words in the first and the second.
    const HEAD = ["Test", "", "Checked by"];
    const doc = model([headed(1, { cells: HEAD, look: BOLD }, undefined, amount), headed(2, null, { cells: ["Test", "Checked by", ""], look: BOLD }, amount)]);
    const s = structureDocument(doc);
    const t = only(s);
    expect(t.table.rows.length - 1).toBe(1 + 38 + 39);
    expect(t.header).toBe(0);
    expect(s.repeats).toEqual([]);
    expect(t.table.cells.filter((c) => c.lines.some((l) => l.text === "Checked by")).map((c) => [c.row, c.col])).toEqual([[0, 2], [39, 1]]);
    const made = writeDocx(doc, "flow", s);
    expect(checkDocx(made.bytes, doc, "flow", made.structure)).toEqual({ ok: true });
    // In the header's own columns, the empty one between them and all, it is the header said again.
    const again = structureDocument(model([headed(1, { cells: HEAD, look: BOLD }, undefined, amount), headed(2, { cells: HEAD, look: BOLD }, undefined, amount)]));
    expect(only(again).table.rows.length - 1).toBe(1 + 38 + 38);
    expect(only(again).repeated).toMatchObject([{ header: 0, cols: [0, 2] }]);
    expect(again.repeats).toEqual([only(again).repeated![0].row]);
  });

  it("compares the columns through the join: a part with a column more says the header again where its named columns lie under the header's", () => {
    // Page 2 has a column of notes between the second and the third, with no name over it.
    const X4 = [56.7, 226.8, 320, 400];
    const wide: TextLine[] = [];
    ["Test", "Result", "", "Checked by"].forEach((t, c) => t && wide.push(line(t, X4[c], 107.7, { size: 9, bold: true })));
    for (let r = 0; r < 38; r++) [`Sample 2-${r}`, r % 2 ? "Pass" : "Fail", r % 3 ? "ok" : "redo", "QA"].forEach((t, c) => wide.push(line(t, X4[c], 124.7 + 17 * r, { size: 9 })));
    const doc = model([headed(1, { cells: HEADER, look: BOLD }), page(wide)]);
    const s = structureDocument(doc);
    const t = only(s);
    expect(t.table.cols).toHaveLength(5);
    expect(t.table.rows.length - 1).toBe(1 + 38 + 38);
    expect(t.header).toBe(1);
    // The header row stands in the joined table's columns, and so does the row left out.
    expect(t.table.cells.filter((c) => c.row === 0).map((c) => [c.col, c.lines[0]?.text])).toEqual([[0, "Test"], [1, "Result"], [3, "Checked by"]]);
    expect(t.repeated).toMatchObject([{ header: 0, cols: [0, 1, 3] }]);
    const made = writeDocx(doc, "flow", s);
    expect(checkDocx(made.bytes, doc, "flow", made.structure)).toEqual({ ok: true });
  });

  it("is checked by column: a row that says a header's words in other columns, named as a repeat, is a row lost", () => {
    const amount = (r: number) => `${r}.50`;
    const doc = model([headed(1, { cells: ["Test", "", "Checked by"], look: BOLD }, undefined, amount), headed(2, null, { cells: ["Test", "Checked by", ""], look: BOLD }, amount)]);
    const s = structureDocument(doc);
    const t = only(s);
    // What the code once did: page 2's first row left out as the header said again, and the first row marked as the header.
    const lost = t.table.cells.flatMap((c, k) => (c.row === 39 && c.lines.length ? [{ c, k }] : [])).sort((a, b) => a.c.col - b.c.col);
    expect(lost.map(({ c }) => c.col)).toEqual([0, 1]);
    const row = lost.map(({ c }) => c.lines);
    const cells = t.table.cells.map((c) => (c.row === 39 ? { ...c, lines: [] } : c));
    const paras = t.cells.map((list, k) => (t.table.cells[k].row === 39 ? [] : list));
    const wrong = (cols: number[]): TableBlock => ({ ...t, header: 1, table: { ...t.table, cells }, cells: paras, repeated: [{ header: 0, row, cols }] });
    const write = (block: TableBlock) => writeDocx(doc, "flow", { ...s, repeats: [row], blocks: [block], sections: s.sections.map((x) => (x.kind === "flow" ? { ...x, blocks: [block] } : x)) });
    // Named with the columns its cells stand in: the header row says "Checked by" in the third column, not the second.
    const made = write(wrong([0, 1]));
    expect(headerRows(made.bytes)).toBe(1);
    expect(checkDocx(made.bytes, doc, "flow", made.structure)).toEqual({ ok: false, reason: "text-differs", detail: NOT_A_HEADER });
    // Named with the header's own columns, the check passes: it reads the columns it is given, and `joinTable` gives the row's own (the test above).
    const claimed = write(wrong([0, 2]));
    expect(checkDocx(claimed.bytes, doc, "flow", claimed.structure)).toEqual({ ok: true });
    // A row with no table to account for it, or with fewer columns named than it has cells: lost as well.
    expect(checkDocx(made.bytes, doc, "flow", { ...made.structure!, repeats: [row, [row[0]]] })).toEqual({ ok: false, reason: "text-differs", detail: NOT_A_HEADER });
    const short = write(wrong([0]));
    expect(checkDocx(short.bytes, doc, "flow", short.structure)).toEqual({ ok: false, reason: "text-differs", detail: NOT_A_HEADER });
  });

  it("is checked table by table: a row left out must say a header row of its own table, not of another", () => {
    // Two tables, each over two pages with its header said again: the first ends half way down its second page.
    const partsPage = (pg: number, n: number) => {
      const lines: TextLine[] = [];
      ["Part", "Supplier", "Country"].forEach((t, c) => lines.push(line(t, X[c], 107.7, { size: 9, bold: true })));
      for (let r = 0; r < n; r++) [`Bolt ${pg}-${r}`, r % 2 ? "Acme" : "Bolt Co", "IN"].forEach((t, c) => lines.push(line(t, X[c], 124.7 + 17 * r, { size: 9 })));
      return page(lines);
    };
    const rows = (pg: number) => (r: number) => [`Sample ${pg}-${r}`, r % 2 ? "Pass" : "Fail", "QA"];
    const doc = model([tablePage(rows(1)), tablePage(rows(2), 10), partsPage(3, 38), partsPage(4, 38)]);
    const s = structureDocument(doc);
    const [a, b] = s.blocks as TableBlock[];
    expect(s.blocks.map((x) => x.kind)).toEqual(["table", "table"]);
    expect([a.header, b.header]).toEqual([1, 1]);
    expect(s.repeats.map((row) => row.map((cell) => cell[0].text))).toEqual([HEADER, ["Part", "Supplier", "Country"]]);
    const made = writeDocx(doc, "flow", s);
    expect(headerRows(made.bytes)).toBe(2);
    expect(checkDocx(made.bytes, doc, "flow", made.structure)).toEqual({ ok: true });
    // The second table's repeat put down to the first: the document has a header row that says it, but not in that table.
    const swap = (x: TableBlock) => (x === a ? { ...a, repeated: [...a.repeated!, ...b.repeated!] } : x === b ? { ...b, repeated: [] } : x);
    const wrong = { ...s, blocks: s.blocks.map((x) => swap(x as TableBlock)), sections: s.sections.map((x) => (x.kind === "flow" ? { ...x, blocks: x.blocks.map((y) => swap(y as TableBlock)) } : x)) };
    expect(checkDocx(made.bytes, doc, "flow", wrong)).toEqual({ ok: false, reason: "text-differs", detail: NOT_A_HEADER });
    // And a repeat that names a header row its table does not have.
    const beyond = (x: TableBlock) => (x === b ? { ...b, repeated: b.repeated!.map((r) => ({ ...r, header: 1 })) } : x);
    const none = { ...s, blocks: s.blocks.map((x) => beyond(x as TableBlock)), sections: s.sections.map((x) => (x.kind === "flow" ? { ...x, blocks: x.blocks.map((y) => beyond(y as TableBlock)) } : x)) };
    expect(checkDocx(made.bytes, doc, "flow", none)).toEqual({ ok: false, reason: "text-differs", detail: NOT_A_HEADER });
  });
});

describe("a row of a table is never a running line (review r2, L4)", () => {
  const X = [56.7, 226.8, 400];
  const NAMES = ["Alder", "Birch", "Cedar", "Dogwood", "Elm", "Fir", "Ginkgo", "Hazel", "Ivy", "Juniper", "Kapok", "Larch", "Maple"];
  const name = (pg: number, r: number) => `${NAMES[(pg * 5 + r * 3) % NAMES.length]} ${NAMES[(pg + r * 7) % NAMES.length]} ${(pg * 37 + r * 91) % 1000}`;
  /** A full page of "name | Pass or Fail | QA" under a bold header row at `top`: the last row's second and third cells read the same at the foot of every page. */
  const qaPage = (pg: number, extra: TextLine[] = [], top = 107.7, first = (r: number) => name(pg, r)) => {
    const lines: TextLine[] = [];
    ["Test", "Result", "Checked by"].forEach((t, c) => lines.push(line(t, X[c], top, { size: 9, bold: true })));
    for (let r = 0; r < 38; r++) [first(r), r % 2 ? "Pass" : "Fail", "QA"].forEach((t, c) => lines.push(line(t, X[c], top + 17 * (r + 1), { size: 9 })));
    return page([...lines, ...extra]);
  };
  const tablesOf = (s: ReturnType<typeof structureDocument>) => s.blocks.filter((b): b is TableBlock => b.kind === "table");
  const lastRow = (t: TableBlock) => t.table.cells.filter((c) => c.row === t.table.rows.length - 2).sort((a, b) => a.col - b.col).map((c) => c.lines.map((l) => l.text).join(" "));

  it("keeps the last row of each full page in its table: a column that says the same on every row is not a footer", () => {
    const doc = model([1, 2, 3].map((pg) => qaPage(pg)));
    // (The cells are where a running line is looked for: at the foot of the page, the same on all three.)
    expect(doc.pages.every((p) => p.lines.filter((l) => l.box.y0 >= 0.88 * p.height).map((l) => l.text).slice(1).join() === "Pass,QA")).toBe(true);
    const s = structureDocument(doc);
    expect(s.furniture.size).toBe(0);
    expect(s.footer).toEqual([]);
    expect(s.blocks.map((b) => b.kind)).toEqual(["table"]);
    const [t] = tablesOf(s);
    expect(t.table.rows.length - 1).toBe(1 + 3 * 38);
    expect(t.header).toBe(1);
    expect(s.repeats).toHaveLength(2);
    expect(lastRow(t)).toEqual([name(3, 37), "Pass", "QA"]);
    expect(t.table.cells.filter((c) => c.lines.some((l) => l.text === "QA"))).toHaveLength(114);
    const made = writeDocx(doc, "flow", s);
    expect(checkDocx(made.bytes, doc, "flow", made.structure)).toEqual({ ok: true });
    expect(Object.keys(openDocx(made.bytes).parts).filter((path) => /word\/(header|footer)/.test(path))).toEqual([]);
  });

  it("keeps a last row whose every cell could run: a first cell that counts with the pages stays in its row too", () => {
    // "Sample 1-37", "Sample 2-37", "Sample 3-37" at the foot of pages 1, 2, 3 read as a line with the page's number in it.
    const doc = model([1, 2, 3].map((pg) => qaPage(pg, [], 107.7, (r) => `Sample ${pg}-${r}`)));
    const s = structureDocument(doc);
    expect(s.furniture.size).toBe(0);
    expect(s.pageStart).toBeUndefined();
    const [t] = tablesOf(s);
    expect(s.blocks).toHaveLength(1);
    expect(t.table.rows.length - 1).toBe(1 + 3 * 38);
    expect(lastRow(t)).toEqual(["Sample 3-37", "Pass", "QA"]);
  });

  it("still takes a footer under the table as a running line: a line alone at the foot, or lines on one baseline clearly apart from the rows", () => {
    // 17 pt from row to row; the footer stands 46 pt under the last row.
    const alone = model([1, 2, 3].map((pg) => qaPage(pg, [line(`Page ${pg}`, 280, 800, { size: 9 })])));
    const s = structureDocument(alone);
    expect(s.footer.map(textOf)).toEqual(["Page 1"]);
    expect(s.furniture.size).toBe(3);
    expect(s.blocks.map((b) => b.kind)).toEqual(["table"]);
    expect(tablesOf(s)[0].table.rows.length - 1).toBe(1 + 3 * 38);
    expect(lastRow(tablesOf(s)[0])).toEqual([name(3, 37), "Pass", "QA"]);
    const made = writeDocx(alone, "flow", s);
    expect(checkDocx(made.bytes, alone, "flow", made.structure)).toEqual({ ok: true });
    // Three lines on the footer's baseline, set in the table's own columns.
    const three = model([1, 2, 3].map((pg) => qaPage(pg, [line("Acme Laboratories", X[0], 800, { size: 9 }), line("Confidential", X[1], 800, { size: 9 }), line(`Page ${pg}`, X[2], 800, { size: 9 })])));
    const s3 = structureDocument(three);
    expect(s3.footer.map(textOf)).toEqual(["Acme Laboratories\tConfidential\tPage 1"]);
    expect(s3.furniture.size).toBe(9);
    expect(tablesOf(s3).map((t) => t.table.rows.length - 1)).toEqual([1 + 3 * 38]);
    expect(lastRow(tablesOf(s3)[0])).toEqual([name(3, 37), "Pass", "QA"]);
  });

  it("does the same at the top: a header row printed high on every page is the table's row, and a running head over it still runs", () => {
    // The header row at 90 pt from the top of an 842 pt page: in the band where a running header is looked for.
    const running = (pg: number) => [line("Acme Laboratories", X[0], 40, { size: 9 }), line(`Report ${pg}`, X[2], 40, { size: 9 })];
    const doc = model([1, 2, 3].map((pg) => qaPage(pg, running(pg), 90)));
    expect(doc.pages[0].lines.filter((l) => l.box.y1 <= 0.12 * 842).map((l) => l.text)).toEqual(["Test", "Result", "Checked by", "Acme Laboratories", "Report 1"]);
    const s = structureDocument(doc);
    expect(s.header.map(textOf)).toEqual(["Acme Laboratories\tReport 1"]);
    expect(s.furniture.size).toBe(6);
    expect(s.blocks.map((b) => b.kind)).toEqual(["table"]);
    const [t] = tablesOf(s);
    expect(t.table.rows.length - 1).toBe(1 + 3 * 38);
    expect(t.header).toBe(1);
    expect(s.repeats.map((row) => row.map((cell) => cell[0].text))).toEqual([["Test", "Result", "Checked by"], ["Test", "Result", "Checked by"]]);
    const made = writeDocx(doc, "flow", s);
    expect(checkDocx(made.bytes, doc, "flow", made.structure)).toEqual({ ok: true });
  });
});

describe("running lines that reach past the body (key checks D6)", () => {
  it("keeps a page number set further out than the text on one line, on its side", () => {
    const body = (n: number) => column([`Page ${n} begins a paragraph that runs to the edge of the`, "measure and wraps on to a second line that is as long", "and then it ends."], 76.9, 518.4, 200, 1);
    // "Page n" ends 6 pt right of the text's edge.
    const s = structureDocument(model([1, 2, 3].map((n) => page([...body(n), line(`Page ${n}`, 495.9, 807.9, { size: 9, family: "Arial", paragraph: 9 })]))));
    expect(s.footer).toHaveLength(1);
    const [foot] = s.footer;
    // Set in to its own start it would have 22 pt of room for 28 pt of text, and break after "Page"; right-aligned it has the whole measure.
    expect(foot).toMatchObject({ align: "right", indent: 0, firstLine: 0 });
    expect(paraPieces(foot).map((x) => [x.text, !!x.field])).toEqual([["Page ", false], ["1", true]]);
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
