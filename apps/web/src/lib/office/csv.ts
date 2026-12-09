/**
 * The .csv writer (spec docs/specs/f14-pdf-to-office.md §6 "CSV"): one file per sheet, as RFC 4180
 * has it (fields with a comma, a quote or a line break in quotes, a quote doubled, lines ended by
 * CR LF, every line with the same number of fields), in UTF-8 with a byte order mark so Excel reads
 * the characters right. A field with a semicolon or a tab is quoted too: where the list separator
 * is a semicolon, Excel would cut "abc;=HYPERLINK(...)" in two and run the second part.
 *
 * A CSV holds values: a number is written plain (1234.50 for "1,234.50" and for "1.234,50", -12 for
 * "(12)", 12.5% as it is), a date as 2024-03-12. A plain number has no place for what stood beside
 * the digits, so a number whose Cr or Dr, or whose currency among other currencies in its column,
 * says what it means is written as the PDF wrote it. A text cell that a spreadsheet would take for
 * a formula is made harmless as OWASP's "CSV Injection" page says: a single quote goes before a
 * cell that starts with =, +, -, @, a tab, a carriage return or a line feed (or the full-width
 * forms of the four signs). Our own plain numbers are left as they are, and so are a lone dash and
 * a sign before nothing but digits, blanks, separators and brackets (a phone number, a negative
 * amount kept as text): there is nothing in them to run, and the quote would change what they say.
 */
import { maxOf } from "./extent";
import { currencyOf, type CellValue } from "./cell-values";
import type { Sheet } from "./sheets";

const BOM = "﻿";
const RISKY = /^[=+\-@\t\r\n＝＋－＠]/;
const PLAIN_NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)%?$/;
/** A sign, then only digits, blanks, separators and brackets: "+91 98765 43210", "-1.234", "-(12)". No second sign: "+1-555" is a sum to a spreadsheet. */
const SIGNED_DIGITS = /^[+-][\d\s.,()]*$/;

/** A text cell as a spreadsheet may open it: with a single quote before what it would run as a formula. */
export function neutralise(text: string): string {
  if (!RISKY.test(text) || PLAIN_NUMBER.test(text) || SIGNED_DIGITS.test(text) || /^-+\s*$/.test(text)) return text;
  return `'${text}`;
}

/** Whether a number's Cr or Dr says which side it is on: its plain value would lose that. */
const sided = (value: CellValue) => value.kind === "number" && /(?:^| )(?:Cr|Dr|CR|DR)(?:$|[^\p{L}])/u.test(value.style.suffix);

/**
 * A cell's value as the CSV holds it. `asWritten`: the number's plain value would lose what its
 * text says (its column holds amounts in several currencies), so its text is written.
 */
export function csvValue(value: CellValue, asWritten = false): string {
  if (value.kind === "number") return asWritten || sided(value) ? neutralise(value.text) : value.plain;
  return value.kind === "date" ? value.iso.replace("T", " ") : neutralise(value.text);
}

/**
 * What a spreadsheet must not cut or trim: the RFC's comma, quote and line break, a semicolon and a
 * tab (the separators of other locales), a blank or an apostrophe at an end. `text`: the field is
 * a text and not a number of ours; one that starts with a sign is quoted as well.
 */
const field = (s: string, text: boolean) => (/[",;\t\r\n]/.test(s) || /^[\s']|\s$/.test(s) || (text && RISKY.test(s) && !/^-+$/.test(s)) ? `"${s.replace(/"/g, '""')}"` : s);

/** The rows of a sheet as fields: a merged cell's value stands in its first cell. */
export function csvRows(sheet: Sheet): string[][] {
  return csvFields(sheet).map((row) => row.map((f) => f.value));
}

/** `csvRows` with, for each field, whether it is a text (not a plain number or a date of ours). */
function csvFields(sheet: Sheet): { value: string; text: boolean }[][] {
  const width = Math.max(1, maxOf(sheet.rows, (r) => (r.length ? r[r.length - 1].col + 1 : 0)));
  // The columns whose amounts are in more than one currency: "100 USD" and "100 EUR" are not both 100.
  const currencies = new Map<number, string>();
  const mixed = new Set<number>();
  for (const cells of sheet.rows) {
    for (const c of cells) {
      const currency = c.value.kind === "number" ? currencyOf(c.value.style) : "";
      if (!currency) continue;
      const had = currencies.get(c.col);
      if (had === undefined) currencies.set(c.col, currency);
      else if (had !== currency) mixed.add(c.col);
    }
  }
  return sheet.rows.map((cells) => {
    const row = Array.from({ length: width }, () => ({ value: "", text: false }));
    for (const c of cells) {
      const value = csvValue(c.value, mixed.has(c.col) && c.value.kind === "number" && currencyOf(c.value.style) !== "");
      row[c.col] = { value, text: c.value.kind === "text" || (c.value.kind === "number" && value !== c.value.plain) };
    }
    return row;
  });
}

export function writeCsv(sheet: Sheet): Uint8Array {
  const parts: string[] = [BOM];
  for (const row of csvFields(sheet)) parts.push(row.map((f) => field(f.value, f.text)).join(","), "\r\n");
  return new TextEncoder().encode(parts.join(""));
}

/** Reads a CSV back into rows of fields (RFC 4180), for the read-back check. Null when it is not well-formed. */
export function parseCsv(bytes: Uint8Array): string[][] | null {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return null;
  }
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  while (i < text.length) {
    let value = "";
    if (text[i] === '"') {
      i++;
      for (;;) {
        const end = text.indexOf('"', i);
        if (end < 0) return null;
        value += text.slice(i, end);
        i = end + 1;
        if (text[i] !== '"') break;
        value += '"';
        i++;
      }
      if (i < text.length && text[i] !== "," && text[i] !== "\r") return null;
    } else {
      let to = i;
      while (to < text.length && text[to] !== "," && text[to] !== "\r") to++;
      value = text.slice(i, to);
      if (value.includes('"') || value.includes("\n")) return null;
      i = to;
    }
    row.push(value);
    if (text[i] === ",") i++;
    else {
      if (text[i] !== "\r" || text[i + 1] !== "\n") return null;
      i += 2;
      rows.push(row);
      row = [];
    }
  }
  return row.length ? null : rows;
}
