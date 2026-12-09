import { describe, expect, it } from "vitest";
import { mergesOf, planWorkbook, sheetNames, MAX_CELL_CHARS, MAX_SHEET_NAME, type Sheet, type Workbook } from "./sheets";
import type { PageModel, TextLine } from "./page-model";
import { continuation, gridTables } from "./tables";
import { h, line, model, page, v } from "./test-model";

/** A line whose characters are all 5 pt wide (size 10): `x` is its left edge, or with "r" its right edge. */
const cell = (text: string, x: number, y: number, side: "l" | "r" = "l", o: { bold?: boolean; size?: number } = {}): TextLine => line(text, side === "r" ? x - 5 * text.length : x, y, { advance: 0.5, ...o });
/** A sheet in short: each row's cells as "col:value", a number as #n, a date as @iso. */
const rowsOf = (sheet: Sheet) => sheet.rows.map((r) => r.map((c) => `${c.col}:${c.value.kind === "number" ? `#${c.value.value}` : c.value.kind === "date" ? `@${c.value.iso}` : c.value.text}`).join(" | "));
const plan = (pages: PageModel[], content: "tables" | "page" = "tables", sheets: "per-table" | "per-page" | "one" = "per-table"): Workbook => planWorkbook(model(pages), { content, sheets });

/** A statement page: a header row, then `rows` rows of date, text and two right-aligned amounts, 14 pt apart from `top`. */
function statementPage(first: number, rows: number, o: { top?: number; header?: boolean; lead?: TextLine[]; tail?: TextLine[] } = {}): PageModel {
  const top = o.top ?? 100;
  const lines: TextLine[] = [...(o.lead ?? [])];
  if (o.header !== false) lines.push(cell("Date", 72, top, "l", { bold: true }), cell("Particulars", 150, top, "l", { bold: true }), cell("Amount", 420, top, "r", { bold: true }), cell("Balance", 520, top, "r", { bold: true }));
  for (let i = 0; i < rows; i++) {
    const y = top + 14 * (i + 1);
    const n = first + i;
    lines.push(cell(`${String(13 + (n % 15)).padStart(2, "0")}/04/2025`, 72, y), cell(`Payment number ${n}`, 150, y), cell(`${n},250.00`, 420, y, "r"), cell(`12,${String(10 + n).padStart(2, "0")},500.75`, 520, y, "r"));
  }
  return page([...lines, ...(o.tail ?? [])]);
}

describe("tables found whole (spec f14-pdf-to-office.md §6 \"Tables found well\"; AC-1955)", () => {
  it("joins the pieces of one table: a label that reaches under the number column, a section's name, a line across the columns", () => {
    const lines = [
      cell("Account", 72, 100), cell("2024", 330, 100, "r"), cell("2025", 400, 100, "r"),
      cell("Assets", 72, 114, "l", { bold: true }),
      cell("1", 72, 128), cell("Bank credit", 90, 128), cell("8.3", 330, 128, "r"), cell("6.7", 400, 128, "r"),
      cell("2", 72, 142), cell("Securities", 90, 142), cell("21.6", 330, 142, "r"), cell("-2.3", 400, 142, "r"),
      cell("3", 72, 156), cell("Loans", 90, 156), cell("2.4", 330, 156, "r"), cell("11.4", 400, 156, "r"),
      // The number and its label read as one line: it bridges the gap the three rows above keep.
      cell("4 Cash assets", 72, 170), cell("34.0", 330, 170, "r"), cell("-23.2", 400, 170, "r"),
      cell("Liabilities", 72, 184, "l", { bold: true }),
      cell("5 Deposits", 72, 198), cell("10.9", 330, 198, "r"), cell("0.9", 400, 198, "r"),
      cell("6 Borrowings", 72, 212), cell("-1.4", 330, 212, "r"), cell("8.4", 400, 212, "r"),
      cell("Percent changes are at a simple annual rate and have been adjusted for breaks in the series.", 72, 250),
    ];
    const { tables, rest } = gridTables(lines, []);
    expect(tables).toHaveLength(1);
    expect(tables[0].cols).toHaveLength(4);
    expect(rest.map((l) => l.text)).toEqual([lines[lines.length - 1].text]);
    const book = plan([page(lines)]);
    expect(book.tables).toBe(1);
    expect(rowsOf(book.sheets[0])).toEqual([
      "0:Account | 1:2024 | 2:2025",
      "0:Assets",
      "0:1 Bank credit | 1:#8.3 | 2:#6.7",
      "0:2 Securities | 1:#21.6 | 2:#-2.3",
      "0:3 Loans | 1:#2.4 | 2:#11.4",
      "0:4 Cash assets | 1:#34 | 2:#-23.2",
      "0:Liabilities",
      "0:5 Deposits | 1:#10.9 | 2:#0.9",
      "0:6 Borrowings | 1:#-1.4 | 2:#8.4",
    ]);
    // The years over their columns are names, not numbers; the header is kept in view.
    expect(book.sheets[0].frozen).toBe(1);
  });

  it("cuts numbers the engine read as one line at the table's columns, and leaves a heading of two words whole", () => {
    const joined = line("18,472.8 19,084.0", 250, 156, { advance: 0.5 });
    // (A gap of 25 pt between the two numbers, as the columns have.)
    joined.words[1].x0 += 22;
    joined.words[1].x1 += 22;
    joined.box.x1 += 22;
    const lines = [
      cell("Account", 72, 100), cell("Oct", 290, 100, "r"), cell("Nov", 357, 100, "r"),
      cell("Week ending", 300, 88),
      cell("Bank credit", 72, 114), cell("5,658.9", 290, 114, "r"), cell("5,733.8", 357, 114, "r"),
      cell("Securities", 72, 128), cell("4,677.9", 290, 128, "r"), cell("4,740.5", 357, 128, "r"),
      cell("Loans", 72, 142), cell("2,714.0", 290, 142, "r"), cell("2,730.3", 357, 142, "r"),
      cell("Deposits", 72, 156), joined,
    ];
    const book = plan([page(lines)]);
    expect(rowsOf(book.sheets[0])).toEqual(["2:Week ending", "0:Account | 1:Oct | 2:Nov", "0:Bank credit | 1:#5658.9 | 2:#5733.8", "0:Securities | 1:#4677.9 | 2:#4740.5", "0:Loans | 1:#2714 | 2:#2730.3", "0:Deposits | 1:#18472.8 | 2:#19084"]);
    expect(book.sheets[0].frozen).toBe(2);
  });

  it("parts two columns set close together, where a free space runs between them down four rows or more", () => {
    // A date and its text 9 pt apart, where a word space is 5 pt: the engine reads them as one line.
    const dated = (i: number, text: string) => {
      const l = cell(`${10 + i}/04/2025 ${text}`, 72, 100 + 14 * i);
      for (const w of l.words.slice(1)) {
        w.x0 += 4;
        w.x1 += 4;
      }
      l.box.x1 += 4;
      return l;
    };
    const lines = [0, 1, 2, 3, 4].flatMap((i) => [dated(i, `Shop ${i}`), cell(`${i + 1}00.50`, 400, 100 + 14 * i, "r")]);
    const book = plan([page(lines)]);
    expect(rowsOf(book.sheets[0])[0]).toBe("0:@2025-04-10 | 1:Shop 0 | 2:#100.5");
    expect(book.sheets[0].widths).toHaveLength(3);
    // Rows that all begin with the same word are not cut after it: the space there is a word space.
    const same = [0, 1, 2, 3, 4].flatMap((i) => [cell(`Payment number ${i}`, 72, 100 + 14 * i), cell(`${i + 1}00.50`, 400, 100 + 14 * i, "r")]);
    expect(rowsOf(plan([page(same)]).sheets[0])[0]).toBe("0:Payment number 0 | 1:#100.5");
  });

  it("does not take two columns of running text under a table into it", () => {
    const table = [0, 1, 2].flatMap((i) => [cell(`Item ${i}`, 72, 100 + 14 * i), cell(`${i + 2}`, 200, 100 + 14 * i, "r"), cell(`${i + 1}.50`, 300, 100 + 14 * i, "r")]);
    const prose = [0, 1, 2, 3].flatMap((i) => [line("the quick brown fox jumps over the lazy dog again", 72, 160 + 12 * i, { right: 290 }), line("and the second column carries on with more words", 310, 160 + 12 * i, { right: 528 })]);
    const { tables } = gridTables([...table, ...prose], []);
    expect(tables).toHaveLength(1);
    expect(tables[0].rows).toHaveLength(4);
  });
});

describe("statistics tables as they are printed (spec §6 \"Tables found well\"; AC-1955)", () => {
  /** A joined line: words 5 pt wide a character, each starting where `starts` says. */
  const joined = (words: string[], starts: number[], y: number): TextLine => {
    const l = cell(words.join(" "), starts[0], y);
    l.words.filter((w) => w.text.trim()).forEach((w, i) => {
      const width = w.x1 - w.x0;
      w.x0 = starts[i];
      w.x1 = starts[i] + width;
    });
    l.box.x1 = l.words[l.words.length - 1].x1;
    return l;
  };

  it("takes a footnote's mark set raised in the text's own size into its cell, not for a cell of its own", () => {
    const lines = [
      cell("Account", 72, 100), cell("Q1", 300, 100, "r"), cell("Q2", 370, 100, "r"), cell("r", 370, 96),
      ...[0, 1, 2, 3].flatMap((i) => [cell(`Credit ${i}`, 72, 114 + 14 * i), cell(`${i + 1}.5`, 300, 114 + 14 * i, "r"), cell(`${i + 2}.7`, 370, 114 + 14 * i, "r")]),
      // "Credit 1" has the mark "2" against its end, 3 pt above its baseline.
      cell("2", 112, 125),
    ];
    const sheet = plan([page(lines)]).sheets[0];
    expect(rowsOf(sheet)).toEqual(["0:Account | 1:Q1 | 2:Q2ʳ", "0:Credit 0 | 1:#1.5 | 2:#2.7", "0:Credit 1² | 1:#2.5 | 2:#3.7", "0:Credit 2 | 1:#3.5 | 2:#4.7", "0:Credit 3 | 1:#4.5 | 2:#5.7"]);
  });

  it("keeps a number with raised digits a number only where the document uses them as a footnote's mark; an exponent stays text (AC-1988)", () => {
    const rows = (marked: string) => [0, 1, 2, 3].flatMap((i) => [cell(`Credit line ${"abcd"[i]}`, 72, 114 + 14 * i), cell(`${i + 1}.5`, 300, 114 + 14 * i, "r"), cell(i === 1 ? marked : `${i + 2}.7`, 370, 114 + 14 * i, "r")]);
    const head = [cell("Account", 72, 100), cell("Q1", 300, 100, "r"), cell("Q2", 370, 100, "r")];
    /** A raised piece set against the right edge of the number in the last column of the second row. */
    const raised = (text: string) => cell(text, 370.2, 128 - 4, "l", { size: 6 });
    const second = (lines: TextLine[]) => rowsOf(plan([page(lines)]).sheets[0])[2];
    // "10" with a raised 6 and nothing that makes 6 a footnote's mark: 10⁶, as written, not the number 10.
    expect(second([...head, ...rows("10"), raised("6")])).toBe("0:Credit line b | 1:#2.5 | 2:10⁶");
    // A raised minus, plus or n is never a mark, whatever the notes say.
    expect(second([...head, ...rows("10"), raised("-3"), cell("3", 72, 196, "l", { size: 6 }), cell("Revised figures.", 76, 200)])).toBe("0:Credit line b | 1:#2.5 | 2:10⁻³");
    // The same 6 where a note under the table begins with it: the number 10, shown with its mark.
    const note = [cell("6", 72, 196, "l", { size: 6 }), cell("Includes loans made in the quarter before.", 76, 200)];
    const marked = plan([page([...head, ...rows("10"), raised("6"), ...note])]).sheets[0];
    expect(rowsOf(marked)[2]).toBe("0:Credit line b | 1:#2.5 | 2:#10");
    expect(marked.rows[2][2].value).toMatchObject({ kind: "number", value: 10, text: "10⁶", style: { suffix: "⁶" } });
    // And where a name of the table carries it ("Credit line c" with a raised 6).
    const named = [...head, ...rows("10"), raised("6"), cell("6", 72 + 5 * "Credit line c".length + 0.2, 142 - 4, "l", { size: 6 })];
    expect(rowsOf(plan([page(named)]).sheets[0]).slice(2, 4)).toEqual(["0:Credit line b | 1:#2.5 | 2:#10", "0:Credit line c⁶ | 1:#3.5 | 2:#4.7"]);
  });

  it("gives a table whose box has no size a width Excel takes (AC-2005)", () => {
    const lines = [cell("Item", 72, 100), cell("Amount", 300, 100, "r"), ...[0, 1, 2, 3].flatMap((i) => [cell(`Receipts ${i}`, 72, 114 + 14 * i), cell(`${i + 1}6249`, 300, 114 + 14 * i, "r")])];
    const endless = lines.map((l) => (l.text === "Amount" ? { ...l, box: { ...l.box, x1: Infinity }, words: l.words.map((w) => ({ ...w, x1: Infinity })) } : l));
    for (const content of ["tables", "page"] as const) for (const sheet of plan([page(endless, { width: Infinity })], content).sheets) for (const w of sheet.widths) expect(w >= 3 && w <= 80, `${content}: ${w}`).toBe(true);
  });

  it("does not take a power in the document's text for a footnote's mark: \"speed²\" leaves \"10²\" as written (AC-2004)", () => {
    const head = [cell("Account", 72, 100), cell("Q1", 300, 100, "r"), cell("Q2", 370, 100, "r")];
    const rows = [0, 1, 2, 3].flatMap((i) => [cell(`Credit line ${"abcd"[i]}`, 72, 114 + 14 * i), cell(`${i + 1}.5`, 300, 114 + 14 * i, "r"), cell(i === 1 ? "10" : `${i + 2}.7`, 370, 114 + 14 * i, "r")]);
    const raised = (text: string, x: number, y: number) => cell(text, x, y - 4, "l", { size: 6 });
    const second = (extra: TextLine[], content: "tables" | "page" = "tables") => rowsOf(plan([page([...head, ...rows, raised("2", 370.2, 128), ...extra])], content).sheets[0])[2];
    // A sentence under the table with a word that ends in a raised 2.
    const speed = [cell("Measured at the square of the speed", 72, 260), raised("2", 72 + 5 * "Measured at the square of the speed".length + 0.2, 260)];
    for (const content of ["tables", "page"] as const) expect(second(speed, content), content).toBe("0:Credit line b | 1:#2.5 | 2:10²");
    // The same with the note the 2 marks: a number with its mark.
    const note = [raised("2", 72, 280), cell("Estimated.", 76, 280)];
    for (const content of ["tables", "page"] as const) expect(second([...speed, ...note], content), content).toBe("0:Credit line b | 1:#2.5 | 2:#10");
    // A name in another table of the document carries the 2: it says nothing of this table.
    const other = [0, 1, 2, 3].flatMap((i) => [cell(`Rate ${i}`, 72, 400 + 14 * i), cell(`${i + 1}.25`, 320, 400 + 14 * i, "r"), cell(`${i + 2}.75`, 420, 400 + 14 * i, "r")]);
    expect(second([...other, raised("2", 72 + 5 * "Rate 1".length + 0.2, 414)])).toBe("0:Credit line b | 1:#2.5 | 2:10²");
  });

  it("parts the names from a column of numbers set to one right edge, where a long name reaches under the widest number", () => {
    const lines = [
      cell("Total percent change at an annual rate", 72, 100), cell("5.7", 300, 100, "r"), cell("7.7", 370, 100, "r"),
      cell("Revolving", 72, 114), cell("6.9", 300, 114, "r"), cell("15.4", 370, 114, "r"),
      cell("Nonrevolving", 72, 128), cell("5.4", 300, 128, "r"), cell("5.4", 370, 128, "r"),
      // 255 to 300: under the name of the first row, which ends at 262.
      cell("Outstanding", 72, 142), cell("14,512.75", 300, 142, "r"), cell("4,858.4", 370, 142, "r"),
      cell("Flow", 72, 156), cell("237.8", 300, 156, "r"), cell("345.7", 370, 156, "r"),
    ];
    expect(rowsOf(plan([page(lines)]).sheets[0])).toEqual(["0:Total percent change at an annual rate | 1:#5.7 | 2:#7.7", "0:Revolving | 1:#6.9 | 2:#15.4", "0:Nonrevolving | 1:#5.4 | 2:#5.4", "0:Outstanding | 1:#14512.75 | 2:#4858.4", "0:Flow | 1:#237.8 | 2:#345.7"]);
  });

  it("cuts rows whose numbers were read as one line at the columns of the rows that were not, wide numbers standing close", () => {
    // Wide numbers 3 pt apart read as one line; the narrow ones in the same columns are lines of their own.
    const wide = (label: string, y: number, n: string[]) => [cell(label, 72, y), joined(n, [255, 295, 335], y)];
    const narrow = (label: string, y: number, n: string[]) => [cell(label, 72, y), ...n.map((v, i) => cell(v, 290 + 40 * i, y, "r"))];
    const lines = [
      ...wide("Total", 100, ["4,512.7", "4,858.4", "4,988.2"]),
      ...wide("Banks", 114, ["1,827.2", "2,032.8", "2,117.6"]),
      ...wide("Others", 128, ["1,436.4", "1,487.3", "1,462.2"]),
      ...narrow("Unions", 142, ["64.7", "74.7", "82.5"]),
      ...narrow("Funds", 156, ["24.7", "22.3", "20.8"]),
      ...narrow("Trusts", 170, ["22.0", "18.9", "18.6"]),
      // A row's name and its values read as one line.
      joined(["Nonrevolving", "3,479.2", "3,665.8", "3,689.4"], [72, 255, 295, 335], 184),
      ...narrow("Lenders", 198, ["67.4", "56.2", "58.1"]),
    ];
    const { tables, rest } = gridTables(lines, []);
    expect(tables).toHaveLength(1);
    expect(rest).toEqual([]);
    expect(rowsOf(plan([page(lines)]).sheets[0])).toEqual([
      "0:Total | 1:#4512.7 | 2:#4858.4 | 3:#4988.2",
      "0:Banks | 1:#1827.2 | 2:#2032.8 | 3:#2117.6",
      "0:Others | 1:#1436.4 | 2:#1487.3 | 3:#1462.2",
      "0:Unions | 1:#64.7 | 2:#74.7 | 3:#82.5",
      "0:Funds | 1:#24.7 | 2:#22.3 | 3:#20.8",
      "0:Trusts | 1:#22 | 2:#18.9 | 3:#18.6",
      "0:Nonrevolving | 1:#3479.2 | 2:#3665.8 | 3:#3689.4",
      "0:Lenders | 1:#67.4 | 2:#56.2 | 3:#58.1",
    ]);
  });

  it("reads a grid drawn around the columns only by its baselines, and keeps a heading over two columns out of the columns", () => {
    // Rules between the columns and around the header; none between the rows.
    const rules = [h(80, 250, 480), h(110, 250, 480), h(190, 250, 480), v(250, 80, 190), v(330, 80, 190), v(480, 80, 190), v(405, 95, 190), h(95, 330, 480)];
    const lines = [
      cell("Change from week ended", 350, 91),
      cell("Item", 72, 105), cell("Week ended", 325, 105, "r"), cell("Nov 25, 2026", 400, 105, "r"), cell("Dec 3, 2025", 475, 105, "r"),
      ...[0, 1, 2, 3, 4].flatMap((i) => [cell(`Credit ${i}`, 72, 124 + 14 * i), cell(`${i + 1},707,651`, 325, 124 + 14 * i, "r"), cell(i % 2 ? "-    5,952" : "+   14,035", 400, 124 + 14 * i, "r"), cell(`+  ${i + 1}99,941`, 475, 124 + 14 * i, "r")]),
    ];
    const book = plan([page(lines, { rules })]);
    expect(book.tables).toBe(1);
    const sheet = book.sheets[0];
    expect(rowsOf(sheet)).toEqual([
      "2:Change from week ended",
      "0:Item | 1:Week ended | 2:Nov 25, 2026 | 3:Dec 3, 2025",
      "0:Credit 0 | 1:#1707651 | 2:#14035 | 3:#199941",
      "0:Credit 1 | 1:#2707651 | 2:#-5952 | 3:#299941",
      "0:Credit 2 | 1:#3707651 | 2:#14035 | 3:#399941",
      "0:Credit 3 | 1:#4707651 | 2:#-5952 | 3:#499941",
      "0:Credit 4 | 1:#5707651 | 2:#14035 | 3:#599941",
    ]);
    // The heading is one cell over its two columns; the dates over the numbers are names, and the header is two rows.
    expect(mergesOf(sheet)).toEqual([{ row: 0, col: 2, rowSpan: 1, colSpan: 2 }]);
    expect(sheet.frozen).toBe(2);
  });

  it("ends a table at the rule drawn under it: the notes set in two columns below are not its rows", () => {
    const rules = [h(92, 70, 480), h(180, 70, 480)];
    const lines = [
      cell("Item", 72, 86), cell("2025", 300, 86, "r"), cell("2026", 400, 86, "r"),
      ...[0, 1, 2, 3, 4].flatMap((i) => [cell(`Receipts ${i}`, 72, 106 + 14 * i), cell(`${i + 1}6249`, 300, 106 + 14 * i, "r"), cell(`${i + 2}4936`, 400, 106 + 14 * i, "r")]),
      cell("1", 72, 196), cell("The estimate is adjusted for the amount receivable from the States.", 82, 198), cell("2", 72, 210), cell("Includes the drawdown of the cash balance held at the start of the year.", 82, 212),
    ];
    const { tables, rest } = gridTables(lines, rules);
    expect(tables).toHaveLength(1);
    expect(tables[0].rows).toHaveLength(6 + 1);
    expect(rest).toHaveLength(4);
  });

  it("cuts a line of two texts at a wide blank over the free space between two columns", () => {
    // Two columns of names (two languages), then a number. One row's names came as one line.
    const pair = (a: string, b: string, y: number, n: string) => [cell(a, 72, y), cell(b, 200, y), cell(n, 400, y, "r")];
    const lines = [
      ...pair("1. Einnahmen", "1. Receipts", 100, "3036619"),
      ...pair("2. Steuern", "2. Tax revenue", 114, "2500039"),
      ...pair("3. Sonstige", "3. Other revenue", 128, "536580"),
      joined(["4.", "Zuschüsse", "an", "Länder", "4.", "Grants", "to", "states"], [72, 87, 137, 152, 200, 215, 250, 265], 142), cell("272656", 400, 142, "r"),
      ...pair("5. Zinsen", "5. Interest", 156, "1115575"),
    ];
    expect(rowsOf(plan([page(lines)]).sheets[0])[3]).toBe("0:4. Zuschüsse an Länder | 1:4. Grants to states | 2:#272656");
  });

  it("puts a column of currency signs into the amounts beside it", () => {
    const row = (label: string, y: number, a: string, b: string, sign = false) => [cell(label, 72, y), ...(sign ? [cell("$", 250, y), cell("$", 350, y)] : []), cell(a, 320, y, "r"), cell(b, 420, y, "r")];
    // (The totals have two groups each: they say how their columns' commas read. Without them the amounts are text, below.)
    const lines = [...row("Products", 100, "969,958", "967,184", true), ...row("Services", 114, "24,972", "22,314"), ...row("Leases", 128, "1,204", "1,311"), ...row("Total net sales", 142, "1,096,134", "1,090,809", true)];
    const sheet = plan([page(lines)]).sheets[0];
    expect(rowsOf(sheet)).toEqual(["0:Products | 1:#969958 | 2:#967184", "0:Services | 1:#24972 | 2:#22314", "0:Leases | 1:#1204 | 2:#1311", "0:Total net sales | 1:#1096134 | 2:#1090809"]);
    expect(sheet.widths).toHaveLength(3);
    // The sign is shown with its amount.
    const first = sheet.rows[0][1].value;
    expect(first.kind === "number" && first.style.prefix).toBe("$ ");
  });

  it("keeps amounts as text when nothing in the document says how 69,958 reads, folds their signs all the same, and counts them (AC-1984)", () => {
    const row = (label: string, y: number, a: string, b: string, sign = false) => [cell(label, 72, y), ...(sign ? [cell("$", 250, y), cell("$", 350, y)] : []), cell(a, 320, y, "r"), cell(b, 420, y, "r")];
    const table = [...row("Products", 100, "69,958", "67,184", true), ...row("Services", 114, "24,972", "22,314"), ...row("Leases", 128, "1,204", "1,311"), ...row("Units", 142, "950", "875")];
    const book = plan([page(table)]);
    // The dollar sign says nothing about the comma: text, as written, with the sign. A number that reads one way is a number.
    expect(rowsOf(book.sheets[0])).toEqual(["0:Products | 1:$ 69,958 | 2:$ 67,184", "0:Services | 1:24,972 | 2:22,314", "0:Leases | 1:1,204 | 2:1,311", "0:Units | 1:#950 | 2:#875"]);
    expect(book.unsure).toEqual({ cells: 6, mark: "," });
    // The document's text outside the table may say it: a sentence with a number that reads one way only.
    const note = cell("Net sales for the year were 1,234,567.25 in all, as the statement above shows.", 72, 260);
    const told = plan([page([...table, note])]);
    expect(rowsOf(told.sheets[0])).toEqual(["0:Products | 1:#69958 | 2:#67184", "0:Services | 1:#24972 | 2:#22314", "0:Leases | 1:#1204 | 2:#1311", "0:Units | 1:#950 | 2:#875"]);
    expect(told.unsure).toEqual({ cells: 0, mark: "" });
    // A sentence on another page says it as well; one with a lone "2.5" in it does not.
    expect(plan([page(table), page([cell("Totals of 12,34,567.00 and more are given in rupees.", 72, 100)])]).unsure.cells).toBe(0);
    expect(plan([page([...table, cell("See section 2.5 of the annual report for the method used.", 72, 260)])]).unsure.cells).toBe(6);
    // Nor does a number with one separator, however often: a firmware's version or a reference in a sentence must not
    // make 69.958 of 69,958 (AC-2003). In either layout of the sheet, and as a line of its own on the page.
    for (const stray of ["Firmware 2.100.300 required", "Period 01.01.2024 to 31.12.2024, ref 12.345.678-9", "In all 1,234,567 units were sold.", "2.100.300"]) {
      for (const content of ["tables", "page"] as const) {
        const strayed = plan([page([...table, cell(stray, 72, 260)])], content);
        expect(strayed.unsure, `${stray} (${content})`).toEqual({ cells: 6, mark: "," });
        expect(rowsOf(strayed.sheets[0])[1], `${stray} (${content})`).toBe("0:Services | 1:24,972 | 2:22,314");
      }
    }
    // Another table of the document says it before the text does (the table, then the document).
    const other = [0, 1, 2, 3].flatMap((i) => [cell(`Rate ${i}`, 72, 400 + 14 * i), cell(`${i + 1}.25`, 320, 400 + 14 * i, "r"), cell(`${i + 2}.75`, 420, 400 + 14 * i, "r")]);
    expect(plan([page(table), page(other)]).unsure.cells).toBe(0);
    // Evidence both ways in the document: text.
    expect(plan([page(table), page([cell("Der Umsatz lag bei 1.234,56 Euro, in dollars 1,234.56 at the time.", 72, 100)])]).unsure.cells).toBe(6);
  });

  it("has no header of amounts in a table set all in bold", () => {
    const lines = [cell("Item", 72, 100, "l", { bold: true }), cell("Amount", 300, 100, "r", { bold: true }), ...[0, 1, 2, 3].flatMap((i) => [cell(`Receipts ${i}`, 72, 114 + 14 * i, "l", { bold: true }), cell(`${i + 1}6249`, 300, 114 + 14 * i, "r", { bold: true })]), cell("A note under the table, not in bold.", 72, 240)];
    const sheet = plan([page(lines)]).sheets[0];
    expect(sheet.frozen).toBe(1);
    expect(sheet.rows[1][1].value).toMatchObject({ kind: "number", value: 16249 });
  });

  it("keeps a date written in words whole where it stands over two number columns", () => {
    // "December 4, 2026" is a name and two numbers by its words; it is one cell.
    const lines = [
      cell("Assets", 72, 100), joined(["December", "4,", "2026"], [300, 348, 362], 100), cell("2025", 470, 100, "r"),
      ...[0, 1, 2, 3].flatMap((i) => [cell(`Holding ${i}`, 72, 114 + 14 * i), cell(`${i + 1},204`, 320, 114 + 14 * i, "r"), cell(`${i + 2},311`, 390, 114 + 14 * i, "r"), cell(`${i + 3},118`, 470, 114 + 14 * i, "r")]),
      // (What says how the commas read, AC-1984: a sentence of the document with a number that reads one way.)
      cell("Total holdings of 1,234,567.00 are held in trust for the members of the fund.", 72, 300),
    ];
    const sheet = plan([page(lines)]).sheets[0];
    // One cell over columns 1 and 2, read as the date it is; nothing of it in column 2.
    expect(sheet.rows[0].map((c) => c.col)).toEqual([0, 1, 3]);
    expect(sheet.rows[0][1].value).toMatchObject({ kind: "date", iso: "2026-12-04" });
    expect(rowsOf(sheet).slice(1)).toEqual(["0:Holding 0 | 1:#1204 | 2:#2311 | 3:#3118", "0:Holding 1 | 1:#2204 | 2:#3311 | 3:#4118", "0:Holding 2 | 1:#3204 | 2:#4311 | 3:#5118", "0:Holding 3 | 1:#4204 | 2:#5311 | 3:#6118"]);
  });
});

describe("rows (spec §6; AC-1956)", () => {
  it("joins a cell's wrapped text with a blank and lines that start anew with a line break", () => {
    const rules = [h(100, 100, 400), h(150, 100, 400), h(200, 100, 400), v(100, 100, 200), v(250, 100, 200), v(400, 100, 200)];
    const lines = [
      // The first line reaches the cell's right edge: the next is its text going on.
      cell("A long description that fills", 104, 115), cell("the cell and wraps", 104, 127), cell("12.50", 396, 115, "r"),
      // Short lines: an address, one line under the other.
      cell("Mill Lane", 104, 165), cell("York", 104, 177), cell("7.00", 396, 165, "r"),
    ];
    const book = plan([page(lines, { rules })]);
    expect(rowsOf(book.sheets[0])).toEqual(["0:A long description that fills the cell and wraps | 1:#12.5", "0:Mill Lane\nYork | 1:#7"]);
    expect(book.sheets[0].rows[1][0].wrap).toBe(true);
  });

  it("puts a numbered label and the line with its values together, and a text line under a row into that row", () => {
    const lines = [
      cell("Account", 72, 100), cell("2025", 400, 100, "r"), cell("2026", 470, 100, "r"),
      cell("27 Securities", 72, 114), cell("4,740.5", 400, 114, "r"), cell("4,802.1", 470, 114, "r"),
      cell("28 Cash assets", 72, 128), cell("3,035.5", 400, 128, "r"), cell("3,041.7", 470, 128, "r"),
      cell("29 Loans to banks", 72, 142), cell("5.6", 400, 142, "r"), cell("10.6", 470, 142, "r"),
      cell("30 Total federal funds sold and", 72, 156),
      cell("reverse RPs", 82, 170), cell("761.1", 400, 170, "r"), cell("772.9", 470, 170, "r"),
      cell("31 Other assets", 72, 184), cell("2,070.1", 400, 184, "r"), cell("2,198.2", 470, 184, "r"),
    ];
    expect(rowsOf(plan([page(lines)]).sheets[0])[4]).toBe("0:30 Total federal funds sold and\nreverse RPs | 1:#761.1 | 2:#772.9");
    // A description that wraps under its row, clear of the first column.
    const wrapped = [0, 1, 2, 3].flatMap((i) => [cell(`1${i}/04/2025`, 72, 100 + 28 * i), cell(`Payment ${i}`, 160, 100 + 28 * i), cell(`${i + 1}50.00`, 470, 100 + 28 * i, "r")]);
    wrapped.push(cell("second line of it", 160, 112));
    expect(rowsOf(plan([page(wrapped)]).sheets[0])[0]).toBe("0:@2025-04-10 | 1:Payment 0\nsecond line of it | 2:#150");
  });

  it("takes what stands between two rules for one row, in a table ruled under every row and not between its columns", () => {
    const lines: TextLine[] = [cell("Date", 72, 100, "l", { bold: true }), cell("Particulars", 150, 100, "l", { bold: true }), cell("Amount", 470, 100, "r", { bold: true })];
    const rules = [h(106, 70, 472)];
    for (let i = 0; i < 4; i++) {
      const y = 130 + 40 * i;
      // The text stands in two lines around the baseline its date and amount share.
      lines.push(cell("NEFT/Verma and Sons Hardware,", 150, y - 6), cell("invoice 2231", 150, y + 6), cell(`2${i}/04/2025`, 72, y), cell(`${i + 1},250.00`, 470, y, "r"));
      rules.push(h(y + 18, 70, 472));
    }
    const book = plan([page(lines, { rules })]);
    expect(book.sheets[0].rows).toHaveLength(5);
    expect(rowsOf(book.sheets[0])[1]).toBe("0:@2025-04-20 | 1:NEFT/Verma and Sons Hardware,\ninvoice 2231 | 2:#1250");
  });
});

describe("headers (spec §6 \"Structure\"; AC-1957)", () => {
  const grid = (first: string[][], bold = false) => {
    const rules = [h(100, 100, 400), h(130, 100, 400), h(160, 100, 400), h(190, 100, 400), v(100, 100, 190), v(250, 100, 190), v(400, 100, 190)];
    const lines = first.flatMap((r, i) => [cell(r[0], 104, 120 + 30 * i, "l", { bold: bold && i === 0 }), cell(r[1], 396, 120 + 30 * i, "r", { bold: bold && i === 0 })]);
    return plan([page(lines, { rules })]).sheets[0];
  };
  it("takes the first row of a drawn table for its header, keeps it in view and leaves its cells text", () => {
    const sheet = grid([["Item", "2025"], ["Flour", "174.00"], ["Butter", "187.20"]], true);
    expect(sheet.frozen).toBe(1);
    expect(rowsOf(sheet)).toEqual(["0:Item | 1:2025", "0:Flour | 1:#174", "0:Butter | 1:#187.2"]);
    expect(sheet.rows[0].every((c) => c.bold && c.border)).toBe(true);
  });
  it("has no header where the first row holds amounts: a list of names and values", () => {
    const sheet = grid([["Subtotal", "$85.00"], ["Tax", "$8.50"], ["Total", "$93.50"]]);
    expect(sheet.frozen).toBe(0);
    expect(rowsOf(sheet)).toEqual(["0:Subtotal | 1:#85", "0:Tax | 1:#8.5", "0:Total | 1:#93.5"]);
  });
  it("finds the header of a table without rules: the bold rows, the rows over a rule, the names over the values", () => {
    const body = (bold: boolean) => [cell("Item", 72, 100, "l", { bold }), cell("Qty", 300, 100, "r", { bold }), ...[0, 1, 2].flatMap((i) => [cell(`Flour ${i}`, 72, 114 + 14 * i), cell(`${i + 3}`, 300, 114 + 14 * i, "r")])];
    expect(plan([page(body(true))]).sheets[0].frozen).toBe(1);
    expect(plan([page(body(false))]).sheets[0].frozen).toBe(1);
    expect(plan([page(body(false), { rules: [h(104, 70, 302)] })]).sheets[0].frozen).toBe(1);
    // All text, nothing bold, no rule: no header is claimed.
    const names = [0, 1, 2, 3].flatMap((i) => [cell(`Name ${i}`, 72, 100 + 14 * i), cell(`Town ${i}`, 300, 100 + 14 * i)]);
    expect(plan([page(names)]).sheets[0].frozen).toBe(0);
  });
  it("keeps merged cells as merges, the header's group names among them", () => {
    // Orchard | Crop (over Trees, Tonnes); the last row's first two cells are one.
    const rules = [h(100, 100, 400), h(130, 200, 400), h(160, 100, 400), h(190, 100, 400), h(220, 100, 400), v(100, 100, 220), v(200, 100, 190), v(300, 130, 220), v(400, 100, 220)];
    const lines = [cell("Orchard", 104, 135), cell("Crop", 290, 120), cell("Trees", 296, 150, "r"), cell("Tonnes", 396, 150, "r"), cell("Brook", 104, 180), cell("1,240", 296, 180, "r"), cell("38.5", 396, 180, "r"), cell("All orchards", 104, 210), cell("99.9", 396, 210, "r")];
    const sheet = plan([page(lines, { rules })]).sheets[0];
    expect(mergesOf(sheet)).toEqual([{ row: 0, col: 0, rowSpan: 2, colSpan: 1 }, { row: 0, col: 1, rowSpan: 1, colSpan: 2 }, { row: 3, col: 0, rowSpan: 1, colSpan: 2 }]);
    expect(sheet.frozen).toBe(2);
    expect(rowsOf(sheet)[2]).toBe("0:Brook | 1:#1240 | 2:#38.5");
    // The cells a merged cell covers are there, empty, to carry its border.
    expect(sheet.rows[1].map((c) => `${c.col}:${c.value.text}`)).toEqual(["0:", "1:Trees", "2:Tonnes"]);
  });
});

describe("a table that goes on over pages (spec §6; AC-1958)", () => {
  const foot = (n: number) => [cell(`Page ${n} of 3`, 280, 800)];
  const head = [cell("Statement of account", 72, 60, "l", { size: 14 })];
  const pages = () => [statementPage(1, 20, { lead: head, tail: foot(1) }), statementPage(21, 20, { lead: head, tail: foot(2) }), statementPage(41, 8, { lead: head, tail: [...foot(3), cell("Closing balance 12,58,500.75", 72, 240)] })];

  it("is one table: the parts joined, the repeated header rows left out, every row once", () => {
    const book = plan(pages());
    expect([book.tables, book.sheets.length, book.rows]).toEqual([1, 1, 49]);
    const rows = rowsOf(book.sheets[0]);
    expect(rows[0]).toBe("0:Date | 1:Particulars | 2:Amount | 3:Balance");
    expect(rows.filter((r) => r.startsWith("0:Date"))).toHaveLength(1);
    expect(rows[1]).toBe("0:@2025-04-14 | 1:Payment number 1 | 2:#1250 | 3:#1211500.75");
    expect(rows[21]).toBe("0:@2025-04-19 | 1:Payment number 21 | 2:#21250 | 3:#1231500.75");
    expect(rows[48]).toBe("0:@2025-04-16 | 1:Payment number 48 | 2:#48250 | 3:#1258500.75");
    expect(book.sheets[0].frozen).toBe(1);
    // The amounts add up: the column is numbers throughout.
    const amounts = book.sheets[0].rows.slice(1).map((r) => r[2].value);
    expect(amounts.every((a) => a.kind === "number")).toBe(true);
    expect(amounts.reduce((n, a) => n + (a.kind === "number" ? a.value : 0), 0)).toBe(48 * 250 + (48 * 49 * 1000) / 2);
    expect(book.emptyPages).toEqual([]);
  });

  it("is joined when the later pages do not repeat the header, and when a later part lacks a column", () => {
    const bare = [statementPage(1, 20), statementPage(21, 20, { header: false, top: 40 }), statementPage(41, 8, { header: false, top: 40 })];
    const book = plan(bare);
    expect([book.tables, book.rows]).toEqual([1, 49]);
    // The last page has no amounts in its third column: its balance still stands under Balance.
    const short = statementPage(41, 5, { header: false, top: 40 });
    short.lines = short.lines.filter((l) => !/^\d+,250\.00$/.test(l.text));
    const joined = plan([statementPage(1, 20), short]);
    expect(joined.tables).toBe(1);
    expect(rowsOf(joined.sheets[0])[21]).toBe("0:@2025-04-24 | 1:Payment number 41 | 3:#1251500.75");
  });

  it("stays two tables where the next page's table has a title of its own, other columns, or a page without a table between", () => {
    const titled = [statementPage(1, 20, { lead: head }), statementPage(21, 20, { lead: [...head, cell("Table 2. Deposits by branch, not seasonally adjusted", 72, 76), cell("Figures for the second quarter", 72, 88)] })];
    expect(plan(titled).tables).toBe(2);
    const other = page([0, 1, 2, 3].flatMap((i) => [cell(`Name ${i}`, 72, 100 + 14 * i), cell(`${i}.5`, 200, 100 + 14 * i, "r"), cell(`${i}.7`, 260, 100 + 14 * i, "r"), cell(`${i}.9`, 320, 100 + 14 * i, "r"), cell(`${i}.1`, 380, 100 + 14 * i, "r"), cell(`${i}.2`, 440, 100 + 14 * i, "r"), cell(`${i}.3`, 520, 100 + 14 * i, "r")]));
    expect(plan([statementPage(1, 20), other]).tables).toBe(2);
    expect(plan([statementPage(1, 20), page([cell("Notes to the statement follow on the next page.", 72, 100)]), statementPage(21, 20)]).tables).toBe(2);
    // One drawn and one not are not one table.
    const a = gridTables(statementPage(1, 5).lines, []).tables[0];
    expect(continuation(a, { ...a, ruled: true })).toBeNull();
    expect(continuation(a, a)).toEqual({ wider: "b", map: [0, 1, 2, 3] });
  });
});

describe("what goes on which sheet (spec §6 \"Options\"; AC-1959)", () => {
  const two = () =>
    page([
      cell("Sales by shop", 72, 80, "l", { size: 14, bold: true }),
      ...[0, 1, 2].flatMap((i) => [cell(`Shop ${i}`, 72, 110 + 14 * i), cell(`${i + 1},200.00`, 300, 110 + 14 * i, "r")]),
      cell("Total", 72, 160, "l", { bold: true }), cell("6,600.00", 300, 160, "r", { bold: true }),
      cell("Returns by shop", 72, 300, "l", { size: 14, bold: true }),
      ...[0, 1, 2].flatMap((i) => [cell(`Shop ${i}`, 72, 330 + 14 * i), cell(`${i + 1}0.00`, 300, 330 + 14 * i, "r")]),
    ]);
  const prose = () => page([cell("Notes", 72, 80, "l", { size: 14 }), cell("Nothing on this page is a table, only a paragraph of words.", 72, 110)]);

  it("Tables only: a sheet for each table, named by its number, or by its page where a page has several", () => {
    const book = plan([two(), statementPage(1, 6)]);
    expect(book.sheets.map((s) => s.name)).toEqual(["Page 1 table 1", "Page 1 table 2", "Table 3"]);
    // The text outside the tables is left out.
    expect(book.sheets.flatMap(rowsOf).join("\n")).not.toContain("Sales by shop");
    expect(rowsOf(book.sheets[1])).toEqual(["0:Shop 0 | 1:#10", "0:Shop 1 | 1:#20", "0:Shop 2 | 1:#30"]);
  });

  it("Tables only: a sheet for each page, or all on one sheet with an empty row between two tables", () => {
    const perPage = plan([two(), prose(), statementPage(1, 6)], "tables", "per-page");
    expect(perPage.sheets.map((s) => s.name)).toEqual(["Page 1", "Page 3"]);
    expect(rowsOf(perPage.sheets[0])).toEqual(["0:Shop 0 | 1:#1200", "0:Shop 1 | 1:#2200", "0:Shop 2 | 1:#3200", "0:Total | 1:#6600", "", "0:Shop 0 | 1:#10", "0:Shop 1 | 1:#20", "0:Shop 2 | 1:#30"]);
    expect(perPage.emptyPages).toEqual([2]);
    const one = plan([two(), statementPage(1, 6)], "tables", "one");
    expect(one.sheets.map((s) => s.name)).toEqual(["All tables"]);
    expect(one.sheets[0].rows).toHaveLength(4 + 1 + 3 + 1 + 7);
    // Several tables on a sheet: no row is kept in view.
    expect(one.sheets[0].frozen).toBe(0);
    // A page for each sheet does not join a table over pages: each page shows what it holds.
    const split = plan([statementPage(1, 20), statementPage(21, 20)], "tables", "per-page");
    expect(split.sheets.map((s) => s.rows.length)).toEqual([21, 21]);
    expect(split.tables).toBe(1);
  });

  it("Whole page: the tables as tables, the other lines in the row and column they stand in", () => {
    const book = plan([two(), prose()], "page", "per-page");
    expect(book.sheets.map((s) => s.name)).toEqual(["Page 1", "Page 2"]);
    expect(rowsOf(book.sheets[0])).toEqual(["0:Sales by shop", "", "0:Shop 0 | 1:#1200", "0:Shop 1 | 1:#2200", "0:Shop 2 | 1:#3200", "0:Total | 1:#6600", "", "0:Returns by shop", "", "0:Shop 0 | 1:#10", "0:Shop 1 | 1:#20", "0:Shop 2 | 1:#30"]);
    // The two tables' amounts keep to one right edge: one column, and no merged cells.
    expect(book.sheets[0].widths).toHaveLength(2);
    expect(mergesOf(book.sheets[0])).toEqual([]);
    expect(rowsOf(book.sheets[1])).toEqual(["0:Notes", "", "0:Nothing on this page is a table, only a paragraph of words."]);
    expect(book.emptyPages).toEqual([]);
    // All pages on one sheet; and a whole page is not cut into tables.
    expect(plan([two(), prose()], "page", "one").sheets.map((s) => [s.name, s.rows.length])).toEqual([["All pages", 12 + 1 + 3]]);
    expect(plan([two(), prose()], "page", "per-table").sheets.map((s) => s.name)).toEqual(["Page 1", "Page 2"]);
  });

  it("counts what it found, and names the pages with no table and the scans", () => {
    const scan = page([], { pictures: [{ box: { x0: 0, y0: 0, x1: 595, y1: 842 }, media: "m" }] });
    const book = plan([two(), prose(), scan]);
    expect([book.tables, book.rows, book.pages]).toEqual([2, 7, 3]);
    expect(book.emptyPages).toEqual([2]);
    expect(book.scanPages).toEqual([3]);
    expect(plan([prose(), scan]).sheets).toEqual([]);
  });

  it("sets a column as wide as it was in the PDF, and wide enough for its numbers", () => {
    const sheet = plan([statementPage(1, 6)]).sheets[0];
    expect(sheet.widths).toHaveLength(4);
    // The text column is the widest; the balance column holds "12,11,500.75".
    expect(sheet.widths[1]).toBeGreaterThan(sheet.widths[0]);
    expect(sheet.widths[3]).toBeGreaterThanOrEqual("12,11,500.75".length + 2);
    for (const w of sheet.widths) expect(w).toBeGreaterThanOrEqual(3);
  });
});

describe("what Excel takes (spec §6 \"A valid minimal workbook\"; AC-1960)", () => {
  it("makes sheet names of at most 31 characters, without []:*?/\\, never empty and never twice", () => {
    expect(sheetNames(["Sales [2025]: Q1/Q2?", "", "'quoted'", "History", "a".repeat(40), "a".repeat(40), "Page 1", "page 1"])).toEqual(["Sales 2025 Q1 Q2", "Sheet", "quoted", "History (2)", "a".repeat(31), `${"a".repeat(27)} (2)`, "Page 1", "page 1 (2)"]);
    for (const name of sheetNames(["x".repeat(50), "x".repeat(50), "x".repeat(50)])) expect([...name].length).toBeLessThanOrEqual(MAX_SHEET_NAME);
  });

  it("cuts a cell's text at 32,767 characters and says so", () => {
    const long = "word ".repeat(7000).trim();
    const lines = [cell("Note", 72, 100), cell("Text", 150, 100), cell("A", 72, 114), line(long, 150, 114, { advance: 0.001 }), cell("B", 72, 128), cell("short", 150, 128), cell("C", 72, 142), cell("short", 150, 142)];
    const book = plan([page(lines)]);
    expect(book.clipped.cells).toBe(1);
    expect(book.sheets[0].rows[1][1].value.text).toHaveLength(MAX_CELL_CHARS);
  });
});

describe("a merged cell on a whole page (spec §6 \"Whole page\"; AC-1993)", () => {
  /** What is wrong with a sheet's merged cells: two that overlap, text standing under one, one that reaches past the last row. */
  const faults = (sheet: Sheet) => {
    const under = new Map<string, { row: number; col: number }>();
    let overlap = 0;
    let past = 0;
    for (const m of mergesOf(sheet)) {
      if (m.row + m.rowSpan > sheet.rows.length) past++;
      for (let r = m.row; r < m.row + m.rowSpan; r++) {
        for (let c = m.col; c < m.col + m.colSpan; c++) {
          if (under.has(`${r}:${c}`)) overlap++;
          under.set(`${r}:${c}`, m);
        }
      }
    }
    let covered = 0;
    sheet.rows.forEach((row, r) => row.forEach((c) => {
      const m = under.get(`${r}:${c.col}`);
      if (m && !(m.row === r && m.col === c.col) && c.value.text) covered++;
    }));
    return { overlap, covered, past };
  };
  // A drawn table: "Orchard" reaches over the two header rows, "Crop" over two columns. To its right, notes whose lines stand between the table's rows.
  const rules = [h(100, 100, 400), h(130, 200, 400), h(160, 100, 400), h(190, 100, 400), h(220, 100, 400), v(100, 100, 220), v(200, 100, 190), v(300, 130, 220), v(400, 100, 220)];
  const table = [cell("Orchard", 104, 135), cell("Crop", 290, 120), cell("Trees", 296, 150, "r"), cell("Tonnes", 396, 150, "r"), cell("Brook", 104, 180), cell("1,240.5", 296, 180, "r"), cell("38.5", 396, 180, "r"), cell("All orchards", 104, 210), cell("99.9", 396, 210, "r")];
  const notes = [cell("Note A", 450, 125), cell("Note B", 450, 140), cell("Note C", 450, 147), cell("Note D", 450, 168)];

  it("reaches from the sheet row of its first table row to that of its last, whatever stands between them", () => {
    // Tables only: the table's rows are the sheet's rows, and "Orchard" is two rows tall.
    const alone = plan([page([...table, ...notes], { rules })]).sheets[0];
    const orchard = (sheet: Sheet) => mergesOf(sheet).find((m) => sheet.rows[m.row].find((c) => c.col === m.col)?.value.text === "Orchard")!;
    expect(orchard(alone)).toMatchObject({ row: 0, rowSpan: 2 });
    expect(faults(alone)).toEqual({ overlap: 0, covered: 0, past: 0 });
    // Whole page: a note's line of its own stands between the table's two header rows. The cell reaches over it too.
    const whole = plan([page([...table, ...notes], { rules })], "page").sheets[0];
    const at = (text: string) => whole.rows.findIndex((r) => r.some((c) => c.value.text === text));
    expect(at("Trees")).toBeGreaterThan(at("Crop") + 1);
    const m = orchard(whole);
    expect([m.row, m.row + m.rowSpan - 1]).toEqual([at("Crop"), at("Trees")]);
    expect(faults(whole)).toEqual({ overlap: 0, covered: 0, past: 0 });
    // And the cells it covers are there as empty bordered cells, on every row it reaches.
    for (let r = m.row + 1; r < m.row + m.rowSpan; r++) expect(whole.rows[r].find((c) => c.col === m.col)).toMatchObject({ border: true, value: { text: "" } });
    // Without the notes the page's rows are the table's, and nothing changes.
    expect(orchard(plan([page(table, { rules })], "page").sheets[0])).toMatchObject({ rowSpan: 2 });
  });
});

