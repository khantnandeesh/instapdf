import { describe, expect, it } from "vitest";
import { decide, evidenceOf, noEvidence, numberFormat, readCell, typeColumn, type CellValue, type Evidence } from "./cell-values";

/** A column's values in short: a number as its value and format, a date as its ISO day and format, text in quotes. */
const short = (v: CellValue) => (v.kind === "number" ? `${v.value} [${numberFormat(v.style)}]` : v.kind === "date" ? `${v.iso} [${v.format}]` : JSON.stringify(v.text));
const column = (texts: string[], outer: Evidence[] = []) => typeColumn(texts, outer).map(short);
const one = (text: string) => column([text])[0];
const text = (s: string) => JSON.stringify(s);

describe("typed values (spec f14-pdf-to-office.md §6)", () => {
  it("reads whole numbers, decimals and thousands as numbers that show as written (AC-1950)", () => {
    expect(column(["12", "3.5", "0.25", ".5", "1,234.50", "1,234,567", "2024"])).toEqual(["12 [General]", "3.5 [0.0]", "0.25 [0.00]", "0.5 [0.0]", "1234.5 [#,##0.00]", "1234567 [#,##0]", "2024 [General]"]);
    // The Indian groups: the last three digits, then twos. One such amount and the column shows lakhs and crores.
    const indian = typeColumn(["12,34,567.00", "45,000.00", "1,05,00,000.50"]);
    expect(indian.map((v) => v.kind === "number" && v.value)).toEqual([1234567, 45000, 10500000.5]);
    expect(indian.map((v) => v.kind === "number" && v.style.grouping)).toEqual(["indian", "indian", "indian"]);
    expect(numberFormat({ decimals: 2, grouping: "indian", negative: "minus", percent: false, prefix: "", suffix: "" })).toBe("[>=10000000]##\\,##\\,##\\,##0.00;[>=100000]##\\,##\\,##0.00;##,##0.00");
    // The Swiss apostrophe only groups.
    expect(one("1'234.50")).toBe("1234.5 [#,##0.00]");
    // A CSV holds the plain number, with the decimals as written.
    expect(typeColumn(["1,234.50", "(12.00)", "12.5%"]).map((v) => v.kind === "number" && v.plain)).toEqual(["1234.50", "-12.00", "12.5%"]);
  });

  it("reads the European way only where the column, the table or the document says so, and keeps text when they do not (AC-1951)", () => {
    // 1.234,50 reads one way only, and settles its column: 1.250 beside it is 1250.
    expect(column(["1.234,50", "24,90", "1.250"])).toEqual(["1234.5 [#,##0.00]", "24.9 [0.00]", "1250 [#,##0]"]);
    expect(column(["1.234.567", "2.500"])).toEqual(["1234567 [#,##0]", "2500 [#,##0]"]);
    expect(column(["12,5", "1,234"])).toEqual(["12.5 [0.0]", "1.234 [0.000]"]);
    // "0,750" cannot be a first group of thousands: the comma is the decimal sign.
    expect(column(["0,750", "1,250"])).toEqual(["0.75 [0.000]", "1.25 [0.000]"]);
    // The other way: a decimal dot in the column makes the comma group thousands.
    expect(column(["12.5", "1,234"])).toEqual(["12.5 [0.0]", "1234 [#,##0]"]);
    // Refusals. A dot before three digits with nothing to go by is 1.234 as often as 1234: text.
    expect(column(["1.234", "2.500", "12.125"])).toEqual([text("1.234"), text("2.500"), text("12.125")]);
    // Both ways in one column: what can be read two ways stays text, what reads one way only is typed.
    expect(column(["1.234,50", "1,234.50", "1,234", "2.500"])).toEqual(["1234.5 [#,##0.00]", "1234.5 [#,##0.00]", text("1,234"), text("2.500")]);
    // With no evidence in its column, the table's decides, then the document's.
    const european = evidenceOf([readCell("3,5")]);
    expect(column(["1.234", "2.500"], [european])).toEqual(["1234 [#,##0]", "2500 [#,##0]"]);
    expect(column(["1.234"], [noEvidence(), european])).toEqual(["1234 [#,##0]"]);
    // A comma before three digits with nothing against it is thousands, the reading it nearly always has.
    expect(column(["1,234", "56,789", "950"])).toEqual(["1234 [#,##0]", "56789 [#,##0]", "950 [General]"]);
    // A grouping that is neither threes nor the Indian one is no number.
    expect(column(["1,23,4", "12,3456,789", "1.2.3"])).toEqual([text("1,23,4"), text("12,3456,789"), text("1.2.3")]);
  });

  it("reads negatives in brackets, with a trailing minus and with a typeset minus (AC-1952)", () => {
    expect(column(["(1,365.00)", "9,702.00"])).toEqual(["-1365 [#,##0.00;(#,##0.00)]", "9702 [#,##0.00]"]);
    expect(one("1,234.50-")).toBe("-1234.5 [#,##0.00;#,##0.00-]");
    expect(one("−12.5")).toBe("-12.5 [0.0]");
    expect(one("–7")).toBe("-7 [General]");
    // A gain written with its plus is shown with it; a loss beside it keeps its minus, nought has no sign.
    expect(one("+3.20")).toBe("3.2 [+0.00;-0.00;0.00]");
    expect(one("+   14,035")).toBe("14035 [+#,##0;-#,##0;#,##0]");
    expect(one("96 ,169")).toBe("96169 [#,##0]");
    // Two signs are not a number.
    expect(one("(-5)")).toBe(text("(-5)"));
    expect(one("-5-")).toBe(text("-5-"));
  });

  it("stores a percentage as its fraction, with the decimals it shows (AC-1952)", () => {
    expect(column(["21.0%", "-5.0%", "12 %", "(3.25%)", "12.3%"])).toEqual(["0.21 [0.0%]", "-0.05 [0.0%]", "0.12 [0%]", "-0.0325 [0.00%;(0.00%)]", "0.123 [0.0%]"]);
    // 12.3 / 100 in floating point is 0.12300000000000001: the fraction is made from the digits.
    expect(typeColumn(["12.3%"])[0]).toMatchObject({ value: 0.123 });
  });

  it("reads currency signs and codes as numbers with the sign in the format (AC-1952)", () => {
    expect(one("₹ 485.00")).toBe('485 ["₹ "0.00]');
    expect(["₹1,15,500.00", "$1,234.50", "€12.90", "£5", "Rs. 450.00", "Rs 75", "INR 1,000", "1,000.00 USD", "12,90 €", "US$ 40"].map(one)).toEqual([
      '115500 [[>=10000000]"₹"##\\,##\\,##\\,##0.00;[>=100000]"₹"##\\,##\\,##0.00;"₹"##,##0.00]',
      '1234.5 ["$"#,##0.00]',
      '12.9 ["€"0.00]',
      '5 ["£"0]',
      '450 ["Rs. "0.00]',
      '75 ["Rs "0]',
      '1000 ["INR "#,##0]',
      '1000 [#,##0.00" USD"]',
      '12.9 [0.00" €"]',
      '40 ["US$ "0]',
    ]);
    // A bank's Cr and Dr stay in view; the amount is a number.
    expect(column(["12,345.00 Cr", "500.00 Dr"])).toEqual(['12345 [#,##0.00" Cr"]', '500 [0.00" Dr"]']);
    // A sign with the currency, either side of it.
    expect(column(["-$5.00", "$-5.00", "($5.00)"])).toEqual(['-5 ["$"0.00]', '-5 ["$"0.00]', '-5 ["$"0.00;("$"0.00)]']);
    // A footnote mark set against a number stays with it and the number is still a number.
    expect(one("5,658.9²")).toBe('5658.9 [#,##0.0"²"]');
  });

  it("never turns an id into a number: leading zeros, long digit strings, more than 15 digits (AC-1953)", () => {
    expect(column(["007", "0123", "00.5", "004417620981"])).toEqual([text("007"), text("0123"), text("00.5"), text("004417620981")]);
    // Ten digits and more with nothing that marks an amount: a phone, an account, a reference.
    expect(column(["9876543210", "993908258176"])).toEqual([text("9876543210"), text("993908258176")]);
    // More than 15 significant digits would lose their last ones.
    expect(one("1,234,567,890,123,456")).toBe(text("1,234,567,890,123,456"));
    expect(one("1234567890.123456")).toBe(text("1234567890.123456"));
    expect(one("123,456,789,012,345")).toBe("123456789012345 [#,##0]");
    // A column that holds ids with leading zeros holds ids: its other whole numbers stay text too.
    expect(column(["07323", "8211", "9965"])).toEqual([text("07323"), text("8211"), text("9965")]);
    // An amount in such a column is still an amount.
    expect(column(["07323", "12.50"])).toEqual([text("07323"), "12.5 [0.00]"]);
    // "(1)", "(2)", "(3)" alone are the labels of notes, not amounts owed.
    expect(column(["(1)", "(2)", "(3)"])).toEqual([text("(1)"), text("(2)"), text("(3)")]);
    expect(column(["(1)", "250"])).toEqual(["-1 [0;(0)]", "250 [General]"]);
    // What only looks like a number.
    for (const s of ["12-13", "1/2", "3.4.5", "1e5", "12 kg", "A12", "12:30", "+91 98765 43210", "1.", "12)", "-", "n.a.", "1 234", ""]) expect(one(s), s).toBe(text(s));
    // A cell of two lines is text.
    expect(one("12\n13")).toBe(text("12\n13"));
  });

  it("reads clear dates as date serials with the format they were written in (AC-1954)", () => {
    expect(column(["2024-03-12", "2024/3/5", "12 Mar 2024", "5-Mar-24", "12 March 2024", "Mar 12, 2024", "12 Sept 2024", "2024-03-12 14:30"])).toEqual([
      "2024-03-12 [yyyy-mm-dd]",
      "2024-03-05 [yyyy\\/m\\/d]",
      "2024-03-12 [dd mmm yyyy]",
      "2024-03-05 [d-mmm-yy]",
      "2024-03-12 [dd mmmm yyyy]",
      "2024-03-12 [mmm dd\\, yyyy]",
      "2024-09-12 [dd mmm yyyy]",
      "2024-03-12T14:30:00 [yyyy-mm-dd hh:mm]",
    ]);
    // Days since 30 December 1899, as Excel counts them.
    expect(typeColumn(["2024-03-12", "1900-03-01", "2024-03-12 12:00"]).map((v) => v.kind === "date" && v.serial)).toEqual([45363, 61, 45363.5]);
  });

  it("reads 12/03/2024 as a date only when its column says which is the day (AC-1954)", () => {
    // 25 cannot be a month: the column is day first.
    expect(column(["12/03/2024", "25/03/2024"])).toEqual(["2024-03-12 [dd\\/mm\\/yyyy]", "2024-03-25 [dd\\/mm\\/yyyy]"]);
    expect(column(["03/12/2024", "03/25/2024"])).toEqual(["2024-03-12 [mm\\/dd\\/yyyy]", "2024-03-25 [mm\\/dd\\/yyyy]"]);
    expect(column(["15.03.2026", "02.04.2026"])).toEqual(["2026-03-15 [dd\\.mm\\.yyyy]", "2026-04-02 [dd\\.mm\\.yyyy]"]);
    // Refusals: nothing says which, or the column says both.
    expect(column(["12/03/2024", "01/02/2024"])).toEqual([text("12/03/2024"), text("01/02/2024")]);
    expect(column(["12/03/2024", "25/03/2024", "03/25/2024"])).toEqual([text("12/03/2024"), "2024-03-25 [dd\\/mm\\/yyyy]", "2024-03-25 [mm\\/dd\\/yyyy]"]);
    // Another column of the table may say it.
    const dayFirst = evidenceOf([readCell("31/01/2024")]);
    expect(column(["12/03/2024"], [dayFirst])).toEqual(["2024-03-12 [dd\\/mm\\/yyyy]"]);
  });

  it("keeps as text a date that is not one, and one Excel cannot hold (AC-1954)", () => {
    for (const s of ["2024-02-30", "31 Apr 2024", "2023-02-29", "12 Foo 2024", "1899-12-31", "1900-02-28", "32/13/2024", "Mar 2024", "2024-03", "12:30"]) expect(one(s), s).toBe(text(s));
    // 29 February in a leap year is a date.
    expect(one("2024-02-29")).toBe("2024-02-29 [yyyy-mm-dd]");
  });

  it("decides a reading by the nearest level that says anything", () => {
    const r = readCell("1,234");
    const dot = { ...noEvidence(), dot: 1 };
    const comma = { ...noEvidence(), comma: 1 };
    expect(short(decide(r, [dot, comma]))).toBe("1234 [#,##0]");
    expect(short(decide(r, [noEvidence(), comma]))).toBe("1.234 [0.000]");
    expect(short(decide(r, [{ ...noEvidence(), dot: 1, comma: 1 }, dot]))).toBe(text("1,234"));
  });
});
