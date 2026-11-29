/**
 * A photo of a signature on paper → ink on nothing (F17 camera route). A camera photo has no
 * white: the paper is grey, darker in one corner, sometimes yellow. So each pixel is compared
 * with the paper around it (the mean brightness of a wide window, which the thin strokes barely
 * move) instead of with one fixed level. Works in place on RGBA; pure, unit tested.
 */

export type InkBox = { x: number; y: number; w: number; h: number };

/** Ink is this much darker than the paper around it (fully opaque), fading out up to PAPER. */
const INK = 0.7;
const PAPER = 0.88;

/**
 * Makes the paper transparent and keeps the strokes with their own colour. Returns the box
 * that holds the ink, a little padded, or null when the photo shows no ink at all.
 */
export function inkFromPhoto(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): InkBox | null {
  if (w < 1 || h < 1 || rgba.length < w * h * 4) return null;
  const lum = new Float32Array(w * h);
  // Summed-area table, one row and column wider, so any window's mean is four reads.
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const l = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      lum[y * w + x] = l;
      row += l;
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.max(8, Math.round(Math.max(w, h) / 8));
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - r);
    const yb = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - r);
      const xb = Math.min(w, x + r + 1);
      const mean = (sum[yb * (w + 1) + xb] - sum[ya * (w + 1) + xb] - sum[yb * (w + 1) + xa] + sum[ya * (w + 1) + xa]) / ((xb - xa) * (yb - ya));
      const ratio = lum[y * w + x] / Math.max(1, mean);
      const a = ratio <= INK ? 1 : ratio >= PAPER ? 0 : (PAPER - ratio) / (PAPER - INK);
      const i = (y * w + x) * 4;
      rgba[i + 3] = Math.round(rgba[i + 3] * a);
      if (a > 0.5 && rgba[i + 3] > 127) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const pad = Math.max(2, Math.round(Math.max(x1 - x0, y1 - y0) * 0.04));
  const x = Math.max(0, x0 - pad);
  const y = Math.max(0, y0 - pad);
  return { x, y, w: Math.min(w, x1 + pad + 1) - x, h: Math.min(h, y1 + pad + 1) - y };
}
