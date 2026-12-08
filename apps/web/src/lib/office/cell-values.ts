/**
 * What a table cell's text is (spec docs/specs/f14-pdf-to-office.md §6 "Typed values"): a number, a
 * date, or text. A cell that reads as a number becomes one, with a number format that shows it as
 * the PDF did, so sums work. The first rule is never to change what a value means: where a text
 * can be read two ways, the other cells of its column decide (then the table's, then the
 * document's), and when nothing decides it stays text. Pure.
 */

/** How a number was written, and so how the sheet shows it. */
export type NumberStyle = {
  /** Digits after the decimal sign, as written. */
  decimals: number;
  grouping: "none" | "thousands" | "indian";
  /** How a negative amount is written: -12, (12) or 12-. */
  negative: "minus" | "brackets" | "trailing";
  percent: boolean;
  /** What stands before the number (a currency sign with its blank) and after it (a currency code, Cr or Dr, a footnote mark). */
  prefix: string;
  suffix: string;
  /** A gain is written with its plus ("+ 14,035" in a column of changes). */
  plus?: boolean;
};

export type CellValue =
  | { kind: "text"; text: string }
  /** `plain`: the number as a CSV holds it ("-1234.50", "12.5%"). A percentage's `value` is its fraction. */
  | { kind: "number"; text: string; value: number; plain: string; style: NumberStyle }
  /** `serial`: days since 30 December 1899 (Excel's 1900 date system). `format`: the Excel date format that shows it as written. */
  | { kind: "date"; text: string; serial: number; iso: string; format: string };

/** Which way the ambiguous texts of a column, table or document are read. Counts of cells that can be read one way only. */
export type Evidence = {
  /** "1,234.50", "12,34,567", "12.5": the comma groups thousands, the dot is the decimal sign. */
  dot: number;
  /** "1.234,50", "12,5", "1.234.567": the other way round. */
  comma: number;
  /** "25/03/2024": the day comes first. "03/25/2024": the month does. */
  dmy: number;
  mdy: number;
};

export const noEvidence = (): Evidence => ({ dot: 0, comma: 0, dmy: 0, mdy: 0 });
export function addEvidence(into: Evidence, from: Evidence): Evidence {
  into.dot += from.dot;
  into.comma += from.comma;
  into.dmy += from.dmy;
  into.mdy += from.mdy;
  return into;
}

/** Excel holds 15 significant digits; a longer number would lose its last ones. */
const MAX_DIGITS = 15;
/** A run of digits this long with no separator, sign or decimals is an account, phone or reference number, not an amount. */
const ID_DIGITS = 10;

type NumberReading = {
  kind: "number";
  negative: boolean;
  style: NumberStyle;
  /** Digits and separators only ("1,234.50"). */
  core: string;
  /** How the separators read: known, or one separator before exactly three digits ("1,234", "1.234"). */
  sep: { decimal: "" | "." | ","; group: "" | "." | "," | "'" } | { ambiguous: "." | "," };
  evidence: "dot" | "comma" | null;
  /** Digits only, with nothing that marks it as an amount. */
  bare: boolean;
};
type DateReading =
  | { kind: "date"; year: number; month: number; day: number; seconds: number; format: string }
  /** a/b/year: which of a and b is the day is not known. `format(dayFirst)` gives the format for a reading. */
  | { kind: "date2"; a: number; b: number; year: number; format: (dayFirst: boolean) => string; evidence: "dmy" | "mdy" | null };
export type Reading = { text: string } & ({ kind: "text"; /** A digit string with leading zeros: its column holds ids. */ id?: boolean } | NumberReading | DateReading);

const CURRENCY = "₹|\\$|€|£|¥|US\\$|Rs\\.?|INR|USD|EUR|GBP|JPY";
/** These currencies write 1,234.50: their sign is evidence for the dot. (The euro is written both ways.) */
const DOT_CURRENCY = /^(₹|\$|£|US\$|Rs\.?|INR|USD|GBP)$/i;
const PREFIX_RE = new RegExp(`^(${CURRENCY})(\\s*)`, "i");
const SUFFIX_RE = new RegExp(`(\\s*)(${CURRENCY})$`, "i");
const CORE_RE = /^(\d[\d.,']*\d|\d|\.\d+)$/;
/** Dashes written for a minus sign. */
const MINUS = /^[-−–]/;
const SUPERSCRIPT = /[⁰¹²³⁴-⁹⁺⁻⁽⁾ⁿ*†‡§]+$/;

/** The digit groups of a number's whole part, when they are groups of three ("thousands") or the Indian 3-2-2 ("indian"). */
function groupingOf(groups: readonly string[]): "thousands" | "indian" | null {
  if (groups.length < 2 || groups.some((g) => !/^\d+$/.test(g)) || groups[0].length > 3 || groups[0].startsWith("0")) return null;
  if (groups.slice(1).every((g) => g.length === 3)) return "thousands";
  if (groups[groups.length - 1].length === 3 && groups[0].length <= 2 && groups.slice(1, -1).every((g) => g.length === 2)) return "indian";
  return null;
}

function readNumber(raw: string): NumberReading | null {
  let s = raw.trim().replace(/[   ]/g, " ");
  const style: NumberStyle = { decimals: 0, grouping: "none", negative: "minus", percent: false, prefix: "", suffix: "" };
  let negative = false;
  let marked = false; // something says this is an amount: a sign, a currency, a percent sign
  let evidence: NumberReading["evidence"] = null;
  // A footnote mark set against the number stays with it, in the format.
  let mark = "";
  const sup = SUPERSCRIPT.exec(s);
  if (sup && sup.index > 0) {
    mark = sup[0];
    s = s.slice(0, sup.index).trimEnd();
  }
  const brackets = /^\((.+)\)$/.exec(s);
  if (brackets) {
    s = brackets[1].trim();
    negative = marked = true;
    style.negative = "brackets";
  }
  let twice = false;
  const sign = () => {
    if (!MINUS.test(s) && s[0] !== "+") return;
    if (s[0] !== "+") {
      if (negative) twice = true;
      negative = true;
    } else if (!negative) style.plus = true;
    marked = true;
    s = s.slice(1).trimStart();
  };
  sign();
  const pre = PREFIX_RE.exec(s);
  if (pre) {
    style.prefix = pre[1] + (pre[2] ? " " : "");
    if (DOT_CURRENCY.test(pre[1])) evidence = "dot";
    s = s.slice(pre[0].length);
    marked = true;
    sign();
  }
  // What follows the digits, read from the end: Cr or Dr, a currency, a percent sign, a trailing minus.
  const tail = /\s*(Cr|Dr|CR|DR)\.?$/.exec(s);
  let after = "";
  if (tail && tail.index > 0) {
    after = ` ${tail[1]}`;
    s = s.slice(0, tail.index);
    marked = true;
  }
  const post = SUFFIX_RE.exec(s);
  if (post && post.index > 0) {
    if (style.prefix) return null;
    after = `${post[1] ? " " : ""}${post[2]}${after}`;
    if (DOT_CURRENCY.test(post[2])) evidence = "dot";
    s = s.slice(0, post.index);
    marked = true;
  }
  const percent = /\s*%$/.exec(s);
  if (percent && percent.index > 0) {
    if (style.prefix || after) return null;
    style.percent = true;
    s = s.slice(0, percent.index);
    marked = true;
  }
  if (/\d\s*[-−]$/.test(s)) {
    if (negative) return null;
    negative = marked = true;
    style.negative = "trailing";
    s = s.replace(/\s*[-−]$/, "");
  }
  style.suffix = after + mark;
  if (twice || !CORE_RE.test(s)) return null;

  const core = s;
  const dots = core.split(".").length - 1;
  const commas = core.split(",").length - 1;
  const ticks = core.split("'").length - 1;
  let sep: NumberReading["sep"];
  const fixed = (decimal: "" | "." | ",", group: "" | "." | "," | "'"): NumberReading["sep"] | null => {
    const cut = decimal ? core.lastIndexOf(decimal) : -1;
    const whole = cut < 0 ? core : core.slice(0, cut);
    const fraction = cut < 0 ? "" : core.slice(cut + 1);
    if (group && whole.includes(group)) {
      const g = groupingOf(whole.split(group));
      // Only the comma groups the Indian way.
      if (!g || (g === "indian" && group !== ",")) return null;
      style.grouping = g;
    } else if (!/^\d*$/.test(whole) || /^0\d/.test(whole)) return null; // "007", "0123": an id
    if (decimal && !/^\d+$/.test(fraction)) return null;
    style.decimals = fraction.length;
    return { decimal, group };
  };
  if (ticks) {
    // 1'234.50: the Swiss way. The apostrophe only groups.
    if (commas || dots > 1) return null;
    const made = fixed(dots ? "." : "", "'");
    if (!made) return null;
    sep = made;
  } else if (dots && commas) {
    const decimal = core.lastIndexOf(".") > core.lastIndexOf(",") ? "." : ",";
    if ((decimal === "." ? dots : commas) !== 1) return null;
    const made = fixed(decimal, decimal === "." ? "," : ".");
    if (!made) return null;
    sep = made;
    evidence = decimal === "." ? "dot" : "comma";
  } else if (dots + commas > 1) {
    // One separator several times groups the digits: 1,234,567 or 12,34,567 or 1.234.567.
    const group = dots ? "." : ",";
    const made = fixed("", group);
    if (!made) return null;
    sep = made;
    evidence = group === "," ? "dot" : "comma";
  } else if (dots + commas === 1) {
    const mark = dots ? "." : ",";
    const [whole, fraction] = core.split(mark);
    if (/^0\d/.test(whole)) return null;
    // Three digits after one separator can be read both ways, unless the whole part cannot be a first group.
    if (fraction.length === 3 && whole.length >= 1 && whole.length <= 3 && whole !== "0") sep = { ambiguous: mark };
    else {
      const made = fixed(mark, "");
      if (!made) return null;
      sep = made;
      evidence = mark === "." ? "dot" : "comma";
    }
  } else {
    if (/^0\d/.test(core)) return null;
    sep = { decimal: "", group: "" };
  }
  const digits = core.replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length > MAX_DIGITS) return null;
  const bare = !marked && /^\d+$/.test(core);
  if (bare && core.length >= ID_DIGITS) return null;
  return { kind: "number", negative, style, core, sep, evidence, bare };
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const monthOf = (name: string): { month: number; long: boolean } | null => {
  const n = name.toLowerCase().replace(/\.$/, "");
  const at = MONTHS.findIndex((m) => m === n || (n.length === 3 && m.startsWith(n)) || (n === "sept" && m === "september"));
  return at < 0 ? null : { month: at + 1, long: n.length > 3 && n !== "sept" };
};
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const validDate = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m);
/** A year written with two digits: 00 to 29 are 2000 to 2029, the rest 1930 to 1999 (the rule Excel itself reads them by). */
const fullYear = (y: string) => (y.length === 2 ? (Number(y) < 30 ? 2000 : 1900) + Number(y) : Number(y));
/** A separator as an Excel format holds it: a blank and a hyphen as they are, anything else escaped. */
const lit = (s: string) => s.replace(/[^ -]/g, "\\$&");
const dayCode = (d: string) => (d.length === 2 ? "dd" : "d");
const monthCode = (m: string) => (m.length === 2 ? "mm" : "m");
const yearCode = (y: string) => (y.length === 2 ? "yy" : "yyyy");

function readDate(raw: string): DateReading | null {
  const s = raw.trim().replace(/[   ]/g, " ");
  if (s.length < 6 || s.length > 32) return null;
  let m: RegExpExecArray | null;
  // 2024-03-12, 2024/03/12, with a time or without.
  if ((m = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})(?:([T ])(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s))) {
    const [, y, sep, mo, d, t, hh, mi, ss] = m;
    if (hh !== undefined && (Number(hh) > 23 || Number(mi) > 59 || Number(ss ?? 0) > 59)) return null;
    const seconds = hh === undefined ? 0 : Number(hh) * 3600 + Number(mi) * 60 + Number(ss ?? 0);
    const time = hh === undefined ? "" : `${t === "T" ? '"T"' : " "}${hh.length === 2 ? "hh" : "h"}:mm${ss === undefined ? "" : ":ss"}`;
    return { kind: "date", year: Number(y), month: Number(mo), day: Number(d), seconds, format: `yyyy${lit(sep)}${monthCode(mo)}${lit(sep)}${dayCode(d)}${time}` };
  }
  // 12 Mar 2024, 12-Mar-24, 12 March, 2024.
  if ((m = /^(\d{1,2})([ \-/.])([A-Za-z]{3,9})\.?(,? |[-/.])(\d{4}|\d{2})$/.exec(s))) {
    const [, d, s1, name, s2, y] = m;
    const month = monthOf(name);
    if (!month) return null;
    return { kind: "date", year: fullYear(y), month: month.month, day: Number(d), seconds: 0, format: `${dayCode(d)}${lit(s1)}${month.long ? "mmmm" : "mmm"}${lit(s2)}${yearCode(y)}` };
  }
  // Mar 12, 2024.
  if ((m = /^([A-Za-z]{3,9})\.? (\d{1,2})(, ?| )(\d{4})$/.exec(s))) {
    const [, name, d, s2, y] = m;
    const month = monthOf(name);
    if (!month) return null;
    return { kind: "date", year: Number(y), month: month.month, day: Number(d), seconds: 0, format: `${month.long ? "mmmm" : "mmm"} ${dayCode(d)}${lit(s2)}yyyy` };
  }
  // 12/03/2024, 12-03-24, 12.03.2024: day first or month first, which the column says.
  if ((m = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})$/.exec(s))) {
    const [, a, sep, b, y] = m;
    const na = Number(a);
    const nb = Number(b);
    if (na < 1 || nb < 1 || na > 31 || nb > 31 || (na > 12 && nb > 12)) return null;
    const format = (dayFirst: boolean) => (dayFirst ? `${dayCode(a)}${lit(sep)}${monthCode(b)}` : `${monthCode(a)}${lit(sep)}${dayCode(b)}`) + `${lit(sep)}${yearCode(y)}`;
    return { kind: "date2", a: na, b: nb, year: fullYear(y), format, evidence: na > 12 ? "dmy" : nb > 12 ? "mdy" : null };
  }
  return null;
}

/** What a cell's text can be, before its column is asked. */
export function readCell(text: string): Reading {
  // (A blank the engine put before a separator, "96 ,169", is not part of the number.)
  const t = text.trim().replace(/(?<=\d) (?=[,.]\d{2,3}(?!\d))/g, "");
  if (!t || t.includes("\n")) return { kind: "text", text };
  if (/\d/.test(t)) {
    const number = readNumber(t);
    if (number) return { text, ...number };
    const date = readDate(t);
    if (date) return { text, ...date };
  }
  return { kind: "text", text, id: /^0\d+$/.test(t) };
}

/** The evidence a set of readings holds. */
export function evidenceOf(readings: readonly Reading[]): Evidence {
  const e = noEvidence();
  for (const r of readings) {
    if (r.kind === "number" && r.evidence) e[r.evidence]++;
    else if (r.kind === "date2" && r.evidence) e[r.evidence]++;
  }
  return e;
}

/** The first level (column, table, document) that says anything about a question, and what it says: one way, or both (null). */
function ruling<A extends keyof Evidence, B extends keyof Evidence>(levels: readonly Evidence[], a: A, b: B): A | B | null | undefined {
  for (const e of levels) {
    if (e[a] && e[b]) return null;
    if (e[a]) return a;
    if (e[b]) return b;
  }
  return undefined;
}

const SERIAL_EPOCH = Date.UTC(1899, 11, 30);
/** Excel's 1900 date system counts a 29 February 1900 that never was: days before 1 March 1900 are not written as dates. */
const FIRST_SERIAL = 61;

function dateValue(text: string, year: number, month: number, day: number, seconds: number, format: string): CellValue {
  if (year < 1900 || year > 9999 || !validDate(year, month, day)) return { kind: "text", text };
  const serial = Math.round((Date.UTC(year, month - 1, day) - SERIAL_EPOCH) / 86_400_000);
  if (serial < FIRST_SERIAL) return { kind: "text", text };
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  const time = seconds ? `T${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}` : "";
  return { kind: "date", text, serial: seconds ? serial + seconds / 86_400 : serial, iso: `${pad(year, 4)}-${pad(month)}-${pad(day)}${time}`, format };
}

/** "12.5" two places down: "0.125". Done on the digits, so 12.3% is 0.123 and not 0.12300000000000001. */
function shiftDown(plain: string, places: number): string {
  const [whole, fraction = ""] = plain.split(".");
  const digits = whole.padStart(places + 1, "0");
  return `${digits.slice(0, -places)}.${digits.slice(-places)}${fraction}`;
}

/**
 * A reading as a value, given the evidence of its column, then its table, then its document
 * (`levels`, nearest first). `ids`: the column holds digit strings with leading zeros, so its bare
 * whole numbers are ids too and stay text.
 */
export function decide(reading: Reading, levels: readonly Evidence[], ids = false): CellValue {
  const text = reading.text;
  if (reading.kind === "text") return { kind: "text", text };
  if (reading.kind === "date") return dateValue(text, reading.year, reading.month, reading.day, reading.seconds, reading.format);
  if (reading.kind === "date2") {
    // (A date that reads one way only, 25/03/2024, is that date whatever its neighbours say.)
    const order = reading.evidence ?? ruling(levels, "dmy", "mdy");
    if (!order) return { kind: "text", text };
    const dayFirst = order === "dmy";
    return dateValue(text, reading.year, dayFirst ? reading.b : reading.a, dayFirst ? reading.a : reading.b, 0, reading.format(dayFirst));
  }
  if (ids && reading.bare) return { kind: "text", text };
  const style = { ...reading.style };
  let sep = reading.sep;
  if ("ambiguous" in sep) {
    const mark = sep.ambiguous;
    // (Its own currency may say it: ₹1,234 and $1,234 are 1234.)
    const way = reading.evidence ?? ruling(levels, "dot", "comma");
    // Both ways are in evidence: it stays text. Nothing is: "1,234" is read the common way, as 1234;
    // "1.234" is as often 1.234 as 1234, and stays text.
    if (way === null || (way === undefined && mark === ".")) return { kind: "text", text };
    const groups = (way ?? "dot") === "dot" ? mark === "," : mark === ".";
    if (groups) {
      style.grouping = "thousands";
      sep = { decimal: "", group: mark };
    } else {
      style.decimals = 3;
      sep = { decimal: mark, group: "" };
    }
  }
  // (A number that reads one way only is that number, whatever its neighbours say.)
  const { decimal, group } = sep;
  let digits = group ? reading.core.split(group).join("") : reading.core;
  if (decimal && decimal !== ".") digits = digits.replace(decimal, ".");
  if (digits.startsWith(".")) digits = `0${digits}`;
  const plain = `${reading.negative ? "-" : ""}${digits}`;
  const value = Number(style.percent ? `${reading.negative ? "-" : ""}${shiftDown(digits, 2)}` : plain);
  if (!Number.isFinite(value)) return { kind: "text", text };
  return { kind: "number", text, value, plain: style.percent ? `${plain}%` : plain, style };
}

/** The values of a column's cells, decided together. `outer`: the evidence of the table, then of the document. */
export function typeColumn(texts: readonly string[], outer: readonly Evidence[] = []): CellValue[] {
  return decideColumn(texts.map(readCell), outer);
}

/** `typeColumn` for cells already read. */
export function decideColumn(readings: readonly Reading[], outer: readonly Evidence[] = []): CellValue[] {
  const levels = [evidenceOf(readings), ...outer];
  const ids = readings.some((r) => r.kind === "text" && r.id);
  const numbers = readings.filter((r) => r.kind === "number");
  // "(1)", "(2)", "(3)" and nothing else: the labels of notes or of a list, not amounts owed.
  const labels = numbers.length > 0 && numbers.every((r) => r.style.negative === "brackets" && r.bare === false && /^\d{1,2}$/.test(r.core) && !r.style.prefix && !r.style.suffix && !r.style.percent);
  const values = readings.map((r) => (labels && r.kind === "number" ? ({ kind: "text", text: r.text } as const) : decide(r, levels, ids)));
  // A column with one amount grouped the Indian way shows all its amounts that way.
  if (values.some((v) => v.kind === "number" && v.style.grouping === "indian")) for (const v of values) if (v.kind === "number" && v.style.grouping === "thousands") v.style.grouping = "indian";
  return values;
}

const quoted = (s: string) => (s ? `"${s.replace(/"/g, '""')}"` : "");

/**
 * The Excel number format that shows a number as the PDF wrote it: its decimals, its grouping
 * (thousands, or the Indian lakh and crore groups), its negative in brackets or with a trailing
 * minus, its percent sign, and what stood before and after it as quoted text.
 */
export function numberFormat(style: NumberStyle): string {
  const fraction = style.decimals ? `.${"0".repeat(style.decimals)}` : "";
  const body = (digits: string) => `${quoted(style.prefix)}${digits}${fraction}${style.percent ? "%" : ""}${quoted(style.suffix)}`;
  const signed = (digits: string) => {
    const b = body(digits);
    return style.negative === "brackets" ? `${b};(${b})` : style.negative === "trailing" ? `${b};${b}-` : style.plus ? `+${b};-${b};${b}` : b;
  };
  if (style.grouping === "indian") {
    // Two conditions are all a format takes: crores, lakhs, and the rest. A negative amount is shown with its minus.
    return `[>=10000000]${body("##\\,##\\,##\\,##0")};[>=100000]${body("##\\,##\\,##0")};${body("##,##0")}`;
  }
  const format = signed(style.grouping === "thousands" ? "#,##0" : "0");
  return format === "0" ? "General" : format;
}
