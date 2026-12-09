/**
 * The PowerPoint writer (spec §5): a document model in, a .pptx out. One slide per page, the slide
 * the first page's size (a presentation has one slide size; a page of another size or shape stands
 * whole on its slide, as large as fits, in the middle). On each slide:
 *
 * - the page's backdrop (the page without its text and placed pictures) as a picture over the whole
 *   page, at the back;
 * - each placed picture at its place;
 * - each paragraph as a text box at its place (`exactBoxes`, the boxes of Word's "Same as the PDF"),
 *   with its font, size, weight, slant and colour, exact line spacing, no wrapping and no autofit;
 * - the page's heading as the slide's title placeholder, at its place, so that the outline, the
 *   slide sorter and a screen reader have a title.
 *
 * A slide is written and packed as it is made (spec "Size and memory"). Pure: bytes in the model,
 * bytes out.
 */
import { linePieces, scriptSegments } from "./docx";
import { maxOf } from "./extent";
import { trackLine } from "./fit";
import { esc, OfficePackage, REL } from "./package";
import { cleanText, scalePage, shownContent, splitLine, type DocModel, type Media, type PageModel, type TextLine } from "./page-model";
import { clamp, emu } from "./units";
import { exactBoxes, tabStops, turnedFrame, type ExactBox, type Piece } from "./structure";

/** A slide's side in PowerPoint: 1 to 56 inches (ECMA-376 Part 1, 19.2.1.39 sldSz, whose cx and cy are an ST_SlideSizeCoordinate: 914,400 to 51,206,400 EMU), in points. */
export const MIN_SLIDE_SIDE = 72;
export const MAX_SLIDE_SIDE = 56 * 72;
/** The slide of a document with no page: 10 by 7.5 inches. */
const DEFAULT_SLIDE = { width: 720, height: 540 };

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const CT = {
  presentation: "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml",
  slide: "application/vnd.openxmlformats-officedocument.presentationml.slide+xml",
  slideLayout: "application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml",
  slideMaster: "application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml",
  theme: "application/vnd.openxmlformats-officedocument.theme+xml",
  presProps: "application/vnd.openxmlformats-officedocument.presentationml.presProps+xml",
};
const MASTER = "ppt/slideMasters/slideMaster1.xml";
/** The two layouts: a slide with no title uses the blank one, a slide with a title the other. */
const LAYOUTS = [
  { path: "ppt/slideLayouts/slideLayout1.xml", name: "Blank", type: "blank" },
  { path: "ppt/slideLayouts/slideLayout2.xml", name: "Title Only", type: "titleOnly" },
] as const;

/** A font size in hundredths of a point: PowerPoint takes 1 to 4,000 pt (ST_TextFontSize). */
const fontSize = (pt: number) => clamp(Math.round(pt * 100), 100, 400000);
/** An exact line height in hundredths of a point: up to 1,584 pt (ST_TextSpacingPoint). */
const linePitch = (pt: number) => clamp(Math.round(pt * 100), 100, 158400);
/** Character spacing in hundredths of a point (ST_TextPoint). */
const spacing = (pt: number) => clamp(Math.round(pt * 100), -400000, 400000);
/** A margin or an indent in EMU (ST_TextMargin, ST_TextIndent: up to 51,206,400). */
const textEmu = (pt: number, lo = 0) => clamp(emu(pt), lo, 51206400);

/**
 * Where a slide's reader puts the baseline in a line of exact height: a fifth of the text's size
 * above the line's foot, whatever the font (measured in LibreOffice Impress 24.2, at line heights
 * from two thirds of the size to four times it, in Liberation Serif, Liberation Sans and Noto Naskh
 * Arabic). Word goes by the font's own descent (structure.ts `descentOf`).
 */
const LINE_DESCENT = 0.2;

/** The share of its size a reader draws raised or lowered text at (LibreOffice: 58%, the share Word uses too). */
const SCRIPT_SCALE = 0.58;

/**
 * The size a run is written at. A reader draws raised and lowered text smaller itself: such a run
 * is given the size that comes out as the PDF's, but never more than the text it stands in (a
 * line's place goes by its largest size).
 */
const writtenSize = (r: Pick<Piece, "size" | "vert" | "baseSize">) => (r.vert ? Math.min(r.size / SCRIPT_SCALE, r.baseSize ?? r.size) : r.size);

const CJK = /[⺀-鿿가-힯豈-﫿＀-￯]/;

/** The slide every page is set on: the first page's size, within what PowerPoint takes. */
export function slideSize(doc: Pick<DocModel, "pages">): { width: number; height: number } {
  const first = doc.pages[0] ?? DEFAULT_SLIDE;
  return { width: clamp(first.width, MIN_SLIDE_SIDE, MAX_SLIDE_SIDE), height: clamp(first.height, MIN_SLIDE_SIDE, MAX_SLIDE_SIDE) };
}

/** A page on the slide: as it is when it has the slide's size, else as large as fits, in the middle (`fitted`). */
export function placeOnSlide(page: PageModel, slide: { width: number; height: number }): { page: PageModel; dx: number; dy: number; fitted: boolean } {
  if (Math.abs(page.width - slide.width) <= 0.5 && Math.abs(page.height - slide.height) <= 0.5) return { page, dx: 0, dy: 0, fitted: false };
  const k = Math.min(slide.width / page.width, slide.height / page.height);
  const scaled = Math.abs(k - 1) < 1e-6 ? page : scalePage(page, k);
  return { page: scaled, dx: (slide.width - scaled.width) / 2, dy: (slide.height - scaled.height) / 2, fitted: true };
}

/**
 * The lines of a page as a slide sets them. A line with a gap that a space cannot make (the cells
 * of a row, a label and its amount) is cut at the gap, and each piece is a line of its own that
 * goes with the pieces above and below it that start where it does. A tab would hold the gap only
 * while the text before it is no wider than in the PDF, and on a slide the font is often another:
 * a piece in a box of its own stands at its place whatever the font.
 */
export function slideLines(page: PageModel): PageModel {
  let next = 0;
  for (const l of page.lines) next = Math.max(next, l.paragraph + 1);
  const columns = new Map<string, number>();
  const out: TextLine[] = [];
  const cut = (line: TextLine, paragraph: number, first: boolean): void => {
    const stop = tabStops(line)[0];
    // (The first piece stays in its paragraph; a later one is its column's: the paragraph it came from and where it starts.)
    const own = (l: TextLine): TextLine => {
      if (first) return l;
      const key = `${paragraph}:${Math.round(l.box.x0)}`;
      let id = columns.get(key);
      if (id === undefined) columns.set(key, (id = next++));
      return { ...l, paragraph: id, origin: [l.box.x0, l.origin[1]] };
    };
    if (!stop) return void out.push(own(line));
    const [left, right] = splitLine(line, stop.before);
    if (!left.text || !right.text) return void out.push(own(line));
    out.push(own(left));
    cut(right, paragraph, false);
  };
  for (const l of page.lines) cut(l, l.paragraph, true);
  return out.length === page.lines.length ? page : { ...page, lines: out };
}

/** A title is at most this long, starts in the upper half of its page, and is this much larger than the page's other text. */
const TITLE = { chars: 200, lines: 3, larger: 1.15 };

/**
 * The page's heading: the largest text that starts in the upper half of the page (the topmost, of
 * two as large), when it is larger than most of the page's text or the only text there. Turned
 * text and the text of an OCR layer are never a title.
 */
export function slideTitle(boxes: readonly ExactBox[], page: Pick<PageModel, "height">): ExactBox | null {
  const sizeOf = (b: ExactBox) => maxOf(b.lines, (l) => l.size);
  const letters = (b: ExactBox) => b.lines.reduce((n, l) => n + l.text.replace(/\s+/g, "").length, 0);
  const upright = boxes.filter((b) => !b.turn && b.lines.some((l) => /[\p{L}\p{N}]/u.test(l.text)));
  let best: ExactBox | null = null;
  for (const b of upright) {
    if (b.baseline > page.height / 2 || b.lines.length > TITLE.lines || letters(b) > TITLE.chars) continue;
    if (!best || sizeOf(b) > sizeOf(best) + 0.01) best = b;
  }
  if (!best) return null;
  // The size most of the other text has: half of the page's letters are set at least this large.
  const rest = upright.filter((b) => b !== best).sort((a, b) => sizeOf(b) - sizeOf(a));
  const total = rest.reduce((n, b) => n + letters(b), 0);
  let seen = 0;
  let body = 0;
  for (const b of rest) {
    seen += letters(b);
    body = sizeOf(b);
    if (seen >= total / 2) break;
  }
  return !rest.length || sizeOf(best) >= TITLE.larger * body ? best : null;
}

/** The writer of one slide: its shapes' ids and its relationships. */
class Slide {
  private nextId = 2;
  pictures = 0;
  constructor(
    private pkg: OfficePackage,
    private media: Map<string, Media>,
    private part: string,
    /** Where the page's top-left corner stands on the slide. */
    private dx: number,
    private dy: number,
  ) {}

  private xfrm(x: number, y: number, w: number, h: number, turn = 0): string {
    const rot = turn ? ` rot="${clamp(Math.round(turn * 60000), 0, 21599999)}"` : "";
    return `<a:xfrm${rot}><a:off x="${emu(x + this.dx)}" y="${emu(y + this.dy)}"/><a:ext cx="${Math.max(0, emu(w))}" cy="${Math.max(0, emu(h))}"/></a:xfrm>`;
  }

  /** A picture at its place. `backdrop`: the page without its text and placed pictures, named "Page n" (the read-back check counts those). */
  picture(key: string, x: number, y: number, w: number, h: number, backdrop = false): string {
    const media = this.media.get(key);
    if (!media) return "";
    const path = this.pkg.addMedia("ppt/media/", key, media.bytes, media.mime);
    const rel = this.pkg.relate(this.part, REL.image, path.replace(/^ppt\//, "../"));
    const id = this.nextId++;
    this.pictures++;
    return (
      `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${backdrop ? "Page" : "Picture"} ${id}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
      `<p:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
      `<p:spPr>${this.xfrm(x, y, w, h)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
    );
  }

  /** A run's properties: attributes, then (in the schema's order) its colour, its fonts and its link. */
  private rPr(tag: "a:rPr" | "a:endParaRPr", p: Piece, complex: boolean, text = ""): string {
    const f = esc(p.family);
    const written = writtenSize(p);
    const size = fontSize(written);
    const rise = p.vert && p.rise ? ` baseline="${clamp(Math.round((100000 * p.rise) / written), -100000, 100000)}"` : "";
    // Where the reader draws a raised or lowered run smaller than the PDF has it, its characters are set apart by what they lack (half their size each, near enough), so that what follows keeps its place.
    const lack = p.vert ? Math.max(0, p.size - SCRIPT_SCALE * written) / 2 : 0;
    const track = p.track || lack ? spacing((p.track ?? 0) + lack) : 0;
    const link = p.link && tag === "a:rPr" ? `<a:hlinkClick r:id="${this.pkg.relate(this.part, REL.hyperlink, p.link, true)}"/>` : "";
    return (
      `<${tag} sz="${size}"${p.bold ? ' b="1"' : ""}${p.italic ? ' i="1"' : ""}${track ? ` spc="${track}"` : ""}${rise}>` +
      // (Black is the master's text colour: a run says its colour only when it has another.)
      `${p.color === "000000" ? "" : `<a:solidFill><a:srgbClr val="${p.color}"/></a:solidFill>`}<a:latin typeface="${f}"/>${CJK.test(text) ? `<a:ea typeface="${f}"/>` : ""}${complex ? `<a:cs typeface="${f}"/>` : ""}${link}</${tag}>`
    );
  }

  /** The runs of one piece: a run for each stretch of one script. */
  private runs(p: Piece): string {
    const text = cleanText(p.text);
    let xml = "";
    for (const seg of scriptSegments(text)) xml += `<a:r>${this.rPr("a:rPr", p, seg.script !== "plain", seg.text)}<a:t>${esc(seg.text)}</a:t></a:r>`;
    return xml;
  }

  /**
   * The paragraph of a text box: its lines, each ended by a line break. A line whose family's
   * widths are known keeps its width by character spacing (fit.ts `trackLine`).
   */
  private paragraph(b: ExactBox): string {
    // (Nothing wraps on a slide, so nothing can be justified: a justified paragraph's lines are set from the left, each as wide as in the PDF.)
    const algn = b.align === "center" ? "ctr" : b.align === "right" ? "r" : "l";
    const first = Math.abs(b.firstLine) > 0.5 ? b.firstLine : 0;
    const lines = b.lines.map((l) => linePieces(l, [], b.turn ? [] : trackLine(l))).filter((pieces) => pieces.length);
    if (!lines.length) return "<a:p/>";
    // A line break has the size of the text it ends: a reader's default size must not make the line taller.
    const plain = (p: Piece): Piece => ({ ...p, link: undefined, track: undefined, vert: undefined });
    const body = lines.map((pieces, i) => pieces.map((p) => this.runs(p)).join("") + (i < lines.length - 1 ? `<a:br>${this.rPr("a:rPr", plain(pieces[pieces.length - 1]), false)}</a:br>` : "")).join("");
    const last = lines[lines.length - 1];
    return (
      `<a:p><a:pPr marL="${textEmu(Math.max(0, -first))}" indent="${textEmu(first, -51206400)}" algn="${algn}"${b.rtl ? ' rtl="1"' : ""}><a:lnSpc><a:spcPts val="${linePitch(b.pitch)}"/></a:lnSpc>` +
      `<a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft><a:buNone/></a:pPr>${body}${this.rPr("a:endParaRPr", plain(last[last.length - 1]), false)}</a:p>`
    );
  }

  /** A paragraph as a text box at its place; `title`: as the slide's title placeholder. */
  textBox(b: ExactBox, title = false): string {
    // The first line's foot is a fifth of its largest text's size below its baseline.
    const descent = LINE_DESCENT * maxOf(b.lines[0].runs, writtenSize);
    let x = b.box.x0;
    let y = b.baseline - (b.pitch - descent);
    let w = b.box.x1 - b.box.x0;
    let h = b.box.y1 - b.box.y0;
    // A turned line: the shape is the line laid flat, turned about its centre (PowerPoint and LibreOffice turn a shape by any angle).
    if (b.turn) ({ x, y, w, h } = turnedFrame(b, descent));
    const id = this.nextId++;
    const nv = title
      ? `<p:nvSpPr><p:cNvPr id="${id}" name="Title ${id}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>`
      : `<p:nvSpPr><p:cNvPr id="${id}" name="TextBox ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>`;
    return (
      `<p:sp>${nv}<p:spPr>${this.xfrm(x, y, w, h, b.turn)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
      `<p:txBody><a:bodyPr vert="horz" wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="t" anchorCtr="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>${this.paragraph(b)}</p:txBody></p:sp>`
    );
  }
}

const GROUP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

/** One page as a slide part; returns whether it has a title. */
function slideXml(source: PageModel, s: Slide): { xml: string; titled: boolean } {
  const page = slideLines(source);
  const shown = shownContent(page);
  let xml = "";
  if (page.backdrop) xml += s.picture(page.backdrop, 0, 0, page.width, page.height, true);
  for (const p of shown.pictures) xml += s.picture(p.media, p.box.x0, p.box.y0, p.box.x1 - p.box.x0, p.box.y1 - p.box.y0);
  const boxes = exactBoxes(page);
  const title = shown.ocr ? null : slideTitle(boxes, page);
  for (const b of boxes) xml += s.textBox(b, b === title);
  return { xml: `<p:sld ${NS}><p:cSld><p:spTree>${GROUP}${xml}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`, titled: !!title };
}

/** A paragraph level's properties in a list style: from the left, no bullet, no space around. */
const level = (n: number) => `<a:lvl${n}pPr marL="0" indent="0" algn="l"><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft><a:buNone/><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl${n}pPr>`;
const TITLE_BODY = '<a:bodyPr vert="horz" wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="t" anchorCtr="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>';
/** The title placeholder of the master and of the "Title Only" layout (a slide's title has its own place and look). */
const titleHolder = (slide: { width: number; height: number }, text: string) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>` +
  `<p:spPr><a:xfrm><a:off x="${emu(0.05 * slide.width)}" y="${emu(0.05 * slide.height)}"/><a:ext cx="${emu(0.9 * slide.width)}" cy="${emu(0.15 * slide.height)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
  `<p:txBody>${TITLE_BODY}<a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;

const masterXml = (slide: { width: number; height: number }, layoutRels: string[]) =>
  `<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${GROUP}${titleHolder(slide, "Title")}</p:spTree></p:cSld>` +
  `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
  // (A layout's id is unique among the masters' and layouts' ids, from 2,147,483,648 up.)
  `<p:sldLayoutIdLst>${layoutRels.map((rel, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="${rel}"/>`).join("")}</p:sldLayoutIdLst>` +
  `<p:txStyles><p:titleStyle>${level(1)}</p:titleStyle><p:bodyStyle>${level(1)}</p:bodyStyle><p:otherStyle>${level(1)}</p:otherStyle></p:txStyles></p:sldMaster>`;

const layoutXml = (slide: { width: number; height: number }, layout: (typeof LAYOUTS)[number]) =>
  `<p:sldLayout ${NS} type="${layout.type}" preserve="1"><p:cSld name="${layout.name}"><p:spTree>${GROUP}${layout.type === "titleOnly" ? titleHolder(slide, "Title") : ""}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;

const FONT = '<a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/>';
const FILL = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
const LINE = `<a:ln w="9525">${FILL}</a:ln>`;
const EFFECT = "<a:effectStyle><a:effectLst/></a:effectStyle>";
/** The least a theme must hold: twelve colours, two fonts, and three fills, lines, effects and background fills. */
const THEME =
  `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office"><a:themeElements><a:clrScheme name="Office">` +
  `<a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>` +
  `<a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4>` +
  `<a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme>` +
  `<a:fontScheme name="Office"><a:majorFont>${FONT}</a:majorFont><a:minorFont>${FONT}</a:minorFont></a:fontScheme>` +
  `<a:fmtScheme name="Office"><a:fillStyleLst>${FILL}${FILL}${FILL}</a:fillStyleLst><a:lnStyleLst>${LINE}${LINE}${LINE}</a:lnStyleLst><a:effectStyleLst>${EFFECT}${EFFECT}${EFFECT}</a:effectStyleLst><a:bgFillStyleLst>${FILL}${FILL}${FILL}</a:bgFillStyleLst></a:fmtScheme>` +
  `</a:themeElements></a:theme>`;

export type PptxResult = { bytes: Uint8Array; pictures: number; /** Pages of another size or shape than the slide, scaled to stand whole on it. */ fittedPages: number; /** Bytes of the slide parts before they are packed. */ documentBytes: number };

/** Writes the .pptx. The model's media must hold every picture and backdrop its pages name. */
export function writePptx(doc: DocModel): PptxResult {
  const pkg = new OfficePackage();
  const slide = slideSize(doc);
  const presentation = "ppt/presentation.xml";
  pkg.relate("", REL.officeDocument, presentation);
  const masterRel = pkg.relate(presentation, REL.slideMaster, "slideMasters/slideMaster1.xml");
  pkg.addXml(MASTER, masterXml(slide, LAYOUTS.map((l) => pkg.relate(MASTER, REL.slideLayout, l.path.replace("ppt/", "../")))), CT.slideMaster);
  pkg.relate(MASTER, REL.theme, "../theme/theme1.xml");
  pkg.addXml("ppt/theme/theme1.xml", THEME, CT.theme);
  // The presentation names the theme too, and has its properties part. ISO/IEC 29500-1 §13.3.7: "A
  // package shall contain exactly one Presentation Properties part, and that part shall be the target
  // of an implicit relationship from the Presentation part"; and the least presentation Microsoft's
  // Open XML SDK guide gives ("Structure of a PresentationML document") relates the presentation to
  // its theme as well as its master. The view properties and the table styles are not in that least
  // file (the standard allows a package none of either), so they are not written.
  pkg.relate(presentation, REL.theme, "theme/theme1.xml");
  pkg.relate(presentation, REL.presProps, "presProps.xml");
  pkg.addXml("ppt/presProps.xml", `<p:presentationPr ${NS}/>`, CT.presProps);
  for (const l of LAYOUTS) {
    pkg.addXml(l.path, layoutXml(slide, l), CT.slideLayout);
    pkg.relate(l.path, REL.slideMaster, "../slideMasters/slideMaster1.xml");
  }
  let pictures = 0;
  let fittedPages = 0;
  let documentBytes = 0;
  const ids: string[] = [];
  doc.pages.forEach((source, i) => {
    const name = `slides/slide${i + 1}.xml`;
    const path = `ppt/${name}`;
    const placed = placeOnSlide(source, slide);
    if (placed.fitted) fittedPages++;
    const writer = new Slide(pkg, doc.media, path, placed.dx, placed.dy);
    const made = slideXml(placed.page, writer);
    // The slide is packed now: of a long presentation, only the packed bytes are kept.
    const part = pkg.openXml(path, CT.slide);
    part.write(made.xml);
    part.end();
    documentBytes += part.size;
    pictures += writer.pictures;
    pkg.relate(path, REL.slideLayout, LAYOUTS[made.titled ? 1 : 0].path.replace("ppt/", "../"));
    // (A slide's id is 256 or more, and below the masters' ids.)
    ids.push(`<p:sldId id="${256 + i}" r:id="${pkg.relate(presentation, REL.slide, name)}"/>`);
  });
  pkg.addXml(
    presentation,
    `<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${masterRel}"/></p:sldMasterIdLst>${ids.length ? `<p:sldIdLst>${ids.join("")}</p:sldIdLst>` : ""}` +
      `<p:sldSz cx="${emu(slide.width)}" cy="${emu(slide.height)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    CT.presentation,
  );
  return { bytes: pkg.toBytes(), pictures, fittedPages, documentBytes };
}
