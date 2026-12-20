/**
 * The Word writer (spec §3 step 3): a document model in, a .docx out, in one of two layouts.
 *
 * - "exact" (Same as the PDF): one section per page with the page's size and zero margins; the
 *   page's backdrop behind the text; each picture at its place; each paragraph an anchored text box
 *   (`wps:txbx`; for a reader older than Word 2010 its words alone, at their place) with exact line
 *   spacing. A run names a character style for its font, size, weight, slant and colour, so a page of
 *   text is a tenth of a megabyte, not half of one; the document part is written and packed page by
 *   page, never held as one string (spec §3 "Size and memory").
 * - "flow" (Flowing text): Normal, Heading 1 to 3 and List paragraphs, tables as `w:tbl`, pictures
 *   in line, the running header and footer once, margins from the text's own edges.
 *
 * Pure: bytes in the model, bytes out.
 */
import { fitLine, meanGap, NO_FIT, pinLine, type Adjust, type Fit } from "./fit";
import { esc, OfficePackage, REL } from "./package";
import { cleanText, COMPLEX_CHAR, MAX_PAGE_SIDE, RTL_CHAR, shownContent, type DocModel, type Media, type PageModel, type Script, type TextLine } from "./page-model";
import { descentOf, exactBoxes, paraPieces, sameStyle, structureDocument, tabStops, turnedFrame, type Align, type Block, type DocStructure, type ExactBox, type FlowSection, type Para, type Piece, type TableBlock } from "./structure";
import { maxOf, minOf } from "./extent";
import { clamp, emu, finite, twips } from "./units";

export type WordLayout = "exact" | "flow";

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" ' +
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" ' +
  'xmlns:w10="urn:schemas-microsoft-com:office:word"';

const CT = {
  document: "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml",
  styles: "application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml",
  settings: "application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml",
  fontTable: "application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml",
  numbering: "application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml",
  header: "application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml",
  footer: "application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml",
};

/** Points to twentieths of a point (Word's page and paragraph unit) and to EMU (its drawing unit). */
const tw = twips;
/** A font size in half points: Word takes 1 to 1638 pt. */
const MAX_HALF_POINTS = 2 * 1638;
const halfPt = (pt: number) => clamp(Math.round(pt * 2), 2, MAX_HALF_POINTS);
/** A page's side in twentieths of a point: Word takes 0.1 to 22 inches. (A larger page is scaled down when it is read: page-model.ts `fitPage`.) */
const pageTw = (pt: number) => clamp(tw(pt), 144, tw(MAX_PAGE_SIDE));
/** An exact line height in twentieths of a point: Word takes up to 1584 pt. */
const lineTw = (pt: number) => clamp(tw(pt), 1, 31680);
/** `xml:space="preserve"` where a reader would otherwise drop blanks: at either end of the text, or two in a row. */
const textTag = (text: string) => (/^\s|\s$|\s\s/.test(text) ? '<w:t xml:space="preserve">' : "<w:t>") + esc(text) + "</w:t>";

const STRONG_LTR = /[A-Za-zÀ-ɏͰ-ԯ]/;

/** Cuts text where the script changes, so each run can be marked right-to-left or complex-script on its own. Blanks, digits and punctuation stay with the text before them. */
export function scriptSegments(text: string): { text: string; script: Script }[] {
  const out: { text: string; script: Script }[] = [];
  let current: Script | null = null;
  let buffer = "";
  for (const ch of text) {
    const s: Script | null = RTL_CHAR.test(ch) ? "rtl" : COMPLEX_CHAR.test(ch) ? "complex" : STRONG_LTR.test(ch) ? "plain" : null;
    if (s && current && s !== current) {
      out.push({ text: buffer, script: current });
      buffer = "";
    }
    if (s) current = s;
    buffer += ch;
  }
  if (buffer) out.push({ text: buffer, script: current ?? "plain" });
  return out;
}

/**
 * The most character styles a document is given. Word holds 4,079 styles in a document ("(Style
 * Definition) maximum number of styles: 4,079", Microsoft's "Operating parameter limitations and
 * specifications in Word", learn.microsoft.com/office/troubleshoot/word/operating-parameter-limitation,
 * read 2026-12-09); the paragraph styles and Word's own need the rest. A PDF with more looks than
 * this (every run its own colour) keeps them all: the runs past the cap carry their properties themselves.
 */
export const MAX_CHARACTER_STYLES = 4000;

class Writer {
  pkg = new OfficePackage();
  /** Shared with the writers of the other parts (`forPart`). `styles`: the character styles of exact layout, by what they set (at most `MAX_CHARACTER_STYLES`). */
  private state = { drawingId: 1, pictures: 0, styles: new Map<string, string>() };
  fonts = new Set<string>();
  get pictures() {
    return this.state.pictures;
  }
  /** The character styles the runs name, as `w:style` elements for styles.xml. */
  get characterStyles(): string {
    return [...this.state.styles].map(([props, id]) => `<w:style w:type="character" w:customStyle="1" w:styleId="${id}"><w:name w:val="PDF text ${id.slice(1)}"/><w:semiHidden/><w:rPr>${props}</w:rPr></w:style>`).join("");
  }
  constructor(
    private media: Map<string, Media>,
    /** Exact layout: raised and lowered text keeps its own size and offset; flowing text marks it superscript or subscript. */
    private exact = false,
    private part = "word/document.xml",
  ) {}

  /** The same writer state, writing relationships for another part (a header or footer). */
  forPart(part: string): Writer {
    const w = Object.create(this) as Writer;
    w.part = part;
    return w;
  }

  /** The same writer state, writing a page in exact layout (a page a flowing document keeps as it is). */
  asExact(): Writer {
    const w = Object.create(this) as Writer;
    w.exact = true;
    return w;
  }

  /**
   * A run's properties. In exact layout what most runs share (family, weight, slant, colour, size)
   * is a character style, written once in styles.xml, and the run carries only what is its own: its
   * spacing, scale, rise and script. Flowing text is written for editing: its runs say it all themselves.
   */
  private rPr(p: Piece, script: Script, fit: Fit = NO_FIT): string {
    this.fonts.add(p.family);
    const f = esc(p.family);
    // Word draws superscript and subscript smaller by itself: in flowing text the run has the size of the text around it.
    const marked = p.vert && !this.exact;
    const size = halfPt(marked ? (p.baseSize ?? p.size) : p.size);
    const shared = `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/>` + (p.bold ? "<w:b/><w:bCs/>" : "") + (p.italic ? "<w:i/><w:iCs/>" : "") + `<w:color w:val="${p.color}"/>`;
    const sized = `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`;
    const spacing = p.spacing || fit.spacing;
    const scale = p.scale ?? fit.scale;
    // (In the order the schema gives a run's properties: style, fonts, weight, slant, colour, spacing, scale, rise, size, raised or lowered, script.)
    const own = (spacing ? `<w:spacing w:val="${clamp(spacing, -31680, 31680)}"/>` : "") + (scale !== 100 ? `<w:w w:val="${clamp(scale, 1, 600)}"/>` : "") + (p.vert && this.exact && p.rise ? `<w:position w:val="${clamp(Math.round(p.rise * 2), -MAX_HALF_POINTS, MAX_HALF_POINTS)}"/>` : "");
    const after = (marked ? `<w:vertAlign w:val="${p.vert === "super" ? "superscript" : "subscript"}"/>` : "") + (script === "rtl" ? "<w:rtl/>" : script === "complex" ? "<w:cs/>" : "");
    if (!this.exact) return `<w:rPr>${shared}${own}${sized}${after}</w:rPr>`;
    const props = shared + sized;
    let id = this.state.styles.get(props);
    if (!id) {
      // Past the cap a look is written on the run itself, as flowing text writes it: the same look, a few more bytes.
      if (this.state.styles.size >= MAX_CHARACTER_STYLES) return `<w:rPr>${shared}${own}${sized}${after}</w:rPr>`;
      this.state.styles.set(props, (id = `c${this.state.styles.size + 1}`));
    }
    return `<w:rPr><w:rStyle w:val="${id}"/>${own}${after}</w:rPr>`;
  }

  /** The runs of one piece of text; hyperlinks wrap their runs. `fit`: how the line is set to keep its width (exact layout). */
  runs(p: Piece, fit: Fit = NO_FIT): string {
    let xml = p.tab ? `<w:r>${this.rPr(p, "plain")}<w:tab/></w:r>` : "";
    const text = cleanText(p.text);
    if (!text) return xml;
    if (p.field) return `${xml}<w:fldSimple w:instr=" PAGE "><w:r>${this.rPr(p, "plain")}<w:t>${esc(text)}</w:t></w:r></w:fldSimple>`;
    for (const seg of scriptSegments(text)) xml += `<w:r>${this.rPr(p, seg.script, fit)}${textTag(seg.text)}</w:r>`;
    if (!p.link) return xml;
    const id = this.pkg.relate(this.part, REL.hyperlink, p.link, true);
    return `<w:hyperlink r:id="${id}">${xml}</w:hyperlink>`;
  }

  private blip(key: string): { rel: string; media: Media } | null {
    const media = this.media.get(key);
    if (!media) return null;
    const path = this.pkg.addMedia("word/media/", key, media.bytes, media.mime);
    return { rel: this.pkg.relate(this.part, REL.image, path.replace(/^word\//, "")), media };
  }

  private pic(rel: string, id: number, w: number, h: number): string {
    return (
      `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`
    );
  }

  private anchorOpen(x: number, y: number, w: number, h: number, behind: boolean, name: string): { open: string; id: number } {
    const id = this.state.drawingId++;
    return {
      id,
      open:
        `<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${behind ? id : 251658240 + id}" behindDoc="${behind ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1">` +
        `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${emu(y)}</wp:posOffset></wp:positionV>` +
        `<wp:extent cx="${emu(w)}" cy="${emu(h)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="${name} ${id}"/>`,
    };
  }

  /** A picture anchored to the page at its place; `behind` puts it under the text (the backdrop). */
  anchoredPicture(key: string, x: number, y: number, w: number, h: number, behind: boolean): string {
    const b = this.blip(key);
    if (!b) return "";
    this.state.pictures++;
    const a = this.anchorOpen(x, y, w, h, behind, behind ? "Page" : "Picture");
    return `<w:r><w:drawing>${a.open}<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>${this.pic(b.rel, a.id, w, h)}</wp:anchor></w:drawing></w:r>`;
  }

  inlinePicture(key: string, w: number, h: number): string {
    const b = this.blip(key);
    if (!b) return "";
    this.state.pictures++;
    const id = this.state.drawingId++;
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${emu(w)}" cy="${emu(h)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${id}" name="Picture ${id}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>${this.pic(b.rel, id, w, h)}</wp:inline></w:drawing></w:r>`;
  }

  /**
   * A text box at its place: the DrawingML shape Word 2010 and later, LibreOffice and the other
   * current readers take. A reader that does not know it (Word 2007) takes the fallback instead, and
   * without one would show nothing: the fallback is the box's words alone at its place, unstyled, not
   * a second copy of every run (spec §3 "Size and memory": the full copy was half of the file).
   */
  textBox(b: ExactBox): string {
    const content = this.boxContent(b);
    const w = b.box.x1 - b.box.x0;
    const h = b.box.y1 - b.box.y0;
    let x = b.box.x0;
    let y = b.box.y0;
    let bw = w;
    let bh = h;
    let rot = "";
    let vmlRot = "";
    let vert = "horz";
    let vmlFlow = "";
    const quarter = b.turn && Math.abs(b.turn - 90) < 5 ? 90 : b.turn && Math.abs(b.turn - 270) < 5 ? 270 : 0;
    if (quarter) {
      // A quarter turn is the box's own text direction (Word and LibreOffice both draw it): the box stands
      // upright and the line runs down (90) or up (270) from where its baseline starts.
      const line = b.lines[0];
      const descent = maxOf(line.runs, (r) => descentOf(r.family) * r.size);
      bw = b.pitch + 2;
      bh = 1.25 * h + 6;
      if (quarter === 90) {
        x = line.origin[0] + (b.pitch - descent) - bw;
        y = line.origin[1];
        vert = "vert";
        vmlFlow = "layout-flow:vertical;";
      } else {
        x = line.origin[0] - (b.pitch - descent);
        y = line.origin[1] - bh;
        vert = "vert270";
        vmlFlow = "layout-flow:vertical;mso-layout-flow-alt:bottom-to-top;";
      }
    } else if (b.turn) {
      // A turned line: the shape is the line laid flat, turned about its centre (structure.ts `turnedFrame`).
      ({ x, y, w: bw, h: bh } = turnedFrame(b));
      rot = ` rot="${Math.round(finite(b.turn) * 60000)}"`;
      vmlRot = `rotation:${Math.round(finite(b.turn))};`;
    }
    const a = this.anchorOpen(x, y, bw, bh, false, "Text Box");
    const shape =
      `<w:drawing>${a.open}<wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/>` +
      `<wps:spPr><a:xfrm${rot}><a:off x="0" y="0"/><a:ext cx="${emu(bw)}" cy="${emu(bh)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr>` +
      `<wps:txbx><w:txbxContent>${content}</w:txbxContent></wps:txbx>` +
      `<wps:bodyPr rot="0" vert="${vert}" wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t" anchorCtr="0"><a:noAutofit/></wps:bodyPr></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing>`;
    const pt = (v: number) => `${Math.round(finite(v) * 100) / 100}pt`;
    const vml =
      `<w:pict><v:rect id="tb${a.id}" style="position:absolute;margin-left:${pt(x)};margin-top:${pt(y)};width:${pt(bw)};height:${pt(bh)};z-index:${a.id};${vmlRot}mso-position-horizontal-relative:page;mso-position-vertical-relative:page" filled="f" stroked="f">` +
      `<v:textbox${vmlFlow ? ` style="${vmlFlow}"` : ""} inset="0,0,0,0"><w:txbxContent><w:p>${b.lines.map((l, i) => `<w:r>${i ? "<w:br/>" : ""}${textTag(cleanText(l.text))}</w:r>`).join("")}</w:p></w:txbxContent></v:textbox></v:rect></w:pict>`;
    return `<w:r><mc:AlternateContent><mc:Choice Requires="wps">${shape}</mc:Choice><mc:Fallback>${vml}</mc:Fallback></mc:AlternateContent></w:r>`;
  }

  /** The paragraphs inside a text box: lines end with a line break; a line with tab gaps is a paragraph of its own. */
  private boxContent(b: ExactBox): string {
    const left = b.turn ? b.lines[0].box.x0 : b.box.x0;
    const line = lineTw(b.pitch);
    // A pinned box holds its words itself: Word must not stretch its lines a second time.
    const jc = jcOf(b.pinned && b.align === "both" ? "left" : b.align, b.rtl);
    const pPr = (tabs: number[], firstLine: number) =>
      `<w:pPr>${tabs.length ? `<w:tabs>${tabs.map((t) => `<w:tab w:val="left" w:pos="${tw(t)}"/>`).join("")}</w:tabs>` : ""}${b.rtl ? "<w:bidi/>" : ""}` +
      `<w:spacing w:before="0" w:after="0" w:line="${line}" w:lineRule="exact"/>` +
      (firstLine > 0.5 ? `<w:ind w:firstLine="${tw(firstLine)}"/>` : firstLine < -0.5 ? `<w:ind w:left="${tw(-firstLine)}" w:hanging="${tw(-firstLine)}"/>` : "") +
      `<w:jc w:val="${jc}"/></w:pPr>`;
    const out: string[] = [];
    let open: string[] = [];
    let openFirst = 0;
    const close = () => {
      if (open.length) out.push(`<w:p>${pPr([], openFirst)}${open.join('<w:r><w:br/></w:r>')}</w:p>`);
      open = [];
    };
    // Where a justified paragraph does not stretch its blanks: its last line.
    const naturalGap = b.align === "both" && b.lines.length > 1 ? meanGap(b.lines[b.lines.length - 1]) : null;
    b.lines.forEach((l, i) => {
      const stops = b.turn ? [] : tabStops(l);
      const before = stops.map((s) => s.before);
      // The room the line has in its box, from where it starts (or, right-aligned, ends).
      const room = b.align === "right" ? l.box.x1 - b.box.x0 : b.align === "center" ? b.box.x1 - b.box.x0 : b.box.x1 - l.box.x0;
      const fit = b.turn ? NO_FIT : b.pinned ? { scale: fitLine(l).scale, spacing: 0 } : fitLine(l, stops.length ? undefined : room, naturalGap);
      const pieces = linePieces(l, before, b.pinned ? pinLine(l, fit.scale, before) : []);
      const xml = pieces.map((p) => this.runs(p, fit)).join("");
      if (stops.length) {
        close();
        // Its own paragraph, set in to where the line starts, with a stop where each gap ends.
        const indent = l.box.x0 - left;
        out.push(`<w:p>${pPr(stops.map((s) => s.x - left), 0).replace("<w:jc", `${indent > 0.5 ? `<w:ind w:left="${tw(indent)}"/>` : ""}<w:jc`)}${xml}</w:p>`);
      } else {
        if (!open.length) openFirst = i === 0 ? b.firstLine : 0;
        open.push(xml);
      }
    });
    close();
    return out.join("") || "<w:p/>";
  }
}

/** `w:jc` for an alignment. In a right-to-left paragraph Word reads "left" as the start side, which is the right. */
const jcOf = (align: Align, rtl: boolean) => (align === "both" ? "both" : align === "center" ? "center" : (align === "right") !== rtl ? "right" : "left");

/** A line's runs as pieces, with a tab before the words at `tabsBefore` and the spacing of `adjusts` on the characters they name. */
export function linePieces(line: TextLine, tabsBefore: number[], adjusts: readonly Adjust[] = []): Piece[] {
  const out: Piece[] = [];
  const marks = [...tabsBefore, ...adjusts.flatMap((a) => [a.at, a.at + a.length])];
  for (const r of line.runs) {
    const cuts = [...new Set([r.start, ...marks.filter((t) => t > r.start && t < r.end), r.end])].sort((x, y) => x - y);
    for (let k = 0; k + 1 < cuts.length; k++) {
      const from = cuts[k];
      const to = cuts[k + 1];
      const tab = tabsBefore.includes(from);
      let text = r.text.slice(from - r.start, to - r.start);
      if (tabsBefore.includes(to)) text = text.replace(/\s+$/, "");
      if (tab && out.length) out[out.length - 1].text = out[out.length - 1].text.replace(/\s+$/, "");
      const inside = adjusts.filter((a) => from >= a.at && to <= a.at + a.length);
      const piece: Piece = { text, family: r.family, bold: r.bold, italic: r.italic, size: r.size, color: r.color, script: r.script, link: r.link, vert: r.vert, rise: r.rise, baseSize: r.baseSize, tab, spacing: inside.find((a) => a.twips)?.twips, scale: inside.find((a) => a.scale)?.scale, track: inside.find((a) => a.track)?.track };
      // Words that are set alike are one run: a new one starts only where the style, the scale or the spacing changes.
      const last = out[out.length - 1];
      if (last && sameStyle(last, piece) && last.rise === piece.rise && last.spacing === piece.spacing && last.scale === piece.scale && last.track === piece.track) last.text += piece.text;
      else out.push(piece);
    }
  }
  return out;
}

type Margins = { top: number; right: number; bottom: number; left: number; header?: number; footer?: number };
/** Section properties. `more`: what comes before the page size (header and footer references, the section's type) and after the margins (columns). */
const sectPr = (width: number, height: number, margins: Margins, refs = "", cols = "") =>
  `<w:sectPr>${refs}<w:pgSz w:w="${pageTw(width)}" w:h="${pageTw(height)}"${width > height ? ' w:orient="landscape"' : ""}/>` +
  `<w:pgMar w:top="${tw(margins.top)}" w:right="${tw(margins.right)}" w:bottom="${tw(margins.bottom)}" w:left="${tw(margins.left)}" w:header="${tw(margins.header ?? 0)}" w:footer="${tw(margins.footer ?? 0)}" w:gutter="0"/>${cols}</w:sectPr>`;

const ZERO = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * The small paragraph that holds a page's anchors or ends a section: next to no height. In a
 * paragraph's properties the schema (CT_PPr) puts the mark's run properties before the section's.
 */
const anchorPara = (content: string, section = "") => `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr>${section}</w:pPr>${content}</w:p>`;

/** One page in exact layout: its backdrop, pictures and text boxes, anchored in one small paragraph. `section`: the section properties that end in it. */
function exactPage(page: PageModel, w: Writer, section: string): string {
  const shown = shownContent(page);
  let xml = "";
  if (page.backdrop) xml += w.anchoredPicture(page.backdrop, 0, 0, page.width, page.height, true);
  for (const p of shown.pictures) xml += w.anchoredPicture(p.media, p.box.x0, p.box.y0, p.box.x1 - p.box.x0, p.box.y1 - p.box.y0, false);
  for (const b of exactBoxes(page)) xml += w.textBox(b);
  // One small paragraph holds the page's anchors; the section that ends in it gives the page its size.
  return anchorPara(xml, section);
}

/** "Same as the PDF": page after page, each handed to `out` as it is made. */
function exactBody(doc: DocModel, w: Writer, out: (xml: string) => void): void {
  const pages = doc.pages;
  pages.forEach((page, i) => out(exactPage(page, w, i === pages.length - 1 ? "" : sectPr(page.width, page.height, ZERO))));
  const lastPage = pages[pages.length - 1] ?? { width: 595.28, height: 841.89 };
  out(sectPr(lastPage.width, lastPage.height, ZERO));
}

type Numbering = { abstract: string[]; nums: string[]; ids: Map<number, number> };

function listNumId(p: Para, n: Numbering): number {
  const list = p.list!;
  const had = n.ids.get(list.list);
  if (had) return had;
  const id = n.abstract.length + 1;
  const m = list.marker;
  const hanging = tw(Math.max(10, -p.firstLine));
  const left = tw(Math.max(10, p.indent));
  // A bullet drawn from a symbol font's private codes has no Unicode of its own: the round bullet stands in.
  const bullet = /[-]/.test(m.text) ? "•" : m.text;
  const text = m.kind === "bullet" ? bullet : m.wrap === "()" ? "(%1)" : `%1${m.wrap ?? "."}`;
  n.abstract.push(
    `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="${m.kind === "number" ? (m.value ?? 1) : 1}"/>` +
      `<w:numFmt w:val="${m.kind === "bullet" ? "bullet" : (m.format ?? "decimal")}"/><w:lvlText w:val="${esc(text)}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${left}" w:hanging="${hanging}"/></w:pPr></w:lvl></w:abstractNum>`,
  );
  n.nums.push(`<w:num w:numId="${id}"><w:abstractNumId w:val="${id}"/></w:num>`);
  n.ids.set(list.list, id);
  return id;
}

function flowPara(p: Para, s: DocStructure, w: Writer, n: Numbering, inCell = false, anchored = ""): string {
  const pieces = paraPieces(p, s.markers);
  const style = p.heading ? `Heading${p.heading}` : p.list ? "ListParagraph" : "";
  // Line spacing as a multiple of single spacing, from the paragraph's own line step.
  const ratio = p.pitch && p.size ? p.pitch / (1.15 * p.size) : 1;
  const lineSpacing = p.pitch ? ` w:line="${Math.round(240 * clamp(ratio, 0.85, 3))}" w:lineRule="auto"` : ' w:line="240" w:lineRule="auto"';
  const ind =
    p.list || p.indent > 0 || p.firstLine
      ? `<w:ind w:left="${tw(Math.max(0, p.indent))}"${p.firstLine > 0 ? ` w:firstLine="${tw(p.firstLine)}"` : p.firstLine < 0 ? ` w:hanging="${tw(-p.firstLine)}"` : ""}/>`
      : "";
  const pPr =
    `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${p.pageBreak ? "<w:pageBreakBefore/>" : ""}` +
    (p.list ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${listNumId(p, n)}"/></w:numPr>` : "") +
    (p.tabs.length ? `<w:tabs>${p.tabs.map((t) => `<w:tab w:val="left" w:pos="${tw(Math.max(1, t))}"/>`).join("")}</w:tabs>` : "") +
    (p.rtl ? "<w:bidi/>" : "") +
    `<w:spacing w:before="${tw(inCell ? Math.min(p.before, 12) : p.before)}" w:after="0"${lineSpacing}/>${ind}<w:jc w:val="${jcOf(p.align, p.rtl)}"/></w:pPr>`;
  return `<w:p>${pPr}${anchored}${pieces.map((x) => w.runs(x)).join("")}</w:p>`;
}

/** The share of its step in the PDF a row of a table joined over pages is at least as high as (`tableXml`). */
const JOINED_ROW = 0.99;

function tableXml(t: TableBlock, s: DocStructure, w: Writer, n: Numbering, measure: number): string {
  const { table } = t;
  const nr = table.rows.length - 1;
  const nc = table.cols.length - 1;
  const widths = table.cols.slice(1).map((x, i) => Math.max(20, tw(x - table.cols[i])));
  // A table found from aligned text ends where its longest last cell ends: with no room to spare, a
  // hair's difference in the font wraps that cell. Its last column, when its text keeps to the left,
  // runs on to the end of the measure.
  if (!table.ruled && table.aligns?.[nc - 1] !== "right" && table.aligns?.[nc - 1] !== "center") {
    const before = widths.slice(0, -1).reduce((a, b) => a + b, 0);
    widths[nc - 1] = Math.max(widths[nc - 1], tw(measure - Math.max(0, t.indent)) - before);
  }
  const total = widths.reduce((a, b) => a + b, 0);
  const border = table.ruled ? `<w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/>` : "";
  const pad = table.ruled ? 60 : 0;
  let xml =
    `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/>${t.indent > 1 ? `<w:tblInd w:w="${tw(t.indent)}" w:type="dxa"/>` : ""}${border ? `<w:tblBorders>${border}</w:tblBorders>` : ""}<w:tblLayout w:type="fixed"/>` +
    `<w:tblCellMar><w:left w:w="${pad}" w:type="dxa"/><w:right w:w="${pad}" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((v) => `<w:gridCol w:w="${v}"/>`).join("")}</w:tblGrid>`;
  // Which cell covers each square of the grid.
  const grid: (number | undefined)[][] = Array.from({ length: nr }, () => new Array<number | undefined>(nc).fill(undefined));
  table.cells.forEach((c, k) => {
    for (let r = c.row; r < c.row + c.rowSpan && r < nr; r++) for (let col = c.col; col < c.col + c.colSpan && col < nc; col++) grid[r][col] = k;
  });
  // A table joined over pages filled its pages to the last row. A row's height is a floor: written a hair
  // under the PDF's step, and rounded down along the table and not row by row, the rows that stood on a
  // page still do in a reader whose lines come out a hair taller, and a full page is not one row over.
  const edge = (r: number) => Math.floor(tw((table.rows[r] - table.rows[0]) * JOINED_ROW));
  for (let r = 0; r < nr; r++) {
    // (The first rows of a table joined over pages are its header: Word says them again on every page the table runs over.)
    xml += `<w:tr><w:trPr><w:trHeight w:val="${Math.max(20, t.lift ? edge(r + 1) - edge(r) : tw(table.rows[r + 1] - table.rows[r]))}" w:hRule="atLeast"/>${r < (t.header ?? 0) ? "<w:tblHeader/>" : ""}</w:trPr>`;
    for (let c = 0; c < nc; ) {
      const k = grid[r][c];
      const cell = k === undefined ? null : table.cells[k];
      const span = cell ? cell.colSpan : 1;
      const cw = widths.slice(c, c + span).reduce((a, b) => a + b, 0);
      const first = !!cell && cell.row === r;
      const merge = cell && cell.rowSpan > 1 ? (first ? '<w:vMerge w:val="restart"/>' : "<w:vMerge/>") : "";
      const paras = cell && first && k !== undefined ? t.cells[k] : [];
      // Text that sits in the middle of its cell's height (or at its foot) keeps doing so.
      let vAlign = "";
      if (cell && first && cell.lines.length) {
        // (A row joined from a later page has its text's place on that page: `lift` brings it to the table's rows.)
        const lift = t.lift?.[cell.row] ?? 0;
        const above = minOf(cell.lines, (l) => l.box.y0) + lift - table.rows[cell.row];
        const below = table.rows[cell.row + cell.rowSpan] - maxOf(cell.lines, (l) => l.box.y1) - lift;
        vAlign = above > 2 && Math.abs(above - below) <= 3 ? '<w:vAlign w:val="center"/>' : below < above - 3 ? '<w:vAlign w:val="bottom"/>' : "";
      }
      xml += `<w:tc><w:tcPr><w:tcW w:w="${cw}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ""}${merge}${vAlign}</w:tcPr>${paras.map((p) => flowPara(p, s, w, n, true)).join("") || "<w:p/>"}</w:tc>`;
      c += span;
    }
    xml += "</w:tr>";
  }
  return `${xml}</w:tbl>`;
}

/** The blocks of one flowing section. `measure`: the width a picture may take (the column's). */
function flowBlocks(blocks: readonly Block[], s: DocStructure, w: Writer, n: Numbering, measure: number): string {
  let body = "";
  let afterTable = false;
  // Text turned on the page (a stamp up the margin, an axis label) cannot stand in a flow of upright
  // lines. It keeps its place on its page, turned, in a text box hung on the first paragraph of that
  // page in this section; nothing in the flow moves for it.
  const turned = (b: Block): boolean => b.kind === "para" && !!b.lines[0]?.turn;
  const boxOf = (b: Para) => exactBoxes({ index: b.page ?? 0, width: s.page.width, height: s.page.height, lines: b.lines, pictures: [], rules: [], links: [], drawn: false }).map((x) => w.asExact().textBox(x)).join("");
  const hung = new Map<Block, string>();
  const placed = new Set<Block>();
  for (const b of blocks) {
    if (!turned(b)) continue;
    const host = blocks.find((o) => o.kind === "para" && !turned(o) && o.page === b.page);
    if (!host) continue;
    hung.set(host, (hung.get(host) ?? "") + boxOf(b as Para));
    placed.add(b);
  }
  for (const b of blocks) {
    if (placed.has(b)) continue;
    if (turned(b)) body += anchorPara(boxOf(b as Para));
    else if (b.kind === "para") body += flowPara(b, s, w, n, false, hung.get(b));
    else if (b.kind === "picture") {
      const pw = b.picture.box.x1 - b.picture.box.x0;
      const ph = b.picture.box.y1 - b.picture.box.y0;
      const scale = Math.min(1, measure / pw, (s.page.height - s.margins.top - s.margins.bottom) / ph);
      body += `<w:p><w:pPr>${b.pageBreak ? "<w:pageBreakBefore/>" : ""}<w:spacing w:before="${tw(b.before)}" w:after="0"/><w:jc w:val="${jcOf(b.align, false)}"/></w:pPr>${w.inlinePicture(b.picture.media, pw * scale, ph * scale)}</w:p>`;
    } else {
      // Word joins tables that touch, and a break or space above a table hangs on a paragraph.
      if (afterTable || b.pageBreak || b.before > 1) body += `<w:p><w:pPr>${b.pageBreak ? "<w:pageBreakBefore/>" : ""}<w:spacing w:before="0" w:after="0" w:line="${Math.max(20, tw(Math.min(b.before, 24)))}" w:lineRule="exact"/></w:pPr></w:p>`;
      body += tableXml(b, s, w, n, measure);
    }
    afterTable = b.kind === "table";
  }
  // A section cannot end in a table. (The paragraph that ends it has next to no height: under a table that fills its page, a line of text would be a page of its own.)
  if (afterTable) body += anchorPara("");
  return body;
}

/** The paragraph a section that is not the document's last ends in: next to no height, and the section's properties. */
const sectionEnd = (section: string) => anchorPara("", section);

/** What tells one running header or footer from another: its kind and its lines' text. */
const runningKey = (kind: "header" | "footer", paras: readonly Para[]) => `${kind}:${paras.map((p) => p.lines.map((l) => l.text).join("\n")).join("\n\n")}`;

/**
 * The running lines "Flowing text" writes, part by part: every different header and footer of its
 * sections once. A line that two of them share (a deck's first slide has the name and the date, the
 * later ones a slide number between them) is written in each, so the read-back counts it in each.
 */
export function runningLines(s: DocStructure): TextLine[][] {
  const parts = new Map<string, TextLine[]>();
  for (const section of s.sections) {
    if (section.kind !== "flow") continue;
    for (const kind of ["header", "footer"] as const) {
      const lines = section[kind].flatMap((p) => p.lines);
      if (lines.length) parts.set(runningKey(kind, section[kind]), lines);
    }
  }
  return [...parts.values()];
}

/**
 * "Flowing text": the document's sections in order. A flowing section has the body's margins, its
 * running header and footer (from the page they first appear on) and its columns; a page kept as it
 * is has its own size, no margins and no header or footer.
 */
function flowBody(s: DocStructure, w: Writer, n: Numbering, out: (xml: string) => void): void {
  const pkg = w.pkg;
  const contentWidth = s.page.width - s.margins.left - s.margins.right;
  const furnished = s.sections.some((x) => x.kind === "flow" && (x.header.length || x.footer.length));
  // One part for each different header and footer; an empty one where a section has none (a section
  // without a reference would take the one before it).
  const parts = new Map<string, string>();
  const reference = (kind: "header" | "footer", paras: readonly Para[]): string => {
    if (!furnished) return "";
    const key = runningKey(kind, paras);
    let rel = parts.get(key);
    if (!rel) {
      const name = `${kind}${[...parts.keys()].filter((k) => k.startsWith(kind)).length + 1}.xml`;
      const sub = w.forPart(`word/${name}`);
      const tag = kind === "header" ? "w:hdr" : "w:ftr";
      pkg.addXml(`word/${name}`, `<${tag} ${NS}>${paras.map((p) => flowPara({ ...p, before: 0 }, s, sub, n)).join("") || "<w:p/>"}</${tag}>`, CT[kind]);
      rel = pkg.relate("word/document.xml", REL[kind], name);
      parts.set(key, rel);
    }
    return `<w:${kind}Reference w:type="default" r:id="${rel}"/>`;
  };
  const sections = s.sections.length ? s.sections : [{ kind: "flow", blocks: [], columns: 1, gap: 0, newPage: true, header: [], footer: [] } satisfies FlowSection];
  sections.forEach((section, i) => {
    const last = i === sections.length - 1;
    // (Where the PDF's page numbers do not count from 1, Word's start where they do: the first section says so, the rest go on.)
    const numbering = i === 0 && s.pageStart !== undefined ? `<w:pgNumType w:start="${Math.max(0, Math.round(finite(s.pageStart)))}"/>` : "";
    if (section.kind === "exact") {
      const page = section.page;
      const props = sectPr(page.width, page.height, ZERO, reference("header", []) + reference("footer", []) + '<w:type w:val="nextPage"/>', numbering);
      out(exactPage(page, w.asExact(), last ? "" : props));
      if (last) out(props);
      return;
    }
    const margins: Margins = { ...s.margins, header: 0, footer: 0 };
    if (section.header.length) margins.header = Math.max(12, minOf(section.header, (p) => p.box.y0) - 2);
    if (section.footer.length) margins.footer = Math.max(12, s.page.height - maxOf(section.footer, (p) => p.box.y1) - 2);
    const columns = Math.max(1, section.columns);
    const cols = numbering + (columns > 1 ? `<w:cols w:num="${columns}" w:space="${tw(section.gap)}"/>` : "");
    const props = sectPr(s.page.width, s.page.height, margins, reference("header", section.header) + reference("footer", section.footer) + `<w:type w:val="${section.newPage ? "nextPage" : "continuous"}"/>`, cols);
    const content = flowBlocks(section.blocks, s, w, n, (contentWidth - (columns - 1) * section.gap) / columns);
    out(last ? (content || "<w:p/>") + props : content + sectionEnd(props));
  });
}

function stylesXml(size: number, family: string, characterStyles: string): string {
  const f = esc(family);
  const heading = (n: number, sz: number) =>
    `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`;
  const base = halfPt(size);
  return (
    `<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/><w:sz w:val="${base}"/><w:szCs w:val="${base}"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>` +
    heading(1, clamp(Math.round(base * 1.6), 2, MAX_HALF_POINTS)) +
    heading(2, clamp(Math.round(base * 1.3), 2, MAX_HALF_POINTS)) +
    heading(3, clamp(Math.round(base * 1.1), 2, MAX_HALF_POINTS)) +
    `<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/></w:style>` +
    `<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>` +
    characterStyles +
    `</w:styles>`
  );
}

/** Families a reader without the named font should fall back to (Word reads `w:altName`). */
const ALT: [RegExp, string][] = [
  [/^Liberation Sans|^Arimo/, "Arial"],
  [/^Liberation Serif|^Tinos/, "Times New Roman"],
  [/^Liberation Mono|^Cousine/, "Courier New"],
  [/^Carlito/, "Calibri"],
  [/^Caladea/, "Cambria"],
  [/^Arial$/, "Liberation Sans"],
  [/^Times New Roman$/, "Liberation Serif"],
  [/^Courier New$/, "Liberation Mono"],
  [/^Calibri$/, "Carlito"],
  [/^Cambria$/, "Caladea"],
];
const fontTableXml = (fonts: Iterable<string>) =>
  `<w:fonts ${NS}>${[...fonts]
    .map((f) => {
      const alt = ALT.find(([re]) => re.test(f))?.[1];
      return `<w:font w:name="${esc(f)}">${alt ? `<w:altName w:val="${alt}"/>` : ""}</w:font>`;
    })
    .join("")}</w:fonts>`;

const SETTINGS = `<w:settings ${NS}><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;

export type DocxResult = { bytes: Uint8Array; /** What "Flowing text" was built from (absent for "exact"). */ structure?: DocStructure; pictures: number; /** Bytes of word/document.xml before it is packed. */ documentBytes: number };

/**
 * Writes the .docx. The model's media must hold every picture and backdrop its pages name.
 * `structure`: what `structureDocument` made of this model, when the caller has it already (flowing text).
 */
export function writeDocx(doc: DocModel, layout: WordLayout, structure?: DocStructure): DocxResult {
  const w = new Writer(doc.media, layout === "exact");
  const pkg = w.pkg;
  let size = 11;
  let family = "Arial";
  const numbering: Numbering = { abstract: [], nums: [], ids: new Map() };
  // The document part is packed as it is written: a page (or a section of flowing text) at a time.
  const part = pkg.openXml("word/document.xml", CT.document);
  part.write(`<w:document ${NS} mc:Ignorable=""><w:body>`);
  if (layout === "exact") {
    structure = undefined;
    exactBody(doc, w, part.write);
  } else {
    const s = (structure ??= structureDocument(doc));
    size = s.bodySize;
    family = s.bodyFamily;
    flowBody(s, w, numbering, part.write);
  }
  part.write("</w:body></w:document>");
  part.end();
  pkg.addXml("word/styles.xml", stylesXml(size, family, w.characterStyles), CT.styles);
  pkg.addXml("word/settings.xml", SETTINGS, CT.settings);
  pkg.addXml("word/fontTable.xml", fontTableXml(w.fonts), CT.fontTable);
  pkg.relate("", REL.officeDocument, "word/document.xml");
  pkg.relate("word/document.xml", REL.styles, "styles.xml");
  pkg.relate("word/document.xml", REL.settings, "settings.xml");
  pkg.relate("word/document.xml", REL.fontTable, "fontTable.xml");
  if (numbering.abstract.length) {
    pkg.addXml("word/numbering.xml", `<w:numbering ${NS}>${numbering.abstract.join("")}${numbering.nums.join("")}</w:numbering>`, CT.numbering);
    pkg.relate("word/document.xml", REL.numbering, "numbering.xml");
  }
  return { bytes: pkg.toBytes(), structure, pictures: w.pictures, documentBytes: part.size };
}

/** The pages a layout writes as they are (every page in exact layout; in flowing text the pages kept so). */
function exactPages(doc: DocModel, layout: WordLayout, structure?: DocStructure): PageModel[] {
  return layout === "exact" ? doc.pages : structure ? [...structure.kept.keys()] : [];
}

/** How many page backdrops (pictures behind the text) a layout places for these pages. */
export function expectedBackdrops(doc: DocModel, layout: WordLayout, structure?: DocStructure): number {
  return exactPages(doc, layout, structure).filter((p) => p.backdrop && doc.media.has(p.backdrop)).length;
}

/** How many pictures a layout must place for these pages (the read-back check counts them). */
export function expectedPictures(doc: DocModel, layout: WordLayout, structure?: DocStructure): number {
  const onPage = (p: PageModel) => shownContent(p).pictures.length + (p.backdrop ? 1 : 0);
  const placed = exactPages(doc, layout, structure).reduce((n, p) => n + onPage(p), 0);
  return layout === "exact" || !structure ? placed : placed + structure.blocks.filter((b) => b.kind === "picture").length;
}
