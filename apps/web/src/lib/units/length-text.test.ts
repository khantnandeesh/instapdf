/** The one rule for a typed length (docs/specs/f14-html-to-pdf.md §4.2, AC-1887), as a table. */
import { describe, expect, it } from "vitest";
import { HTML_LENGTHS } from "@/tools/convert/html-options";
import { CUSTOM_PAGE_MM } from "@/lib/pdf/images";
import { lengthOf, lengthsOf, lengthText, typedLength, type LengthRule } from "./length-text";

const MM = HTML_LENGTHS.marginMm;
const IN = HTML_LENGTHS.marginIn;
const PX = HTML_LENGTHS.widthPx;
/** Image to PDF's own page side: the same rule with its own range (ImageToPdfTool.tsx `SIDE`). */
const SIDE: LengthRule = { ...CUSTOM_PAGE_MM, decimals: 2 };
/** What the field shows after `text` is typed or pasted over `was`: the text if the rule takes it, else what was there. */
const shown = (was: string, text: string, decimals: number, maxLength = 4) => typedLength(text, maxLength, decimals) ?? was;

describe("typedLength: what a length field takes of the text typed", () => {
  it("keeps 2.5 as 2.5 and 2,5 as 2,5: digits and one separator, a dot or a comma, never rewritten", () => {
    for (const kept of ["2.5", "2,5", "2.50", "05", "1.", ".", ",", "", "50", "0.25"]) expect(typedLength(kept, 4, 1), kept).toBe(kept);
  });

  it.each(["-1", "-", "1e", "a", " 1", "1 ", "1.2.", "1,2,", "1.,", "2mm", "+1"])("a key it does not take, or a paste holding one, changes nothing and is reported: %j", (text) => {
    expect(typedLength(text, 4, 1)).toBeNull();
    expect(shown("2.5", text, 1)).toBe("2.5");
  });

  it("takes no more characters than the field holds, so no thousands separator can be typed", () => {
    expect(typedLength("12.5", 4, 1)).toBe("12.5");
    expect(typedLength("12.50", 4, 1)).toBeNull();
    expect(typedLength("1,234", 4, 1)).toBeNull();
  });

  it("whole numbers (pixels) take digits only", () => {
    expect(typedLength("1440", 4, 0)).toBe("1440");
    for (const refused of ["14.4", "14,4", "-1", "1e3", "38400"]) expect(typedLength(refused, 4, 0), refused).toBeNull();
  });
});

describe("lengthOf: the length a typed text stands for", () => {
  it.each([
    ["2.5", 2.5],
    ["2,5", 2.5],
    ["2.50", 2.5],
    ["0", 0],
    ["50", 50],
    ["05", 5],
    ["1.", 1],
    [".5", 0.5],
  ])("millimetres: %j is %d", (text, mm) => expect(lengthOf(text, MM)).toBe(mm));

  it.each(["2.55", "", ".", ",", "51", "50.1", "-1", "1e1", " 2", "2 ", "two"])("millimetres: %j is not valid, and nothing is clamped or rounded", (text) => expect(lengthOf(text, MM)).toBeNull());

  it("inches take two decimals, up to 2", () => {
    expect(lengthOf("0.25", IN)).toBe(0.25);
    expect(lengthOf("0,25", IN)).toBe(0.25);
    expect(lengthOf("2", IN)).toBe(2);
    for (const not of ["0.255", "2.01", "3", ""]) expect(lengthOf(not, IN), not).toBeNull();
  });

  it("pixels are whole, 320 to 3840", () => {
    expect(lengthOf("320", PX)).toBe(320);
    expect(lengthOf("3840", PX)).toBe(3840);
    for (const not of ["319", "3841", "1440.5", "1440,5", ""]) expect(lengthOf(not, PX), not).toBeNull();
  });

  it("text that is not a string is no length (a remembered value of another kind)", () => {
    for (const not of [undefined, null, 10, true, {}]) expect(lengthOf(not, MM)).toBeNull();
  });

  it("Image to PDF's page sides pass the same table: 148.5 and 148,5 are the same side, and what is refused is refused", () => {
    expect(lengthOf("148.5", SIDE)).toBe(148.5);
    expect(lengthOf("148,5", SIDE)).toBe(148.5);
    expect(lengthOf("210.00", SIDE)).toBe(210);
    for (const not of ["", ".", ",", "9", "5081", "148.555"]) expect(lengthOf(not, SIDE), not).toBeNull();
    for (const kept of ["148.5", "148,5", "05", "1."]) expect(typedLength(kept, 7, SIDE.decimals), kept).toBe(kept);
    for (const refused of ["-5", "1e3", "12 ", "12mm", "1.2.3", "1234.567"]) expect(typedLength(refused, 7, SIDE.decimals), refused).toBeNull();
  });
});

describe("lengthText and lengthsOf: the canonical form, and every value a job may carry", () => {
  it("writes a dot, no leading zero but the one before the dot, and no closing zeros", () => {
    expect(lengthText(2.5, 1)).toBe("2.5");
    expect(lengthText(2.5, 2)).toBe("2.5");
    expect(lengthText(0.25, 2)).toBe("0.25");
    expect(lengthText(10, 1)).toBe("10");
    expect(lengthText(25 / 25.4, 2)).toBe("0.98");
    expect(lengthText(1 * 25.4, 1)).toBe("25.4");
  });

  it("lists every allowed value once, in the canonical form: 501 millimetre values, 201 inch values", () => {
    const mm = lengthsOf(MM);
    const inches = lengthsOf(IN);
    expect([mm.length, new Set(mm).size, mm[0], mm[25], mm[500]]).toEqual([501, 501, "0", "2.5", "50"]);
    expect([inches.length, new Set(inches).size, inches[0], inches[25], inches[200]]).toEqual([201, 201, "0", "0.25", "2"]);
    for (const value of [...mm, ...inches]) expect(value).toMatch(/^(0|[1-9]\d*)(\.\d*[1-9])?$/);
    // Whatever the field calls valid is on the list in its canonical form, and the reverse.
    for (const text of ["2.5", "2,5", "2.50", "0", "50", "12.3"]) expect(mm).toContain(lengthText(lengthOf(text, MM)!, MM.decimals));
    for (const value of mm) expect(lengthOf(value, MM), value).not.toBeNull();
  });
});
