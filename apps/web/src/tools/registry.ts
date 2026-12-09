/**
 * Single source of truth for every BerryPDF tool.
 * The reference product's slug for each tool is in `./refs` (the parity evaluator's, never in a page's code).
 * `runtime`: "client" = processed in the browser, nothing uploaded; "server" = processing worker.
 */
import { DELETE_ZIP, EXTRACT_ZIP, mergedName, mixedName, organizedName, pdfOutputName, splitZipName, zipName } from "../lib/pdf/naming";
import type { ToolIconName } from "./tool-icon-names";

export type ToolCategory =
  | "organize"
  | "edit"
  | "optimize"
  | "security"
  | "convert-from"
  | "convert-to"
  | "scans"
  | "automate";

/** PDF permissions a tool may need (an owner-restricted file can deny them). */
export type Permission = "print" | "modify" | "copy" | "annotate" | "fillForms" | "assemble";

/**
 * What the shared flow (pick files -> options -> run -> result) reads for a
 * tool. See docs/specs/f1-shared-flow.md, "U-9".
 */
export type ToolFlowConfig = {
  /** Page heading, e.g. "Rotate PDF". */
  title: string;
  /** Accepted file types: MIME types and lower-case extensions with the dot. */
  accept: { mime: string[]; extensions: string[] };
  multiFile: boolean;
  maxFiles: number;
  maxFileBytes: number;
  /** Total size of every file in one task. */
  maxTotalBytes: number;
  /** Total pages across every file in one task. */
  maxTotalPages: number;
  defaultView: "pages" | "files";
  /** A file that cannot be opened is still taken (Repair): it shows as one placeholder page. */
  acceptDamaged?: boolean;
  /**
   * The files are not opened in the browser (a server tool's Word document): each is one file tile with
   * no page picture, the files view is the only view and nothing counts pages.
   */
  pageless?: true;
  /**
   * A server tool with nothing to choose before the work (no options): the run starts as soon as a file is
   * accepted, with no press (F14 §1, key checks M5; `lib/jobs/auto-start.ts` has the rules).
   */
  autoStart?: true;
  requiredPermissions: Permission[];
  /** Primary button label, e.g. "Rotate PDF". */
  actionLabel: string;
  /** Progress label, e.g. "Rotating" (shown as "Rotating… 42%"). */
  progressLabel: string;
  optionsDensity: "compact" | "full";
  /**
   * Output file name for these input names (one PDF, or a ZIP for several). Absent when the name
   * depends on the run (F12: the image format, one image or a ZIP), and the job names its own output.
   */
  outputName?: (inputs: string[]) => string;
};

export type Tool = {
  slug: string;
  name: string;
  summary: string;
  category: ToolCategory;
  runtime: "client" | "server";
  status: "planned" | "beta" | "live";
  /** Phosphor Duotone icon name, unique per tool (see scripts/gen-tool-icons.mjs). */
  icon: ToolIconName;
  /** Extra search words that are not in the name or summary. */
  keywords: string[];
  /** Position in the home page's Popular row (1 = first); absent = not popular. */
  popularRank?: number;
  /** Present once the tool runs on the shared flow. */
  flow?: ToolFlowConfig;
  /**
   * Usable and listed (with its Beta badge), but its page is still noindex: kept out of the sitemap,
   * the hero and the header shortcuts until it ships in full (Edit PDF, owner 27 Nov).
   */
  preview?: true;
};

/** Catalogue groups, in display order. */
export const categories: { id: ToolCategory; label: string }[] = [
  { id: "organize", label: "Organize pages" },
  { id: "edit", label: "Edit & sign" },
  { id: "optimize", label: "Optimize" },
  { id: "security", label: "Security" },
  { id: "convert-from", label: "Convert from PDF" },
  { id: "convert-to", label: "Convert to PDF" },
  { id: "scans", label: "Scans" },
  { id: "automate", label: "Automate" },
];

/** The hero's call to action goes here once this tool is usable (spec F2 §3a). */
export const featured = "edit-pdf";

/** Popular row, in its fixed order (spec F2 §3b). */
const popular = [
  "rotate-pdf",
  "edit-pdf",
  "compress-pdf",
  "delete-pdf-pages",
  "merge-pdf",
  "split-pdf",
  "crop-pdf",
  "sign-pdf",
  "pdf-to-word",
  "extract-pdf-pages",
];

/** Search aliases: words people type that are not in the name or summary. */
const keywordsBySlug: Record<string, string[]> = {
  "merge-pdf": ["combine", "join", "append"],
  "extract-pdf-pages": ["select", "pick pages"],
  "delete-pdf-pages": ["remove pages"],
  "rotate-pdf": ["turn", "orientation", "landscape"],
  "organize-pdf": ["reorder", "sort", "arrange"],
  "combine-reorder-pdf": ["merge"],
  "alternate-mix-pdf": ["interleave", "collate"],
  "split-pdf-by-bookmarks": ["outline", "chapters"],
  "split-pdf-by-size": ["file size", "email"],
  "split-pdf-by-text": ["invoices", "statements", "content"],
  "split-pdf-in-half": ["booklet", "two up"],
  "crop-pdf": ["margins", "trim"],
  "resize-pdf": ["page size", "a4", "letter", "scale"],
  "flip-pdf": ["mirror"],
  "n-up-pdf": ["pages per sheet", "imposition"],
  "edit-pdf": ["text", "annotate", "whiteout", "edit"],
  "sign-pdf": ["sign", "signature", "form", "esign"],
  "create-fillable-pdf": ["fillable", "form fields"],
  "watermark-pdf": ["stamp", "logo", "confidential"],
  "add-page-numbers": ["paginate", "numbering"],
  "pdf-header-footer": ["label"],
  "bates-numbering": ["legal", "stamp"],
  "edit-pdf-metadata": ["properties", "title", "author"],
  "pdf-bookmarks": ["outline", "toc", "table of contents"],
  "rename-pdf": ["file name"],
  "remove-pdf-annotations": ["comments", "highlights"],
  "flatten-pdf": ["form fields"],
  "compress-pdf": ["shrink", "reduce", "smaller", "optimize"],
  "grayscale-pdf": ["black and white", "greyscale", "monochrome"],
  "repair-pdf": ["fix", "broken", "corrupt"],
  "protect-pdf": ["encrypt", "password", "lock"],
  "unlock-pdf": ["decrypt", "remove password"],
  "pdf-to-word": ["docx", "doc"],
  "pdf-to-excel": ["xlsx", "spreadsheet", "table"],
  "pdf-to-ppt": ["ppt", "pptx", "slides"],
  "pdf-to-jpg": ["png", "jpeg", "tiff", "picture"],
  "pdf-to-text": ["txt", "extract text"],
  "extract-images": ["pictures", "photos"],
  "jpg-to-pdf": ["jpeg", "png", "photo", "picture"],
  "word-to-pdf": ["docx", "doc"],
  "html-to-pdf": ["url", "website"],
  "ocr-pdf": ["recognize text", "searchable"],
  "deskew-pdf": ["straighten", "tilted"],
  "workflows": ["batch", "automate", "chain"],
};

const MB = 1024 * 1024;
const PDF_ONLY = { mime: ["application/pdf"], extensions: [".pdf"] };
/** PDF plus images (spec F3 §0). TIFF is in: UTIF.js (MIT) was verified as the decoder (§8a decision 9). */
const PDF_AND_IMAGES = {
  mime: ["application/pdf", "image/jpeg", "image/png", "image/gif", "image/bmp", "image/webp", "image/tiff"],
  extensions: [".pdf", ".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp", ".tif", ".tiff"],
};

/** Pictures only (Image to PDF, spec F12 §3). */
const IMAGES_ONLY = { mime: PDF_AND_IMAGES.mime.slice(1), extensions: PDF_AND_IMAGES.extensions.slice(1) };

/** The shared flow's defaults from the F1 spec (no free-tier gate for browser tools; a server tool's limits are the gate's, Q3). */
const clientPdfFlow = (
  slug: string,
  [title, actionLabel, progressLabel, overrides]: FlowEntry,
): ToolFlowConfig => ({
  accept: PDF_ONLY,
  multiFile: true,
  maxFiles: 20,
  maxFileBytes: 100 * MB,
  maxTotalBytes: 500 * MB,
  maxTotalPages: 1000,
  defaultView: "pages",
  requiredPermissions: [],
  optionsDensity: "compact",
  outputName: (inputs) => (inputs.length === 1 ? pdfOutputName(inputs[0]) : zipName(slug)),
  title,
  actionLabel,
  progressLabel,
  ...overrides,
});

/** Usable tools with a page of their own instead of the shared flow, by slug. */
const ownPages: Record<string, { status: Tool["status"]; preview?: true }> = {
  "edit-pdf": { status: "beta", preview: true },
  // Fill & sign (F17): the editor with the tools for filling and signing only.
  "sign-pdf": { status: "beta", preview: true },
};

/** A flow tool as listed below: its labels and what it changes from the shared defaults. */
type FlowEntry = [title: string, actionLabel: string, progressLabel: string, overrides?: Partial<ToolFlowConfig>];

/**
 * A server tool that turns one file into a PDF (F14). The file is not opened in the browser, and it is
 * accepted by its name's extension alone: the worker decides by it, so a file named without one is turned
 * away here, in words.
 */
const serverPdf = (title: string, extensions: string[], megabytes: number, overrides: Partial<ToolFlowConfig> = {}): FlowEntry => [
  title,
  "Convert to PDF",
  "Converting",
  { accept: { mime: [], extensions }, multiFile: false, maxFiles: 1, maxFileBytes: megabytes * MB, maxTotalBytes: megabytes * MB, defaultView: "files", pageless: true, ...overrides },
];

/** A tool that copies content out of the PDF: the file's permissions must allow "copy", and the job names its own output. */
const COPY_OUT: Partial<ToolFlowConfig> = { requiredPermissions: ["copy"], outputName: undefined };

/** A PDF to Office tool (F14 PDF to Office): the three differ in the program's name alone. */
const office = (app: string): FlowEntry => [`PDF to ${app}`, `Convert to ${app}`, "Converting", COPY_OUT];

/** Tools that run on the shared flow, by slug. Every one is in beta. */
const flowEntries: Record<string, FlowEntry> = {
  "rotate-pdf": ["Rotate PDF", "Rotate PDF", "Rotating"],
  "merge-pdf": [
    "Merge PDF", "Merge PDFs", "Merging",
    {
      accept: PDF_AND_IMAGES,
      maxFiles: 50,
      defaultView: "files",
      optionsDensity: "full",
      // Always one PDF, named after the first file in the output (spec F3 §6).
      outputName: (inputs) => mergedName(inputs[0]),
    },
  ],
  // F5 page tools (spec F4/F5 §0d): PDFs and images, 50 files, the F1 size and page caps.
  "organize-pdf": [
    // "Save PDF": the output is one edited copy (spec P-11 #10).
    "Organize PDF", "Save PDF", "Saving",
    { accept: PDF_AND_IMAGES, maxFiles: 50, defaultView: "pages", outputName: (inputs) => organizedName(inputs[0]) },
  ],
  "combine-reorder-pdf": [
    "Combine & reorder PDF pages", "Combine PDF", "Combining",
    { accept: PDF_AND_IMAGES, maxFiles: 50, defaultView: "pages", optionsDensity: "full", outputName: (inputs) => mergedName(inputs[0]) },
  ],
  "alternate-mix-pdf": [
    "Alternate & mix PDF", "Mix PDFs", "Mixing",
    { accept: PDF_AND_IMAGES, maxFiles: 50, defaultView: "files", outputName: (inputs) => mixedName(inputs[0]) },
  ],
  // F4 page tools (spec F4/F5 §0d, §6): PDF only, 20 files, pages view. Split's options fold into one
  // bar row (UI P-3), so it uses the compact dock too; its parts list lives in More options.
  "split-pdf": [
    "Split PDF", "Split PDF", "Splitting",
    // A single part downloads as that PDF (named by the plan); several as `<base>-split.zip` or `berrypdf-split.zip`.
    { outputName: splitZipName },
  ],
  // F7 (spec f7-split-variants.md): Split's workspace with the parts worked out from the bookmarks.
  "split-pdf-by-bookmarks": [
    "Split PDF by bookmarks", "Split PDF", "Splitting",
    { outputName: splitZipName },
  ],
  "split-pdf-by-size": [
    "Split PDF by size", "Split PDF", "Splitting",
    { outputName: splitZipName },
  ],
  // Split's workspace again, with the parts worked out from the text inside one area of the page.
  "split-pdf-by-text": [
    "Split PDF by text", "Split PDF", "Splitting",
    { outputName: splitZipName },
  ],
  "split-pdf-in-half": ["Split PDF pages in half", "Split in half", "Splitting"],
  // F8 (spec f8-page-shape.md): Flip and Resize on the pick-pages flow; Crop and N-up on whole files.
  "crop-pdf": ["Crop PDF", "Crop PDF", "Cropping"],
  "resize-pdf": ["Resize PDF", "Resize PDF", "Resizing"],
  "flip-pdf": ["Flip PDF", "Flip PDF", "Flipping"],
  "n-up-pdf": ["N-up PDF", "Arrange pages", "Arranging"],
  // F9. Stamping tools: settings tools (F25 §4), drawn by the editor's build.
  "add-page-numbers": ["Add page numbers", "Add page numbers", "Numbering"],
  "pdf-header-footer": ["Header and footer", "Add header and footer", "Adding"],
  "bates-numbering": ["Bates numbering", "Add Bates numbers", "Numbering"],
  "watermark-pdf": ["Watermark PDF", "Add watermark", "Watermarking"],
  // F10. Document tools.
  "remove-pdf-annotations": ["Clear annotations", "Clear annotations", "Removing"],
  "flatten-pdf": ["Flatten PDF", "Flatten PDF", "Flattening"],
  // F6 (spec f6-compress.md): pictures are scaled and packed again in the tab; nothing is uploaded.
  "compress-pdf": ["Compress PDF", "Compress", "Compressing"],
  "grayscale-pdf": ["Grayscale PDF", "Convert to grayscale", "Converting"],
  "repair-pdf": ["Repair PDF", "Repair PDF", "Repairing", { defaultView: "files", acceptDamaged: true }],
  // F15 (spec f15-deskew-ocr.md): Deskew measures each page in the tab and turns its content in place.
  "deskew-pdf": ["Deskew PDF", "Straighten", "Straightening"],
  // OCR reads the pages in the tab (Tesseract as WebAssembly, served from this site) and lays the text over them.
  "ocr-pdf": ["OCR PDF", "Read text", "Reading"],
  "pdf-bookmarks": ["Edit PDF bookmarks", "Save bookmarks", "Saving", { multiFile: false, maxFiles: 1 }],
  "rename-pdf": ["Rename PDF by content", "Rename", "Renaming"],
  "edit-pdf-metadata": ["Edit PDF metadata", "Save metadata", "Saving"],
  "extract-pdf-pages": [
    "Extract PDF pages", "Extract pages", "Extracting",
    { outputName: (inputs) => (inputs.length === 1 ? pdfOutputName(inputs[0]) : EXTRACT_ZIP) },
  ],
  "delete-pdf-pages": [
    "Delete PDF pages", "Delete pages", "Deleting",
    { outputName: (inputs) => (inputs.length === 1 ? pdfOutputName(inputs[0]) : DELETE_ZIP) },
  ],
  // F12 (spec f12-image-text-tools.md): the job names its output (lib/pdf/page-images, page-text; Image to PDF
  // uses the first image's name), so these flows carry no outputName.
  "pdf-to-jpg": [
    "PDF to JPG", "Convert to JPG", "Converting",
    { outputName: undefined },
  ],
  // F11. Protect.
  "protect-pdf": ["Protect PDF", "Protect PDF", "Protecting"],
  "unlock-pdf": ["Unlock PDF", "Unlock PDF", "Unlocking"],
  "extract-images": ["Extract images", "Extract images", "Extracting", COPY_OUT],
  // Image to PDF: Organize's workspace for pictures only; the PDF is named after the first image.
  "jpg-to-pdf": [
    "JPG to PDF", "Convert to PDF", "Converting",
    { accept: IMAGES_ONLY, maxFiles: 50, defaultView: "pages", optionsDensity: "full", outputName: undefined },
  ],
  // F14 (specs f14-word-to-pdf.md, f14-html-to-pdf.md): the server tools. One file goes up, the worker
  // converts it and `<name>.pdf` comes back (the job names it; the flow's default output name is the same).
  "word-to-pdf": serverPdf("Word to PDF", [".docx", ".doc", ".odt", ".rtf"], 100, { autoStart: true }),
  "html-to-pdf": serverPdf("HTML to PDF", [".html", ".htm"], 10, { optionsDensity: "full" }),
  // PDF to text: one .txt per PDF, read in the browser; "copy" must be allowed by the file's permissions.
  "pdf-to-text": ["PDF to text", "Extract text", "Reading", COPY_OUT],
  // F14 (spec f14-pdf-to-office.md): an Office file per PDF, written in the browser by our own converters (lib/office).
  "pdf-to-word": office("Word"),
  "pdf-to-excel": office("Excel"),
  "pdf-to-ppt": office("PowerPoint"),
};

const flows: Record<string, { status: Tool["status"]; flow: ToolFlowConfig }> = Object.fromEntries(
  Object.entries(flowEntries).map(([slug, entry]) => [slug, { status: "beta", flow: clientPdfFlow(slug, entry) }]),
);

const t = (
  slug: string,
  name: string,
  summary: string,
  category: ToolCategory,
  icon: ToolIconName,
  runtime: Tool["runtime"] = "client",
): Tool => {
  const rank = popular.indexOf(slug);
  return {
    slug,
    name,
    summary,
    category,
    runtime,
    icon,
    keywords: keywordsBySlug[slug] ?? [],
    ...(rank >= 0 ? { popularRank: rank + 1 } : {}),
    ...(flows[slug] ?? ownPages[slug] ?? { status: "planned" }),
  };
};

/** A tool the processing worker runs: its file is uploaded. Every other tool runs in the browser. */
const onServer = (...row: [string, string, string, ToolCategory, ToolIconName]): Tool => t(...row, "server");

export const tools: Tool[] = [
  t("merge-pdf", "Merge", "Join PDFs and images into a single document", "organize", "arrows-merge"),
  t("split-pdf", "Split", "Break a PDF into parts by page ranges", "organize", "arrows-split"),
  t("extract-pdf-pages", "Extract pages", "Keep only the pages you pick", "organize", "export"),
  t("delete-pdf-pages", "Delete pages", "Remove unwanted pages", "organize", "file-minus"),
  t("rotate-pdf", "Rotate", "Turn pages and save the rotation", "organize", "arrow-clockwise"),
  t("organize-pdf", "Organize", "Reorder, duplicate and remove pages visually", "organize", "squares-four"),
  t("combine-reorder-pdf", "Combine & reorder", "Mix pages from several files in any order", "organize", "cards"),
  t("alternate-mix-pdf", "Alternate & mix", "Interleave pages from two or more files", "organize", "shuffle"),
  t("split-pdf-by-bookmarks", "Split by bookmarks", "One file per chapter, using the outline", "organize", "bookmark-simple"),
  t("split-pdf-by-size", "Split by size", "Parts no bigger than a target size", "organize", "ruler"),
  t("split-pdf-by-text", "Split by text", "Start a new file when page text changes", "organize", "text-columns"),
  t("split-pdf-in-half", "Split in half", "Cut two-page scans into single pages", "organize", "columns"),
  t("crop-pdf", "Crop", "Trim margins or set a new page box", "edit", "crop"),
  t("resize-pdf", "Resize", "Change page size or add margins", "edit", "arrows-out"),
  t("flip-pdf", "Flip", "Mirror pages horizontally or vertically", "edit", "flip-horizontal"),
  t("n-up-pdf", "N-up", "Print several pages per sheet", "edit", "grid-four"),
  t("edit-pdf", "Edit PDF", "Add and change text, images, shapes and links", "edit", "pencil-simple-line"),
  t("sign-pdf", "Fill & sign", "Fill in forms and add your signature", "edit", "signature"),
  t("create-fillable-pdf", "Create forms", "Make any PDF fillable", "edit", "textbox"),
  t("watermark-pdf", "Watermark", "Stamp text or an image on pages", "edit", "stamp"),
  t("add-page-numbers", "Page numbers", "Number your pages", "edit", "list-numbers"),
  t("pdf-header-footer", "Header & footer", "Add labels to the top or bottom of pages", "edit", "rows"),
  t("bates-numbering", "Bates numbering", "Stamp legal Bates numbers across many files", "edit", "hash"),
  t("edit-pdf-metadata", "Edit metadata", "Change title, author, keywords and more", "edit", "tag"),
  t("pdf-bookmarks", "Bookmarks", "Create or edit the document outline", "edit", "bookmarks"),
  t("rename-pdf", "Rename by content", "Name files using text found inside them", "edit", "text-aa"),
  t("remove-pdf-annotations", "Clear annotations", "Remove highlights, comments and markup", "edit", "eraser"),
  t("flatten-pdf", "Flatten", "Lock form fields and annotations into the page", "edit", "stack-simple"),
  t("compress-pdf", "Compress", "Make your PDF smaller", "optimize", "arrows-in"),
  t("grayscale-pdf", "Grayscale", "Convert colors to shades of gray", "optimize", "circle-half"),
  t("repair-pdf", "Repair", "Recover content from a damaged file", "optimize", "wrench"),
  t("protect-pdf", "Protect", "Add a password and permissions", "security", "lock"),
  t("unlock-pdf", "Unlock", "Remove passwords and restrictions", "security", "lock-open"),
  t("pdf-to-word", "PDF to Word", "Editable .docx from your PDF", "convert-from", "file-doc"),
  t("pdf-to-excel", "PDF to Excel", "Pull tables into .xlsx or CSV", "convert-from", "file-xls"),
  t("pdf-to-ppt", "PDF to PowerPoint", "Slides from your PDF pages", "convert-from", "file-ppt"),
  t("pdf-to-jpg", "PDF to image", "Pages as JPG, PNG or TIFF", "convert-from", "image"),
  t("pdf-to-text", "PDF to text", "Copy out all the text", "convert-from", "file-txt"),
  t("extract-images", "Extract images", "Save every embedded image", "convert-from", "images"),
  t("jpg-to-pdf", "Image to PDF", "Turn JPG, PNG and other images into a PDF", "convert-to", "file-image"),
  onServer("word-to-pdf", "Word to PDF", "Convert Word documents to PDF", "convert-to", "file-pdf"),
  onServer("html-to-pdf", "HTML to PDF", "Convert a web page or an HTML file to PDF", "convert-to", "globe"),
  t("ocr-pdf", "OCR", "Make scanned PDFs searchable", "scans", "scan"),
  t("deskew-pdf", "Deskew", "Straighten tilted scans", "scans", "angle"),
  t("workflows", "Workflows", "Chain tools and run them in one go", "automate", "flow-arrow"),
];

export const toolBySlug = (slug: string) => tools.find((x) => x.slug === slug);

/** "Usable" = the tool page works (status beta or live). */
export const isUsable = (tool: Pick<Tool, "status">) => tool.status !== "planned";

/** Popular tools: usable first, then planned, each part in the fixed popular order. */
export function popularTools(list: readonly Tool[] = tools): Tool[] {
  const ranked = list.filter((x) => x.popularRank !== undefined).sort((a, b) => a.popularRank! - b.popularRank!);
  return [...ranked.filter(isUsable), ...ranked.filter((x) => !isUsable(x))];
}

/** Header shortcuts: up to `max` usable tools (no previews), popular order first, then registry order. */
export function shortcutTools(max = 5, list: readonly Tool[] = tools): Tool[] {
  const usable = list.filter((x) => isUsable(x) && !x.preview);
  const ranked = usable.filter((x) => x.popularRank !== undefined).sort((a, b) => a.popularRank! - b.popularRank!);
  return [...ranked, ...usable.filter((x) => x.popularRank === undefined)].slice(0, max);
}

/** A tool that is known to run on the shared flow. */
export type FlowTool = Tool & { flow: ToolFlowConfig };

export function flowTool(slug: string): FlowTool {
  const tool = toolBySlug(slug);
  if (!tool?.flow) throw new Error(`Tool ${slug} does not run on the shared flow`);
  return tool as FlowTool;
}

/**
 * Tools that can continue from an output of this MIME type: browser tools that
 * are not planned and accept it (spec U-9).
 */
export function continueTargets(outputType: string): FlowTool[] {
  return tools.filter(
    (t): t is FlowTool => t.runtime === "client" && t.status !== "planned" && !!t.flow && t.flow.accept.mime.includes(outputType),
  );
}
