/**
 * The two Fredoka files (scripts/fonts/subset-fredoka.py) still add up to the latin file they were
 * cut from, and the layout's unicode-range for the "rest" face covers every character it holds and
 * none of the core's, so no letter falls to the fallback face and the rest file never loads for
 * plain text.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as fontkit from "@cantoo/fontkit";
import { describe, expect, it } from "vitest";

const web = join(__dirname, "..", "..", "..");
const chars = (path: string) => new Set((fontkit.create(readFileSync(path)) as unknown as { characterSet: number[] }).characterSet);

function parseRange(range: string): Set<number> {
  const out = new Set<number>();
  for (const part of range.split(",")) {
    const [a, b] = part.trim().replace(/^U\+/i, "").split("-");
    const lo = parseInt(a, 16);
    const hi = b ? parseInt(b, 16) : lo;
    for (let c = lo; c <= hi; c++) out.add(c);
  }
  return out;
}

describe("Fredoka core and rest", () => {
  const core = chars(join(web, "src/fonts/fredoka-core.woff2"));
  const rest = chars(join(web, "src/fonts/fredoka-rest.woff2"));
  const full = chars(join(web, "node_modules/@fontsource-variable/fredoka/files/fredoka-latin-wght-normal.woff2"));
  const layout = readFileSync(join(web, "src/app/layout.tsx"), "utf8");
  const range = parseRange(/prop: "unicode-range",\s*value:\s*"([^"]+)"/.exec(layout)![1]);

  it("together hold every character of the original latin file", () => {
    expect([...full].filter((c) => !core.has(c) && !rest.has(c))).toEqual([]);
  });

  it("the core holds printable ASCII", () => {
    for (let c = 0x20; c < 0x7f; c++) expect(core.has(c), `U+${c.toString(16)}`).toBe(true);
  });

  it("the rest face's range covers what only it has, and nothing the core has", () => {
    expect([...rest].filter((c) => !core.has(c) && !range.has(c))).toEqual([]);
    expect([...range].filter((c) => core.has(c))).toEqual([]);
  });
});
