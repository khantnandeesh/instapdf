/**
 * The .csv writer (spec docs/specs/f14-pdf-to-office.md §6 "CSV"): one file per sheet, as RFC 4180
 * has it (fields with a comma, a quote or a line break in quotes, a quote doubled, lines ended by
 * CR LF, every line with the same number of fields), in UTF-8 with a byte order mark so Excel reads
 * the characters right.
 *
 * A CSV holds values: a number is written plain (1234.50 for "1,234.50" and for "1.234,50", -12 for
 * "(12)", 12.5% as it is), a date as 2024-03-12. A text cell that a spreadsheet would take for a
 * formula is made harmless as OWASP's "CSV Injection" page says: a single quote goes before a cell
 * that starts with =, +, -, @, a tab, a carriage return or a line feed (or the full-width forms of
 * the four signs). Our own plain numbers are left as they are, and so is a lone dash.
 */
import { maxOf } from "./extent";
import type { CellValue } from "./cell-values";
import type { Sheet } from "./sheets";

const BOM = "﻿";
const RISKY = /^[=+\-@\t\r\n＝＋－＠]/;
const PLAIN_NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)%?$/;

/** A text cell as a spreadsheet may open it: with a single quote before what it would run as a formula. */
export function neutralise(text: string): string {
  if (!RISKY.test(text) || PLAIN_NUMBER.test(text) || /^-+\s*$/.test(text)) return text;
  return `'${text}`;
}

/** A cell's value as the CSV holds it. */
export function csvValue(value: CellValue): string {
  return value.kind === "number" ? value.plain : value.kind === "date" ? value.iso.replace("T", " ") : neutralise(value.text);
}

const field = (s: string) => (/[",\r\n]/.test(s) || /^[\s']|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** The rows of a sheet as fields: a merged cell's value stands in its first cell. */
export function csvRows(sheet: Sheet): string[][] {
  const width = Math.max(1, maxOf(sheet.rows, (r) => (r.length ? r[r.length - 1].col + 1 : 0)));
  return sheet.rows.map((cells) => {
    const row = new Array<string>(width).fill("");
    for (const c of cells) row[c.col] = csvValue(c.value);
    return row;
  });
}

export function writeCsv(sheet: Sheet): Uint8Array {
  const parts: string[] = [BOM];
  for (const row of csvRows(sheet)) parts.push(row.map(field).join(","), "\r\n");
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
