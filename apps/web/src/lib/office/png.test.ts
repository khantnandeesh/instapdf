import { unzlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import { encodePng } from "./png";

/** Reads back a PNG written by `encodePng` (8-bit RGB or RGBA; filters None, Sub, Up). */
function decode(png: Uint8Array) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunks: { type: string; data: Uint8Array }[] = [];
  for (let at = 8; at < png.length; ) {
    const length = view.getUint32(at);
    chunks.push({ type: String.fromCharCode(...png.subarray(at + 4, at + 8)), data: png.subarray(at + 8, at + 8 + length) });
    at += 12 + length;
  }
  const head = new DataView(chunks[0].data.buffer, chunks[0].data.byteOffset);
  const [width, height, colour] = [head.getUint32(0), head.getUint32(4), chunks[0].data[9]];
  const bpp = colour === 6 ? 4 : 3;
  const raw = unzlibSync(chunks.find((c) => c.type === "IDAT")!.data);
  const stride = width * bpp;
  const rgba = new Uint8Array(width * height * 4);
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const v = raw[y * (stride + 1) + 1 + i];
      const left = i >= bpp ? rows[y * stride + i - bpp] : 0;
      const up = y ? rows[(y - 1) * stride + i] : 0;
      rows[y * stride + i] = (v + (filter === 1 ? left : filter === 2 ? up : 0)) & 0xff;
    }
    for (let x = 0; x < width; x++) {
      for (let k = 0; k < 3; k++) rgba[(y * width + x) * 4 + k] = rows[y * stride + x * bpp + k];
      rgba[(y * width + x) * 4 + 3] = bpp === 4 ? rows[y * stride + x * bpp + 3] : 255;
    }
  }
  return { width, height, colour, types: chunks.map((c) => c.type), rgba };
}

describe("PNG writer (pictures that are not JPEG; AC-1908)", () => {
  const pixels = (w: number, h: number, alpha: (i: number) => number) => {
    const p = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) p.set([(i * 37) & 255, (i * 11 + (i >> 3)) & 255, i % 7 === 0 ? 0 : 200, alpha(i)], i * 4);
    return p;
  };

  it("writes opaque pixels as RGB and reads back the same pixels (AC-1908)", () => {
    const src = pixels(13, 9, () => 255);
    const out = decode(encodePng(src, 13, 9));
    expect([out.width, out.height, out.colour]).toEqual([13, 9, 2]);
    expect(out.types).toEqual(["IHDR", "IDAT", "IEND"]);
    expect(out.rgba).toEqual(src);
  });

  it("keeps see-through pixels (AC-1908)", () => {
    const src = pixels(8, 8, (i) => (i * 5) & 255);
    const out = decode(encodePng(src, 8, 8));
    expect(out.colour).toBe(6);
    expect(out.rgba).toEqual(src);
  });

  it("takes a canvas's clamped pixels", () => {
    const src = new Uint8ClampedArray(pixels(3, 2, () => 255));
    expect(decode(encodePng(src, 3, 2)).rgba).toEqual(new Uint8Array(src));
  });
});
