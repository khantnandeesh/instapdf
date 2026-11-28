/**
 * Which character codes a content stream shows in which font (spec F6 §2, slimmer fonts). Pure: no
 * PDF library. The caller maps each font's resource name to the font and reads the codes as that
 * font encodes them. A stream this cannot follow with certainty says so (`sound: false`), and the
 * caller then leaves every font as it is: one that does not end, one with a word that is not an
 * operator, an operator inside an array, or an inline picture (whose data may hold anything).
 */

/** Every operator of a content stream (ISO 32000-1, annex A). */
const OPERATORS = new Set(
  "b B b* B* BDC BI BMC BT BX c cm CS cs d d0 d1 Do DP EMC ET EX f F f* G g gs h i j J K k l m M MP n q Q re RG rg ri s S SC sc SCN scn sh T* Tc Td TD Tf Tj TJ TL Tm Tr Ts Tw Tz v w W W* y ' \"".split(" "),
);

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]);
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)$/;

export type TextRun = { /** The font's name in the stream's resources, without the slash. */ font: string; /** The string as the stream gives it, escapes undone. */ bytes: Uint8Array };
export type FontUsage = { /** A run shown before any font was set in this stream has font "". */ runs: TextRun[]; /** Names of the forms and pictures drawn with Do. */ draws: string[]; /** Patterns set as a colour. */ patterns: string[]; sound: boolean };

const HEX = (b: number) => (b >= 48 && b <= 57 ? b - 48 : b >= 65 && b <= 70 ? b - 55 : b >= 97 && b <= 102 ? b - 87 : -1);

export function fontUsage(src: Uint8Array): FontUsage {
  const runs: TextRun[] = [];
  const draws: string[] = [];
  const patterns: string[] = [];
  // The font is part of the graphics state: saved and restored with it.
  let font = "";
  const saved: string[] = [];
  let sound = true;
  // The operands of the operator being read: strings as bytes, names as text.
  let strings: Uint8Array[] = [];
  let names: string[] = [];
  let depth = 0;
  const n = src.length;
  let i = 0;
  const word = (from: number, to: number) => {
    let out = "";
    for (let k = from; k < to; k++) out += String.fromCharCode(src[k]);
    return out;
  };
  const name = (from: number, to: number) => word(from, to).replace(/#([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  while (i < n) {
    const b = src[i];
    if (WS.has(b)) {
      i++;
    } else if (b === 37) {
      while (i < n && src[i] !== 10 && src[i] !== 13) i++;
    } else if (b === 40) {
      // A literal string: brackets nest; a backslash escapes.
      const out: number[] = [];
      let depth = 1;
      i++;
      while (i < n && depth > 0) {
        const c = src[i++];
        if (c === 92) {
          const e = src[i++];
          if (e === 110) out.push(10);
          else if (e === 114) out.push(13);
          else if (e === 116) out.push(9);
          else if (e === 98) out.push(8);
          else if (e === 102) out.push(12);
          else if (e >= 48 && e <= 55) {
            let v = e - 48;
            for (let k = 0; k < 2 && src[i] >= 48 && src[i] <= 55; k++) v = v * 8 + (src[i++] - 48);
            out.push(v & 255);
          } else if (e === 13) {
            if (src[i] === 10) i++;
          } else if (e !== 10 && e !== undefined) out.push(e);
        } else if (c === 13) {
          // An end of line inside a string reads as one line feed.
          if (src[i] === 10) i++;
          out.push(10);
        } else {
          if (c === 40) depth++;
          else if (c === 41 && --depth === 0) break;
          out.push(c);
        }
      }
      if (depth > 0) sound = false;
      strings.push(Uint8Array.from(out));
    } else if (b === 60 && src[i + 1] !== 60) {
      const out: number[] = [];
      let half = -1;
      i++;
      while (i < n && src[i] !== 62) {
        const h = HEX(src[i++]);
        if (h < 0) continue;
        if (half < 0) half = h;
        else {
          out.push(half * 16 + h);
          half = -1;
        }
      }
      if (half >= 0) out.push(half * 16);
      if (i >= n) sound = false;
      i++;
      strings.push(Uint8Array.from(out));
    } else if ((b === 60 && src[i + 1] === 60) || (b === 62 && src[i + 1] === 62)) {
      i += 2;
    } else if (b === 91 || b === 93) {
      depth += b === 91 ? 1 : -1;
      i++;
    } else if (b === 123 || b === 125 || b === 62 || b === 41) {
      // Nothing a content stream should hold.
      sound = false;
      i++;
    } else if (b === 47) {
      const start = ++i;
      while (i < n && !WS.has(src[i]) && !DELIM.has(src[i])) i++;
      names.push(name(start, i));
    } else {
      const start = i;
      while (i < n && !WS.has(src[i]) && !DELIM.has(src[i])) i++;
      const op = word(start, i);
      if (NUMBER.test(op) || op === "true" || op === "false" || op === "null") continue;
      if (!OPERATORS.has(op) || depth !== 0) sound = false;
      if (op === "q") saved.push(font);
      else if (op === "Q") font = saved.pop() ?? font;
      else if (op === "Tf") font = names.at(-1) ?? "";
      else if (op === "Tj" || op === "TJ" || op === "'" || op === '"') for (const bytes of strings) runs.push({ font, bytes });
      else if (op === "Do" && names.length) draws.push(names.at(-1)!);
      else if ((op === "scn" || op === "SCN") && names.length) patterns.push(names.at(-1)!);
      else if (op === "BI") {
        // An inline picture: its data runs from ID to an EI that stands alone. The data may hold
        // those two letters itself, so where it ends is a guess: the stream is not followed.
        sound = false;
        while (i < n && !(src[i] === 73 && src[i + 1] === 68 && WS.has(src[i + 2]) && WS.has(src[i - 1]))) i++;
        i += 2;
        while (i < n && !(src[i] === 69 && src[i + 1] === 73 && WS.has(src[i - 1]) && (i + 2 >= n || WS.has(src[i + 2]) || DELIM.has(src[i + 2])))) i++;
        if (i >= n) sound = false;
        i += 2;
      }
      strings = [];
      names = [];
    }
  }
  return { runs, draws, patterns, sound };
}
