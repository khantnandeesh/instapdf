/**
 * The Office Open XML package shared by the Word, PowerPoint and Excel writers (spec §0): a ZIP of
 * XML parts with `[Content_Types].xml`, relationships and media. Also the small XML reader the
 * read-back check uses (workers have no DOMParser). Pure; `fflate` is the only import.
 */
import { unzipSync, zipSync, type Zippable } from "fflate";

/** Fixed timestamp: the file does not say when it was made (same choice as lib/pdf/zip.ts). */
const MTIME = new Date("2000-01-01T00:00:00Z");

/**
 * The characters XML 1.0 cannot carry: the control characters but tab, line feed and carriage
 * return, U+FFFE and U+FFFF, and half a surrogate pair. The one list of them: the writer drops
 * them (`cleanText`, `esc`), the reader refuses them (`parseXml`), and the read-back check compares
 * text without them.
 */
const FORBIDDEN_SOURCE = "[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\ufffe\\uffff]|[\\ud800-\\udbff](?![\\udc00-\\udfff])|(?<![\\ud800-\\udbff])[\\udc00-\\udfff]";
const FORBIDDEN = new RegExp(FORBIDDEN_SOURCE);
const FORBIDDEN_ALL = new RegExp(FORBIDDEN_SOURCE, "g");

/** Text without the characters XML 1.0 cannot carry: what a converted document holds for a line the engine read. */
export const cleanText = (s: string): string => s.replace(FORBIDDEN_ALL, "");

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
/** Text as XML character data or an attribute value: escaped, without the characters XML 1.0 cannot carry. */
export const esc = (text: string): string => cleanText(text).replace(/[&<>"]/g, (c) => ESCAPES[c]);

const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
export const REL = {
  officeDocument: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument",
  styles: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles",
  numbering: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering",
  settings: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings",
  fontTable: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable",
  image: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image",
  hyperlink: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink",
  header: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/header",
  footer: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer",
  coreProperties: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties",
} as const;

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const dirOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
const relsPath = (source: string) => (source ? `${dirOf(source)}_rels/${source.slice(source.lastIndexOf("/") + 1)}.rels` : "_rels/.rels");

type Rel = { id: string; type: string; target: string; external: boolean };

export class OfficePackage {
  private parts = new Map<string, { bytes: Uint8Array; store: boolean }>();
  private overrides = new Map<string, string>();
  private defaults = new Map<string, string>([
    ["rels", "application/vnd.openxmlformats-package.relationships+xml"],
    ["xml", "application/xml"],
  ]);
  private rels = new Map<string, Rel[]>();
  private media = new Map<string, string>();
  private encoder = new TextEncoder();

  /** Adds an XML part (the declaration is written for it). */
  addXml(path: string, body: string, contentType?: string): void {
    this.parts.set(path, { bytes: this.encoder.encode(XML_HEAD + body), store: false });
    if (contentType) this.overrides.set(path, contentType);
  }

  /** A relationship from `source` ("" for the package itself) and its id. Targets are relative to the source's folder. */
  relate(source: string, type: string, target: string, external = false): string {
    const list = this.rels.get(source) ?? [];
    this.rels.set(source, list);
    const same = list.find((r) => r.type === type && r.target === target && r.external === external);
    if (same) return same.id;
    const id = `rId${list.length + 1}`;
    list.push({ id, type, target, external });
    return id;
  }

  /** Stores a picture once per `key` under `folder` ("word/media/") and returns its path. Already-compressed bytes are stored, not deflated. */
  addMedia(folder: string, key: string, bytes: Uint8Array, mime: "image/jpeg" | "image/png"): string {
    const had = this.media.get(key);
    if (had) return had;
    const ext = mime === "image/jpeg" ? "jpeg" : "png";
    const path = `${folder}image${this.media.size + 1}.${ext}`;
    this.media.set(key, path);
    this.parts.set(path, { bytes, store: true });
    this.defaults.set(ext, mime);
    return path;
  }

  toBytes(): Uint8Array {
    const files: Zippable = {};
    const xml = (body: string) => this.encoder.encode(XML_HEAD + body);
    const types =
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      [...this.defaults].map(([ext, type]) => `<Default Extension="${esc(ext)}" ContentType="${esc(type)}"/>`).join("") +
      [...this.overrides].map(([path, type]) => `<Override PartName="/${esc(path)}" ContentType="${esc(type)}"/>`).join("") +
      `</Types>`;
    // The content types come first in the archive: some readers sniff the format from it.
    files["[Content_Types].xml"] = [xml(types), { level: 6, mtime: MTIME }];
    for (const [source, list] of this.rels) {
      const body = `<Relationships xmlns="${REL_NS}">${list.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${esc(r.target)}"${r.external ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`;
      files[relsPath(source)] = [xml(body), { level: 6, mtime: MTIME }];
    }
    for (const [path, part] of this.parts) files[path] = [part.bytes, { level: part.store ? 0 : 6, mtime: MTIME }];
    return zipSync(files);
  }
}

/** The parts of a package by path. Throws when the bytes are not a ZIP. */
export const readPackage = (bytes: Uint8Array): Record<string, Uint8Array> => unzipSync(bytes);

export type XmlNode = { name: string; attrs: Record<string, string>; children: (XmlNode | string)[] };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function unescape(s: string, where: number): string {
  return s.replace(/&([^;&\s]*);?/g, (all, name: string) => {
    if (!all.endsWith(";")) throw new Error(`XML: bare & near ${where}`);
    if (name in ENTITIES) return ENTITIES[name];
    const m = /^#(?:x([0-9a-fA-F]+)|(\d+))$/.exec(name);
    if (!m) throw new Error(`XML: unknown entity &${name}; near ${where}`);
    const code = m[1] ? parseInt(m[1], 16) : Number(m[2]);
    if (!(code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 0xd7ff) || (code >= 0xe000 && code <= 0xfffd) || (code >= 0x10000 && code <= 0x10ffff))) throw new Error(`XML: character ${code} is not allowed`);
    return String.fromCodePoint(code);
  });
}

const NAME = /^[A-Za-z_][\w.\-]*(?::[A-Za-z_][\w.\-]*)?$/;

/**
 * Parses an XML document into a tree, throwing on anything that is not well-formed: unbalanced or
 * misnamed tags, unquoted or repeated attributes, bare `&` or `<`, forbidden characters, text
 * outside the root. Namespaces are kept as written in the names ("w:p").
 */
export function parseXml(text: string): XmlNode {
  if (FORBIDDEN.test(text)) throw new Error("XML: forbidden character");
  let i = 0;
  const n = text.length;
  if (text.startsWith("﻿")) i = 1;
  if (text.startsWith("<?xml", i)) {
    const end = text.indexOf("?>", i);
    if (end < 0) throw new Error("XML: open declaration");
    i = end + 2;
  }
  const root: XmlNode = { name: "#document", attrs: {}, children: [] };
  const stack: XmlNode[] = [root];
  while (i < n) {
    const lt = text.indexOf("<", i);
    const chunk = text.slice(i, lt < 0 ? n : lt);
    if (chunk) {
      if (chunk.includes(">") && chunk.includes("]]>")) throw new Error("XML: ]]> in text");
      if (stack.length === 1) {
        if (chunk.trim()) throw new Error("XML: text outside the root element");
      } else stack[stack.length - 1].children.push(unescape(chunk, i));
    }
    if (lt < 0) break;
    i = lt;
    if (text.startsWith("<!--", i)) {
      const end = text.indexOf("-->", i + 4);
      if (end < 0) throw new Error("XML: open comment");
      i = end + 3;
      continue;
    }
    if (text.startsWith("<?", i)) {
      const end = text.indexOf("?>", i);
      if (end < 0) throw new Error("XML: open instruction");
      i = end + 2;
      continue;
    }
    if (text[i + 1] === "/") {
      const end = text.indexOf(">", i);
      if (end < 0) throw new Error("XML: open end tag");
      const name = text.slice(i + 2, end).trim();
      const top = stack.pop();
      if (!top || stack.length === 0 || top.name !== name) throw new Error(`XML: </${name}> does not close <${top?.name}>`);
      i = end + 1;
      continue;
    }
    // A start tag: name, then attributes.
    let j = i + 1;
    while (j < n && !/[\s/>]/.test(text[j])) j++;
    const name = text.slice(i + 1, j);
    if (!NAME.test(name)) throw new Error(`XML: bad tag name near ${i}`);
    const node: XmlNode = { name, attrs: {}, children: [] };
    let selfClosing = false;
    for (;;) {
      while (j < n && /\s/.test(text[j])) j++;
      if (j >= n) throw new Error("XML: open start tag");
      if (text[j] === ">") {
        j++;
        break;
      }
      if (text[j] === "/" && text[j + 1] === ">") {
        selfClosing = true;
        j += 2;
        break;
      }
      let k = j;
      while (k < n && !/[\s=/>]/.test(text[k])) k++;
      const attr = text.slice(j, k);
      if (!NAME.test(attr)) throw new Error(`XML: bad attribute name near ${j}`);
      while (k < n && /\s/.test(text[k])) k++;
      if (text[k] !== "=") throw new Error(`XML: attribute ${attr} has no value`);
      k++;
      while (k < n && /\s/.test(text[k])) k++;
      const quote = text[k];
      if (quote !== '"' && quote !== "'") throw new Error(`XML: attribute ${attr} is not quoted`);
      const close = text.indexOf(quote, k + 1);
      if (close < 0) throw new Error("XML: open attribute value");
      const raw = text.slice(k + 1, close);
      if (raw.includes("<")) throw new Error("XML: < in an attribute value");
      if (attr in node.attrs) throw new Error(`XML: attribute ${attr} given twice`);
      node.attrs[attr] = unescape(raw, k);
      j = close + 1;
    }
    if (stack.length === 1 && root.children.length) throw new Error("XML: more than one root element");
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) stack.push(node);
    i = j;
  }
  if (stack.length !== 1) throw new Error(`XML: <${stack[stack.length - 1].name}> is not closed`);
  const first = root.children.find((c): c is XmlNode => typeof c !== "string");
  if (!first) throw new Error("XML: no root element");
  return first;
}

/** Every descendant element (and the node itself) with this name, in document order; subtrees under a name in `skip` are left out. */
export function findAll(node: XmlNode, name: string, skip?: ReadonlySet<string>, out: XmlNode[] = []): XmlNode[] {
  if (node.name === name) out.push(node);
  for (const c of node.children) if (typeof c !== "string" && !skip?.has(c.name)) findAll(c, name, skip, out);
  return out;
}
