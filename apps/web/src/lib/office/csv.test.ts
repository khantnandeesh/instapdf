/**
 * The .csv writer (spec f14-pdf-to-office.md §6 "CSV"; AC-1963): RFC 4180 fields and line ends, a
 * byte order mark, values written plain, and text a spreadsheet would run as a formula made
 * harmless the way OWASP's "CSV Injection" page says.
 */
import { describe, expect, it } from "vitest";
import { noEvidence, typeColumn } from "./cell-values";
import { csvRows, csvValue, neutralise, parseCsv, writeCsv } from "./csv";
import type { Sheet, SheetCell } from "./sheets";

const text = (col: number, value: string, more: Partial<SheetCell> = {}): SheetCell => ({ col, colSpan: 1, rowSpan: 1, value: { kind: "text", text: value }, bold: false, italic: false, wrap: false, border: false, ...more });
const typed = (col: number, shown: string): SheetCell => ({ ...text(col, shown), value: typeColumn([shown], [noEvidence()])[0] });
const sheet = (rows: SheetCell[][]): Sheet => ({ name: "Table 1", rows, widths: [], frozen: 0 });
const decode = (bytes: Uint8Array) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);

describe("the .csv a sheet becomes (spec §6 \"CSV\"; AC-1963)", () => {
  it("starts with a byte order mark, ends every line with CR LF, and gives every line the same number of fields", () => {
    const bytes = writeCsv(sheet([[text(0, "Item"), text(1, "Town"), text(2, "Note")], [text(0, "Flour")], [], [text(2, "last")]]));
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(decode(bytes)).toBe("﻿Item,Town,Note\r\nFlour,,\r\n,,\r\n,,last\r\n");
  });

  it("puts a field with a comma, a quote or a line break in quotes, and doubles a quote", () => {
    const rows = [[text(0, "Verma, Sons & Co"), text(1, 'the "fine" kind'), text(2, "Mill Lane\nYork")], [text(0, " space before"), text(1, "plain"), text(2, "नमस्ते, दुनिया")]];
    const out = decode(writeCsv(sheet(rows)));
    expect(out).toBe('﻿"Verma, Sons & Co","the ""fine"" kind","Mill Lane\nYork"\r\n" space before",plain,"नमस्ते, दुनिया"\r\n');
    // And it reads back field for field.
    expect(parseCsv(writeCsv(sheet(rows)))).toEqual(rows.map((r) => r.map((c) => c.value.text)));
  });

  it("writes values plain: a number without its grouping or its sign's dress, a percentage as shown, a date as ISO", () => {
    // ("15-" was in this list: a trailing minus after a bare whole number is no longer read as an amount, AC-1989. "15.00-" is.)
    const shown = ["1,234.50", "1.234,50 €", "(1,187.20)", "15.00-", "₹ 1,25,000.00", "12.5%", "12 Mar 2024", "2024-03-12", "$93.50", "+3.2"];
    const row = shown.map((s, c) => typed(c, s));
    expect(row.map((c) => csvValue(c.value))).toEqual(["1234.50", "1234.50", "-1187.20", "-15.00", "125000.00", "12.5%", "2024-03-12", "2024-03-12", "93.50", "3.2"]);
    expect(decode(writeCsv(sheet([row])))).toBe("﻿1234.50,1234.50,-1187.20,-15.00,125000.00,12.5%,2024-03-12,2024-03-12,93.50,3.2\r\n");
    expect(csvValue(typed(0, "15-").value)).toBe("15-");
  });

  it("writes a number as the PDF wrote it where its plain value would lose what it means (AC-1986)", () => {
    const column = (shown: string[]) => csvRows(sheet(typeColumn(shown).map((value, r) => [{ ...text(0, shown[r]), value }, text(1, `row ${r}`)]))).map((r) => r[0]);
    // A bank's Cr and Dr: which side the amount is on.
    expect(column(["1,234.50 Cr", "500.00 Dr", "20.00"])).toEqual(["1,234.50 Cr", "500.00 Dr", "20.00"]);
    // Amounts in several currencies in one column: 100 USD and 100 EUR are not both 100.
    expect(column(["100 USD", "100 EUR", "40.50"])).toEqual(["100 USD", "100 EUR", "40.50"]);
    expect(column(["$ 5.00", "€ 5.00", "(€ 7.00)"])).toEqual(["$ 5.00", "€ 5.00", "(€ 7.00)"]);
    // One currency down the column, or a sign on the first and the total row only: plain numbers, as before.
    expect(column(["$ 1,234.50", "2,345.00", "$ 3,579.50"])).toEqual(["1234.50", "2345.00", "3579.50"]);
    expect(column(["100 USD", "250 USD"])).toEqual(["100", "250"]);
    // Another column's currency is another column's.
    const two = csvRows(sheet([[typed(0, "100 USD"), typed(1, "90 EUR")], [typed(0, "5 USD"), typed(1, "4 EUR")]]));
    expect(two).toEqual([["100", "90"], ["5", "4"]]);
    // A phone number with its plus is text, and keeps the plus (in the .xlsx it is a string cell).
    expect(typed(0, "+919876543210").value).toEqual({ kind: "text", text: "+919876543210" });
    const out = decode(writeCsv(sheet([[typed(0, "1,234.50 Cr"), typed(1, "+919876543210"), typed(2, "100 USD")], [typed(0, "500.00 Dr"), typed(1, "+15550100"), typed(2, "100 EUR")]])));
    expect(out).toBe('﻿"1,234.50 Cr","+919876543210",100 USD\r\n500.00 Dr,"+15550100",100 EUR\r\n');
    expect(parseCsv(new TextEncoder().encode(out))).toEqual([["1,234.50 Cr", "+919876543210", "100 USD"], ["500.00 Dr", "+15550100", "100 EUR"]]);
  });

  it("quotes a field with a semicolon or a tab, the separators of other locales (AC-1991)", () => {
    // Unquoted, an Excel whose list separator is the semicolon would cut this in two and run the second part.
    const out = decode(writeCsv(sheet([[text(0, 'abc;=HYPERLINK("http://x","y")'), text(1, "a\tb"), text(2, "a;b")]])));
    expect(out).toBe('﻿"abc;=HYPERLINK(""http://x"",""y"")","a\tb","a;b"\r\n');
    expect(parseCsv(new TextEncoder().encode(out))).toEqual([['abc;=HYPERLINK("http://x","y")', "a\tb", "a;b"]]);
  });

  it("leaves a sign before nothing but digits, blanks, separators and brackets without the single quote, in quotes (AC-1991)", () => {
    // A phone number, a negative amount kept as text: nothing in them can run, and a quote before them would change what they say.
    for (const plain of ["+44 20 7946 0000", "+919876543210", "-1.234", "-1,234", "+ 12", "-(12)", "+(555) 123 4567", "-12,5"]) expect(neutralise(plain), plain).toBe(plain);
    // (A number of ours and a lone dash need no quotes.)
    expect(decode(writeCsv(sheet([[text(0, "+44 20 7946 0000"), text(1, "-1.234"), typed(2, "-12.50"), text(3, "-")]])))).toBe('﻿"+44 20 7946 0000","-1.234",-12.50,-\r\n');
    // A second sign makes a sum of it, a letter a name: the single quote stays.
    for (const risky of ["+1-555-0100", "-1+1", "+1+cmd", "-2*3", "+A1", "-1/0", "+1 555 0100 ext 2", "=1", "@1"]) expect(neutralise(risky), risky).toBe(`'${risky}`);
  });

  it("puts a single quote before text a spreadsheet would run as a formula (OWASP CSV Injection), and the field in quotes", () => {
    // ("+44 20 7946 0000" was in this list: a sign before digits and blanks only is now left as it is and quoted, AC-1991.)
    for (const risky of ["=1+1", "+44 20 7946 0000 x1", "-SUM(A1:A9)", "@SUM(A1)", "=cmd|' /C calc'!A0", "\t=1+1", "\r=1+1", "＝1+1", "＋1", "－1+2", "＠x", '=HYPERLINK("http://x","y")']) expect(neutralise(risky)).toBe(`'${risky}`);
    const out = decode(writeCsv(sheet([[text(0, "=1+1"), text(1, '=HYPERLINK("http://x","y")'), text(2, "-SUM(A1:A9)")]])));
    expect(out).toBe('﻿"\'=1+1","\'=HYPERLINK(""http://x"",""y"")","\'-SUM(A1:A9)"\r\n');
    // What begins so and is harmless stays as it is: a plain number kept as text, a dash for "none".
    for (const plain of ["-12.50", "+7", "-", "--", "- ", "Total = 12", "a@b.example", "12-14"]) expect(neutralise(plain)).toBe(plain);
    // A number the converter typed is written by the converter: it cannot be a formula.
    expect(csvValue(typed(0, "-1,234.50").value)).toBe("-1234.50");
    expect(csvValue(typed(0, "(12.50)").value)).toBe("-12.50");
  });

  it("puts a merged cell's value in its first field and leaves the fields it covers empty", () => {
    const rows = csvRows(sheet([[text(0, "Crop", { colSpan: 2 }), text(1, ""), text(2, "Year")], [text(0, "Trees"), text(1, "Tonnes"), text(2, "2025")]]));
    expect(rows).toEqual([["Crop", "", "Year"], ["Trees", "Tonnes", "2025"]]);
  });

  it("reads back only what RFC 4180 allows", () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    expect(parseCsv(enc('a,"b ""c""",\r\n"d\r\ne",f,g\r\n'))).toEqual([["a", 'b "c"', ""], ["d\r\ne", "f", "g"]]);
    expect(parseCsv(enc("﻿a,b\r\n"))).toEqual([["a", "b"]]);
    // A quote inside a bare field, a quote left open, text after a closing quote, a bare line feed, bytes that are not UTF-8.
    expect(parseCsv(enc('a,b"c\r\n'))).toBeNull();
    expect(parseCsv(enc('a,"b\r\n'))).toBeNull();
    expect(parseCsv(enc('a,"b"c\r\n'))).toBeNull();
    expect(parseCsv(enc("a,b\nc,d\r\n"))).toBeNull();
    expect(parseCsv(new Uint8Array([0x61, 0xff, 0x0d, 0x0a]))).toBeNull();
  });
});
