/** Test support: page models written by hand, and a converted package opened for reading. */
import { readFileSync } from "node:fs";
import { strFromU8 } from "fflate";
import { findAll, parseXml, readPackage, type XmlNode } from "./package";
import { advanceOf } from "./font-widths";
import { metricClass } from "./fonts";
import { scriptOf, type DocModel, type Media, type PageModel, type Picture, type Rule, type TextLine } from "./page-model";

export type LineOptions = { size?: number; bold?: boolean; italic?: boolean; family?: string; color?: string; paragraph?: number; rtl?: boolean; hidden?: boolean; /** Width of every character as a share of the size. Left out: the widths the family has in Word where they are known here (font-widths.ts), else 0.5. */ advance?: number; /** The line's right edge, to stretch its word spaces (justified text). */ right?: number; link?: string };

/** A line of text at `x` on the baseline `y`: every character `advance × size` wide, or stretched to `right`. */
export function line(text: string, x: number, y: number, o: LineOptions = {}): TextLine {
  const size = o.size ?? 10;
  const family = o.family ?? "Liberation Sans";
  const cls = o.advance === undefined ? metricClass(family) : null;
  const widths = [...text].map((ch) => (((cls && advanceOf(ch, cls, !!o.bold, !!o.italic)) ?? 1000 * (o.advance ?? 0.5)) * size) / 1000);
  // Offsets are UTF-16 units; a character outside the BMP takes two.
  const at: number[] = [0];
  [...text].forEach((ch, i) => {
    for (let k = 0; k < ch.length; k++) at.push(at[at.length - 1] + (k === ch.length - 1 ? widths[i] : 0));
  });
  const natural = at[at.length - 1];
  const parts = [...text.matchAll(/\S+/g)];
  const stretch = o.right !== undefined && parts.length > 1 ? (o.right - x - natural) / (parts.length - 1) : 0;
  const words = parts.map((m, i) => ({ start: m.index, end: m.index + m[0].length, text: m[0], x0: x + at[m.index] + i * stretch, x1: x + at[m.index + m[0].length] + i * stretch }));
  const x1 = words.length ? words[words.length - 1].x1 : x + natural;
  return {
    text,
    box: { x0: x, x1, y0: y - 0.8 * size, y1: y + 0.2 * size },
    baseline: y,
    origin: [x, y],
    size,
    rtl: !!o.rtl,
    turn: 0,
    runs: [{ start: 0, end: text.length, text, family, bold: !!o.bold, italic: !!o.italic, size, color: o.color ?? "000000", script: scriptOf(text), link: o.link }],
    words,
    paragraph: o.paragraph ?? 0,
    hidden: !!o.hidden,
  };
}

export function page(lines: TextLine[], extra: Partial<PageModel> = {}): PageModel {
  return { index: 0, width: 595, height: 842, pictures: [] as Picture[], rules: [] as Rule[], links: [], drawn: false, lines, ...extra };
}

export const model = (pages: PageModel[], media: [string, Media][] = []): DocModel => ({ pages: pages.map((p, index) => ({ ...p, index })), media: new Map(media) });

/** A horizontal or vertical rule. */
export const h = (y: number, x0: number, x1: number): Rule => ({ x0, x1, y0: y, y1: y });
export const v = (x: number, y0: number, y1: number): Rule => ({ x0: x, x1: x, y0, y1 });

/** A converted package: its parts, parsed XML, and what the tests ask of the main document. */
export function openDocx(bytes: Uint8Array) {
  const parts = readPackage(bytes);
  const xml = (path: string): XmlNode => parseXml(strFromU8(parts[path]));
  const document = xml("word/document.xml");
  const skip = new Set(["mc:Fallback"]);
  const textOf = (node: XmlNode): string => findAll(node, "w:t", skip).map((t) => t.children.join("")).join("");
  /** Paragraphs directly in the body (text boxes and table cells are not body paragraphs). */
  const body = document.children.find((c): c is XmlNode => typeof c !== "string" && c.name === "w:body")!;
  const bodyChildren = body.children.filter((c): c is XmlNode => typeof c !== "string");
  return { parts, xml, document, body, bodyChildren, textOf, skip, raw: (path: string) => strFromU8(parts[path]) };
}

export const child = (node: XmlNode | undefined, name: string): XmlNode | undefined => node?.children.find((c): c is XmlNode => typeof c !== "string" && c.name === name);

const root = new URL("../../../../../", import.meta.url);
/** A fixture PDF: one of this folder's (`fixtures/<name>.pdf`) or a repo path. */
export const fixture = (name: string) => new Uint8Array(readFileSync(name.includes("/") ? new URL(name, root) : new URL(`./fixtures/${name}.pdf`, import.meta.url)));
