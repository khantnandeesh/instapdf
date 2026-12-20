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


export const STATEMENT_HEAD = ["Date", "Reference", "Details", "Amount"];
const STATEMENT_X = [56.7, 127.6, 226.8, 420];
const STATEMENT_DETAILS = ["Rent", "Card payment", "Salary", "Transfer in", "Standing order", "Utility bill", "Cash machine"];
/** A page of a statement: running lines at the top, the header row in bold, `rows` rows of four columns with no rules (the amount to the right), 17 pt apart. */
export function statement(n: number, rows: number, extra: TextLine[] = []): PageModel {
  const lines = [line("Account statement", 56.7, 56.7, { size: 14, bold: true }), line(`Page ${n} of 3`, 492.5, 56.7, { size: 9 })];
  STATEMENT_HEAD.forEach((t, c) => lines.push(line(t, STATEMENT_X[c], 107.7, { size: 9, bold: true, paragraph: 1 + c })));
  for (let r = 0; r < rows; r++) {
    const y = 124.7 + 17 * r;
    const id = 100 * n + r;
    // (No row says on every page what it says on the others, or counts with the pages: such a line at the foot of a page would be a running line.)
    lines.push(line(`${10 + ((r + 5 * n) % 18)}/01/2026`, STATEMENT_X[0], y, { size: 9 }), line(`0187973${id}`, STATEMENT_X[1], y, { size: 9 }), line(STATEMENT_DETAILS[(r + 3 * n) % 7], STATEMENT_X[2], y, { size: 9 }));
    const amount = line(`${id}.50`, 0, y, { size: 9 });
    const dx = 480 - amount.box.x1;
    lines.push({ ...amount, box: { ...amount.box, x0: dx, x1: 480 }, origin: [dx, y], words: amount.words.map((w) => ({ ...w, x0: w.x0 + dx, x1: w.x1 + dx })) });
  }
  return page([...lines, ...extra]);
}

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
  /**
   * A run's properties as a reader resolves them: those of the character style the run names
   * (exact layout keeps a run's font, size, weight, slant and colour there, written once in
   * styles.xml), then the run's own.
   */
  let styles: Map<string, XmlNode> | undefined;
  const runProps = (run: XmlNode): XmlNode => {
    styles ??= new Map(findAll(xml("word/styles.xml"), "w:style").filter((s) => s.attrs["w:type"] === "character").map((s) => [s.attrs["w:styleId"], child(s, "w:rPr")!]));
    const own = child(run, "w:rPr");
    const named = child(own, "w:rStyle")?.attrs["w:val"];
    if (named !== undefined && !styles.has(named)) throw new Error(`The run names the character style ${named}, which styles.xml does not define`);
    return { name: "w:rPr", attrs: {}, children: [...(named !== undefined ? styles.get(named)!.children : []), ...(own?.children ?? [])] };
  };
  return { parts, xml, document, body, bodyChildren, textOf, skip, runProps, raw: (path: string) => strFromU8(parts[path]) };
}

export function child(node: XmlNode | undefined, name: string): XmlNode | undefined {
  return node?.children.find((c): c is XmlNode => typeof c !== "string" && c.name === name);
}

const root = new URL("../../../../../", import.meta.url);
/** A fixture PDF: one of this folder's (`fixtures/<name>.pdf`) or a repo path. */
export const fixture = (name: string) => new Uint8Array(readFileSync(name.includes("/") ? new URL(name, root) : new URL(`./fixtures/${name}.pdf`, import.meta.url)));

/**
 * The order the schema (ECMA-376 Part 1, wml.xsd and dml-wordprocessingDrawing.xsd) gives the
 * children of the elements the writer fills in. Word refuses a part, or drops a property, where
 * LibreOffice reads it in any order, and Word cannot be run here: every part of every fixture's
 * output is held against these lists (schema-order.test.ts). A child that is in no list is an
 * error too, so a new property cannot be written without its place being looked up.
 */
export const SCHEMA_ORDER: Record<string, readonly string[]> = {
  // CT_PPr: CT_PPrBase, then the mark's run properties, the section's properties, the change mark.
  "w:pPr": [
    "w:pStyle", "w:keepNext", "w:keepLines", "w:pageBreakBefore", "w:framePr", "w:widowControl", "w:numPr", "w:suppressLineNumbers", "w:pBdr", "w:shd", "w:tabs",
    "w:suppressAutoHyphens", "w:kinsoku", "w:wordWrap", "w:overflowPunct", "w:topLinePunct", "w:autoSpaceDE", "w:autoSpaceDN", "w:bidi", "w:adjustRightInd", "w:snapToGrid",
    "w:spacing", "w:ind", "w:contextualSpacing", "w:mirrorIndents", "w:suppressOverlap", "w:jc", "w:textDirection", "w:textAlignment", "w:textboxTightWrap", "w:outlineLvl",
    "w:divId", "w:cnfStyle", "w:rPr", "w:sectPr", "w:pPrChange",
  ],
  // CT_RPr (EG_RPrBase in the order Word writes it, which the first edition of the schema fixed as a sequence).
  "w:rPr": [
    "w:rStyle", "w:rFonts", "w:b", "w:bCs", "w:i", "w:iCs", "w:caps", "w:smallCaps", "w:strike", "w:dstrike", "w:outline", "w:shadow", "w:emboss", "w:imprint", "w:noProof",
    "w:snapToGrid", "w:vanish", "w:webHidden", "w:color", "w:spacing", "w:w", "w:kern", "w:position", "w:sz", "w:szCs", "w:highlight", "w:u", "w:effect", "w:bdr", "w:shd",
    "w:fitText", "w:vertAlign", "w:rtl", "w:cs", "w:em", "w:lang", "w:eastAsianLayout", "w:specVanish", "w:oMath", "w:rPrChange",
  ],
  // CT_SectPr.
  "w:sectPr": [
    "w:headerReference", "w:footerReference", "w:footnotePr", "w:endnotePr", "w:type", "w:pgSz", "w:pgMar", "w:paperSrc", "w:pgBorders", "w:lnNumType", "w:pgNumType", "w:cols",
    "w:formProt", "w:vAlign", "w:noEndnote", "w:titlePg", "w:textDirection", "w:bidi", "w:rtlGutter", "w:docGrid", "w:printerSettings", "w:sectPrChange",
  ],
  // CT_TblPr.
  "w:tblPr": [
    "w:tblStyle", "w:tblpPr", "w:tblOverlap", "w:bidiVisual", "w:tblStyleRowBandSize", "w:tblStyleColBandSize", "w:tblW", "w:jc", "w:tblCellSpacing", "w:tblInd", "w:tblBorders",
    "w:shd", "w:tblLayout", "w:tblCellMar", "w:tblLook", "w:tblCaption", "w:tblDescription", "w:tblPrChange",
  ],
  // CT_TcPr.
  "w:tcPr": ["w:cnfStyle", "w:tcW", "w:gridSpan", "w:hMerge", "w:vMerge", "w:tcBorders", "w:shd", "w:noWrap", "w:tcMar", "w:textDirection", "w:tcFitText", "w:vAlign", "w:hideMark", "w:headers", "w:cellIns", "w:cellDel", "w:cellMerge", "w:tcPrChange"],
  // What sits inside them and beside them, and is a sequence too.
  "w:tblBorders": ["w:top", "w:left", "w:start", "w:bottom", "w:right", "w:end", "w:insideH", "w:insideV"],
  "w:tblCellMar": ["w:top", "w:left", "w:start", "w:bottom", "w:right", "w:end"],
  "w:tbl": ["w:tblPr", "w:tblGrid", "w:tr"],
  "w:tr": ["w:tblPrEx", "w:trPr", "w:tc"],
  "w:tc": ["w:tcPr", "w:p", "w:tbl"],
  "w:numPr": ["w:ilvl", "w:numId"],
  "w:style": ["w:name", "w:aliases", "w:basedOn", "w:next", "w:link", "w:autoRedefine", "w:hidden", "w:uiPriority", "w:semiHidden", "w:unhideWhenUsed", "w:qFormat", "w:locked", "w:personal", "w:personalCompose", "w:personalReply", "w:rsid", "w:pPr", "w:rPr", "w:tblPr", "w:trPr", "w:tcPr", "w:tblStylePr"],
  "w:styles": ["w:docDefaults", "w:latentStyles", "w:style"],
  "w:docDefaults": ["w:rPrDefault", "w:pPrDefault"],
  "w:lvl": ["w:start", "w:numFmt", "w:lvlRestart", "w:pStyle", "w:isLgl", "w:suff", "w:lvlText", "w:lvlPicBulletId", "w:legacy", "w:lvlJc", "w:pPr", "w:rPr"],
  "w:abstractNum": ["w:nsid", "w:multiLevelType", "w:tmpl", "w:name", "w:styleLink", "w:numStyleLink", "w:lvl"],
  "w:numbering": ["w:numPicBullet", "w:abstractNum", "w:num", "w:numIdMacAtCleanup"],
  // CT_Anchor and CT_Inline (wordprocessingDrawing), and the text box shape (wordprocessingShape).
  "wp:anchor": ["wp:simplePos", "wp:positionH", "wp:positionV", "wp:extent", "wp:effectExtent", "wp:wrapNone", "wp:wrapSquare", "wp:wrapTight", "wp:wrapThrough", "wp:wrapTopAndBottom", "wp:docPr", "wp:cNvGraphicFramePr", "a:graphic"],
  "wp:inline": ["wp:extent", "wp:effectExtent", "wp:docPr", "wp:cNvGraphicFramePr", "a:graphic"],
  "wps:wsp": ["wps:cNvPr", "wps:cNvSpPr", "wps:cNvCnPr", "wps:spPr", "wps:style", "wps:extLst", "wps:txbx", "wps:linkedTxbx", "wps:bodyPr"],
  "wps:spPr": ["a:xfrm", "a:custGeom", "a:prstGeom", "a:noFill", "a:solidFill", "a:gradFill", "a:blipFill", "a:pattFill", "a:grpFill", "a:ln", "a:effectLst", "a:effectDag", "a:scene3d", "a:sp3d", "a:extLst"],
  "pic:pic": ["pic:nvPicPr", "pic:blipFill", "pic:spPr"],
  "mc:AlternateContent": ["mc:Choice", "mc:Fallback"],
  // PresentationML (pml.xsd) and the DrawingML text and shapes a slide is made of (dml-main.xsd). "a|b": a choice that may repeat, in any order.
  "p:presentation": ["p:sldMasterIdLst", "p:notesMasterIdLst", "p:handoutMasterIdLst", "p:sldIdLst", "p:sldSz", "p:notesSz", "p:smartTags", "p:embeddedFontLst", "p:custShowLst", "p:photoAlbum", "p:custDataLst", "p:kinsoku", "p:defaultTextStyle", "p:modifyVerifier", "p:extLst"],
  "p:sld": ["p:cSld", "p:clrMapOvr", "p:transition", "p:timing", "p:extLst"],
  "p:sldLayout": ["p:cSld", "p:clrMapOvr", "p:transition", "p:timing", "p:hf", "p:extLst"],
  "p:sldMaster": ["p:cSld", "p:clrMap", "p:sldLayoutIdLst", "p:transition", "p:timing", "p:hf", "p:txStyles", "p:extLst"],
  "p:cSld": ["p:bg", "p:spTree", "p:custDataLst", "p:controls", "p:extLst"],
  "p:spTree": ["p:nvGrpSpPr", "p:grpSpPr", "p:sp|p:grpSp|p:graphicFrame|p:cxnSp|p:pic|p:contentPart", "p:extLst"],
  "p:sp": ["p:nvSpPr", "p:spPr", "p:style", "p:txBody", "p:extLst"],
  "p:pic": ["p:nvPicPr", "p:blipFill", "p:spPr", "p:style", "p:extLst"],
  "p:nvSpPr": ["p:cNvPr", "p:cNvSpPr", "p:nvPr"],
  "p:nvPicPr": ["p:cNvPr", "p:cNvPicPr", "p:nvPr"],
  "p:nvGrpSpPr": ["p:cNvPr", "p:cNvGrpSpPr", "p:nvPr"],
  "p:spPr": ["a:xfrm", "a:custGeom", "a:prstGeom", "a:noFill", "a:solidFill", "a:gradFill", "a:blipFill", "a:pattFill", "a:grpFill", "a:ln", "a:effectLst", "a:effectDag", "a:scene3d", "a:sp3d", "a:extLst"],
  "p:grpSpPr": ["a:xfrm", "a:noFill", "a:solidFill", "a:gradFill", "a:blipFill", "a:pattFill", "a:grpFill", "a:effectLst", "a:effectDag", "a:scene3d", "a:extLst"],
  "p:blipFill": ["a:blip", "a:srcRect", "a:tile", "a:stretch"],
  "p:bgPr": ["a:noFill", "a:solidFill", "a:gradFill", "a:blipFill", "a:pattFill", "a:grpFill", "a:effectLst", "a:effectDag", "a:extLst"],
  "p:txBody": ["a:bodyPr", "a:lstStyle", "a:p"],
  "p:txStyles": ["p:titleStyle", "p:bodyStyle", "p:otherStyle", "p:extLst"],
  "a:xfrm": ["a:off", "a:ext", "a:chOff", "a:chExt"],
  "a:bodyPr": ["a:prstTxWarp", "a:noAutofit", "a:normAutofit", "a:spAutoFit", "a:scene3d", "a:sp3d", "a:flatTx", "a:extLst"],
  "a:p": ["a:pPr", "a:r|a:br|a:fld", "a:endParaRPr"],
  "a:r": ["a:rPr", "a:t"],
  "a:br": ["a:rPr"],
  ...Object.fromEntries(
    ["a:pPr", "a:lvl1pPr"].map((name) => [name, ["a:lnSpc", "a:spcBef", "a:spcAft", "a:buClrTx", "a:buClr", "a:buSzTx", "a:buSzPct", "a:buSzPts", "a:buFontTx", "a:buFont", "a:buNone", "a:buAutoNum", "a:buChar", "a:buBlip", "a:tabLst", "a:defRPr", "a:extLst"]]),
  ),
  ...Object.fromEntries(
    ["a:rPr", "a:endParaRPr", "a:defRPr"].map((name) => [
      name,
      ["a:ln", "a:noFill", "a:solidFill", "a:gradFill", "a:blipFill", "a:pattFill", "a:grpFill", "a:effectLst", "a:effectDag", "a:highlight", "a:uLnTx", "a:uLn", "a:uFillTx", "a:uFill", "a:latin", "a:ea", "a:cs", "a:sym", "a:hlinkClick", "a:hlinkMouseOver", "a:rtl", "a:extLst"],
    ]),
  ),
  "a:theme": ["a:themeElements", "a:objectDefaults", "a:extraClrSchemeLst", "a:custClrLst", "a:extLst"],
  "a:themeElements": ["a:clrScheme", "a:fontScheme", "a:fmtScheme", "a:extLst"],
  "a:clrScheme": ["a:dk1", "a:lt1", "a:dk2", "a:lt2", "a:accent1", "a:accent2", "a:accent3", "a:accent4", "a:accent5", "a:accent6", "a:hlink", "a:folHlink", "a:extLst"],
  "a:fontScheme": ["a:majorFont", "a:minorFont", "a:extLst"],
  "a:fmtScheme": ["a:fillStyleLst", "a:lnStyleLst", "a:effectStyleLst", "a:bgFillStyleLst"],
  "a:majorFont": ["a:latin", "a:ea", "a:cs", "a:font", "a:extLst"],
  "a:minorFont": ["a:latin", "a:ea", "a:cs", "a:font", "a:extLst"],
};
/** Elements a parent may hold more than one of. */
const REPEATED = new Set(["w:tr", "w:tc", "w:p", "w:tbl", "w:style", "w:lvl", "w:abstractNum", "w:num", "w:headerReference", "w:footerReference", "mc:Choice", "a:p"]);

/**
 * Where a part's elements break the schema's order: a child before one the schema puts ahead of it,
 * a child given twice, or one the list for its parent does not know. Every element of the tree is
 * looked at, the VML fallbacks too. Empty when the part is in order.
 */
export function orderErrors(root: XmlNode, path = "", orders: Record<string, readonly string[]> = SCHEMA_ORDER, repeated: ReadonlySet<string> = REPEATED): string[] {
  const out: string[] = [];
  const here = `${path}/${root.name}`;
  const order = orders[root.name];
  const children = root.children.filter((c): c is XmlNode => typeof c !== "string");
  if (order) {
    let last = -1;
    let lastName = "";
    for (const c of children) {
      const at = order.findIndex((o) => o === c.name || (o.includes("|") && o.split("|").includes(c.name)));
      if (at < 0) out.push(`${here}: <${c.name}> has no place in <${root.name}>`);
      else if (at < last) out.push(`${here}: <${c.name}> comes after <${lastName}>, the schema puts it before`);
      else if (at === last && !repeated.has(c.name) && !order[at].includes("|")) out.push(`${here}: <${c.name}> is given twice`);
      if (at >= last) {
        last = at;
        lastName = c.name;
      }
    }
  }
  for (const c of children) out.push(...orderErrors(c, here, orders, repeated));
  return out;
}

/**
 * A one-page PDF (A4, Helvetica as /F1, not embedded) that draws `content`, a content stream written
 * out in the test: what the page draws is there to be read ("BT /F1 12 Tf 70 Tz 72 760 Td (1100) Tj ET").
 */
export function tinyPdf(content: string, /** A form the page can draw with `/X1 Do`; the page then also has Helvetica-Bold as /F2. */ form?: string): Uint8Array {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R${form === undefined ? "" : " /F2 6 0 R"} >>${form === undefined ? "" : " /XObject << /X1 7 0 R >>"} >> /Contents 4 0 R >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    ...(form === undefined ? [] : ["<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>", `<< /Type /XObject /Subtype /Form /BBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Length ${form.length} >>\nstream\n${form}\nendstream`]),
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(out, (ch) => ch.charCodeAt(0));
}
