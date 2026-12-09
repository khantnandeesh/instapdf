import { describe, expect, it } from "vitest";
import { currencyOf, decide, evidenceInText, evidenceOf, footnoteMarks, isCurrency, markUse, noEvidence, numberFormat, readCell, typeColumn, type CellValue, type Evidence } from "./cell-values";

/** A column's values in short: a number as its value and format, a date as its ISO day and format, text in quotes. */
const short = (v: CellValue) => (v.kind === "number" ? `${v.value} [${numberFormat(v.style)}]` : v.kind === "date" ? `${v.iso} [${v.format}]` : JSON.stringify(v.text));
const column = (texts: string[], outer: Evidence[] = [], marks?: ReadonlySet<string>) => typeColumn(texts, outer, marks).map(short);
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
    // A comma before three digits with nothing to go by reads two ways as well (1,234 is 1.234 in half
    // of Europe): text, as the spec has always said. (This line asserted 1234 before, against AC-1951.)
    expect(column(["1,234", "56,789", "950"])).toEqual([text("1,234"), text("56,789"), "950 [General]"]);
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
    expect(column(["+   14,035", "1,250.5"])[0]).toBe("14035 [+#,##0;-#,##0;#,##0]");
    expect(column(["96 ,169", "1,250.5"])[0]).toBe("96169 [#,##0]");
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
    expect(["₹1,15,500.00", "$1,234.50", "€12.90", "£5", "Rs. 450.00", "Rs 75", "INR 1,000.00", "1,000.00 USD", "12,90 €", "US$ 40"].map(one)).toEqual([
      '115500 [[>=10000000]"₹"##\\,##\\,##\\,##0.00;[>=100000]"₹"##\\,##\\,##0.00;"₹"##,##0.00]',
      '1234.5 ["$"#,##0.00]',
      '12.9 ["€"0.00]',
      '5 ["£"0]',
      '450 ["Rs. "0.00]',
      '75 ["Rs "0]',
      '1000 ["INR "#,##0.00]',
      '1000 [#,##0.00" USD"]',
      '12.9 [0.00" €"]',
      '40 ["US$ "0]',
    ]);
    // A bank's Cr and Dr stay in view; the amount is a number.
    expect(column(["12,345.00 Cr", "500.00 Dr"])).toEqual(['12345 [#,##0.00" Cr"]', '500 [0.00" Dr"]']);
    // A sign with the currency, either side of it.
    expect(column(["-$5.00", "$-5.00", "($5.00)"])).toEqual(['-5 ["$"0.00]', '-5 ["$"0.00]', '-5 ["$"0.00;("$"0.00)]']);
    // A footnote mark set against a number stays with it and the number is still a number, where the document uses that mark (AC-1988).
    expect(column(["5,658.9²"], [], new Set(["²"]))).toEqual(['5658.9 [#,##0.0"²"]']);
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

  it("never lets a currency decide how the separators read: the column does, and with nothing to go by the cell stays text (AC-1983)", () => {
    // Pesos, written with a dollar sign and a dot for thousands. The amount with two groups says how its column reads.
    expect(column(["$ 12.500", "$ 1.234.567"])).toEqual(['12500 ["$ "#,##0]', '1234567 ["$ "#,##0]']);
    expect(column(["$1.234", "$2.500,00"])).toEqual(['1234 ["$"#,##0]', '2500 ["$"#,##0.00]']);
    // Nothing says: none of them is made 12.5.
    expect(column(["$ 12.500", "$ 8.900", "$ 150"])).toEqual([text("$ 12.500"), text("$ 8.900"), '150 ["$ "0]']);
    // The same for the signs that were taken for "the dot is the decimal sign": rupees, pounds, dollars, their codes.
    for (const s of ["₹1,234", "£1,234", "$1,234", "US$ 1,234", "Rs. 1,234", "INR 1,234", "1,234 USD", "1,234 GBP", "€1.234"]) expect(one(s), s).toBe(text(s));
    // And a currency is no evidence for its neighbours either.
    expect(evidenceOf(["$5", "₹ 20", "£3", "12 USD"].map(readCell))).toEqual(noEvidence());
    expect(column(["$5", "1,234"])).toEqual(['5 ["$"0]', text("1,234")]);
  });

  it("keeps 1,234 as text until its column, its table or its document says how it reads, and marks it as kept (AC-1984)", () => {
    const kept = typeColumn(["1,234", "2.500", "12"]);
    expect(kept.map((v) => [v.kind, v.kind === "text" ? v.unsure : undefined])).toEqual([["text", ","], ["text", "."], ["number", undefined]]);
    // The column first.
    expect(column(["1,234", "1,234.56"])[0]).toBe("1234 [#,##0]");
    expect(typeColumn(["1,234", "12,34,567"])[0]).toMatchObject({ kind: "number", value: 1234 });
    expect(column(["1,234", "1,234,567"])[0]).toBe("1234 [#,##0]");
    expect(column(["1.234", "1.234,56"])[0]).toBe("1234 [#,##0]");
    // Then the table, then the document: the nearest that says anything, and a level that says both says "text".
    const dot = evidenceOf([readCell("1,234.56")]);
    const comma = evidenceOf([readCell("1.234,56")]);
    expect(column(["1,234"], [dot])).toEqual(["1234 [#,##0]"]);
    expect(column(["1,234"], [noEvidence(), comma])).toEqual(["1.234 [0.000]"]);
    expect(column(["1,234"], [noEvidence(), { ...noEvidence(), dot: 1, comma: 1 }])).toEqual([text("1,234")]);
    // Text that is not unsure is not marked: only a number in doubt is.
    expect(typeColumn(["Total", "007", "12 kg"]).some((v) => v.kind === "text" && v.unsure)).toBe(false);
  });

  it("takes from running text only numbers written with both separators (AC-1984, AC-2003)", () => {
    const of = (s: string) => evidenceInText(s);
    expect(of("Revenue rose to 1,234.56 thousand, from 12,34,567.00 a year before.")).toEqual({ ...noEvidence(), dot: 2 });
    expect(of("Der Umsatz stieg auf 1.234,56 Euro, das sind 1.234.567,00 Cent.")).toEqual({ ...noEvidence(), comma: 2 });
    // One separator says nothing in a sentence, however often it stands: a section's number, a version, a list, a year at
    // a full stop, a firmware's version, a reference, a count. (One such token turned every "1,234" of a document into 1.234.)
    for (const s of ["See section 2.5 and table 3.14.", "Version 1.234 of the form", "about 1,234 of them", "pages 12,5 and 7", "in 2024. Then", "v2.13.10 and 3.14.15", "call 555.123.4567", "A1,234.56B", "Firmware 2.100.300 required", "ref 12.345.678-9", "Period 01.01.2024 to 31.12.2024, ref 12.345.678-9", "In all 1,234,567 units were sold.", "12,34,567 rupees", "part no. 1.234.567"]) expect(of(s), s).toEqual(noEvidence());
    // In a table's cell such a number is evidence still; in a line of a whole page that is no table's, it is not.
    expect(evidenceOf(["1.234.567", "1,234,567", "1.234,56"].map(readCell))).toEqual({ ...noEvidence(), comma: 2, dot: 1 });
    expect(evidenceOf(["1.234.567", "2.100.300", "1,234,567", "1.234,56"].map(readCell), true)).toEqual({ ...noEvidence(), comma: 1 });
    // The document level: a stray dotted token decides nothing, so "1,234" stays text and is marked as kept.
    const stray = evidenceInText("Firmware 2.100.300 required");
    expect(column(["1,234", "5,678"], [noEvidence(), stray])).toEqual([text("1,234"), text("5,678")]);
    expect(typeColumn(["1,234"], [noEvidence(), stray])[0]).toMatchObject({ kind: "text", unsure: "," });
    // Evidence both ways stays text.
    expect(column(["1,234"], [noEvidence(), evidenceInText("Total 1,234,567.00 in all, or 1.234.567,00")])).toEqual([text("1,234")]);
  });

  it("takes a currency's word or code in its own spelling only, parted from the digits by a blank (AC-1985)", () => {
    // Names of things that begin or end like a currency.
    for (const s of ["RS232", "RS485", "USD5", "rs5", "Rs5", "usd 5", "eur 5", "inr 5", "5USD", "12.50EUR", "5 usd", "RS. 5", "Eur 5", "GBP5", "JPY100"]) expect(one(s), s).toBe(text(s));
    expect(column(["RS485", "RS232"])).toEqual([text("RS485"), text("RS232")]);
    // The real spellings, with their blank; "Rs." and the signs may touch.
    expect(["Rs. 5", "Rs.5", "Rs 5", "INR 5", "USD 5", "5 USD", "5 EUR", "GBP 5.50", "$5", "5€", "5 €", "₹5", "US$5", "¥ 5"].map(one)).toEqual(['5 ["Rs. "0]', '5 ["Rs."0]', '5 ["Rs "0]', '5 ["INR "0]', '5 ["USD "0]', '5 [0" USD"]', '5 [0" EUR"]', '5.5 ["GBP "0.00]', '5 ["$"0]', '5 [0"€"]', '5 [0" €"]', '5 ["₹"0]', '5 ["US$"0]', '5 ["¥ "0]']);
    // One list: what a cell of its own must hold to be a currency's sign (sheets.ts folds such a column), and the currency a format carries.
    expect(["$", "₹", "US$", "Rs.", "Rs", "EUR", "JPY"].every(isCurrency)).toBe(true);
    expect(["rs", "usd", "RS", "$$", "", "E"].some(isCurrency)).toBe(false);
    const currencies = typeColumn(["$ 5", "5 EUR", "Rs. 5", "5.00 Cr", "5"]).map((v) => v.kind === "number" && currencyOf(v.style));
    expect(currencies).toEqual(["$", "EUR", "Rs.", "", ""]);
  });

  it("keeps Cr and Dr in view and the amount as written: no sign is made up (AC-1986)", () => {
    const [cr, dr] = typeColumn(["1,234.50 Cr", "500.00 Dr"]);
    // Whether Dr is the minus depends on whose book it is: the number stays positive, the side stays in the format.
    expect([cr, dr].map((v) => v.kind === "number" && [v.value, v.style.negative, numberFormat(v.style)])).toEqual([[1234.5, "minus", '#,##0.00" Cr"'], [500, "minus", '0.00" Dr"']]);
    // A plus before seven or more bare digits is a phone number, in both formats.
    for (const s of ["+919876543210", "+15550100", "+1234567"]) expect(one(s), s).toBe(text(s));
    expect(one("+123456")).toBe("123456 [+0;-0;0]");
    expect(one("+1,234,567")).toBe("1234567 [+#,##0;-#,##0;#,##0]");
  });

  it("does not take a section or version number for a date (AC-1987)", () => {
    for (const s of ["3.14.15", "2.13.10", "2.14.1", "2.5.13", "12.3.24", "1.1.24", "4.15.2024", "12-25-99", "1-13-24", "1-2-24"]) expect(one(s), s).toBe(text(s));
    expect(column(["2.13.10", "2.13.11", "2.14.1"])).toEqual([text("2.13.10"), text("2.13.11"), text("2.14.1")]);
    // Two that both read as dates are still section numbers: nothing in the column is a date beyond doubt.
    expect(column(["2.5.13", "2.5.14"])).toEqual([text("2.5.13"), text("2.5.14")]);
    expect(column(["1.1.24", "1.2.24", "1.13.24"])).toEqual([text("1.1.24"), text("1.2.24"), text("1.13.24")]);
    // With dots a date is day first, and with a year of four digits it is a date by itself.
    expect(one("12.03.2024")).toBe("2024-03-12 [dd\\.mm\\.yyyy]");
    expect(one("3.4.2024")).toBe("2024-04-03 [d\\.m\\.yyyy]");
    // A two-digit year needs its column: every cell a date in one order, and one of them beyond doubt.
    expect(column(["10.11.12", "25.11.12"])).toEqual(["2012-11-10 [dd\\.mm\\.yy]", "2012-11-25 [dd\\.mm\\.yy]"]);
    expect(column(["01.02.24", "15.03.2024", "-"])).toEqual(["2024-02-01 [dd\\.mm\\.yy]", "2024-03-15 [dd\\.mm\\.yyyy]", text("-")]);
    expect(column(["1-13-24", "2-5-24"])).toEqual(["2024-01-13 [m-dd-yy]", "2024-02-05 [m-d-yy]"]);
    // One cell that is no date, and the column's doubtful dates all stay text; a date in words beside them is still one.
    expect(column(["10.11.12", "25.11.12", "see 4.2"])).toEqual([text("10.11.12"), text("25.11.12"), text("see 4.2")]);
    expect(column(["12.03.2024", "Total"])).toEqual([text("12.03.2024"), text("Total")]);
    expect(column(["12.03.2024", "4.15.2024"])).toEqual([text("12.03.2024"), text("4.15.2024")]);
    expect(column(["12 Mar 2024", "3.14.15"])).toEqual(["2024-03-12 [dd mmm yyyy]", text("3.14.15")]);
    // Day first with dots and month first with strokes in one column: two orders, so the dotted ones stay text.
    expect(column(["12.03.24", "03/25/2024"])).toEqual([text("12.03.24"), "2024-03-25 [mm\\/dd\\/yyyy]"]);
  });

  it("does not take a raised exponent for a footnote's mark (AC-1988)", () => {
    // A raised sign, bracket or n is never a mark.
    for (const s of ["10⁻³", "10⁺²", "2ⁿ", "10⁽²⁾", "6.02×10²³", "10⁻³*"]) expect(column([s], [], new Set(["³", "²", "²³"]))[0], s).toBe(text(s));
    // Raised digits after a number: text, unless the document uses them as a mark.
    expect(column(["10⁶", "10³", "5.2¹"])).toEqual([text("10⁶"), text("10³"), text("5.2¹")]);
    expect(column(["10⁶", "5.2¹"], [], new Set(["¹"]))).toEqual([text("10⁶"), '5.2 [0.0"¹"]']);
    // The marks of a table: those after a name in one of its own text cells (after a single letter too), not after a number, not a unit's square.
    expect(footnoteMarks(markUse([]), ["Consumer credit²", "Total¹", "Revolving (net)³", "Credit line c⁵", "Loans (b)⁶", "10⁶", "Area in km²", "Area km²", "Volume in m³", "5.2⁷", "m²", "x²", "Approx 10⁸"])).toEqual(new Set(["¹", "²", "³", "⁵", "⁶"]));
    // And those a note begins with, anywhere in the document.
    expect(footnoteMarks(markUse(["¹ Revised.", "⁴Includes loans.", "²) Estimated", "rises to about 10⁸"]))).toEqual(new Set(["¹", "⁴", "²"]));
    // A sign that is no digit was always a mark.
    expect(one("1,234.5*")).toBe('1234.5 [#,##0.0"*"]');
    expect(one("12†")).toBe('12 [0"†"]');
  });

  it("takes raised digits after a word for a mark only with a note or in the same table: \"speed²\" does not make \"10²\" a number (AC-2004)", () => {
    const column10 = (marks: ReadonlySet<string>) => column(["5,658.9²", "10²", "3²"], [], marks);
    const kept = [text("5,658.9²"), text("10²"), text("3²")];
    const read = ['5658.9 [#,##0.0"²"]', '10 [0"²"]', '3 [0"²"]'];
    // A word in running text that ends in raised digits, a power as likely as a mark: the cells keep their text.
    for (const line of ["speed²", "at twice the speed² of sound", "per square mile²", "E = mc²", "growth³ and credit²"]) expect(column10(footnoteMarks(markUse([line]))), line).toEqual(kept);
    // With the note it marks ("² Estimated", "²) Estimated"), the digits are a mark.
    expect(column10(footnoteMarks(markUse(["credit²", "² Estimated."])))).toEqual(read);
    expect(column10(footnoteMarks(markUse(["²) Estimated."])))).toEqual(read);
    // A list of notes numbered on the line names a mark the document sets after a word; a numbered list alone names none.
    expect(column10(footnoteMarks(markUse(["Consumer credit²", "1) Revised", "(2) Estimated"])))).toEqual(read);
    expect(column10(footnoteMarks(markUse(["1) Scope", "2) Method", "(3) Results"])))).toEqual(kept);
    expect(footnoteMarks(markUse(["Consumer credit²", "1) Revised", "2. Estimated", "12) Later"]))).toEqual(new Set());
    // After a name in a text cell of the same table; another table's name says nothing here.
    expect(column10(footnoteMarks(markUse(["Consumer credit²"]), ["Consumer credit²", "Total"]))).toEqual(read);
    expect(column10(footnoteMarks(markUse(["Consumer credit²"]), ["Loans", "Total"]))).toEqual(kept);
  });

  it("reads a minus after bare digits as its column writes its amounts: \"15-\" under \"1,234.50-\" is -15, alone or among years it is text (AC-1989, AC-2006)", () => {
    expect(column(["1,234.50-", "15-", "0.5-", "20"])).toEqual(["-1234.5 [#,##0.00;#,##0.00-]", "-15 [0;0-]", "-0.5 [0.0;0.0-]", "20 [General]"]);
    expect(column(["1,234-", "15-", "2,000-"], [{ ...noEvidence(), dot: 1 }])).toEqual(["-1234 [#,##0;#,##0-]", "-15 [0;0-]", "-2000 [#,##0;#,##0-]"]);
    expect(column(["12,34,567-", "$5-", "15 -"])).toEqual(["-1234567 [[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;##,##0]", '-5 ["$"0;"$"0-]', "-15 [0;0-]"]);
    // Alone, among years, among whole numbers, among amounts with the minus in front: text.
    expect(column(["15-"])).toEqual([text("15-")]);
    expect(column(["2019-", "2020-", "15-"])).toEqual([text("2019-"), text("2020-"), text("15-")]);
    expect(column(["2019", "2020", "15-"])).toEqual(["2019 [General]", "2020 [General]", text("15-")]);
    expect(column(["-1,234.50", "15-"])).toEqual(["-1234.5 [#,##0.00]", text("15-")]);
    // A year with a dash is not an id, nor a date, nor evidence of anything.
    expect(readCell("2019-")).toMatchObject({ kind: "text", trailing: { kind: "number", negative: true } });
    expect(evidenceOf([readCell("2019-")])).toEqual(noEvidence());
  });

  it("refuses a trailing minus after a bare whole number, and four dotted groups that are an address (AC-1989)", () => {
    for (const s of ["2019-", "5-", "15 -", "$5-", "2019−"]) expect(one(s), s).toBe(text(s));
    expect(["1,234.50-", "1.5-", "12,34,567-", "0.50 -"].map(one)).toEqual(["-1234.5 [#,##0.00;#,##0.00-]", "-1.5 [0.0;0.0-]", "-1234567 [[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;##,##0]", "-0.5 [0.00;0.00-]"]);
    expect(column(["192.168.100.200", "10.0.0.1", "100.200.100.200"])).toEqual([text("192.168.100.200"), text("10.0.0.1"), text("100.200.100.200")]);
    // Four groups that cannot be an address are an amount, and say how their column reads.
    expect(column(["1.234.567.890", "2.500"])).toEqual(["1234567890 [#,##0]", "2500 [#,##0]"]);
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
