/**
 * The Office Open XML package shared by the Word, PowerPoint and Excel writers (spec §0): a ZIP of
 * XML parts with `[Content_Types].xml`, relationships and media. Also the small XML reader the
 * read-back check uses (workers have no DOMParser). Pure; `fflate` is the only library.
 *
 * A long part (a document of a thousand pages) is never one string or one array: it is written
 * piece by piece and deflated as it comes (`openXml`), and read back the same way (`readPart`,
 * `XmlScanner`).
 */
import { Deflate, deflateSync, Inflate, unzipSync } from "fflate";
import { crc32 } from "./crc32";

/** Fixed timestamp, 1 January 2000 as a ZIP entry carries it: the file does not say when it was made (same choice as lib/pdf/zip.ts). */
const DOS_DATE = ((2000 - 1980) << 9) | (1 << 5) | 1;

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
  slide: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide",
  slideLayout: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout",
  slideMaster: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster",
  theme: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme",
  presProps: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps",
} as const;

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const dirOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
const relsPath = (source: string) => (source ? `${dirOf(source)}_rels/${source.slice(source.lastIndexOf("/") + 1)}.rels` : "_rels/.rels");

type Rel = { id: string; type: string; target: string; external: boolean };
/** A part as the archive holds it: deflated (method 8) or stored (0), in pieces. */
type Entry = { method: 0 | 8; crc: number; size: number; data: Uint8Array[] };
const LEVEL = 6;

/** A part written piece by piece. Each piece is encoded and deflated as it comes; nothing of it is kept but the packed bytes. */
export type PartWriter = { write(xml: string): void; /** Uncompressed bytes written so far. */ readonly size: number; end(): void };

export class OfficePackage {
  private parts = new Map<string, Entry | null>();
  private overrides = new Map<string, string>();
  private defaults = new Map<string, string>([
    ["rels", "application/vnd.openxmlformats-package.relationships+xml"],
    ["xml", "application/xml"],
  ]);
  private rels = new Map<string, Rel[]>();
  private media = new Map<string, string>();
  private encoder = new TextEncoder();

  private packed(body: string): Entry {
    const bytes = this.encoder.encode(XML_HEAD + body);
    return { method: 8, crc: crc32(bytes), size: bytes.length, data: [deflateSync(bytes, { level: LEVEL })] };
  }

  /** Adds an XML part (the declaration is written for it). */
  addXml(path: string, body: string, contentType?: string): void {
    this.parts.set(path, this.packed(body));
    if (contentType) this.overrides.set(path, contentType);
  }

  /** Opens an XML part to be written in pieces (the declaration is written for it). It takes its place among the parts now and must be ended before `toBytes`. */
  openXml(path: string, contentType?: string): PartWriter {
    const entry: Entry = { method: 8, crc: 0, size: 0, data: [] };
    const deflate = new Deflate({ level: LEVEL }, (chunk) => {
      if (chunk.length) entry.data.push(chunk);
    });
    let open = true;
    this.parts.set(path, null);
    if (contentType) this.overrides.set(path, contentType);
    const push = (text: string, last: boolean) => {
      const bytes = this.encoder.encode(text);
      entry.crc = crc32(bytes, 0, bytes.length, entry.crc);
      entry.size += bytes.length;
      deflate.push(bytes, last);
    };
    push(XML_HEAD, false);
    return {
      write: (xml) => {
        if (!open) throw new Error(`${path} is closed`);
        if (xml) push(xml, false);
      },
      get size() {
        return entry.size;
      },
      end: () => {
        if (!open) return;
        open = false;
        push("", true);
        this.parts.set(path, entry);
      },
    };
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
    this.parts.set(path, { method: 0, crc: crc32(bytes), size: bytes.length, data: [bytes] });
    this.defaults.set(ext, mime);
    return path;
  }

  toBytes(): Uint8Array {
    const types =
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      [...this.defaults].map(([ext, type]) => `<Default Extension="${esc(ext)}" ContentType="${esc(type)}"/>`).join("") +
      [...this.overrides].map(([path, type]) => `<Override PartName="/${esc(path)}" ContentType="${esc(type)}"/>`).join("") +
      `</Types>`;
    // The content types come first in the archive: some readers sniff the format from it.
    const files: [string, Entry][] = [["[Content_Types].xml", this.packed(types)]];
    for (const [source, list] of this.rels) {
      const body = `<Relationships xmlns="${REL_NS}">${list.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${esc(r.target)}"${r.external ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`;
      files.push([relsPath(source), this.packed(body)]);
    }
    for (const [path, part] of this.parts) {
      if (!part) throw new Error(`${path} was not ended`);
      files.push([path, part]);
    }
    return zipArchive(files, this.encoder);
  }
}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
/** Bit 11 of an entry's flags: its name is UTF-8. */
const UTF8_NAME = 0x800;
/** What the plain ZIP format (no ZIP64) can carry: sizes and offsets in 32 bits, entries in 16. */
const MAX_OFFSET = 0xffffffff;
const MAX_ENTRIES = 0xffff;

/**
 * A ZIP archive from parts that are already packed: every size and checksum is known, so each entry's
 * header carries them (no data descriptors after the data). One array of the archive's size is made;
 * the packed pieces are copied into it once.
 *
 * Why this and not fflate's `Zip` with `ZipDeflate`, which lib/pdf/zip.ts uses for a ZIP of PDFs
 * (measured 2026-12-09 on 1,000 parts holding 68.5 MB of XML; the deflater is fflate's either way):
 * - `Zip` writes its entries in the order they are added. `[Content_Types].xml` must be the first
 *   entry (readers sniff the format from it) and is known last, when every part and picture has
 *   been named. With `Zip` the whole archive would be held back until the end and copied again.
 * - `Zip` cannot know an entry's size when it writes the entry's header, so each entry gets flag
 *   bit 3 and a data descriptor after its data. Here the sizes are known, the headers are whole,
 *   and the read-back can hold each entry's own header against the directory (`packageEntries`).
 * - Nothing is gained: 2.5 s here against 2.4 to 2.9 s with `Zip`, and 7,131,006 bytes against
 *   7,144,160.
 * The reader side has one copy of the format's constants with this writer, below.
 */
function zipArchive(files: readonly [string, Entry][], encoder: TextEncoder): Uint8Array {
  if (files.length > MAX_ENTRIES) throw new RangeError("Too many parts for a ZIP archive");
  const named = files.map(([path, entry]) => ({ name: encoder.encode(path), ascii: !/[^\x20-\x7e]/.test(path), entry, packed: entry.data.reduce((n, d) => n + d.length, 0), offset: 0 }));
  let total = 22;
  for (const f of named) total += 30 + f.name.length + f.packed + 46 + f.name.length;
  if (total > MAX_OFFSET) throw new RangeError("The document is too large for a ZIP archive");
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let at = 0;
  /** The fields a local header and a central entry share, from the "version needed" on. */
  const common = (f: (typeof named)[number]) => {
    view.setUint16(at, 20, true);
    view.setUint16(at + 2, f.ascii ? 0 : UTF8_NAME, true);
    view.setUint16(at + 4, f.entry.method, true);
    view.setUint16(at + 6, 0, true);
    view.setUint16(at + 8, DOS_DATE, true);
    view.setUint32(at + 10, f.entry.crc, true);
    view.setUint32(at + 14, f.packed, true);
    view.setUint32(at + 18, f.entry.size, true);
    view.setUint16(at + 22, f.name.length, true);
    view.setUint16(at + 24, 0, true);
    at += 26;
  };
  for (const f of named) {
    f.offset = at;
    view.setUint32(at, LOCAL, true);
    at += 4;
    common(f);
    out.set(f.name, at);
    at += f.name.length;
    for (const d of f.entry.data) {
      out.set(d, at);
      at += d.length;
    }
  }
  const directory = at;
  for (const f of named) {
    view.setUint32(at, CENTRAL, true);
    view.setUint16(at + 4, 20, true);
    at += 6;
    common(f);
    // (Comment length, disk, internal and external attributes: zero.)
    view.setUint32(at + 10, f.offset, true);
    at += 14;
    out.set(f.name, at);
    at += f.name.length;
  }
  view.setUint32(at, END, true);
  view.setUint16(at + 8, named.length, true);
  view.setUint16(at + 10, named.length, true);
  view.setUint32(at + 12, at - directory, true);
  view.setUint32(at + 16, directory, true);
  return out;
}

/** The parts of a package by path, each inflated whole (tests and small packages). Throws when the bytes are not a ZIP. */
export const readPackage = (bytes: Uint8Array): Record<string, Uint8Array> => unzipSync(bytes);

/** Where a part's packed bytes lie in the archive, and what the directory says they unpack to. */
export type PartEntry = { method: number; /** Offset and length of the packed data. */ start: number; packed: number; /** Bytes once unpacked, and their CRC-32. */ size: number; crc: number };

/** Bit 3 of an entry's flags: its sizes and checksum follow the data, and its own header holds zeros for them. */
const DESCRIPTOR = 0x8;

/**
 * The parts of a package from the archive's directory, without inflating any. Throws when the bytes
 * are not a ZIP (or one this reader does not take: ZIP64, several disks), and when an entry's own
 * header gives another checksum or size than the directory does.
 */
export function packageEntries(bytes: Uint8Array): Map<string, PartEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  // The end record is the last thing in the file, but for a comment of up to 65,535 bytes.
  for (const stop = Math.max(0, end - 0xffff); end >= stop && view.getUint32(end, true) !== END; end--);
  if (end < 0 || view.getUint32(end, true) !== END) throw new Error("ZIP: no end record");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const out = new Map<string, PartEntry>();
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== CENTRAL) throw new Error("ZIP: bad directory");
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (local + 30 > bytes.length || view.getUint32(local, true) !== LOCAL) throw new Error("ZIP: bad entry");
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (start + packed > bytes.length) throw new Error("ZIP: entry past the end");
    if (!(view.getUint16(local + 6, true) & DESCRIPTOR) && (view.getUint32(local + 14, true) !== crc || view.getUint32(local + 18, true) !== packed || view.getUint32(local + 22, true) !== size)) throw new Error(`ZIP: ${name} has two different headers`);
    out.set(name, { method, start, packed, size, crc });
  }
  return out;
}

/** Packed bytes are fed to the inflater this many at a time, so a part comes out in pieces of a bounded size. */
const INFLATE_STEP = 16384;

/**
 * A part's bytes, inflated piece by piece into `sink` (none is given to only check the part): the
 * whole part is never in memory. Throws, with a message that starts "ZIP:", when the bytes that
 * come out are not as many as the directory says or do not have its CRC-32.
 */
export function readPart(bytes: Uint8Array, entry: PartEntry, sink?: (chunk: Uint8Array) => void): void {
  const data = bytes.subarray(entry.start, entry.start + entry.packed);
  let crc = 0;
  let size = 0;
  const take = (chunk: Uint8Array) => {
    if (!chunk.length) return;
    crc = crc32(chunk, 0, chunk.length, crc);
    size += chunk.length;
    sink?.(chunk);
  };
  if (entry.method === 0) take(data);
  else if (entry.method === 8) {
    const inflate = new Inflate(take);
    try {
      for (let i = 0; i < data.length || i === 0; i += INFLATE_STEP) inflate.push(data.subarray(i, i + INFLATE_STEP), i + INFLATE_STEP >= data.length);
    } catch (e) {
      // (What the sink threw is the sink's to tell; the inflater's own failure is the archive's.)
      throw e instanceof Error && !("code" in e) ? e : new Error("ZIP: packed data is damaged");
    }
  } else throw new Error("ZIP: unknown compression");
  if (size !== entry.size) throw new Error(`ZIP: ${size} bytes where the directory says ${entry.size}`);
  if (crc !== entry.crc) throw new Error("ZIP: the checksum does not match");
}

export type XmlNode = { name: string; attrs: Record<string, string>; children: (XmlNode | string)[] };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function unescape(s: string, where: number): string {
  if (!s.includes("&")) return s;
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
const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13;

/** What an `XmlScanner` tells of a document as it reads it: each element as it opens and closes (an empty element does both), and the text between. */
export type XmlEvents = { open(name: string, attrs: Record<string, string>): void; close(name: string): void; text(text: string): void };

/**
 * Reads an XML document piece by piece (`push`, then `end`), calling `events` as it goes and keeping
 * nothing but the names of the open elements. It throws on anything that is not well-formed:
 * unbalanced or misnamed tags, unquoted or repeated attributes, bare `&` or `<`, forbidden
 * characters, text outside the root. Namespaces are kept as written in the names ("w:p"). A piece
 * may end anywhere but inside a surrogate pair (a streaming `TextDecoder` never cuts one).
 */
export class XmlScanner {
  private buffer = "";
  /** Characters read before the buffer's start (for the place an error names). */
  private before = 0;
  private stack: string[] = [];
  private started = false;
  private rooted = false;

  constructor(private events: XmlEvents) {}

  push(chunk: string): void {
    if (FORBIDDEN.test(chunk)) throw new Error("XML: forbidden character");
    this.buffer += chunk;
    this.read(false);
  }

  end(): void {
    this.read(true);
    if (this.stack.length) throw new Error(`XML: <${this.stack[this.stack.length - 1]}> is not closed`);
    if (!this.rooted) throw new Error("XML: no root element");
  }

  /** Reads every whole token in the buffer; with `last`, what is left must be whole too. */
  private read(last: boolean): void {
    const text = this.buffer;
    const n = text.length;
    let i = 0;
    if (!this.started) {
      // The byte order mark and the declaration, when the document starts with them.
      if (!last && n < 6) return;
      this.started = true;
      if (text.charCodeAt(0) === 0xfeff) i = 1;
      if (text.startsWith("<?xml", i)) {
        const close = text.indexOf("?>", i);
        if (close < 0) {
          if (last) throw new Error("XML: open declaration");
          this.started = false;
          return;
        }
        i = close + 2;
      }
    }
    for (;;) {
      const lt = text.indexOf("<", i);
      // Text ends at the next tag; until one is seen (or the document ends) more of it may come.
      if (lt < 0 && !last) break;
      const stop = lt < 0 ? n : lt;
      if (stop > i) this.chars(text.slice(i, stop), this.before + i);
      i = stop;
      if (lt < 0) break;
      const next = this.token(text, i, last);
      if (next < 0) break;
      i = next;
    }
    this.before += i;
    this.buffer = text.slice(i);
  }

  private chars(chunk: string, where: number): void {
    if (chunk.includes("]]>")) throw new Error("XML: ]]> in text");
    if (!this.stack.length) {
      if (chunk.trim()) throw new Error("XML: text outside the root element");
    } else this.events.text(unescape(chunk, where));
  }

  /** Reads the tag, comment or instruction at `i`. Returns where it ends, or -1 when the buffer does not hold all of it yet. */
  private token(text: string, i: number, last: boolean): number {
    const n = text.length;
    const open = (what: string): number => {
      if (last) throw new Error(`XML: open ${what}`);
      return -1;
    };
    if (i + 1 >= n) return open("start tag");
    const second = text.charCodeAt(i + 1);
    if (second === 33 /* ! */) {
      if (n - i < 4 && !last) return -1;
      if (text.startsWith("<!--", i)) {
        const close = text.indexOf("-->", i + 4);
        return close < 0 ? open("comment") : close + 3;
      }
    }
    if (second === 63 /* ? */) {
      const close = text.indexOf("?>", i);
      return close < 0 ? open("instruction") : close + 2;
    }
    if (second === 47 /* / */) {
      const close = text.indexOf(">", i);
      if (close < 0) return open("end tag");
      const name = text.slice(i + 2, close).trim();
      const top = this.stack.pop();
      if (top === undefined || top !== name) throw new Error(`XML: </${name}> does not close <${top}>`);
      this.events.close(name);
      return close + 1;
    }
    // A start tag: it ends at the first ">" outside a quoted value.
    let close = -1;
    for (let k = i + 1, quote = 0; k < n; k++) {
      const c = text.charCodeAt(k);
      if (quote) {
        if (c === quote) quote = 0;
      } else if (c === 34 || c === 39) quote = c;
      else if (c === 62) {
        close = k;
        break;
      }
    }
    if (close < 0) return open("start tag");
    let j = i + 1;
    while (j < close && !isSpace(text.charCodeAt(j)) && text.charCodeAt(j) !== 47) j++;
    const name = text.slice(i + 1, j);
    if (!NAME.test(name)) throw new Error(`XML: bad tag name near ${this.before + i}`);
    const attrs: Record<string, string> = {};
    let selfClosing = false;
    for (;;) {
      while (j < close && isSpace(text.charCodeAt(j))) j++;
      if (j >= close) break;
      if (text.charCodeAt(j) === 47 && j + 1 === close) {
        selfClosing = true;
        break;
      }
      let k = j;
      for (let c = text.charCodeAt(k); k < close && !isSpace(c) && c !== 61 && c !== 47; c = text.charCodeAt(++k));
      const attr = text.slice(j, k);
      if (!NAME.test(attr)) throw new Error(`XML: bad attribute name near ${this.before + j}`);
      while (k < close && isSpace(text.charCodeAt(k))) k++;
      if (text.charCodeAt(k) !== 61) throw new Error(`XML: attribute ${attr} has no value`);
      k++;
      while (k < close && isSpace(text.charCodeAt(k))) k++;
      const quote = text[k];
      if (quote !== '"' && quote !== "'") throw new Error(`XML: attribute ${attr} is not quoted`);
      const end = text.indexOf(quote, k + 1);
      if (end < 0 || end > close) throw new Error("XML: open attribute value");
      const raw = text.slice(k + 1, end);
      if (raw.includes("<")) throw new Error("XML: < in an attribute value");
      if (attr in attrs) throw new Error(`XML: attribute ${attr} given twice`);
      attrs[attr] = unescape(raw, this.before + k);
      j = end + 1;
    }
    if (!this.stack.length) {
      if (this.rooted) throw new Error("XML: more than one root element");
      this.rooted = true;
    }
    this.events.open(name, attrs);
    if (selfClosing) this.events.close(name);
    else this.stack.push(name);
    return close + 1;
  }
}

/**
 * Parses an XML document into a tree, throwing on anything that is not well-formed (see
 * `XmlScanner`, which reads it). For parts small enough to hold as a tree.
 */
export function parseXml(text: string): XmlNode {
  const root: XmlNode = { name: "#document", attrs: {}, children: [] };
  const stack: XmlNode[] = [root];
  const scanner = new XmlScanner({
    open: (name, attrs) => {
      const node: XmlNode = { name, attrs, children: [] };
      stack[stack.length - 1].children.push(node);
      stack.push(node);
    },
    close: () => void stack.pop(),
    text: (t) => void stack[stack.length - 1].children.push(t),
  });
  scanner.push(text);
  scanner.end();
  return root.children.find((c): c is XmlNode => typeof c !== "string")!;
}

/** Every descendant element (and the node itself) with this name, in document order; subtrees under a name in `skip` are left out. */
export function findAll(node: XmlNode, name: string, skip?: ReadonlySet<string>, out: XmlNode[] = []): XmlNode[] {
  if (node.name === name) out.push(node);
  for (const c of node.children) if (typeof c !== "string" && !skip?.has(c.name)) findAll(c, name, skip, out);
  return out;
}
