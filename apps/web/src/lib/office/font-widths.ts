/**
 * Advance widths (1/1000 em) of the three core Office families, for the characters of Windows-1252:
 * Times New Roman, Arial and Courier New are metric-compatible with Times, Helvetica and Courier,
 * and so are their open stand-ins (Liberation, Tinos, Arimo, Cousine, Nimbus). The exact layout
 * uses them to tell how wide a line will be in Word before it is written (fit.ts).
 *
 * Generated from the Adobe Core 14 font metrics (AFM) as packaged by @pdf-lib/standard-fonts (MIT),
 * already a dependency of pdf-lib. The metrics' notice, which must stay with them:
 *
 *   Copyright (c) 1985, 1987, 1989, 1990, 1993, 1997 Adobe Systems Incorporated. All Rights Reserved.
 *   This file and the 14 PostScript(R) AFM files it accompanies may be used, copied, and distributed
 *   for any purpose and without charge, with or without modification, provided that all copyright
 *   notices are retained; that the AFM files are not distributed without this file; that all
 *   modifications to this file or any of the AFM files are prominently noted in the modified file(s);
 *   and that this paragraph is not modified.
 *
 * Modification: only the advance widths of the Windows-1252 characters are kept, two base-36 digits each.
 */
const CHARS = " !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~\u00a1\u00a2\u00a3\u00a4\u00a5\u00a6\u00a7\u00a8\u00a9\u00aa\u00ab\u00ac\u00ae\u00af\u00b0\u00b1\u00b2\u00b3\u00b4\u00b5\u00b6\u00b7\u00b8\u00b9\u00ba\u00bb\u00bc\u00bd\u00be\u00bf\u00c0\u00c1\u00c2\u00c3\u00c4\u00c5\u00c6\u00c7\u00c8\u00c9\u00ca\u00cb\u00cc\u00cd\u00ce\u00cf\u00d0\u00d1\u00d2\u00d3\u00d4\u00d5\u00d6\u00d7\u00d8\u00d9\u00da\u00db\u00dc\u00dd\u00de\u00df\u00e0\u00e1\u00e2\u00e3\u00e4\u00e5\u00e6\u00e7\u00e8\u00e9\u00ea\u00eb\u00ec\u00ed\u00ee\u00ef\u00f0\u00f1\u00f2\u00f3\u00f4\u00f5\u00f6\u00f7\u00f8\u00f9\u00fa\u00fb\u00fc\u00fd\u00fe\u00ff\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013\u2014\u2018\u2019\u201a\u201c\u201d\u201e\u2020\u2021\u2022\u2026\u2030\u2039\u203a\u20ac\u2122";
/** Regular, bold, italic, bold italic. */
const SERIF = [
  "6y99bcdwdwn5lm509999dwfo6y996y7qdwdwdwdwdwdwdwdwdwdw7q7qfofofoccplk2ijijk2gzfgk2k299atk2gzopk2k2fgk2ijfggzk2k2q8k2k2gz997q99d1dw99ccdwccdwcc99dwdw7q7qdw7qlmdwdwdwdw99at7qdwdwk2dwdwccdc5kdcf199dwdwdwdw5kdw99l47odwfol499b4fo8c8c99dwcl6y998c8mdwkukukucck2k2k2k2k2k2opijgzgzgzgz99999999k2k2k2k2k2k2k2fok2k2k2k2k2k2fgdwccccccccccccijcccccccccc7q7q7q7qdwdwdwdwdwdwdwfodwdwdwdwdwdwdwdwopk2fgatdwgzccdw9999dwrs999999ccccccdwdw9qrsrs9999dwr8",
  "6y99ffdwdwrsn57q9999dwfu6y996y7qdwdwdwdwdwdwdwdwdwdw9999fufufudwpuk2ijk2k2ijgzlmlmatdwlmijq8k2lmgzlmk2fgijk2k2rsk2k2ij997q99g5dw99dwfgccfgcc99dwfg7q99fg7qn5fgdwfgfgccat99fgdwk2dwdwccay64ayeg99dwdwdwdw64dw99kr8cdwfukr99b4fu8c8c99fgf06y998c96dwkukukudwk2k2k2k2k2k2rsk2ijijijijatatatatk2k2lmlmlmlmlmfulmk2k2k2k2k2gzfgdwdwdwdwdwdwk2cccccccccc7q7q7q7qdwfgdwdwdwdwdwfudwfgfgfgfgdwfgdwrsk2fgatdwijccdw9999dwrs999999dwdwdwdwdw9qrsrs9999dwrs",
  "6y99bodwdwn5lm5y9999dwir6y996y7qdwdwdwdwdwdwdwdwdwdw9999iririrdwpkgzgzijk2gzgzk2k299ccijfgn5ijk2gzk2gzdwfgk2gzn5gzfgfgat7qatbqdw99dwdwccdwcc7qdwdw7q7qcc7qk2dwdwdwdwatat7qdwccijccccatb47nb4f1atdwdwdwdw7ndw99l47odwirl499b4ir8c8c99dwej6y998c8mdwkukukudwgzgzgzgzgzgzopijgzgzgzgz99999999k2ijk2k2k2k2k2irk2k2k2k2k2fggzdwdwdwdwdwdwdwijcccccccccc7q7q7q7qdwdwdwdwdwdwdwirdwdwdwdwdwccdwccq8ijdwatccfgatdw9999dwop999999fgfgfgdwdw9qoprs9999dwr8",
  "6yatffdwdwn5lm7q9999dwfu6y996y7qdwdwdwdwdwdwdwdwdwdw9999fufufudwn4ijijijk2ijijk2lmatdwijgzopk2k2gzk2ijfggzk2ijopijgzgz997q99fudw99dwdwccdwcc99dwfg7q7qdw7qlmfgdwdwdwatat7qfgccijdwccat9o649ofuatdwdwdwdw64dw99kr7edwgukr99b4fu8c8c99g0dw6y998c8cdwkukukudwijijijijijijq8ijijijijijatatatatk2k2k2k2k2k2k2fuk2k2k2k2k2gzgzdwdwdwdwdwdwdwk2cccccccccc7q7q7q7qdwfgdwdwdwdwdwfudwfgfgfgfgccdwccq8k2fgatccgzatdw9999dwrs999999dwdwdwdwdw9qrsrs9999dwrs",
];
/** Regular and bold; the oblique faces have the upright widths. */
const SANS = [
  "7q7q9vfgfgopij5b9999atg87q997q7qfgfgfgfgfgfgfgfgfgfg7q7qg8g8g8fgs7ijijk2k2ijgzlmk27qdwijfgn5k2lmijlmk2ijgzk2ijq8ijijgz7q7q7qd1fg99fgfgdwfgfg7qfgfg6666dw66n5fgfgfgfg99dw7qfgdwk2dwdwdw9a789ag899fgfgfgfg78fg99khaafgg8kh99b4g8999999fgex7q9999a5fgn6n6n6gzijijijijijijrsk2ijijijij7q7q7q7qk2k2lmlmlmlmlmg8lmk2k2k2k2ijijgzfgfgfgfgfgfgopdwfgfgfgfg7q7q7q7qfgfgfgfgfgfgfgg8gzfgfgfgfgdwfgdwrsq8ijdwdwgzdwfg9999fgrs666666999999fgfg9qrsrs9999fgrs",
  "7q99d6fgfgopk26m9999atg87q997q7qfgfgfgfgfgfgfgfgfgfg9999g8g8g8gzr3k2k2k2k2ijgzlmk27qfgk2gzn5k2lmijlmk2ijgzk2ijq8ijijgz997q99g8fg99fggzfggzfg99gzgz7q7qfg7qopgzgzgzgzatfg99gzfglmfgfgdwat7satg899fgfgfgfg7sfg99khaafgg8kh99b4g8999999gzfg7q9999a5fgn6n6n6gzk2k2k2k2k2k2rsk2ijijijij7q7q7q7qk2k2lmlmlmlmlmg8lmk2k2k2k2ijijgzfgfgfgfgfgfgopfgfgfgfgfg7q7q7q7qgzgzgzgzgzgzgzg8gzgzgzgzgzfggzfgrsq8ijfgfggzdwfg9999fgrs7q7q7qdwdwdwfgfg9qrsrs9999fgrs",
];

/** Characters outside Windows-1252 that these families draw as wide as one inside it: the minus sign as the plus, the hyphens as the hyphen. */
const SAME_WIDTH: Record<string, string> = { "\u00a0": " ", "\u2212": "+", "\u2010": "-", "\u2011": "-", "\u2032": "'" };

export type MetricClass = "serif" | "sans" | "mono";

const INDEX = new Map<string, number>([...CHARS].map((c, i) => [c, i]));
const unpack = (s: string) => Array.from({ length: s.length / 2 }, (_, i) => parseInt(s.slice(2 * i, 2 * i + 2), 36));
const tables = new Map<string, number[]>();

/** The advance of one character in 1/1000 em, or null when the tables do not hold it. */
export function advanceOf(ch: string, cls: MetricClass, bold: boolean, italic: boolean): number | null {
  ch = SAME_WIDTH[ch] ?? ch;
  const at = INDEX.get(ch);
  if (at === undefined) return null;
  if (cls === "mono") return 600;
  const key = cls === "serif" ? `s${(italic ? 2 : 0) + (bold ? 1 : 0)}` : `h${bold ? 1 : 0}`;
  let table = tables.get(key);
  if (!table) tables.set(key, (table = unpack(cls === "serif" ? SERIF[(italic ? 2 : 0) + (bold ? 1 : 0)] : SANS[bold ? 1 : 0])));
  return table[at];
}
