/**
 * Reading a PDF content stream operator by operator, and putting changed bytes back in place.
 * Shared by every tool that rewrites a stream without rebuilding it (grayscale's colours, the
 * office converters' page backdrop): operands and operators come with their byte positions, an
 * inline picture (`BI … ID data EI`) is stepped over whole, and `applyPatches` writes the
 * replacements so everything else stays byte for byte what it was.
 */

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]);
export const isWs = (b: number) => WS.has(b);
export const isRegular = (b: number) => !WS.has(b) && !DELIM.has(b);

export type Operand = { start: number; num?: number; name?: string };
export type Patch = { start: number; end: number; bytes: Uint8Array };

export const latin = (b: Uint8Array, from: number, to: number) => {
  let s = "";
  for (let i = from; i < to; i++) s += String.fromCharCode(b[i]);
  return s;
};

/** An inline picture: its little dictionary (values as written) and where its data and its `EI` end. */
export type InlineImage = {
  dict: Map<string, string>;
  dataStart: number;
  /** The end of unpacked data of a known length; -1 when the data is packed or its size cannot be known. */
  dataEnd: number;
  eiEnd: number;
};

export type ScanHandlers = {
  /** Called for every operator with the operands before it; `start` is the first operand's (or the operator's) offset. */
  operator(op: string, operands: readonly Operand[], opStart: number, opEnd: number): void;
  inlineImage?(biStart: number, image: InlineImage): void;
  /** Components per pixel of the colour space an inline picture names (0 when unknown), so unpacked data can be stepped over by length. */
  inlineComponents?(csName: string, mask: boolean): number;
};

const DEVICE_COMPONENTS: Record<string, number> = { RGB: 3, DeviceRGB: 3, CMYK: 4, DeviceCMYK: 4, G: 1, DeviceGray: 1, CalGray: 1 };

export function scanContent(src: Uint8Array, on: ScanHandlers): void {
  const n = src.length;
  let i = 0;
  let operands: Operand[] = [];

  const skipString = () => {
    // "(" … ")" with nesting and backslash escapes.
    let depth = 1;
    i++;
    while (i < n && depth) {
      const b = src[i++];
      if (b === 92) i++;
      else if (b === 40) depth++;
      else if (b === 41) depth--;
    }
  };

  /** `BI … ID data EI`: the picture's own little dictionary and its data, in the stream itself. */
  const inlineImage = (biStart: number) => {
    const dict = new Map<string, string>();
    let key: string | null = null;
    let dataStart = -1;
    while (i < n) {
      while (i < n && isWs(src[i])) i++;
      const s = i;
      if (src[i] === 47) {
        i++;
        while (i < n && isRegular(src[i])) i++;
        const word = latin(src, s + 1, i);
        if (key === null) key = word;
        else {
          dict.set(key, `/${word}`);
          key = null;
        }
      } else if (src[i] === 91 || src[i] === 60 || src[i] === 40) {
        // An array, a dictionary or a string as a value: kept as text.
        if (src[i] === 40) skipString();
        else {
          const close = src[i] === 91 ? 93 : 62;
          while (i < n && src[i] !== close) i++;
          i++;
          if (close === 62 && src[i] === 62) i++;
        }
        if (key !== null) dict.set(key, latin(src, s, i));
        key = null;
      } else {
        while (i < n && isRegular(src[i])) i++;
        if (i === s) i++;
        const word = latin(src, s, i);
        if (word === "ID" && key === null) {
          dataStart = i + 1;
          break;
        }
        if (key !== null) dict.set(key, word);
        key = null;
      }
    }
    if (dataStart < 0) {
      i = n;
      return;
    }
    const get = (a: string, b: string) => dict.get(a) ?? dict.get(b);
    const width = Number(get("W", "Width"));
    const height = Number(get("H", "Height"));
    const bits = Number(get("BPC", "BitsPerComponent") ?? 8);
    const mask = get("IM", "ImageMask") === "true";
    const filter = get("F", "Filter");
    const csName = (get("CS", "ColorSpace") ?? "").replace(/^\//, "");
    const comps = mask ? 1 : on.inlineComponents ? on.inlineComponents(csName, mask) : (DEVICE_COMPONENTS[csName] ?? 0);
    // Unpacked data has a known length; packed data ends at the first "EI" that stands alone.
    let dataEnd = -1;
    if (!filter && width > 0 && height > 0 && (mask || comps)) {
      const len = height * Math.ceil((width * (mask ? 1 : comps * bits)) / 8);
      if (dataStart + len <= n) dataEnd = dataStart + len;
    }
    const standsAlone = (j: number) => src[j] === 69 && src[j + 1] === 73 && (j + 2 >= n || !isRegular(src[j + 2]));
    let eiAt = -1;
    if (dataEnd >= 0) {
      let j = dataEnd;
      while (j < n && isWs(src[j])) j++;
      if (standsAlone(j)) eiAt = j;
      else dataEnd = -1; // the dictionary lied about the size: look for the end instead
    }
    if (eiAt < 0) {
      for (let j = dataStart; j + 1 < n; j++) {
        if (standsAlone(j) && (j === dataStart || isWs(src[j - 1]))) {
          eiAt = j;
          break;
        }
      }
    }
    if (eiAt < 0) {
      i = n;
      return;
    }
    const eiEnd = eiAt + 2;
    i = eiEnd;
    on.inlineImage?.(biStart, { dict, dataStart, dataEnd, eiEnd });
  };

  while (i < n) {
    const b = src[i];
    if (isWs(b)) {
      i++;
    } else if (b === 37) {
      while (i < n && src[i] !== 10 && src[i] !== 13) i++;
    } else if (b === 40) {
      operands.push({ start: i });
      skipString();
    } else if (b === 60 && src[i + 1] !== 60) {
      operands.push({ start: i });
      while (i < n && src[i] !== 62) i++;
      i++;
    } else if (b === 60 || b === 62 || b === 91 || b === 93 || b === 123 || b === 125) {
      // Array and dictionary brackets: what is inside is an operand of something left alone,
      // but a name or number in there must not be taken for an operand of its own, so mark the list.
      operands.push({ start: i });
      i += (b === 60 || b === 62) && src[i + 1] === b ? 2 : 1;
    } else if (b === 47) {
      const s = i++;
      while (i < n && isRegular(src[i])) i++;
      operands.push({ start: s, name: latin(src, s + 1, i).replace(/#([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))) });
    } else if (b === 41) {
      i++;
    } else {
      const s = i;
      while (i < n && isRegular(src[i])) i++;
      const word = latin(src, s, i);
      const first = word.charCodeAt(0);
      if ((first >= 48 && first <= 57) || first === 43 || first === 45 || first === 46) {
        const v = Number(word);
        operands.push({ start: s, num: Number.isFinite(v) ? v : 0 });
      } else if (word === "BI") {
        operands = [];
        inlineImage(s);
      } else if (word === "true" || word === "false" || word === "null") operands.push({ start: s });
      else {
        on.operator(word, operands, s, i);
        operands = [];
      }
    }
  }
}

/** `src` with each patch's range replaced by its bytes. Overlapping patches: the first one wins. */
export function applyPatches(src: Uint8Array, patches: Patch[]): Uint8Array {
  if (!patches.length) return src;
  const n = src.length;
  patches.sort((a, b) => a.start - b.start);
  const kept: Patch[] = [];
  let size = n;
  let from = 0;
  for (const p of patches) {
    if (p.start < from) continue;
    kept.push(p);
    size += p.bytes.length - (p.end - p.start);
    from = p.end;
  }
  const out = new Uint8Array(size);
  from = 0;
  let to = 0;
  for (const p of kept) {
    out.set(src.subarray(from, p.start), to);
    to += p.start - from;
    out.set(p.bytes, to);
    to += p.bytes.length;
    from = p.end;
  }
  out.set(src.subarray(from), to);
  return out;
}
