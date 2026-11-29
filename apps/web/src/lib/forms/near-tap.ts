/**
 * Which small target a near-miss tap means (F17 G-2). Tick boxes and radio buttons are a few
 * pixels wide on a phone, so a tap that lands just outside one still counts, but only for the
 * nearest one, and only within `slop`: enlarged hit areas used to overlap, and a tap beside one
 * box changed its neighbour. Pure, unit tested.
 */
export type TapRect = { left: number; top: number; right: number; bottom: number };

/** Distance from a point to a rectangle (0 inside it). */
export function tapDistance(x: number, y: number, r: TapRect): number {
  return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
}

/** Index of the nearest rectangle within `slop`, or -1. A tie goes to nothing: no guess. */
export function nearestTap(x: number, y: number, rects: readonly TapRect[], slop: number): number {
  const near = rects.map((r, i) => ({ i, d: tapDistance(x, y, r) })).filter((n) => n.d <= slop).sort((a, b) => a.d - b.d);
  if (!near.length || (near.length > 1 && near[1].d - near[0].d < 0.5)) return -1;
  return near[0].i;
}
