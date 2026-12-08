/**
 * A PNG from plain pixels, without a canvas (it runs in the converter's worker and in Node): 8-bit
 * RGB, or RGBA when any pixel is see-through, rows filtered with whichever of None, Sub and Up
 * packs best, deflated with fflate.
 */
import { zlibSync } from "fflate";

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes: Uint8Array, from: number, to: number): number {
  let c = 0xffffffff;
  for (let i = from; i < to; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
  return out;
}

/** `rgba`: width × height × 4 bytes, rows top to bottom. */
export function encodePng(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): Uint8Array {
  let opaque = true;
  for (let i = 3; i < width * height * 4; i += 4) {
    if (rgba[i] !== 255) {
      opaque = false;
      break;
    }
  }
  const bpp = opaque ? 3 : 4;
  const stride = width * bpp;
  const raw = new Uint8Array((stride + 1) * height);
  const row = new Uint8Array(stride);
  const prev = new Uint8Array(stride);
  const sub = new Uint8Array(stride);
  const up = new Uint8Array(stride);
  const cost = (line: Uint8Array) => {
    let sum = 0;
    for (let i = 0; i < stride; i++) sum += line[i] < 128 ? line[i] : 256 - line[i];
    return sum;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0, i = y * width * 4, o = 0; x < width; x++, i += 4) {
      row[o++] = rgba[i];
      row[o++] = rgba[i + 1];
      row[o++] = rgba[i + 2];
      if (!opaque) row[o++] = rgba[i + 3];
    }
    for (let i = 0; i < stride; i++) {
      sub[i] = (row[i] - (i >= bpp ? row[i - bpp] : 0)) & 0xff;
      up[i] = (row[i] - prev[i]) & 0xff;
    }
    const costs = [cost(row), cost(sub), cost(up)];
    const best = costs.indexOf(Math.min(...costs));
    const at = y * (stride + 1);
    raw[at] = best;
    raw.set(best === 0 ? row : best === 1 ? sub : up, at + 1);
    prev.set(row);
  }
  const head = new Uint8Array(13);
  const view = new DataView(head.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  head[8] = 8;
  head[9] = opaque ? 2 : 6;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlibSync(raw, { level: 6 })), chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
