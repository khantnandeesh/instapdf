import { describe, expect, it } from "vitest";
import { alignedTables, findTables, ruledTables } from "./tables";
import { h, line, v } from "./test-model";

const cellText = (t: { cells: { row: number; col: number; lines: { text: string }[] }[] }) => t.cells.map((c) => `${c.row},${c.col}:${c.lines.map((l) => l.text).join(" ")}`);

describe("tables (spec f14-pdf-to-office.md §3 step 2; AC-1907)", () => {
  // A 3 × 3 grid from x 100 to 400 and y 100 to 190; the last row's first two cells are one.
  const rules = [h(100, 100, 400), h(130, 100, 400), h(160, 100, 400), h(190, 100, 400), v(100, 100, 190), v(400, 100, 190), v(200, 100, 160), v(300, 100, 190)];
  const lines = [
    line("Name", 104, 120), line("Qty", 204, 120), line("Price", 304, 120),
    line("Bolt", 104, 150), line("12", 204, 150), line("0.40", 304, 150),
    line("Total for both", 104, 180), line("4.80", 304, 180),
    line("Outside the grid", 100, 240),
  ];

  it("reads a ruled table's rows, columns, cell text and merged cells (AC-1907)", () => {
    const [table, ...more] = ruledTables(lines, rules);
    expect(more).toHaveLength(0);
    expect(table.rows).toHaveLength(4);
    expect(table.cols).toHaveLength(4);
    expect(cellText(table)).toEqual(["0,0:Name", "0,1:Qty", "0,2:Price", "1,0:Bolt", "1,1:12", "1,2:0.40", "2,0:Total for both", "2,2:4.80"]);
    const merged = table.cells.find((c) => c.row === 2 && c.col === 0)!;
    expect([merged.colSpan, merged.rowSpan]).toEqual([2, 1]);
    expect(findTables(lines, rules).rest.map((l) => l.text)).toEqual(["Outside the grid"]);
  });

  it("merges cells down a column where the rule between them is missing (AC-1907)", () => {
    const tall = [h(100, 100, 300), h(130, 200, 300), h(160, 100, 300), v(100, 100, 160), v(200, 100, 160), v(300, 100, 160)];
    const [table] = ruledTables([line("Both rows", 104, 130), line("a", 204, 120), line("b", 204, 150)], tall);
    const first = table.cells.find((c) => c.col === 0)!;
    expect([first.rowSpan, first.colSpan]).toEqual([2, 1]);
    expect(table.cells).toHaveLength(3);
  });

  it("puts a line in one table only, where one drawn grid stands inside another (AC-1907)", () => {
    // A box of two rows, and inside its top row a box of two cells (a diagram's node in a frame); no rule of one touches the other.
    const outer = [h(100, 100, 300), h(150, 100, 300), h(200, 100, 300), v(100, 100, 200), v(300, 100, 200)];
    const inner = [h(110, 150, 250), h(140, 150, 250), v(150, 110, 140), v(200, 110, 140), v(250, 110, 140)];
    const to = line("to", 160, 128, { size: 8 });
    const be = line("be", 210, 128, { size: 8 });
    const below = line("below", 120, 180);
    const tables = ruledTables([to, be, below], [...outer, ...inner]);
    expect(tables).toHaveLength(2);
    const held = tables.flatMap((t) => t.cells.flatMap((c) => c.lines));
    for (const l of [to, be, below]) expect(held.filter((x) => x === l)).toHaveLength(1);
  });

  it("does not take a drawn box or an empty grid for a table", () => {
    expect(ruledTables([line("In a box", 110, 120)], [h(100, 100, 300), h(140, 100, 300), v(100, 100, 140), v(300, 100, 140)])).toHaveLength(0);
    expect(ruledTables([], rules)).toHaveLength(0);
  });

  it("finds a table without rules from three rows whose columns line up (AC-1907)", () => {
    const rows = [
      [line("Item", 72, 100), line("Qty", 300, 100), line("Amount", 420, 100)],
      [line("Flour", 72, 120), line("12", 305, 120), line("174.00", 420, 120)],
      [line("Butter, unsalted", 72, 140), line("6", 310, 140), line("187.20", 420, 140)],
    ].flat();
    const after = line("Payment is due within thirty days of the invoice date.", 72, 200);
    const { tables, rest } = findTables([...rows, after], []);
    expect(tables).toHaveLength(1);
    expect(tables[0].ruled).toBe(false);
    expect(tables[0].rows).toHaveLength(4);
    expect(tables[0].cols).toHaveLength(4);
    expect(cellText(tables[0])).toEqual(["0,0:Item", "0,1:Qty", "0,2:Amount", "1,0:Flour", "1,1:12", "1,2:174.00", "2,0:Butter, unsalted", "2,1:6", "2,2:187.20"]);
    expect(rest.map((l) => l.text)).toEqual([after.text]);
  });

  it("leaves two rows, two columns of running text and a list with hanging markers alone (AC-1906, AC-1907)", () => {
    expect(alignedTables([line("Name", 72, 100), line("Date", 300, 100), line("Ann", 72, 120), line("3 May", 300, 120)])).toHaveLength(0);
    const prose = Array.from({ length: 6 }, (_, i) => [line("the quick brown fox jumps over the lazy dog again", 72, 100 + 12 * i, { right: 290 }), line("and the second column carries on with more words", 310, 100 + 12 * i, { right: 528 })]).flat();
    expect(alignedTables(prose)).toHaveLength(0);
    const list = Array.from({ length: 4 }, (_, i) => [line("•", 72, 100 + 14 * i), line(`Item number ${i + 1}`, 96, 100 + 14 * i)]).flat();
    expect(alignedTables(list)).toHaveLength(0);
  });
});
