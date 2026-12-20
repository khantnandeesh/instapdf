/**
 * Sizes the file decides (spec f14-pdf-to-office.md §3, AC-1930): a path of a hundred thousand
 * points, a page of a hundred thousand lines. `Math.min(...list)` throws a RangeError there, which
 * the tool then reported as a file "too large to convert"; nothing in lib/office spreads a list of
 * the file's into arguments, and the two passes that were quadratic or worse are bounded.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { PageText } from "@/lib/editor/berry-engine";
import { checkDocx } from "./check";
import { writeDocx } from "./docx";
import { maxOf, minOf, pushAll } from "./extent";
import { readGraphics } from "./page-graphics";
import { attachScripts, textLines, type TextLine } from "./page-model";
import { exactBoxes, joinTable, structureDocument, type TableBlock, type TableHead } from "./structure";
import { alignedTables, ruledTables } from "./tables";
import { h, line, model, page, statement, v } from "./test-model";

const MANY = 200_000;

describe("smallest and largest of a list of any length (AC-1930)", () => {
  it("answers as Math.min and Math.max do, with or without a value picked from each item", () => {
    for (const list of [[3, -1, 7], [5], [], [2, NaN, 1], [-0, 0], [Infinity, -Infinity]]) {
      expect(minOf(list)).toBe(Math.min(...list));
      expect(maxOf(list)).toBe(Math.max(...list));
    }
    const boxes = [{ x: 4 }, { x: -2 }, { x: 9 }];
    expect(minOf(boxes, (b) => b.x)).toBe(-2);
    expect(maxOf(boxes, (b) => b.x)).toBe(9);
    expect(minOf(new Float32Array([2, 1, 3]))).toBe(1);
  });

  it("takes a list too long to pass as arguments", () => {
    const list = Array.from({ length: MANY }, (_, i) => (i * 7919) % 100_003);
    // (What the code did before: on this engine the spread itself is refused.)
    expect(() => Math.min(...Array.from({ length: 5_000_000 }, () => 1))).toThrow(RangeError);
    expect(minOf(list)).toBe(0);
    expect(maxOf(list)).toBe(list.reduce((a, b) => (b > a ? b : a), -Infinity));
    const target: number[] = [1];
    pushAll(target, list);
    expect(target).toHaveLength(MANY + 1);
    expect(target[MANY]).toBe(list[MANY - 1]);
  });

  it("is the only way lib/office takes a smallest, a largest or a joined list from the file's lists", () => {
    const dir = new URL(".", import.meta.url);
    const spread = /Math\.(?:min|max)\([^()]*\.\.\.|\.push\(\s*\.\.\.|\.apply\(|String\.fromCharCode\(\s*\.\.\./;
    const found: string[] = [];
    for (const name of readdirSync(dir)) {
      // (Not the tests, their support, or the helpers' own file, which names what it replaces.)
      if (!name.endsWith(".ts") || name.endsWith(".test.ts") || name === "test-model.ts" || name === "extent.ts") continue;
      readFileSync(new URL(name, dir), "utf8").split("\n").forEach((text, i) => {
        if (spread.test(text)) found.push(`${name}:${i + 1}`);
      });
    }
    // png.ts takes the best of its five row filters: a list of five, whatever the file.
    expect(found).toEqual(["png.ts:52"]);
  });
});

describe("a page as large as a file can make it (AC-1930)", () => {
  const OPS = { constructPath: 1, stroke: 2, fill: 3 };
  it(`reads a path of ${MANY.toLocaleString("en")} points`, () => {
    // One subpath that zigzags across the page: a move, then a line to every further point.
    const data = new Float32Array(3 * MANY);
    for (let i = 0; i < MANY; i++) {
      data[3 * i] = i === 0 ? 0 : 1;
      data[3 * i + 1] = 50 + (i % 500);
      data[3 * i + 2] = 50 + ((i * 37) % 700);
    }
    const list = { fnArray: [OPS.constructPath], argsArray: [[OPS.stroke, [data], [50, 50, 549, 749]]] };
    const got = readGraphics(list, OPS, [1, 0, 0, -1, 0, 842], { width: 595, height: 842 });
    expect(got.drawn).toBe(true);
    expect(got.shapes).toBe(1);
  });

  it(`structures and writes ${MANY.toLocaleString("en")} lines`, () => {
    // 400 pages of 500 short lines each, in five columns of a hundred rows.
    const pages = Array.from({ length: 400 }, (_, p) => page(Array.from({ length: 500 }, (_, i) => line(`p${p} n${i}`, 40 + 105 * (i % 5), 40 + 7.6 * Math.floor(i / 5), { size: 6, paragraph: i }))));
    const doc = model(pages);
    const lines = doc.pages.reduce((n, p) => n + p.lines.length, 0);
    expect(lines).toBe(MANY);
    const structure = structureDocument(doc);
    expect(structure.margins.left).toBeCloseTo(40, 0);
    const out = writeDocx(doc, "exact");
    expect(checkDocx(out.bytes, doc, "exact")).toEqual({ ok: true });
  }, 120_000);

  it(`reads a line of ${MANY.toLocaleString("en")} words, and boxes ${MANY.toLocaleString("en")} lines on one page`, () => {
    const words = Array.from({ length: MANY }, (_, i) => ({ text: "ab", start: 3 * i, bbox: { x0: 10 + 12 * i, y0: 700, x1: 20 + 12 * i, y1: 710 } }));
    const text = words.map((w) => w.text).join(" ");
    const pageText = {
      page_box: [0, 0, 12 * MANY + 40, 842],
      rotation: 0,
      fonts: [{ id: 0, name: "LiberationSans", family: "Liberation Sans", bold: false, italic: false, serif: false, monospace: false, embedded: true, subset: false }],
      lines: [{ text, bbox: { x0: 10, y0: 700, x1: 12 * MANY + 8, y1: 710 }, angle: 0, origin: [10, 702], size: 10, direction: "ltr", paragraph: 0, read_only_reason: null, runs: [{ text, font: 0, size: 10, color: [0, 0, 0] }], words }],
    } as unknown as PageText;
    const [read] = textLines(pageText);
    expect(read.words).toHaveLength(MANY);
    expect(read.box.x0).toBe(10);
    expect(read.box.x1).toBe(12 * (MANY - 1) + 20);
    // One paragraph of that many lines is one box around them all.
    const lines = Array.from({ length: MANY }, (_, i) => line("row", 72, 10 + i, { size: 1, paragraph: 0 }));
    const boxes = exactBoxes(page(lines, { height: MANY + 20 }));
    expect(boxes.reduce((n, b) => n + b.lines.length, 0)).toBe(MANY);
  }, 120_000);

  it("finds the box of a ruled grid of many rules", () => {
    const rules = [v(72, 100, 100 + 4 * 3000), v(300, 100, 100 + 4 * 3000), ...Array.from({ length: 3001 }, (_, i) => h(100 + 4 * i, 72, 300))];
    const cell = line("x", 80, 102.5, { size: 1 });
    const [table] = ruledTables([cell], rules);
    expect(table.rows).toHaveLength(3001);
    expect(table.box).toEqual({ x0: 72, x1: 300, y0: 100, y1: 12100 });
  }, 120_000);
});

describe("passes that were quadratic or worse are bounded (AC-1930)", () => {
  /** Time to run `work`, milliseconds. */
  const timed = (work: () => void) => {
    const from = performance.now();
    work();
    return performance.now() - from;
  };

  it("looks for an aligned table in 3,000 rows that are no table in seconds, not hours (1,000 rows took 49 s)", () => {
    // Two columns of running text: every row has two cells, and the run is no table.
    const prose = "the quick brown fox jumps over the lazy dog and on";
    const rows = Array.from({ length: 3000 }, (_, i) => [line(prose, 72, 100 + i * 12), line(prose, 330, 100 + i * 12)]).flat();
    let found: ReturnType<typeof alignedTables> = [];
    expect(timed(() => (found = alignedTables(rows)))).toBeLessThan(20_000);
    expect(found).toEqual([]);
  }, 60_000);

  it("joins a table over 1,000 pages in seconds (review M4: 15.8 s where each page was joined to all before it)", () => {
    // A statement of 38 rows a page: one table of 38,000 rows and its header row.
    const many = model(Array.from({ length: 1000 }, (_, i) => statement(i + 1, 38)));
    let s: ReturnType<typeof structureDocument> | undefined;
    const whole = timed(() => (s = structureDocument(many)));
    const tables = s!.blocks.filter((b): b is TableBlock => b.kind === "table");
    expect(s!.blocks).toHaveLength(1);
    expect(tables[0].table.rows).toHaveLength(1 + 38_000 + 1);
    expect(tables[0].table.cells).toHaveLength(4 * 38_001);
    expect(tables[0].cells).toHaveLength(4 * 38_001);
    expect(tables[0].lift).toHaveLength(38_001);
    expect(s!.repeats).toHaveLength(999);
    expect(tables[0].repeated).toHaveLength(999);
    // (That the time grows with the rows and not with their square is counted, not timed: the next test.)
    expect(whole).toBeLessThan(20_000);
  }, 120_000);

  it("joins a page to a table in place: nothing the table already holds is read, set or copied, however long it has grown (review r2: counted, not timed)", () => {
    // A page of the statement as the flowing text reads it on its own: its table of a header row and 38 rows.
    const part = (n: number, extra: TextLine[] = []) => {
      const p = statement(n, 38, extra);
      const table = structureDocument(model([p])).blocks.find((b): b is TableBlock => b.kind === "table")!;
      expect(table.table.cells).toHaveLength(4 * 39 + (extra.length ? 39 : 0));
      return { table, whole: new Set(p.lines) };
    };
    /** A list of the table's, with every look at an item it held before the join in hand counted. */
    const watched = <T>(list: T[]) => {
      const state = { held: list.length, touched: 0 };
      const old = (key: string | symbol) => typeof key === "string" && Number(key) < state.held;
      const proxy = new Proxy(list, {
        get: (target, key, self) => (old(key) && state.touched++, Reflect.get(target, key, self)),
        set: (target, key, value, self) => (old(key) && state.touched++, Reflect.set(target, key, value, self)),
      });
      return { proxy, state, list };
    };
    const heads = new Map<TableBlock, TableHead>();
    const { table: block } = part(1);
    const second = part(2);
    expect(joinTable(block, second.table, heads, [], second.whole)).toHaveLength(1);
    // From the second join on, the table's lists are watched: its cells, their paragraphs, its row edges and the rows' lifts.
    const cells = watched(block.table.cells);
    const paras = watched(block.cells);
    const rows = watched(block.table.rows);
    const lift = watched(block.lift!);
    block.table.cells = cells.proxy;
    block.cells = paras.proxy;
    block.table.rows = rows.proxy;
    block.lift = lift.proxy;
    const all = [cells, paras, rows, lift];
    const PAGES = 60;
    for (let n = 3; n <= PAGES; n++) {
      const next = part(n);
      for (const w of all) Object.assign(w.state, { held: w.list.length, touched: 0 });
      expect(joinTable(block, next.table, heads, [], next.whole)).toHaveLength(1);
      // The page's 38 rows are put after the others, in the same lists; of what was there, the last row edge alone is looked at (the rows go on from it).
      [block.table.cells, block.cells, block.table.rows, block.lift].forEach((list, i) => expect(list).toBe(all[i].proxy));
      expect(all.map((w) => w.list.length - w.state.held)).toEqual([4 * 38, 4 * 38, 38, 38]);
      expect([cells.state.touched, paras.state.touched, lift.state.touched]).toEqual([0, 0, 0]);
      expect(rows.state.touched).toBeLessThanOrEqual(4);
    }
    expect(cells.list).toHaveLength(4 * (1 + 38 * PAGES));
    expect(block.header).toBe(1);
    expect(block.repeated).toHaveLength(PAGES - 1);
    // The count is a real one: a part that brings a column more has every cell before it set in the new columns, once.
    // (The new column stands between the second and the third: the columns after it move one on.)
    const wider = part(PAGES + 1, [line("Ok", 200, 107.7, { size: 9, bold: true }), ...Array.from({ length: 38 }, (_, r) => line("y", 200, 124.7 + 17 * r, { size: 9 }))]);
    for (const w of all) Object.assign(w.state, { held: w.list.length, touched: 0 });
    expect(joinTable(block, wider.table, heads, [], wider.whole)).not.toBeNull();
    expect(block.table.cols).toHaveLength(6);
    expect(cells.state.touched).toBeGreaterThanOrEqual(cells.state.held);
    expect(cells.state.touched).toBeLessThanOrEqual(4 * cells.state.held);
  });

  it("still finds the table that follows rows that are none", () => {
    const prose = "the quick brown fox jumps over the lazy dog and on";
    const text = Array.from({ length: 40 }, (_, i) => [line(prose, 72, 100 + i * 12), line(prose, 330, 100 + i * 12)]).flat();
    const cells = Array.from({ length: 5 }, (_, i) => [line(`Item ${i}`, 72, 700 + i * 12), line(`${i}.00`, 200, 700 + i * 12), line("each", 330, 700 + i * 12)]).flat();
    const found = alignedTables([...text, ...cells]);
    expect(found).toHaveLength(1);
    expect(found[0].cols).toHaveLength(4);
    expect(found[0].rows).toHaveLength(6);
  });

  it("puts raised pieces back into 20,000 lines in well under a second each thousand", () => {
    // Every third line is a small figure raised beside the line before it.
    const lines: TextLine[] = [];
    for (let i = 0; i < 20_000; i++) {
      const y = 20 + 12 * Math.floor(i / 6);
      const x = 40 + 180 * ((i / 2) % 3 | 0);
      if (i % 2 === 0) lines.push(line("some words here", x, y, { size: 10, paragraph: i }));
      else lines.push(line("2", lines[lines.length - 1].box.x1 + 0.3, y - 4, { size: 6, paragraph: i }));
    }
    let got: TextLine[] = [];
    expect(timed(() => (got = attachScripts(lines)))).toBeLessThan(10_000);
    expect(got).toHaveLength(10_000);
    expect(got.every((l) => l.text === "some words here2" && l.runs[l.runs.length - 1].vert === "super")).toBe(true);
  }, 60_000);
});
