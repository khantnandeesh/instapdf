/**
 * The font an Office file names for a PDF font (spec §1 "Fonts"). A PDF names its fonts by
 * PostScript name ("NimbusRomNo9L-Medi", "CMBX10", "HelveticaNeueLTStd-BlkCn"); Word and LibreOffice
 * know families. Three steps:
 *
 * 1. A family Office or the common systems have under this very name keeps it.
 * 2. Otherwise the engine's metric-compatible stand-in, when it names one (`FontInfo.stand_ins`
 *    holds one between the font's own name and the generic face it ends with).
 * 3. Otherwise the family of its class: serif → Times New Roman, monospace → Courier New, sans →
 *    Arial. The class is read from the name first (TeX and URW fonts leave the PDF's serif and
 *    bold flags unset), then from the engine's flags.
 *
 * Bold and italic are read the same way: the engine's flags, and the name where the flags are not set.
 */
import type { FontInfo } from "@/lib/editor/berry-engine";
import type { MetricClass } from "./font-widths";

export type OfficeFont = { family: string; bold: boolean; italic: boolean };
type Named = Pick<FontInfo, "family" | "name" | "stand_ins" | "serif" | "monospace"> & Partial<Pick<FontInfo, "bold" | "italic">>;

/**
 * Families Word, LibreOffice or the common systems have under this very name: text set in one keeps
 * the name. Keys are the name in lower case without spaces.
 */
const COMMON: Record<string, string> = Object.fromEntries(
  [
    "Arial", "Arial Narrow", "Arial Black", "Times New Roman", "Courier New", "Calibri", "Calibri Light", "Cambria", "Candara", "Consolas", "Constantia", "Corbel",
    "Georgia", "Verdana", "Tahoma", "Trebuchet MS", "Segoe UI", "Garamond", "Book Antiqua", "Bookman Old Style", "Century Gothic", "Century Schoolbook", "Comic Sans MS",
    "Impact", "Palatino Linotype", "Lucida Console", "Lucida Sans Unicode", "Franklin Gothic Medium", "Gill Sans MT", "Aptos", "Mangal", "Nirmala UI", "Symbol",
    "Liberation Sans", "Liberation Serif", "Liberation Mono", "Liberation Sans Narrow", "Carlito", "Caladea", "DejaVu Sans", "DejaVu Serif", "DejaVu Sans Mono",
    "Roboto", "Open Sans", "Lato", "Inter", "Ubuntu", "Montserrat", "Source Sans Pro", "Helvetica Neue", "Tinos", "Arimo", "Cousine",
  ].map((n) => [n.toLowerCase().replace(/\s+/g, ""), n]),
);
/**
 * PostScript names that are another family's: the name Office knows it by. The URW Nimbus faces are
 * the metric-compatible clones of Times, Helvetica and Courier that TeX and Ghostscript embed.
 */
const ALIASES: Record<string, string> = {
  times: "Times New Roman",
  timesroman: "Times New Roman",
  timesnewromanps: "Times New Roman",
  timesltstd: "Times New Roman",
  nimbusromno9l: "Times New Roman",
  nimbusroman: "Times New Roman",
  helvetica: "Arial",
  helveticaltstd: "Arial",
  arialmt: "Arial",
  nimbussanl: "Arial",
  nimbussans: "Arial",
  courier: "Courier New",
  couriernewps: "Courier New",
  courierstd: "Courier New",
  nimbusmonl: "Courier New",
  nimbusmonops: "Courier New",
  symbolmt: "Symbol",
};

/** "LiberationSerif" → "Liberation Serif", "TimesNewRomanPSMT" → "Times New Roman PSMT". */
const spaced = (name: string) =>
  name
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Za-z])(\d)/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
const keyOf = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, "");
/** The PostScript name without its subset prefix ("ABCDEF+") and style part ("-BoldItalic", ",Bold"). */
const STYLE_PART = /[-,].*$/;
const stem = (name: string) => name.replace(/^[A-Z]{6}\+/, "").replace(STYLE_PART, "");

function known(name: string): string | null {
  const key = keyOf(name);
  const plain = key.replace(/(psmt|mt|ps)$/, "");
  return COMMON[key] ?? ALIASES[key] ?? COMMON[plain] ?? ALIASES[plain] ?? (key.startsWith("noto") ? spaced(name) : null);
}

// Classes by name. TeX's Computer Modern, Latin Modern and EC/cm-super faces are named by a code
// ("CMBX10" bold roman, "CMTI10" text italic, "CMTT10" typewriter, "SFTT1000"); its maths faces
// (CMMI, CMSY, CMEX, MSBM) go with the roman text they are set in.
const MONO_NAME = /courier|mono(?!type)|typewriter|consol|^(cm|sf|ec|lm)(tt|itt|sltt|vtt|tcsc)\d|^lmmono|menlo|monaco|andale|inconsolata|sourcecode|firacode|lettergothic|ocr[ab]/;
const SANS_NAME = /sans|helvet|arial|grotes|gothic|^(cm|sf|ec|lm)ss|futura|frutiger|univers|verdana|tahoma|calibri|carlito|myriad|franklin|segoe|roboto|lato|avenir|optima|gillsans|akzidenz|interstate|trebuchet|arimo|swiss|dinpro|dinot/;
const SERIF_NAME =
  /times|roman|nimbusrom|serif|^cm(r|bx|b|ti|sl|csc|u|dunh|ff|fi|mi|mib|sy|bsy|ex|bxti|bxsl)\d|^(ms[ab]m|eufm|eusm|rsfs|lasy|wasy|stmary)\d|^(sf|ec)(rm|bx|ti|sl|cc)\d|^lm(roman|math)|garamond|palatin|pagella|termes|bookman|schoolb|schlbk|century|georgia|cambria|minion|charter|utopia|baskerville|caslon|didot|bodoni|sabon|antiqua|stix|libertin|constantia|caladea|gelasio|tinos|merriweather|playfair|bembo|goudy|perpetua|rockwell|slab|mincho|granjon|janson|jenson|plantin|electra|fournier|warnock|joanna|scala|tiempos|freight|chaparral|kepler|dante|iowan|hoefler|lucidabright|lucidafax|literata|crimson|cormorant|spectral|newsreader/;

/** The class a font's name says it is, or null when the name says nothing. The style part ("-Roman", "-Bold") is no part of it. */
export function classByName(name: string): MetricClass | null {
  const key = keyOf(stem(name));
  if (MONO_NAME.test(key)) return "mono";
  if (SANS_NAME.test(key)) return "sans";
  return SERIF_NAME.test(key) ? "serif" : null;
}

// Style words foundries shorten: URW "Medi" and "MediItal" (its bold), Linotype "Bd", "BdIt", "Blk", "BlkCn", "It", Adobe "BoldIt", "SemiboldIt".
const BOLD_STYLE = /bold|black|heavy|demi|ultra|^medi(ital|obli)?$|^bd|^blk|^hv/;
const ITALIC_STYLE = /ital|obl|slanted|kursiv|inclined|^it$|(bold|light|medium|black|bd|blk|hv|lt|md|cn|th)it$/;
const BOLD_CODE = /^(cm|sf|ec)(bx|b|bsy|mib|bxti|bxsl|ssbx)\d/;
const ITALIC_CODE = /^(cm|sf|ec)(ti|sl|mi|mib|bxti|bxsl|ssi|u|itt|sltt)\d/;
/** Symbol faces whose italic flag says how the glyphs lean, not that the text is italic. */
const UPRIGHT_CODE = /^(cmsy|cmbsy|cmex|ms[ab]m|lasy|wasy|stmary)\d/;

/** The class of a font: its name's, else the engine's flags. */
export function fontClass(font: Named): MetricClass {
  return classByName(font.name) ?? classByName(font.family) ?? (font.monospace ? "mono" : font.serif ? "serif" : "sans");
}

const CLASS_FAMILY: Record<MetricClass, string> = { serif: "Times New Roman", sans: "Arial", mono: "Courier New" };
const GENERIC = new Set(["liberationsans", "liberationserif", "liberationmono"]);

/**
 * The engine's metric-compatible stand-in. `stand_ins` reads [the font's own name, its stand-ins…,
 * the generic face of its class, "Noto Sans"]: a name before the generic face is a true stand-in.
 */
function compatibleStandIn(font: Named): string | null {
  const self = new Set([keyOf(font.family), keyOf(stem(font.name))]);
  const rest = font.stand_ins.filter((s) => s.trim() && !self.has(keyOf(s)));
  if (rest.length && keyOf(rest[rest.length - 1]) === "notosans") rest.pop();
  if (!rest.length) return null;
  return rest.length > 1 || !GENERIC.has(keyOf(rest[0])) ? rest[0] : null;
}

/** The family, weight and slant an Office file gives text set in a PDF font. */
export function officeFont(font: Named): OfficeFont {
  const ps = font.name.replace(/^[A-Z]{6}\+/, "").toLowerCase();
  const cut = ps.search(/[-,]/);
  const base = cut < 0 ? ps : ps.slice(0, cut);
  const style = cut < 0 ? "" : ps.slice(cut + 1);
  const bold = !!font.bold || BOLD_STYLE.test(style) || BOLD_CODE.test(base);
  const italic = UPRIGHT_CODE.test(base) ? false : !!font.italic || ITALIC_STYLE.test(style) || ITALIC_CODE.test(base);
  const own = known(font.family) ?? known(stem(font.name));
  if (own) return { family: own, bold, italic };
  const standIn = compatibleStandIn(font);
  if (standIn) return { family: known(standIn) ?? spaced(standIn), bold, italic };
  return { family: CLASS_FAMILY[fontClass(font)], bold, italic };
}

export const officeFamily = (font: Named): string => officeFont(font).family;

/** The class whose widths a family has (font-widths.ts), or null for a family whose widths are not known here. */
export function metricClass(family: string): MetricClass | null {
  const key = keyOf(family);
  if (/^(timesnewroman|liberationserif|tinos|times)$/.test(key)) return "serif";
  if (/^(arial|liberationsans|arimo|helvetica)$/.test(key)) return "sans";
  if (/^(couriernew|liberationmono|cousine|courier)$/.test(key)) return "mono";
  return null;
}
