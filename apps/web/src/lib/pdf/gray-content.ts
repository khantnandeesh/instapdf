/**
 * Grayscale (spec F13 §1): a content stream with every colour it sets turned into a grey level.
 * The stream is not rebuilt: only the colour operators (and small inline pictures) are replaced,
 * so text, paths and everything else stay byte for byte what they were.
 */
import { applyPatches, scanContent, type InlineImage, type Operand, type Patch } from "./content-scan";
import { CMYK, components, GRAY, initial, RGB, toGray, type Space } from "./gray-color";

export type ContentEnv = {
  /** The colour space a `cs` operand names: a device name or an entry of the stream's resources. */
  space(name: string): Space | null;
  /** The resource name of `[/Pattern /DeviceGray]`, added to the stream's resources when first asked for; null when it has none to add to. */
  grayPattern(): string | null;
  /** A form, pattern or glyph: until it sets a colour space of its own, it paints in whatever its caller had set. */
  inherits?: boolean;
  /**
   * Dark text is written in pure black instead of its grey: "objects" inside text objects (BT … ET),
   * "all" for a stream that only sets a text colour (a form field's default appearance). Light text
   * (on a dark ground) keeps its grey, or it would vanish.
   */
  blackText?: "objects" | "all";
};

export type ContentResult = { bytes: Uint8Array; changed: boolean; /** Inline pictures that keep their colour (a packed form this tool does not unpack). */ inlineKept: number; /** Colours set in a space that could not be read, or handed down from a caller that cannot be known: they stay as written. */ unknownKept: number };

/** A grey level as PDF writes a number: at most four decimals, no trailing zeros. */
export function level(v: number): string {
  const s = (Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000).toFixed(4);
  return s.replace(/\.?0+$/, "") || "0";
}

const enc = new TextEncoder();

/** Text at least this dark becomes black; lighter text is light on purpose. */
const DARK_TEXT = 0.6;

const INLINE_SPACES: Record<string, Space> = { RGB, DeviceRGB: RGB, CMYK, DeviceCMYK: CMYK, G: GRAY, DeviceGray: GRAY, CalGray: GRAY };

export function grayContent(src: Uint8Array, env: ContentEnv): ContentResult {
  const patches: Patch[] = [];
  const put = (start: number, end: number, text: string) => patches.push({ start, end, bytes: enc.encode(text) });
  let inlineKept = 0;
  let unknownKept = 0;
  let operands: readonly Operand[] = [];
  // The colour spaces in force, saved and restored with the graphics state.
  let fill: Space | null = env.inherits ? null : GRAY;
  let stroke: Space | null = env.inherits ? null : GRAY;
  /** "Paints nothing": the pair of operators is left exactly as written. */
  const isNone = (s: Space | null) => s?.kind === "tint" && s.none === true;
  // Black text: the grey each colour really is (null when it is not a plain grey this code set or read),
  // and whether black stands in for it until the text object ends.
  const black = env.blackText;
  let inText = black === "all";
  let fillReal: number | null = env.inherits ? null : 0;
  let strokeReal: number | null = env.inherits ? null : 0;
  let fillForced = false;
  let strokeForced = false;
  const saved: [Space | null, Space | null, number | null, number | null, boolean, boolean][] = [];
  /** Writes a grey for fill or stroke in place of [start, end); dark text gets black. */
  const paint = (isFill: boolean, start: number, end: number, v: number, asWritten = false) => {
    const forced = !!black && inText && v > 0 && v <= DARK_TEXT;
    if (isFill) [fillReal, fillForced] = [v, forced];
    else [strokeReal, strokeForced] = [v, forced];
    if (forced) put(start, end, isFill ? "0 g" : "0 G");
    else if (!asWritten) put(start, end, `${level(v)} ${isFill ? "g" : "G"}`);
  };
  /** The colour was set in a way that leaves no plain grey to go back to. */
  const unknown = (isFill: boolean) => {
    if (isFill) [fillReal, fillForced] = [null, false];
    else [strokeReal, strokeForced] = [null, false];
  };
  const setColour = (op: string, start: number, end: number) => {
    const isFill = op === "sc" || op === "scn";
    const nums = operands.filter((o) => o.num !== undefined).map((o) => o.num!);
    const last = operands[operands.length - 1];
    let space = isFill ? fill : stroke;
    unknown(isFill);
    if (last?.name !== undefined) {
      // A pattern. A coloured one carries its own colours (converted where it is defined); an
      // uncoloured one is painted in the colour given here.
      if (space?.kind === "pattern" && space.base && nums.length) put(start, end, `${level(toGray(space.base, nums))} /${last.name} ${op}`);
      return;
    }
    if (!nums.length || isNone(space)) return;
    // No `cs` seen in this stream (the space comes from whoever draws this form): the count tells.
    if (!space || space.kind === "pattern" || components(space) !== nums.length) {
      space = nums.length === 3 ? RGB : nums.length === 4 ? CMYK : null;
      if (!space) unknownKept++;
    }
    if (!space) return;
    // Already grey: left as written, unless it is dark text to blacken.
    if (space.kind === "gray") {
      if (nums.length === 1) {
        paint(isFill, start, end, nums[0], true);
        if (isFill ? fillForced : strokeForced) {
          if (isFill) fill = GRAY;
          else stroke = GRAY;
        }
      }
      return;
    }
    paint(isFill, start, end, toGray(space, nums));
  };

  const operator = (op: string, given: readonly Operand[], opStart: number, opEnd: number) => {
    operands = given;
    const start = operands.length ? operands[0].start : opStart;
    const nums = operands.map((o) => o.num);
    switch (op) {
      case "q":
        saved.push([fill, stroke, fillReal, strokeReal, fillForced, strokeForced]);
        break;
      case "Q": {
        const s = saved.pop();
        if (s) [fill, stroke, fillReal, strokeReal, fillForced, strokeForced] = s;
        break;
      }
      case "BT": {
        if (!black) break;
        inText = true;
        // Dark colours set before the text object: black from here to its end.
        fillForced = fillReal !== null && fillReal > 0 && fillReal <= DARK_TEXT;
        strokeForced = strokeReal !== null && strokeReal > 0 && strokeReal <= DARK_TEXT;
        if (fillForced || strokeForced) put(opEnd, opEnd, `${fillForced ? " 0 g" : ""}${strokeForced ? " 0 G" : ""}`);
        break;
      }
      case "ET": {
        if (!black || black === "all") break;
        inText = false;
        // What follows the text is drawn in the colours the file set, not in the text's black.
        if (fillForced || strokeForced) put(opEnd, opEnd, `${fillForced ? ` ${level(fillReal!)} g` : ""}${strokeForced ? ` ${level(strokeReal!)} G` : ""}`);
        fillForced = strokeForced = false;
        break;
      }
      case "g":
      case "G": {
        const v = nums[nums.length - 1];
        if (op === "g") fill = GRAY;
        else stroke = GRAY;
        if (v === undefined) unknown(op === "g");
        else paint(op === "g", operands[operands.length - 1].start, opEnd, v, true);
        break;
      }
      case "rg":
      case "RG":
        if (nums.length >= 3 && nums.slice(-3).every((v) => v !== undefined)) paint(op === "rg", operands[operands.length - 3].start, opEnd, toGray(RGB, nums.slice(-3) as number[]));
        else unknown(op === "rg");
        if (op === "rg") fill = GRAY;
        else stroke = GRAY;
        break;
      case "k":
      case "K":
        if (nums.length >= 4 && nums.slice(-4).every((v) => v !== undefined)) paint(op === "k", operands[operands.length - 4].start, opEnd, toGray(CMYK, nums.slice(-4) as number[]));
        else unknown(op === "k");
        if (op === "k") fill = GRAY;
        else stroke = GRAY;
        break;
      case "cs":
      case "CS": {
        const name = operands[operands.length - 1]?.name;
        const space = name === undefined ? null : env.space(name);
        if (op === "cs") fill = space;
        else stroke = space;
        unknown(op === "cs");
        // A grey space starts at black.
        if (space?.kind === "gray") {
          if (op === "cs") fillReal = 0;
          else strokeReal = 0;
        }
        if (name === undefined || !space || space.kind === "gray" || isNone(space)) break;
        // Choosing a space also sets its first colour (full ink for a spot colour): say that colour in grey.
        if (space.kind !== "pattern") paint(op === "cs", start, opEnd, toGray(space, initial(space)));
        else if (space.base && space.base.kind !== "gray") {
          const gray = env.grayPattern();
          if (gray) put(start, opEnd, `/${gray} ${op}`);
          else if (op === "cs") fill = { kind: "pattern", base: null };
          else stroke = { kind: "pattern", base: null };
        }
        break;
      }
      case "sc":
      case "scn":
      case "SC":
      case "SCN":
        setColour(op, start, opEnd);
        break;
      default:
    }
  };

  const inlineSpace = (csName: string, mask: boolean) => (mask ? GRAY : (INLINE_SPACES[csName] ?? env.space(csName)));
  /** An inline picture in colour: its data, when it is plain 8-bit samples, is rewritten in grey. */
  const inlineImage = (biStart: number, { dict, dataStart, dataEnd, eiEnd }: InlineImage) => {
    const get = (a: string, b: string) => dict.get(a) ?? dict.get(b);
    const width = Number(get("W", "Width"));
    const height = Number(get("H", "Height"));
    const bits = Number(get("BPC", "BitsPerComponent") ?? 8);
    const mask = get("IM", "ImageMask") === "true";
    const filter = get("F", "Filter");
    const space = inlineSpace((get("CS", "ColorSpace") ?? "").replace(/^\//, ""), mask);
    const comps = space ? components(space) : 0;
    if (mask || space?.kind === "gray") return;
    if (!space || filter || bits !== 8 || dataEnd < 0 || space.kind === "pattern" || space.kind === "lab" || dict.has("D") || dict.has("Decode")) {
      inlineKept++;
      return;
    }
    const grey = new Uint8Array(width * height);
    const c: number[] = new Array<number>(comps);
    for (let p = 0, o = dataStart; p < grey.length; p++) {
      for (let k = 0; k < comps; k++) c[k] = space.kind === "indexed" ? src[o++] : src[o++] / 255;
      grey[p] = Math.round(toGray(space, c) * 255);
    }
    const head = enc.encode(`BI /W ${width} /H ${height} /BPC 8 /CS /G${(dict.get("I") ?? dict.get("Interpolate")) === "true" ? " /I true" : ""} ID\n`);
    const tail = enc.encode("\nEI");
    const bytes = new Uint8Array(head.length + grey.length + tail.length);
    bytes.set(head);
    bytes.set(grey, head.length);
    bytes.set(tail, head.length + grey.length);
    patches.push({ start: biStart, end: eiEnd, bytes });
  };

  scanContent(src, {
    operator,
    inlineImage,
    inlineComponents: (csName, mask) => {
      const space = inlineSpace(csName, mask);
      return space ? components(space) : 0;
    },
  });

  if (!patches.length) return { bytes: src, changed: false, inlineKept, unknownKept };
  return { bytes: applyPatches(src, patches), changed: true, inlineKept, unknownKept };
}
