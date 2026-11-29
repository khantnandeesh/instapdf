import { describe, expect, it } from "vitest";
import { countWords, pageText } from "./page-text";

const at = (str: string, y: number, hasEOL = false, height = 12) => ({ str, hasEOL, height, transform: [1, 0, 0, 1, 72, y] });

describe("pageText", () => {
  it("keeps the page's line ends and joins pieces of one line", () => {
    expect(pageText([at("Hello", 700), at(" ", 700), at("world", 700, true), at("Second line", 686, true)])).toBe("Hello world\nSecond line");
  });
  it("turns a wider vertical gap into one blank line", () => {
    expect(pageText([at("Title", 700, true, 18), at("Body one", 650, true), at("Body two", 636, true)])).toBe("Title\n\nBody one\nBody two");
  });
  it("drops trailing spaces and extra blank lines", () => {
    expect(pageText([at("a  ", 700, true), at("", 690, true), at("", 680, true), at("", 670, true), at("b", 600, true)])).toBe("a\n\nb");
  });
  it("puts text drawn out of order back in reading order (key checks G-2)", () => {
    const px = (str: string, x: number, y: number, hasEOL = false) => ({ str, hasEOL, height: 12, width: str.length * 6, transform: [1, 0, 0, 1, x, y] });
    const drawn = [
      px("Footer drawn first.", 72, 60, true),
      px("Line 3", 72, 600, true),
      px("Line 2", 72, 614, true),
      px("Line 1", 72, 628, true),
      px("third piece.", 260, 560),
      px("second piece,", 160, 560),
      px("First piece,", 72, 560),
      px("Right one", 320, 500, true),
      px("Right two", 320, 486, true),
      px("Left one", 72, 500, true),
      px("Left two", 72, 486, true),
      px("Heading drawn last", 72, 700, true),
    ];
    expect(pageText(drawn)).toBe("Heading drawn last\n\nLine 1\nLine 2\nLine 3\n\nFirst piece, second piece, third piece.\n\nLeft one\nLeft two\n\nRight one\nRight two\n\nFooter drawn first.");
  });
  it("keeps a table row by row and a file drawn in order as it is", () => {
    const px = (str: string, x: number, y: number, hasEOL = false) => ({ str, hasEOL, height: 12, width: str.length * 6, transform: [1, 0, 0, 1, x, y] });
    expect(pageText([px("Berth", 72, 500), px(" ", 100, 500), px("Ship", 200, 500, true), px("1", 72, 486), px(" ", 80, 486), px("Tern", 200, 486, true)])).toBe("Berth Ship\n1 Tern");
  });
  it("is empty for a page with no text", () => {
    expect(pageText([])).toBe("");
  });
});

describe("countWords", () => {
  it("counts runs of non-space characters", () => {
    expect(countWords("one two\nthree\n\n  four ")).toBe(4);
    expect(countWords("")).toBe(0);
  });
  it("keeps the drawing order of a turned page and of right-to-left text (review of #115)", () => {
    const up = (str: string, x: number, y: number, eol = false) => ({ str, transform: [0, 12, -12, 0, x, y], height: 12, hasEOL: eol });
    // A page drawn a quarter turn: lines step along x, words along y.
    expect(pageText([up("Alpha ", 100, 100), up("Beta", 100, 150, true), up("Gamma ", 120, 100), up("Delta", 120, 150, true)])).toBe("Alpha Beta\n\nGamma Delta\n"); // drawing order, as before reading order came in
    const at = (str: string, x: number, y: number, eol = false) => ({ str, transform: [12, 0, 0, 12, x, y], height: 12, hasEOL: eol });
    expect(pageText([at("שלום ", 400, 700), at("עולם", 300, 700, true)])).toBe("שלום עולם\n");
  });
  it("keeps a raised figure on its line", () => {
    const at = (str: string, x: number, y: number, h = 12, eol = false) => ({ str, transform: [h, 0, 0, h, x, y], height: h, width: str.length * h * 0.5, hasEOL: eol });
    expect(pageText([at("E = mc", 100, 500), at("2", 136, 507, 8), at(" is famous", 141, 500, 12, true)]).trim()).toBe("E = mc2 is famous");
  });
  it("keeps smaller body text under a larger heading in its own column", () => {
    const at = (str: string, x: number, y: number, h: number, eol = false) => ({ str, transform: [h, 0, 0, h, x, y], height: h, width: str.length * h * 0.5, hasEOL: eol });
    const text = pageText([
      at("Heading ", 72, 700, 14), at("left", 130, 700, 14, true), at("left body one", 72, 687, 10, true), at("left body two", 72, 675, 10, true),
      at("Right ", 320, 700, 14), at("heading", 365, 700, 14, true), at("right body one", 320, 687, 10, true), at("right body two", 320, 675, 10, true),
    ]);
    expect(text.replace(/\s+/g, " ").trim()).toBe("Heading left left body one left body two Right heading right body one right body two");
  });
  it("puts a footnote drawn before the rest of the page where it sits (key checks F12 run 2, G-2)", () => {
    const at = (str: string, x: number, y: number) => ({ str, transform: [10, 0, 0, 10, x, y], height: 10, width: str.length * 5, hasEOL: true });
    const flat = (pieces: ReturnType<typeof at>[]) => pageText(pieces).replace(/\s+/g, " ").trim();
    // Three lines, the footnote at the foot of the page, then three more lines under the first three.
    expect(flat([at("one", 72, 700), at("two", 72, 688), at("three", 72, 676), at("Footnote", 72, 60), at("four", 72, 664), at("five", 72, 652), at("six", 72, 640)])).toBe("one two three four five six Footnote");
    // The footnote, then two columns: left, right, footnote.
    expect(flat([at("Intro", 72, 700), at("Footnote", 72, 60), at("L1", 72, 600), at("L2", 72, 588), at("R1", 320, 600), at("R2", 320, 588)])).toBe("Intro L1 L2 R1 R2 Footnote");
    // More text below the footnote (a page number, a second footnote) before the body goes on.
    expect(flat([at("one", 72, 700), at("two", 72, 688), at("three", 72, 676), at("Footnote", 72, 80), at("PageNo", 300, 40), at("four", 72, 664), at("five", 72, 652)])).toBe("one two three four five Footnote PageNo");
    expect(flat([at("one", 72, 700), at("two", 72, 688), at("Fn1", 72, 120), at("Fn2", 72, 80), at("three", 72, 676), at("four", 72, 664)])).toBe("one two three four Fn1 Fn2");
    // A column whose text starts after a wide gap and further left stays in its place: the next column starts above both.
    const right = [700, 688, 676, 664, 652, 640].map((y, i) => at(`R${i + 1}`, 320, y));
    expect(flat([at("Abstract", 150, 700), at("l1", 72, 660), at("l2", 72, 648), at("l3", 72, 636), ...right])).toBe("Abstract l1 l2 l3 R1 R2 R3 R4 R5 R6");
    expect(flat([at("body1", 72, 700), at("body2", 72, 688), at("quote a", 100, 650), at("quote b", 100, 638), ...right])).toBe("body1 body2 quote a quote b R1 R2 R3 R4 R5 R6");
    // A short right-hand block beside a gap in the left column does not split the column.
    const leftCol = [700, 688, 620, 608, 596].map((y, i) => at(`a${i + 1}`, 72, y));
    const beside = [670, 658, 646].map((y, i) => at(`r${i + 1}`, 320, y));
    expect(flat([...leftCol, ...beside])).toBe("a1 a2 a3 a4 a5 r1 r2 r3");
    // Drawn in order, paragraphs with wide gaps stay as they are.
    expect(flat([at("one", 72, 700), at("two", 72, 600), at("three", 72, 500), at("Footnote", 72, 60)])).toBe("one two three Footnote");
  });
});
