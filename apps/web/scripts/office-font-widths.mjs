// Generates src/lib/office/font-widths.ts: the advance widths the exact layout of PDF to Word measures
// lines with (lib/office/fit.ts). Run it after a change to the ranges below or to the fonts' version:
//
//   node apps/web/scripts/office-font-widths.mjs          writes the file
//   node apps/web/scripts/office-font-widths.mjs --check  exits 1 when the file is out of date
//
// The widths are read from the Liberation fonts (SIL OFL 1.1; Red Hat's open fonts, metric-compatible
// with Times New Roman, Arial and Courier New), the version named below. They are not in this
// repository: the script reads them from LIBERATION_FONTS (a folder of the .ttf files) or from where
// Debian and Ubuntu install the package fonts-liberation (CI installs it for the LibreOffice oracle).
// Nothing here comes from the Adobe font metrics (AFM): their terms are not among the licences
// CLAUDE.md rule 3 allows. src/lib/office/font-widths.test.ts generates the file again and compares,
// wherever the fonts of this version are present; scripts/licenses.mjs lists the fonts in the notices.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import fontkit from "@cantoo/fontkit";

const here = dirname(fileURLToPath(import.meta.url));
export const OUTPUT = join(here, "..", "src", "lib", "office", "font-widths.ts");

/** The version of the Liberation fonts the checked-in table was read from. Another version is not read: its widths may differ. */
export const VERSION = "2.1.5";
const HOMEPAGE = "https://github.com/liberationfonts/liberation-fonts";
/** Regular, bold, italic, bold italic. */
const STYLES = ["Regular", "Bold", "Italic", "BoldItalic"];
const FOLDERS = [process.env.LIBERATION_FONTS, "/usr/share/fonts/truetype/liberation", "/usr/share/fonts/truetype/liberation2", "/usr/share/fonts/liberation", "/usr/share/fonts/liberation-fonts", "/usr/share/fonts/TTF", "/Library/Fonts", "C:/Windows/Fonts"].filter(Boolean);

/**
 * The characters the table may hold, where the fonts have them: Basic Latin and Latin-1 (with them all
 * of Windows-1252), Latin Extended-A, the spacing accents, Greek, Cyrillic, general punctuation (dashes,
 * quotes, bullets, primes), raised and lowered figures, currency signs, letter-like signs, fractions,
 * arrows, the maths operators and the box bullets.
 */
const RANGES = [
  [0x20, 0x7e],
  [0xa0, 0xff],
  [0x100, 0x17f],
  [0x192, 0x192],
  [0x2c6, 0x2dd],
  [0x370, 0x3ff],
  [0x400, 0x45f],
  [0x2010, 0x205e],
  [0x2070, 0x209f],
  [0x20a0, 0x20bf],
  [0x2100, 0x218f],
  [0x2190, 0x21ff],
  [0x2200, 0x22ff],
  [0x25a0, 0x25ff],
];
/** Two base-36 digits hold a width up to this, in 1/1000 em. */
const MAX_WIDTH = 36 * 36 - 1;
/** Every character of the mono is this wide. */
const MONO_WIDTH = 600;

function family(name) {
  const folder = FOLDERS.find((dir) => STYLES.every((style) => existsSync(join(dir, `Liberation${name}-${style}.ttf`))));
  if (!folder) return null;
  const faces = STYLES.map((style) => fontkit.create(readFileSync(join(folder, `Liberation${name}-${style}.ttf`))));
  const version = String(faces[0].version).replace(/^Version\s*/i, "").trim();
  return faces.every((f) => String(f.version).replace(/^Version\s*/i, "").trim() === VERSION) ? { name: faces[0].familyName, faces } : { name: faces[0].familyName, faces: null, version };
}

/** The three families, or null with the reason when the fonts of this version are not on the machine. */
export function sources() {
  const found = { serif: family("Serif"), sans: family("Sans"), mono: family("Mono") };
  const all = Object.values(found);
  if (all.some((f) => !f)) return { fonts: null, reason: `the Liberation fonts were not found (looked in ${FOLDERS.join(", ")}; set LIBERATION_FONTS)` };
  const other = all.find((f) => !f.faces);
  if (other) return { fonts: null, reason: `${other.name} is version ${other.version}, the table is read from ${VERSION}` };
  return { fonts: found, reason: "" };
}

/** The advance of a code point in one face, in 1/1000 em; null when the face does not have it. */
function advance(font, cp) {
  return font.hasGlyphForCodePoint(cp) ? Math.round((font.glyphForCodePoint(cp).advanceWidth * 1000) / font.unitsPerEm) : null;
}

const pack = (widths) => widths.map((w) => w.toString(36).padStart(2, "0")).join("");
const literal = (chars) => JSON.stringify(chars).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** The text of font-widths.ts, from the fonts `sources()` found. */
export function generate(fonts) {
  const { serif, sans, mono } = fonts;
  const chars = [];
  for (const [lo, hi] of RANGES) {
    for (let cp = lo; cp <= hi; cp++) {
      // A character is held when every face of the serif and the sans has it, at a width the table can
      // carry, and the mono draws it 600 wide as it does every letter (a few Greek marks it draws
      // with no width of their own are left out).
      const all = [...serif.faces, ...sans.faces].map((font) => advance(font, cp));
      const fixed = mono.faces.every((font) => (advance(font, cp) ?? MONO_WIDTH) === MONO_WIDTH);
      if (fixed && all.every((w) => w !== null && w <= MAX_WIDTH)) chars.push(cp);
    }
  }
  const table = (fam) => fam.faces.map((font) => pack(chars.map((cp) => advance(font, cp))));
  const serifTables = table(serif);
  const sansTables = table(sans);
  // Arial's slanted faces are as wide as its upright ones; the table says so only if the fonts do.
  const sansSlantSame = sansTables[0] === sansTables[2] && sansTables[1] === sansTables[3];
  const rows = (tables) => tables.map((t) => `  "${t}",`).join("\n");
  return `/**
 * Advance widths (1/1000 em) of the three core Office families: Times New Roman, Arial and Courier
 * New, and their metric-compatible open stand-ins (Liberation, Tinos, Arimo, Cousine, Nimbus). The
 * exact layout uses them to tell how wide a line will be in Word before it is written (fit.ts).
 *
 * GENERATED by scripts/office-font-widths.mjs: do not edit; run the script.
 *
 * Source: Liberation Fonts ${VERSION} (SIL OFL 1.1), ${HOMEPAGE}
 * Files: ${[serif, sans, mono].map((f) => `Liberation${f.name.replace(/^Liberation\s*/, "")}-{${STYLES.join(",")}}.ttf`).join(", ")}
 * Digitized data copyright (c) 2010 Google Corporation with Reserved Font Arimo, Tinos and Cousine.
 * Copyright (c) 2012 Red Hat, Inc. with Reserved Font Name Liberation.
 * The fonts are listed in the app's third-party notices (scripts/licenses.mjs).
 *
 * ${chars.length} characters: those of Windows-1252, Latin Extended-A, Greek, Cyrillic, and the punctuation,
 * currency, fraction, arrow and maths signs that every face of ${serif.name} and ${sans.name} has. Two
 * base-36 digits each.
 */
const CHARS = ${literal(String.fromCodePoint(...chars))};
/** Regular, bold, italic, bold italic. */
const SERIF = [
${rows(serifTables)}
];
/** ${sansSlantSame ? "Regular and bold; the slanted faces have the upright widths." : "Regular, bold, italic, bold italic."} */
const SANS = [
${rows(sansSlantSame ? sansTables.slice(0, 2) : sansTables)}
];
const SANS_SLANTED = ${sansSlantSame ? "false" : "true"};

/** Characters the fonts draw with another's glyph or width, for where the table does not hold them itself: the hyphens as the hyphen, the prime as the straight quote. */
const SAME_WIDTH: Record<string, string> = { "\\u00a0": " ", "\\u2212": "+", "\\u2010": "-", "\\u2011": "-", "\\u2032": "'" };

export type MetricClass = "serif" | "sans" | "mono";

const INDEX = new Map<string, number>([...CHARS].map((c, i) => [c, i]));
const unpack = (s: string) => Array.from({ length: s.length / 2 }, (_, i) => parseInt(s.slice(2 * i, 2 * i + 2), 36));
const tables = new Map<string, number[]>();

/** The advance of one character in 1/1000 em, or null when the tables do not hold it. */
export function advanceOf(ch: string, cls: MetricClass, bold: boolean, italic: boolean): number | null {
  let at = INDEX.get(ch);
  if (at === undefined) at = INDEX.get(SAME_WIDTH[ch] ?? "");
  if (at === undefined) return null;
  if (cls === "mono") return ${MONO_WIDTH};
  const face = (italic && (cls === "serif" || SANS_SLANTED) ? 2 : 0) + (bold ? 1 : 0);
  const key = \`\${cls}\${face}\`;
  let table = tables.get(key);
  if (!table) tables.set(key, (table = unpack((cls === "serif" ? SERIF : SANS)[face])));
  return table[at];
}
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { fonts, reason } = sources();
  if (!fonts) {
    console.error(`office-font-widths: ${reason}`);
    process.exit(1);
  }
  const text = generate(fonts);
  if (process.argv.includes("--check")) {
    if (readFileSync(OUTPUT, "utf8") !== text) {
      console.error("office-font-widths: src/lib/office/font-widths.ts is out of date; run node scripts/office-font-widths.mjs");
      process.exit(1);
    }
    console.log("office-font-widths: up to date");
  } else {
    writeFileSync(OUTPUT, text);
    console.log(`office-font-widths: wrote ${OUTPUT}`);
  }
}
