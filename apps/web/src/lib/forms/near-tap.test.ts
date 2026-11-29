import { describe, expect, it } from "vitest";
import { nearestTap, tapDistance } from "./near-tap";

const box = (left: number, top: number, size = 9) => ({ left, top, right: left + size, bottom: top + size });

describe("near-miss taps on small form fields (F17 G-2)", () => {
  it("measures 0 inside a box and the gap outside it", () => {
    expect(tapDistance(4, 4, box(0, 0))).toBe(0);
    expect(tapDistance(12, 4, box(0, 0))).toBe(3);
    expect(tapDistance(12, 13, box(0, 0))).toBe(5);
  });
  it("gives the tap to the nearest box only", () => {
    const agree = box(110, 316);
    const small = box(110, 345);
    // 10 px right of and 8 px below the centre of the first box: the case from the key check.
    expect(nearestTap(124.5, 328.5, [agree, small], 12)).toBe(0);
    expect(nearestTap(115, 342, [agree, small], 12)).toBe(1);
  });
  it("gives a tap beyond the slop, or one as near to two boxes, to nothing", () => {
    expect(nearestTap(200, 200, [box(110, 316)], 12)).toBe(-1);
    expect(nearestTap(20, 4, [box(0, 0), box(31, 0)], 12)).toBe(-1);
    expect(nearestTap(5, 5, [], 12)).toBe(-1);
  });
});
