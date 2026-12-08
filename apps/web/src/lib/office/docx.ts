/**
 * The Word writer (spec §3 step 3): a document model in, a .docx out, in one of two layouts.
 *
 * - "exact" (Same as the PDF): one section per page with the page's size and zero margins; the
 *   page's backdrop behind the text; each picture at its place; each paragraph an anchored text box
 *   (`wps:txbx`, with the VML fallback older Word needs) with exact line spacing.
 * - "flow" (Flowing text): Normal, Heading 1 to 3 and List paragraphs, tables as `w:tbl`, pictures
 *   in line, the running header and footer once, margins from the text's own edges.
 *
 * Pure: bytes in the model, bytes out.
 */
import { esc, OfficePackage, REL } from "./package";
import { cleanText, type DocModel, type Media, type Script, type TextLine } from "./page-model";
import { descentOf, exactBoxes, paraPieces, structureDocument, tabStops, type Align, type DocStructure, type ExactBox, type Para, type Piece, type TableBlock } from "./structure";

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
const tw = (pt: number) => Math.round(pt * 20);
const emu = (pt: number) => Math.round(pt * 12700);
const halfPt = (pt: number) => Math.max(2, Math.round(pt * 2));

const RTL_CHAR = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;
const COMPLEX_CHAR = /[ऀ-෿฀-໿ༀ-࿿က-႟ក-៿꣠-ꣿ]/;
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

class Writer {
  pkg = new OfficePackage();
  /** Shared with the writers of the other parts (`forPart`). */
  private state = { drawingId: 1, pictures: 0 };
  fonts = new Set<string>();
  get pictures() {
    return this.state.pictures;
  }
  constructor(
    private media: Map<string, Media>,
    private part = "word/document.xml",
  ) {}

  /** The same writer state, writing relationships for another part (a header or footer). */
  forPart(part: string): Writer {
    const w = Object.create(this) as Writer;
    w.part = part;
    return w;
  }

  private rPr(p: Piece, script: Script): string {
    this.fonts.add(p.family);
    const f = esc(p.family);
    const size = halfPt(p.size);
    return (
      `<w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/>` +
      (p.bold ? "<w:b/><w:bCs/>" : "") +
      (p.italic ? "<w:i/><w:iCs/>" : "") +
      `<w:color w:val="${p.color}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` +
      (script === "rtl" ? "<w:rtl/>" : script === "complex" ? "<w:cs/>" : "") +
      `</w:rPr>`
    );
  }

  /** The runs of one piece of text; hyperlinks wrap their runs. */
  runs(p: Piece): string {
    let xml = p.tab ? `<w:r>${this.rPr(p, "plain")}<w:tab/></w:r>` : "";
    const text = cleanText(p.text);
    if (!text) return xml;
    if (p.field) return `${xml}<w:fldSimple w:instr=" PAGE "><w:r>${this.rPr(p, "plain")}<w:t>${esc(text)}</w:t></w:r></w:fldSimple>`;
    for (const seg of scriptSegments(text)) xml += `<w:r>${this.rPr(p, seg.script)}<w:t xml:space="preserve">${esc(seg.text)}</w:t></w:r>`;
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

  /** A text box at its place: the DrawingML shape Word 2010 and later read, and the VML one for older Word. */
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
      const descent = Math.max(...line.runs.map((r) => descentOf(r.family) * r.size));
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
      // A turned line: the shape is the line laid flat, turned about its centre (as Word turns shapes) so
      // that the start of its baseline lands where the PDF's baseline starts.
      const off = Math.abs((b.turn % 180) - 90);
      const long = off < 5 ? h : off > 85 ? w : Math.hypot(w, h);
      const line = b.lines[0];
      const descent = Math.max(...line.runs.map((r) => descentOf(r.family) * r.size));
      bw = long + 0.25 * long + 6;
      bh = b.pitch + 2;
      const t = (b.turn * Math.PI) / 180;
      const lx = -bw / 2;
      const ly = b.pitch - descent - bh / 2;
      const cx = line.origin[0] - (lx * Math.cos(t) - ly * Math.sin(t));
      const cy = line.origin[1] - (lx * Math.sin(t) + ly * Math.cos(t));
      x = cx - bw / 2;
      y = cy - bh / 2;
      rot = ` rot="${Math.round(b.turn * 60000)}"`;
      vmlRot = `rotation:${Math.round(b.turn)};`;
    }
    const a = this.anchorOpen(x, y, bw, bh, false, "Text Box");
    const shape =
      `<w:drawing>${a.open}<wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/>` +
      `<wps:spPr><a:xfrm${rot}><a:off x="0" y="0"/><a:ext cx="${emu(bw)}" cy="${emu(bh)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr>` +
      `<wps:txbx><w:txbxContent>${content}</w:txbxContent></wps:txbx>` +
      `<wps:bodyPr rot="0" vert="${vert}" wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t" anchorCtr="0"><a:noAutofit/></wps:bodyPr></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing>`;
    const pt = (v: number) => `${Math.round(v * 100) / 100}pt`;
    const vml =
      `<w:pict><v:rect id="tb${a.id}" style="position:absolute;margin-left:${pt(x)};margin-top:${pt(y)};width:${pt(bw)};height:${pt(bh)};z-index:${a.id};${vmlRot}mso-position-horizontal-relative:page;mso-position-vertical-relative:page" filled="f" stroked="f">` +
      `<v:textbox${vmlFlow ? ` style="${vmlFlow}"` : ""} inset="0,0,0,0"><w:txbxContent>${content}</w:txbxContent></v:textbox></v:rect></w:pict>`;
    return `<w:r><mc:AlternateContent><mc:Choice Requires="wps">${shape}</mc:Choice><mc:Fallback>${vml}</mc:Fallback></mc:AlternateContent></w:r>`;
  }

  /** The paragraphs inside a text box: lines end with a line break; a line with tab gaps is a paragraph of its own. */
  private boxContent(b: ExactBox): string {
    const left = b.turn ? b.lines[0].box.x0 : b.box.x0;
    const line = tw(b.pitch);
    const jc = jcOf(b.align, b.rtl);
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
    b.lines.forEach((l, i) => {
      const stops = b.turn ? [] : tabStops(l);
      const pieces = linePieces(l, stops.map((s) => s.before));
      const xml = pieces.map((p) => this.runs(p)).join("");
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

/** A line's runs as pieces, with a tab before the words at `tabsBefore`. */
function linePieces(line: TextLine, tabsBefore: number[]): Piece[] {
  const out: Piece[] = [];
  for (const r of line.runs) {
    const cuts = [r.start, ...tabsBefore.filter((t) => t > r.start && t < r.end), r.end];
    for (let k = 0; k + 1 < cuts.length; k++) {
      const tab = tabsBefore.includes(cuts[k]);
      let text = r.text.slice(cuts[k] - r.start, cuts[k + 1] - r.start);
      if (tabsBefore.includes(cuts[k + 1])) text = text.replace(/\s+$/, "");
      if (tab && out.length) out[out.length - 1].text = out[out.length - 1].text.replace(/\s+$/, "");
      out.push({ text, family: r.family, bold: r.bold, italic: r.italic, size: r.size, color: r.color, script: r.script, link: r.link, tab });
    }
  }
  return out;
}

const sectPr = (width: number, height: number, margins: { top: number; right: number; bottom: number; left: number; header?: number; footer?: number }, refs = "") =>
  `<w:sectPr>${refs}<w:pgSz w:w="${tw(width)}" w:h="${tw(height)}"${width > height ? ' w:orient="landscape"' : ""}/>` +
  `<w:pgMar w:top="${tw(margins.top)}" w:right="${tw(margins.right)}" w:bottom="${tw(margins.bottom)}" w:left="${tw(margins.left)}" w:header="${tw(margins.header ?? 0)}" w:footer="${tw(margins.footer ?? 0)}" w:gutter="0"/></w:sectPr>`;

const ZERO = { top: 0, right: 0, bottom: 0, left: 0 };

function exactBody(doc: DocModel, w: Writer): string {
  const pages = doc.pages;
  let body = "";
  pages.forEach((page, i) => {
    let xml = "";
    if (page.backdrop) xml += w.anchoredPicture(page.backdrop, 0, 0, page.width, page.height, true);
    for (const p of page.pictures) xml += w.anchoredPicture(p.media, p.box.x0, p.box.y0, p.box.x1 - p.box.x0, p.box.y1 - p.box.y0, false);
    for (const b of exactBoxes(page)) xml += w.textBox(b);
    const last = i === pages.length - 1;
    // One small paragraph holds the page's anchors; the section that ends in it gives the page its size.
    body += `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${last ? "" : sectPr(page.width, page.height, ZERO)}<w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr></w:pPr>${xml}</w:p>`;
  });
  const lastPage = pages[pages.length - 1] ?? { width: 595.28, height: 841.89 };
  return body + sectPr(lastPage.width, lastPage.height, ZERO);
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

function flowPara(p: Para, s: DocStructure, w: Writer, n: Numbering, inCell = false): string {
  const pieces = paraPieces(p, s.markers);
  const style = p.heading ? `Heading${p.heading}` : p.list ? "ListParagraph" : "";
  // Line spacing as a multiple of single spacing, from the paragraph's own line step.
  const ratio = p.pitch && p.size ? p.pitch / (1.15 * p.size) : 1;
  const lineSpacing = p.pitch ? ` w:line="${Math.round(240 * Math.max(0.85, Math.min(3, ratio)))}" w:lineRule="auto"` : ' w:line="240" w:lineRule="auto"';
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
  return `<w:p>${pPr}${pieces.map((x) => w.runs(x)).join("")}</w:p>`;
}

function tableXml(t: TableBlock, s: DocStructure, w: Writer, n: Numbering): string {
  const { table } = t;
  const nr = table.rows.length - 1;
  const nc = table.cols.length - 1;
  const widths = table.cols.slice(1).map((x, i) => Math.max(20, tw(x - table.cols[i])));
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
  for (let r = 0; r < nr; r++) {
    xml += `<w:tr><w:trPr><w:trHeight w:val="${Math.max(20, tw(table.rows[r + 1] - table.rows[r]))}" w:hRule="atLeast"/></w:trPr>`;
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
        const above = Math.min(...cell.lines.map((l) => l.box.y0)) - table.rows[cell.row];
        const below = table.rows[cell.row + cell.rowSpan] - Math.max(...cell.lines.map((l) => l.box.y1));
        vAlign = above > 2 && Math.abs(above - below) <= 3 ? '<w:vAlign w:val="center"/>' : below < above - 3 ? '<w:vAlign w:val="bottom"/>' : "";
      }
      xml += `<w:tc><w:tcPr><w:tcW w:w="${cw}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ""}${merge}${vAlign}</w:tcPr>${paras.map((p) => flowPara(p, s, w, n, true)).join("") || "<w:p/>"}</w:tc>`;
      c += span;
    }
    xml += "</w:tr>";
  }
  return `${xml}</w:tbl>`;
}

function flowBody(doc: DocModel, s: DocStructure, w: Writer, n: Numbering): string {
  const contentWidth = s.page.width - s.margins.left - s.margins.right;
  let body = "";
  let afterTable = false;
  for (const b of s.blocks) {
    if (b.kind === "para") body += flowPara(b, s, w, n);
    else if (b.kind === "picture") {
      const pw = b.picture.box.x1 - b.picture.box.x0;
      const ph = b.picture.box.y1 - b.picture.box.y0;
      const scale = Math.min(1, contentWidth / pw, (s.page.height - s.margins.top - s.margins.bottom) / ph);
      body += `<w:p><w:pPr>${b.pageBreak ? "<w:pageBreakBefore/>" : ""}<w:spacing w:before="${tw(b.before)}" w:after="0"/><w:jc w:val="${jcOf(b.align, false)}"/></w:pPr>${w.inlinePicture(b.picture.media, pw * scale, ph * scale)}</w:p>`;
    } else {
      // Word joins tables that touch, and a break or space above a table hangs on a paragraph.
      if (afterTable || b.pageBreak || b.before > 1) body += `<w:p><w:pPr>${b.pageBreak ? "<w:pageBreakBefore/>" : ""}<w:spacing w:before="0" w:after="0" w:line="${Math.max(20, tw(Math.min(b.before, 24)))}" w:lineRule="exact"/></w:pPr></w:p>`;
      body += tableXml(b, s, w, n);
    }
    afterTable = b.kind === "table";
  }
  // A document cannot end in a table.
  if (afterTable || !body) body += "<w:p/>";
  return body;
}

function stylesXml(size: number, family: string): string {
  const f = esc(family);
  const heading = (n: number, sz: number) =>
    `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`;
  const base = halfPt(size);
  return (
    `<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/><w:sz w:val="${base}"/><w:szCs w:val="${base}"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>` +
    heading(1, Math.round(base * 1.6)) +
    heading(2, Math.round(base * 1.3)) +
    heading(3, Math.round(base * 1.1)) +
    `<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/></w:style>` +
    `<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>` +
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
];
const fontTableXml = (fonts: Iterable<string>) =>
  `<w:fonts ${NS}>${[...fonts]
    .map((f) => {
      const alt = ALT.find(([re]) => re.test(f))?.[1];
      return `<w:font w:name="${esc(f)}">${alt ? `<w:altName w:val="${alt}"/>` : ""}</w:font>`;
    })
    .join("")}</w:fonts>`;

const SETTINGS = `<w:settings ${NS}><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;

export type DocxResult = { bytes: Uint8Array; /** What "Flowing text" was built from (absent for "exact"). */ structure?: DocStructure; pictures: number };

/** Writes the .docx. The model's media must hold every picture and backdrop its pages name. */
export function writeDocx(doc: DocModel, layout: WordLayout): DocxResult {
  const w = new Writer(doc.media);
  const pkg = w.pkg;
  let body: string;
  let structure: DocStructure | undefined;
  let size = 11;
  let family = "Liberation Sans";
  const numbering: Numbering = { abstract: [], nums: [], ids: new Map() };
  if (layout === "exact") body = exactBody(doc, w);
  else {
    const s = (structure = structureDocument(doc));
    size = s.bodySize;
    family = s.bodyFamily;
    let refs = "";
    const margins = { ...s.margins, header: 0, footer: 0 };
    const furniture = (paras: Para[], kind: "header" | "footer") => {
      if (!paras.length) return;
      const part = `word/${kind}1.xml`;
      const sub = w.forPart(part);
      const tag = kind === "header" ? "w:hdr" : "w:ftr";
      pkg.addXml(part, `<${tag} ${NS}>${paras.map((p) => flowPara({ ...p, before: 0 }, s, sub, numbering)).join("")}</${tag}>`, CT[kind]);
      refs += `<w:${kind}Reference w:type="default" r:id="${pkg.relate("word/document.xml", REL[kind], `${kind}1.xml`)}"/>`;
      const edge = kind === "header" ? Math.min(...paras.map((p) => p.box.y0)) : s.page.height - Math.max(...paras.map((p) => p.box.y1));
      margins[kind] = Math.max(12, edge - 2);
    };
    furniture(s.header, "header");
    furniture(s.footer, "footer");
    body = flowBody(doc, s, w, numbering) + sectPr(s.page.width, s.page.height, margins, refs);
  }
  pkg.addXml("word/document.xml", `<w:document ${NS} mc:Ignorable="">` + `<w:body>${body}</w:body></w:document>`, CT.document);
  pkg.addXml("word/styles.xml", stylesXml(size, family), CT.styles);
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
  return { bytes: pkg.toBytes(), structure, pictures: w.pictures };
}

/** How many pictures a layout must place for these pages (the read-back check counts them). */
export function expectedPictures(doc: DocModel, layout: WordLayout, structure?: DocStructure): number {
  if (layout === "exact") return doc.pages.reduce((n, p) => n + p.pictures.length + (p.backdrop ? 1 : 0), 0);
  return structure ? structure.blocks.filter((b) => b.kind === "picture").length : 0;
}
