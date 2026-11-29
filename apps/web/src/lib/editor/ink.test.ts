import { describe, expect, it } from "vitest";
import { inkFromPhoto } from "./ink";

/** Grey paper that gets darker to the right (a shadow), with a blue stroke across the middle. */
function photo(w: number, h: number, stroke = true) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const paper = 210 - (x / w) * 90 + ((x * 7 + y * 13) % 5);
      const ink = stroke && y >= 38 && y <= 41 && x >= 30 && x <= 170;
      d[i] = ink ? 20 : paper;
      d[i + 1] = ink ? 30 : paper;
      d[i + 2] = ink ? 120 : paper - 8;
      d[i + 3] = 255;
    }
  return d;
}

describe("inkFromPhoto (F17 camera route)", () => {
  it("clears uneven, shadowed paper and keeps the stroke with its colour", () => {
    const w = 200;
    const h = 80;
    const d = photo(w, h);
    const box = inkFromPhoto(d, w, h)!;
    const alpha = (x: number, y: number) => d[(y * w + x) * 4 + 3];
    // Paper is gone in the bright corner and in the shadow (120 would fail a fixed level of 200).
    for (const [x, y] of [[5, 5], [195, 5], [195, 75], [100, 10], [100, 70]]) expect(alpha(x, y), `${x},${y}`).toBe(0);
    // The stroke stays, opaque, in its own blue, from end to end.
    for (const x of [32, 100, 168]) {
      expect(alpha(x, 39)).toBe(255);
      expect(d[(39 * w + x) * 4 + 2]).toBe(120);
    }
    // The box hugs the stroke.
    expect(box.x).toBeGreaterThan(15);
    expect(box.x + box.w).toBeLessThan(185);
    expect(box.y).toBeGreaterThan(25);
    expect(box.y + box.h).toBeLessThan(55);
    expect(box.x).toBeLessThanOrEqual(30);
    expect(box.x + box.w).toBeGreaterThan(170);
  });
  it("says so when there is no ink", () => {
    expect(inkFromPhoto(photo(120, 60, false), 120, 60)).toBeNull();
    expect(inkFromPhoto(new Uint8ClampedArray(0), 0, 0)).toBeNull();
  });
});
