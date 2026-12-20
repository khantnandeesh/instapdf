/**
 * Search metadata per tool (docs/seo/strategy.md, docs/seo/keyword-plan.md). Our own wording.
 *
 * - `title`: the primary keyword first, ≤ 50 characters; the page title is `${title} | BerryPDF`
 *   (≤ 60, so Google shows it whole).
 * - `description`: 110–155 characters, the primary keyword in the first sentence, then the
 *   reason to pick us. Browser tools say files are not uploaded (true: the CSP blocks it);
 *   server tools say files are deleted after 2 hours (true: the bucket lifecycle).
 * - `keyword`: the head term the page targets; `also`: secondary terms for the content block.
 * - Never claim "no limits": browser tools have size limits. Never use competitor names here.
 *
 * Tool-page content (how-to steps and FAQ) lives in `seoContent` and is required before a tool
 * ships (docs/process/workflow.md, SEO checklist). Facts in it must match the tool's behaviour.
 */
import { addressPrivacy, pagesLoadFrom } from "@/components/legal/facts";

export type ToolSeo = {
  keyword: string;
  title: string;
  description: string;
  also: string[];
};

export type ToolSeoContent = {
  /** Opening paragraph of the guide, 45–80 words: what the tool does and when it helps, with the primary keyword once. */
  lead: string;
  /** Heading over the lead and features (an h2, ≤ 60 characters, with the primary keyword). */
  featuresTitle: string;
  /** Exactly 4 real capabilities of this tool (h3 ≤ 45 characters, text 25–55 words). Also the WebApplication featureList. */
  features: { title: string; text: string }[];
  /** Heading of the how-to, e.g. "How to rotate a PDF". */
  howTo: string;
  /** Visible how-to steps (also HowTo structured data). 3–5 short steps. */
  steps: { name: string; text: string }[];
  /** Visible FAQ (also FAQPage structured data). 6–8 real questions people search. */
  faq: { q: string; a: string }[];
  /** Related tool slugs for internal links, most related first (3–6). */
  related: string[];
};

const privateNote = "Runs in your browser, nothing is uploaded.";
const serverNote = "Files are deleted from our servers after 2 hours.";

export const toolSeo: Record<string, ToolSeo> = {
  "merge-pdf": {
    keyword: "merge pdf",
    title: "Merge PDF: Combine PDF Files Free, No Upload",
    description: `Merge PDF files and images into one document in seconds. Free, no sign-up, no watermark. ${privateNote}`,
    also: ["combine pdf", "join pdf", "pdf merger", "combine pdf files into one"],
  },
  "split-pdf": {
    keyword: "split pdf",
    title: "Split PDF: Separate PDF Pages Free, No Upload",
    description: `Split a PDF into several files by page ranges or every page. Free, no sign-up, no watermark. ${privateNote}`,
    also: ["pdf splitter", "separate pdf pages", "split pdf into multiple files"],
  },
  "extract-pdf-pages": {
    keyword: "extract pages from pdf",
    title: "Extract Pages from PDF Online Free, No Upload",
    description: `Extract pages from a PDF and save them as a new file. Pick pages visually or by range. Free, no sign-up. ${privateNote}`,
    also: ["extract pdf pages", "save pages of pdf", "pdf page extractor"],
  },
  "delete-pdf-pages": {
    keyword: "delete pages from pdf",
    title: "Delete Pages from PDF Online Free, No Upload",
    description: `Delete pages from a PDF in a few clicks and keep the rest exactly as they were. Free, no sign-up. ${privateNote}`,
    also: ["remove pages from pdf", "delete pdf pages", "remove page from pdf"],
  },
  "rotate-pdf": {
    keyword: "rotate pdf",
    title: "Rotate PDF: Turn Pages and Save Free, No Upload",
    description: `Rotate PDF pages and save them for good. Turn all, odd, even or single pages with no quality loss. Free. ${privateNote}`,
    also: ["rotate pdf pages", "rotate pdf and save", "turn pdf pages", "rotate pdf online"],
  },
  "organize-pdf": {
    keyword: "organize pdf",
    title: "Organize PDF: Reorder Pages Free, No Upload",
    description: `Organize PDF pages: drag to reorder, rotate, duplicate or delete them, then save. Free, no sign-up. ${privateNote}`,
    also: ["rearrange pdf pages", "reorder pdf pages", "sort pdf pages"],
  },
  "combine-reorder-pdf": {
    keyword: "combine and reorder pdf",
    title: "Combine and Reorder PDF Pages Free, No Upload",
    description: `Combine and reorder pages from several PDFs on one board, in any order you like. Free, no sign-up, no watermark. ${privateNote}`,
    also: ["visually combine pdf", "mix pdf pages", "merge pdf pages in any order"],
  },
  "alternate-mix-pdf": {
    keyword: "alternate pdf pages",
    title: "Alternate and Mix PDF Pages Free, No Upload",
    description: `Alternate pages from two or more PDFs, such as front and back scans, into one file. Free, no sign-up. ${privateNote}`,
    also: ["interleave pdf", "collate pdf", "merge odd and even pages"],
  },
  "split-pdf-by-bookmarks": {
    keyword: "split pdf by bookmarks",
    title: "Split PDF by Bookmarks or Chapters Free",
    description: `Split a PDF by bookmarks into one file per chapter or section, named after the outline. Free. ${privateNote}`,
    also: ["split pdf by chapters", "split pdf by outline"],
  },
  "split-pdf-by-size": {
    keyword: "split pdf by size",
    title: "Split PDF by File Size Online Free, No Upload",
    description: `Split a large PDF into parts no bigger than the size you set, ready to email or upload. Free. ${privateNote}`,
    also: ["split large pdf", "split pdf for email", "reduce pdf size by splitting"],
  },
  "split-pdf-by-text": {
    keyword: "split pdf by text",
    title: "Split PDF by Text Content Free, No Upload",
    description: `Split a PDF whenever chosen text changes on the page, such as an invoice number or a name. Free. ${privateNote}`,
    also: ["split pdf by keyword", "split pdf by content"],
  },
  "split-pdf-in-half": {
    keyword: "split pdf pages in half",
    title: "Split PDF Pages in Half Online Free, No Upload",
    description: `Split PDF pages in half: cut double-page scans down the middle into single pages. Free, no sign-up. ${privateNote}`,
    also: ["split scanned pages", "cut pdf page in half", "split two page pdf"],
  },
  "crop-pdf": {
    keyword: "crop pdf",
    title: "Crop PDF: Trim Margins Online Free, No Upload",
    description: `Crop PDF pages to trim white margins or select an area, on one page or all of them. Free, no sign-up. ${privateNote}`,
    also: ["trim pdf margins", "crop pdf pages", "pdf cropper"],
  },
  "resize-pdf": {
    keyword: "resize pdf",
    title: "Resize PDF Pages: A4, Letter and More Free",
    description: `Resize PDF pages to A4, Letter or any size, or add margins around them. Free, no sign-up. ${privateNote}`,
    also: ["change pdf page size", "pdf to a4", "scale pdf"],
  },
  "flip-pdf": {
    keyword: "flip pdf",
    title: "Flip PDF Pages Horizontally or Vertically",
    description: `Flip PDF pages horizontally or vertically to mirror them, on all pages or a few. Free, no sign-up. ${privateNote}`,
    also: ["mirror pdf", "flip pdf horizontally", "mirror pdf pages"],
  },
  "n-up-pdf": {
    keyword: "n-up pdf",
    title: "N-up PDF: Several Pages per Sheet Free, No Upload",
    description: `Put 2, 4 or more PDF pages on each sheet to save paper when printing. Free, no sign-up. ${privateNote}`,
    also: ["multiple pages per sheet pdf", "2 pages per sheet pdf", "pdf imposition"],
  },
  "edit-pdf": {
    keyword: "pdf editor",
    title: "Free PDF Editor Online: Edit PDF Text, No Upload",
    description: `Free online PDF editor: change existing text, add text, images, shapes and links, and sign. No watermark. ${privateNote}`,
    also: ["edit pdf", "edit pdf text", "online pdf editor", "add text to pdf", "write on pdf"],
  },
  "sign-pdf": {
    keyword: "sign pdf",
    title: "Sign PDF Online Free: Fill and Sign Forms",
    description: `Sign PDF documents and fill in forms online for free. Draw, type or upload your signature. No sign-up. ${privateNote}`,
    also: ["fill and sign pdf", "electronic signature", "fill pdf form", "esign pdf"],
  },
  "create-fillable-pdf": {
    keyword: "create fillable pdf",
    title: "Create Fillable PDF Forms Online Free",
    description: `Create a fillable PDF form from any PDF: add text fields, checkboxes, dropdowns and signature boxes. ${privateNote}`,
    also: ["pdf form creator", "make pdf fillable", "add form fields to pdf"],
  },
  "watermark-pdf": {
    keyword: "watermark pdf",
    title: "Add Watermark to PDF Online Free, No Upload",
    description: `Add a text or image watermark to PDF pages and set its position, size and opacity. Free, no sign-up. ${privateNote}`,
    also: ["add watermark to pdf", "pdf stamp", "confidential watermark pdf"],
  },
  "add-page-numbers": {
    keyword: "add page numbers to pdf",
    title: "Add Page Numbers to PDF Online Free, No Upload",
    description: `Add page numbers to a PDF and choose position, format and starting number. Free, no sign-up, no watermark. ${privateNote}`,
    also: ["number pdf pages", "pdf page numbering", "insert page numbers pdf"],
  },
  "pdf-header-footer": {
    keyword: "add header and footer to pdf",
    title: "Add Header and Footer to PDF Free, No Upload",
    description: `Add a header and footer with text, dates or page numbers to every PDF page. Free, no sign-up. ${privateNote}`,
    also: ["pdf header", "pdf footer", "add text to top of pdf"],
  },
  "bates-numbering": {
    keyword: "bates numbering pdf",
    title: "Bates Numbering for PDF Online Free, No Upload",
    description: `Bates numbering for one or many PDFs, with your prefix, start number and position. Free. ${privateNote}`,
    also: ["bates stamp pdf", "legal page numbering", "bates numbering online"],
  },
  "edit-pdf-metadata": {
    keyword: "edit pdf metadata",
    title: "Edit PDF Metadata: Title, Author, Keywords",
    description: `Edit PDF metadata such as title, author, subject and keywords, or clear it before sharing. Free. ${privateNote}`,
    also: ["change pdf title", "remove pdf metadata", "pdf properties editor"],
  },
  "pdf-bookmarks": {
    keyword: "add bookmarks to pdf",
    title: "Add and Edit PDF Bookmarks Online Free, No Upload",
    description: `Add, edit and nest PDF bookmarks to build a clickable table of contents. Free, no sign-up. ${privateNote}`,
    also: ["pdf bookmarks", "edit pdf outline", "pdf table of contents"],
  },
  "rename-pdf": {
    keyword: "rename pdf by content",
    title: "Rename PDF Files by Content Free, No Upload",
    description: `Rename PDF files by their content, using text found inside them such as invoice numbers. Free. ${privateNote}`,
    also: ["bulk rename pdf", "rename pdf files", "auto rename pdf"],
  },
  "remove-pdf-annotations": {
    keyword: "remove annotations from pdf",
    title: "Remove Annotations and Comments from PDF",
    description: `Remove comments, highlights, drawings and other annotations from a PDF in one go. Free, no sign-up. ${privateNote}`,
    also: ["delete pdf comments", "remove highlights from pdf", "remove markup pdf"],
  },
  "flatten-pdf": {
    keyword: "flatten pdf",
    title: "Flatten PDF: Lock Forms and Annotations",
    description: `Flatten a PDF so form fields and annotations become part of the page and can't be changed. Free. ${privateNote}`,
    also: ["flatten pdf form", "make pdf non editable", "flatten pdf online"],
  },
  "compress-pdf": {
    keyword: "compress pdf",
    title: "Compress PDF: Reduce File Size Free, No Upload",
    description: `Compress PDF files to reduce their size while text stays sharp. Free, no sign-up, no watermark. ${privateNote}`,
    also: ["reduce pdf size", "shrink pdf", "pdf compressor", "compress pdf to 100kb", "make pdf smaller"],
  },
  "grayscale-pdf": {
    keyword: "grayscale pdf",
    title: "Convert PDF to Grayscale Online Free, No Upload",
    description: `Convert a color PDF to grayscale for black and white printing. Text stays sharp and selectable. Free. ${privateNote}`,
    also: ["pdf to black and white", "greyscale pdf", "remove color from pdf"],
  },
  "repair-pdf": {
    keyword: "repair pdf",
    title: "Repair PDF: Fix Damaged PDF Files Free, No Upload",
    description: `Repair a corrupt or damaged PDF and recover as many of its pages as possible. Free. ${privateNote}`,
    also: ["fix corrupted pdf", "recover pdf", "pdf won't open"],
  },
  "protect-pdf": {
    keyword: "password protect pdf",
    title: "Password Protect PDF: AES-256, No Upload",
    description: `Password protect a PDF with AES-256 encryption and choose who can print, copy or edit it. Free, no sign-up. ${privateNote}`,
    also: ["encrypt pdf", "lock pdf", "add password to pdf", "protect pdf"],
  },
  "unlock-pdf": {
    keyword: "unlock pdf",
    title: "Unlock PDF: Remove PDF Password Free, No Upload",
    description: `Unlock a PDF: remove the password and restrictions from a file you have the right to open. Free, no sign-up. ${privateNote}`,
    also: ["remove password from pdf", "pdf password remover", "decrypt pdf"],
  },
  "pdf-to-word": {
    keyword: "pdf to word",
    title: "PDF to Word: Convert PDF to DOCX Free, No Upload",
    description: `Convert PDF to Word and get an editable DOCX, laid out like the PDF or as flowing text. Free, no hourly limit. ${privateNote}`,
    also: ["pdf to docx", "convert pdf to word", "pdf to word converter", "pdf to doc"],
  },
  "pdf-to-excel": {
    keyword: "pdf to excel",
    title: "PDF to Excel: Tables to XLSX or CSV, No Upload",
    description: `Convert PDF to Excel: tables become XLSX sheets or CSV, with numbers and dates as values that sum and sort. Free. ${privateNote}`,
    also: ["pdf to xlsx", "convert pdf to excel", "pdf table to excel", "pdf to csv", "bank statement pdf to excel"],
  },
  "pdf-to-ppt": {
    keyword: "pdf to ppt",
    title: "PDF to PPT: Convert PDF to PowerPoint, No Upload",
    description: `Convert PDF to PPT: an editable PowerPoint file with one slide per page, text in boxes and pictures kept. Free. ${privateNote}`,
    also: ["pdf to pptx", "pdf to powerpoint", "convert pdf to slides"],
  },
  "pdf-to-jpg": {
    keyword: "pdf to jpg",
    title: "PDF to JPG: Convert PDF to Images, No Upload",
    description: `Convert PDF pages to high-quality JPG, PNG or TIFF images, or pick just the pages you need. Free. ${privateNote}`,
    also: ["pdf to image", "pdf to png", "convert pdf to jpg", "pdf to jpeg"],
  },
  "pdf-to-text": {
    keyword: "pdf to text",
    title: "PDF to Text: Extract PDF Text Free, No Upload",
    description: `Extract all text from a PDF into a plain TXT file you can copy, search or edit. Free, no sign-up. ${privateNote}`,
    also: ["extract text from pdf", "pdf to txt", "copy text from pdf"],
  },
  "extract-images": {
    keyword: "extract images from pdf",
    title: "Extract Images from PDF Online Free, No Upload",
    description: `Extract images from a PDF at their original quality and download them as one ZIP. Free. ${privateNote}`,
    also: ["save images from pdf", "pdf image extractor", "get pictures from pdf"],
  },
  "jpg-to-pdf": {
    keyword: "jpg to pdf",
    title: "JPG to PDF: Convert Images to PDF Free, No Upload",
    description: `Convert JPG, PNG and other images to PDF, in your order, with page size and margins you choose. Free. ${privateNote}`,
    also: ["image to pdf", "png to pdf", "photo to pdf", "convert jpg to pdf", "jpeg to pdf"],
  },
  "word-to-pdf": {
    keyword: "word to pdf",
    title: "Word to PDF Converter: DOCX to PDF Free",
    description: `Convert Word to PDF: DOCX, DOC, ODT and RTF, with line and page breaks kept. Free, no sign-up. ${serverNote}`,
    also: ["docx to pdf", "doc to pdf", "convert word to pdf", "odt to pdf", "rtf to pdf"],
  },
  "html-to-pdf": {
    keyword: "html to pdf",
    title: "HTML to PDF: Convert a Web Page or HTML File Free",
    description: `Convert a web page or an HTML file to PDF with its styles and colours kept. Free, no sign-up. ${serverNote}`,
    also: ["convert html to pdf", "web page to pdf", "url to pdf", "html file to pdf", "save web page as pdf", "html code to pdf"],
  },
  "ocr-pdf": {
    keyword: "ocr pdf",
    title: "OCR PDF: Make Scans Searchable, No Upload",
    description: `OCR scanned PDFs to make their text searchable and copyable, in 72 languages. Free, no sign-up, no daily limit. ${privateNote}`,
    also: ["searchable pdf", "pdf ocr online", "scanned pdf to text", "image to text pdf"],
  },
  "deskew-pdf": {
    keyword: "deskew pdf",
    title: "Deskew PDF: Straighten Scanned Pages Free",
    description: `Deskew PDF scans: straighten tilted pages automatically, or set each page by hand. Free, no sign-up. ${privateNote}`,
    also: ["straighten pdf", "fix skewed scan", "auto rotate scanned pdf"],
  },
  workflows: {
    keyword: "pdf workflow",
    title: "PDF Workflows: Chain PDF Tools in One Go",
    description: `Chain PDF tools into a workflow, such as merge, compress and add page numbers, and run them in one go. Free. ${privateNote}`,
    also: ["batch pdf processing", "automate pdf tasks", "pdf automation"],
  },
  // Variant pages (src/tools/variants.ts).
  "pdf-to-png": {
    keyword: "pdf to png",
    title: "PDF to PNG: Convert PDF Pages to PNG Images",
    description: "Convert PDF to PNG images with crisp text and no compression marks, one page or the whole file. Free. Runs in your browser, nothing is uploaded.",
    also: ["convert pdf to png", "pdf to png high quality", "save pdf as png", "pdf to png converter"],
  },
  "pdf-to-tiff": {
    keyword: "pdf to tiff",
    title: "PDF to TIFF: Convert PDF to Multi-Page TIFF",
    description: "Convert PDF to TIFF images for printing and archiving, one file per page or one multi-page TIFF. Free, no sign-up. Runs in your browser, nothing is uploaded.",
    also: ["convert pdf to tiff", "pdf to multipage tiff", "pdf to tif", "pdf to tiff converter"],
  },
};

export const seoContent: Record<string, ToolSeoContent> = {
  "merge-pdf": {
    lead: "Merge PDF files when several documents have to travel as one, such as a contract with its annexes or a month of scanned receipts. Drop them in, set the order of the files or of single pages, and download one PDF named after the first file. This PDF merger also takes JPG, PNG and other images, and the joining happens in your browser, so nothing leaves your device.",
    featuresTitle: "Merge PDF files in exactly the order you want",
    features: [
      { title: "Natural name order from the start", text: "Files you add together are sorted by name the way people count, so scan-2 comes before scan-10. You can sort again by name or by date at any time, or reverse the whole order in one step." },
      { title: "Ready for double-sided printing", text: "Pad for double-sided printing adds a blank page after any file with an odd page count, so every file starts on a front side. Make all pages the same width scales each page to the first one's width and crops nothing." },
      { title: "The source file's name on each page", text: "Switch on Add file name to the footer and every page gets the name of the file it came from, in small print at the bottom. It helps when a printed bundle is taken apart and someone asks where a page belongs." },
      { title: "Shared fonts and pictures stored once", text: "When two files carry the very same font or picture, the merged PDF holds a single copy of it. Pages are copied, not redrawn, so text stays selectable and the result does not carry the same data twice." },
    ],
    howTo: "How to merge PDF files",
    steps: [
      { name: "Add your files", text: "Drop PDFs and images on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Put them in order", text: "Drag the files, or switch to Pages to move, rotate, remove or add single pages." },
      { name: "Merge and save", text: "Pick any options, select Merge PDFs and download one combined PDF." },
    ],
    faq: [
      {
        q: "How do I combine PDF files into one?",
        a: "Add the files, put them in the order you want, then select Merge PDFs and download the result. You get one PDF with every page in that order.",
      },
      {
        q: "Can I change the order of pages, not just files?",
        a: "Yes. The Pages view shows every page. Drag pages between files, rotate or remove them, or add blank pages and pages from another file.",
      },
      {
        q: "Can I merge images with PDFs?",
        a: "Yes. JPG, PNG, GIF, BMP, WebP and TIFF images become pages of the merged PDF, each centred on its own page.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. Merging runs in your browser, so your files stay on your device.",
      },
      {
        q: "Are bookmarks and form fields kept?",
        a: "Bookmarks are kept by default, and you can also add one per file or remove them. Form fields are kept, with repeated names renamed; you can also share, flatten or remove them.",
      },
      {
        q: "Can I add a table of contents?",
        a: "Yes. Choose a contents page with file names or document titles. It links to the first page of each file.",
      },
      {
        q: "How many files can I merge at once?",
        a: "Up to 50 files at a time, up to 100 MB each, 500 MB and 1,000 pages in total. It is free, with no sign-up and no watermark.",
      },
      {
        q: "Can I merge PDFs on my phone?",
        a: "Yes. The page works in the browser on phones and tablets: add PDFs or photos, press and hold a file to drag it into place, then merge. The files are joined on the phone itself.",
      },
    ],
    related: ["split-pdf", "organize-pdf", "combine-reorder-pdf", "compress-pdf", "jpg-to-pdf", "rotate-pdf"],
  },
  "split-pdf": {
    lead: "Use this page to split PDF files when one long document should become several, for example to send each chapter to a different person or to pull a year of statements apart. Pick a mode, such as every page or your own page ranges, and the PDF splitter shows each part on the pages before you download. Each part is saved as its own file, and nothing is uploaded.",
    featuresTitle: "Split a PDF exactly where you want",
    features: [
      { title: "Spreads for books and magazines", text: "Spreads keeps page 1 on its own as the cover, then pairs the rest: 2-3, 4-5 and so on. A book or magazine PDF turns into files that each hold one open spread." },
      { title: "Ranges may overlap or skip pages", text: "In Custom, each range you type becomes one file, in the order you typed it. Two ranges may share pages, 10- runs to the end, and pages left out of every range are not saved. The status line counts how many pages are used." },
      { title: "Part names from a pattern", text: "Parts are named like report-1-4.pdf to begin with. Under More options the name pattern takes {name}, {pages}, {n}, {first}, {last} and {date}, and any single part can be given a name of its own." },
      { title: "One rule for a batch of files", text: "With several PDFs loaded, the mode you choose is read against each file's own length, so Every N pages works on a 12-page file and a 300-page file alike. Words such as last and odd adapt to each file too." },
    ],
    howTo: "How to split a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop one or more PDF files on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Choose how to split", text: "Split every page, every few pages, into spreads, or into your own ranges such as 1-4, 5-10." },
      { name: "Check the parts", text: "The pages show each part and every cut. Click the scissors between two pages to add or remove a cut." },
      { name: "Download", text: "Select Split and download the parts. Several parts come back as one ZIP, and each part can be saved on its own." },
    ],
    faq: [
      {
        q: "How do I split a PDF into separate files?",
        a: "Add the PDF, choose Every page, Every N pages, Spreads or Custom ranges, then select Split. Each part becomes its own PDF, and several parts download together as a ZIP.",
      },
      {
        q: "Can I choose exactly where to split?",
        a: "Yes. Type ranges such as 1-4, 5-10 (one file per range), or click the scissors between two pages. You can also rename each part under More options.",
      },
      {
        q: "Does splitting keep bookmarks, links and quality?",
        a: "Pages are copied, not re-rendered, so text, images and fonts stay exactly as they were. Each part keeps the bookmarks that point into it, unless you turn on Remove bookmarks.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. Splitting runs in your browser, so your files stay on your device.",
      },
      {
        q: "Can I split a password-protected PDF?",
        a: "Yes. Enter the password when asked. The parts are saved without a password.",
      },
      {
        q: "How large a PDF can I split?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up and no watermark.",
      },
      {
        q: "How do I split a PDF into single pages?",
        a: "Keep Every page and select Split. Each page becomes its own PDF, named after the file and the page number, and they download together as a ZIP.",
      },
      {
        q: "How do I split a PDF into two files?",
        a: "Choose Custom and type two ranges, such as 1-10, 11-last. You can also leave the field empty and click the scissors once between the two pages where the cut should go.",
      },
    ],
    related: ["extract-pdf-pages", "delete-pdf-pages", "merge-pdf", "organize-pdf", "rotate-pdf", "compress-pdf"],
  },
  "pdf-to-jpg": {
    lead: "Convert PDF to JPG when a page has to travel as a picture, for example to post a flyer online or to send a page to someone who has no PDF reader. Each page you pick becomes one image, drawn fresh from the PDF at the resolution you choose. PNG and TIFF sit on the same row, so one tool covers most PDF to image jobs.",
    featuresTitle: "Convert PDF to JPG at the size you need",
    features: [
      { title: "Pixel sizes you can plan for", text: "Small, Medium, Large and Print draw pages at 75, 150, 220 and 300 dpi. An A4 page comes out at 1240 × 1754 pixels at Medium and 2480 × 3508 at Print, so you can match what a form or a printer asks for." },
      { title: "JPG that suits photos", text: "JPG keeps files small for pages full of photos, and it opens almost anywhere. Pages are saved at high quality on a white background, like the printed page, so a brochure or a photo report looks the way it does in the PDF." },
      { title: "Pick pages with a click", text: "Click the pages to convert, Shift+click to take a run of pages, Ctrl+A to pick them all and Escape to clear. With nothing picked every page is converted, and the button always shows how many pages that is." },
      { title: "Big pages reduced, not refused", text: "Very large pages, such as posters or plans, are drawn at a lower resolution when they would pass 40 megapixels, instead of failing. The same happens on phones that cannot draw an image that big, and the result says how many pages were reduced." },
    ],
    howTo: "How to convert a PDF to JPG",
    steps: [
      { name: "Add your PDF", text: "Drop one or more PDF files on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Choose the image", text: "Pick JPG, PNG or TIFF and a resolution from Small (75 dpi) to Print (300 dpi). Click pages to convert only those." },
      { name: "Download", text: "Select Convert. One page downloads as an image, several as a ZIP with one image per page." },
    ],
    faq: [
      {
        q: "How do I convert a PDF to JPG?",
        a: "Add the PDF, keep JPG selected and choose Convert. Every page becomes a JPG image. To convert a few pages only, click them first.",
      },
      {
        q: "Can I save a PDF as PNG or TIFF instead?",
        a: "Yes. Pick PNG for sharp text and drawings with no compression marks, or TIFF for print and archive work. TIFF can also hold all pages in one file.",
      },
      {
        q: "Which resolution should I choose?",
        a: "Medium (150 dpi) is sharp on screen and keeps files small. Use Large (220 dpi) to zoom in, and Print (300 dpi) for printing. Small (75 dpi) is for previews and email.",
      },
      {
        q: "How are the images named?",
        a: "After the PDF and the page number, such as report-01.jpg, report-02.jpg, so they sort in page order.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The pages are drawn in your browser, so your files stay on your device.",
      },
      {
        q: "Is there a page or size limit?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up and no watermark.",
      },
      {
        q: "How do I convert a PDF to JPG on my phone?",
        a: "Open this page in your phone's browser, choose the PDF from your files and select Convert. One page saves as a JPG and several come in one ZIP. No app is needed.",
      },
      {
        q: "Can I convert a password-protected PDF to JPG?",
        a: "Yes. Enter the password when asked. The images are ordinary pictures with no password, so anyone who gets them can see those pages.",
      },
    ],
    related: ["jpg-to-pdf", "extract-images", "pdf-to-text", "extract-pdf-pages", "split-pdf", "compress-pdf"],
  },
  "jpg-to-pdf": {
    lead: "Convert JPG to PDF when photos of receipts or handwritten notes have to go in as one document, or when a form accepts only PDF. Add the pictures, put them in order, and each one becomes a page. PNG, WebP, GIF, BMP and TIFF work the same way, so this is also the place for any image to PDF job.",
    featuresTitle: "JPG to PDF with pages laid out your way",
    features: [
      { title: "Sort, drag and undo", text: "Sort the images by file name or by date, in either direction, then drag any one into its place. Undo and Redo step back and forward through every change, so a wrong drop is easy to put right." },
      { title: "Pages that follow the picture", text: "With Auto orientation, a landscape photo gets a landscape page and a portrait photo a portrait page, in the same PDF. Each picture is scaled to fill the space inside the margin and is never stretched out of shape." },
      { title: "Paste from the clipboard", text: "A screenshot or a picture you copied can be pasted with Ctrl+V, without saving it as a file first. Pasted pictures and chosen files can be mixed and sorted together in the same PDF." },
      { title: "Room for large photos", text: "Each image can be up to 50 megapixels and 100 MB, and one task takes up to 500 MB. A picture over the limit, or a file that is not an image, is skipped with a message that names it." },
    ],
    howTo: "How to convert JPG to PDF",
    steps: [
      { name: "Add your images", text: "Drop JPG, PNG or other images on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Put them in order", text: "Drag the images into page order, and rotate any that are sideways." },
      { name: "Choose the page", text: "Pick a page size such as A4 or Letter, or Fit to image, then a margin and an orientation." },
      { name: "Download", text: "Select Convert to PDF and download one PDF with a page per image." },
    ],
    faq: [
      {
        q: "How do I convert a JPG to PDF?",
        a: "Add the image and select Convert to PDF. To combine several images, add them all, drag them into order and convert: each image becomes one page.",
      },
      {
        q: "Which image types can I convert?",
        a: "JPG, PNG, GIF, BMP, WebP and TIFF. A TIFF with several pages gives one PDF page per page.",
      },
      {
        q: "Will my photos lose quality?",
        a: "No. JPG and PNG images are placed in the PDF as they are, without being compressed again.",
      },
      {
        q: "Can I choose the page size and margins?",
        a: "Yes. Use A4, A3, A5, Letter or Legal, or Fit to image so the page is exactly the size of the picture. Margins can be none, small or large.",
      },
      {
        q: "Are my images uploaded?",
        a: "No. The PDF is made in your browser, so your images stay on your device.",
      },
      {
        q: "Is there a limit?",
        a: "Up to 50 images at a time, up to 100 MB each. It is free, with no sign-up and no watermark.",
      },
      {
        q: "How do I make a PDF from JPGs under 100 KB?",
        a: "JPG and PNG images go into the PDF as they are, so the PDF is about as large as the pictures together. To make it smaller, run the result through Compress PDF with Low quality and 72 ppi, then check the new size.",
      },
      {
        q: "Can I convert HEIC photos from an iPhone?",
        a: "HEIC is not one of the types this tool reads yet. Export the photo as a JPG first, then add it here.",
      },
    ],
    related: ["pdf-to-jpg", "merge-pdf", "organize-pdf", "compress-pdf", "extract-images", "rotate-pdf"],
  },
  "protect-pdf": {
    lead: "Password protect PDF files before you email a payslip or a signed contract, or keep them in a shared folder. Anyone who opens the copy has to type the password first. You can also choose what people may do once it is open, such as printing or copying text, and encrypt PDF files in a batch with the same settings.",
    featuresTitle: "Password protect a PDF and set what people may do",
    features: [
      { title: "AES-256, or AES-128 for old readers", text: "AES-256 is used unless you choose otherwise. AES-128 is there for very old PDF readers, and it takes passwords of up to 32 Western European characters. The older RC4 cipher, which is known to be weak, is not offered." },
      { title: "Printing and changes, step by step", text: "Printing can be allowed in any quality, in draft quality only, or not at all. Changes go from anything, through comments and forms or forms only, to adding and removing pages only, or none. Screen readers keep access to the text either way." },
      { title: "A separate password for changes", text: "Switch off anything people may do and a field appears for the password that lifts those limits. Leave it empty and a long random one is set that nobody knows, so the password that opens the file never lifts them." },
      { title: "Re-protect a file that has a password", text: "A PDF that is already protected asks for its current password first, then is saved with the new one. Several files can be protected in one go with the same settings, and they come back together in a ZIP." },
    ],
    howTo: "How to password protect a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop one or more PDF files on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Choose a password", text: "Type the password people will need to open the file. Optionally switch off printing, copying or editing." },
      { name: "Download", text: "Select Protect PDF and download the encrypted copy. Your original stays as it is." },
    ],
    faq: [
      {
        q: "How do I add a password to a PDF?",
        a: "Add the PDF, type a password and select Protect PDF. The copy you download asks for that password every time it is opened.",
      },
      {
        q: "How strong is the encryption?",
        a: "The file is encrypted with AES-256, the strongest encryption the PDF standard has. Its strength still depends on your password, so prefer a long one.",
      },
      {
        q: "Is my password sent anywhere?",
        a: "No. The file is encrypted in your browser. Neither the PDF nor the password leaves your device, and the password is not saved.",
      },
      {
        q: "Can I stop people printing or copying without a password to open?",
        a: "Yes. Leave the password empty and switch off what people may do. The file opens freely and PDF readers apply the limits. Some programs ignore them, so use a password to open for anything confidential.",
      },
      {
        q: "What if I forget the password?",
        a: "It cannot be recovered, by us or anyone. Keep the original file or store the password somewhere safe.",
      },
      {
        q: "Will the protected PDF open everywhere?",
        a: "Yes, in every current PDF reader, on computers, in browsers and on phones. Very old readers (from before 2008) cannot open AES-256 files.",
      },
      {
        q: "How do I change the password on a PDF?",
        a: "Add the PDF and enter its current password when asked. Then type the new password and select Protect PDF: the copy you download opens only with the new one.",
      },
      {
        q: "What is the difference between a password to open and a password for changes?",
        a: "The password to open is needed to see the file at all. The password for changes only lifts the limits on printing, copying and editing; without it, the file opens but readers keep to those limits.",
      },
    ],
    related: ["unlock-pdf", "merge-pdf", "compress-pdf", "edit-pdf", "split-pdf", "organize-pdf"],
  },
  "unlock-pdf": {
    lead: "Unlock PDF files that you are allowed to open but are tired of typing a password for, or that block printing, copying or editing. Enter the password once and download a copy that opens straight away, with no restrictions. Use it to remove password from PDF files you own, such as bank statements or payslips that arrive locked.",
    featuresTitle: "Unlock PDF files you have the right to open",
    features: [
      { title: "Your password stays on this device", text: "The password you type is checked by your own browser and used only to open the file there. It is never sent anywhere or stored, and the copy without a password is made on the device too." },
      { title: "One password for a whole batch", text: "Add up to 20 locked PDFs, such as a year of statements. Type the password once and choose to try it on the other locked files; every file it opens is freed, and all of them come back in one ZIP." },
      { title: "No trace of the old lock", text: "The old encryption data is taken out of the copy, not just switched off, so nothing is left to guess the old password from. The title and author stay, and other tools read the copy as an ordinary PDF." },
      { title: "Says when there is nothing to remove", text: "If a PDF has no password and no restrictions, you are told so instead of getting back an identical copy. That way you know the file was never locked, and you do not end up with two versions of it." },
    ],
    howTo: "How to remove a password from a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop one or more PDF files on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Enter the password", text: "If the file needs a password to open, type it once. Files that only limit printing, copying or editing need none." },
      { name: "Download", text: "Select Unlock PDF and download a copy with no password and no restrictions." },
    ],
    faq: [
      {
        q: "How do I remove the password from a PDF?",
        a: "Add the PDF, enter its password when asked and select Unlock PDF. The copy you download opens without a password.",
      },
      {
        q: "Can it open a PDF if I forgot the password?",
        a: "No. You need the password that opens the file. We do not crack or guess passwords.",
      },
      {
        q: "Does it remove printing, copying and editing restrictions?",
        a: "Yes. The unlocked copy has no restrictions. Only unlock files you have the right to change.",
      },
      {
        q: "Is my file or password uploaded?",
        a: "No. The file is unlocked in your browser. Neither the PDF nor the password leaves your device.",
      },
      {
        q: "Does unlocking change the content?",
        a: "No. Pages, text, images, bookmarks and form fields stay as they are. Only the encryption is removed.",
      },
      {
        q: "Is there a page or size limit?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up.",
      },
      {
        q: "How do I remove the password from a PDF on my phone?",
        a: "Open this page in your phone's browser, add the PDF from your files and type its password when asked. The copy without a password downloads like any other file. No app is needed.",
      },
      {
        q: "Is it allowed to remove a password from a PDF?",
        a: "For files you own or have permission to change, such as your own statements, yes. Removing protection from someone else's document without permission can break the law or an agreement, so only do it with files you have the right to change.",
      },
    ],
    related: ["protect-pdf", "merge-pdf", "edit-pdf", "pdf-to-text", "extract-images", "split-pdf"],
  },
  "extract-images": {
    lead: "Extract images from PDF files when you need the photos or logos themselves, not a picture of the whole page. Each image stored in the file is saved on its own, at the pixel size the file holds, and several come together in one ZIP. Use it to save images from PDF catalogues or reports instead of taking screenshots and cropping them.",
    featuresTitle: "Extract images from PDF files at full resolution",
    features: [
      { title: "The size stored, not the size shown", text: "A photo shrunk into a corner of the page is often stored much larger. You get the stored pixels, so the image can be far sharper than a screenshot, and the result shows each image's width and height in pixels." },
      { title: "Print-colour photos fixed for screens", text: "A CMYK JPEG, made for printing, shows with wrong colours in many viewers. Images like that are decoded and saved as PNG instead, so they look on screen the way they look in the PDF." },
      { title: "Dots and masks left out", text: "Images smaller than 2 pixels on a side, and the masks a PDF uses to cut out shapes, are not pictures, so they are skipped. The download holds the images you came for, not a pile of fragments." },
      { title: "Names that point to the page", text: "Each image is named after the PDF, the page it first appears on and its order there, such as report-p3-1.jpg. An image too large to save on the device is left out, and the result says how many were." },
    ],
    howTo: "How to extract images from a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop one or more PDF files on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Pick pages, if you like", text: "Click pages to take the images of only those. With none picked, every page is searched." },
      { name: "Download", text: "Select Extract images. One image downloads as itself, several as a ZIP." },
    ],
    faq: [
      {
        q: "How do I save the pictures from a PDF?",
        a: "Add the PDF and select Extract images. Every picture stored in the file is saved once, named after its page.",
      },
      {
        q: "Do the images lose quality?",
        a: "No. A photo the PDF stores as a JPEG is saved as that same JPEG, untouched. Every other image is saved as a PNG, which loses nothing and keeps transparency.",
      },
      {
        q: "Why were no images found?",
        a: "Text, lines and charts drawn in a PDF are not images. To save a whole page as a picture, use PDF to image.",
      },
      {
        q: "An image appears on every page. Do I get it many times?",
        a: "No. An image a file reuses, such as a logo, is saved once.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The images are read in your browser, so your files stay on your device.",
      },
      {
        q: "Is there a page or size limit?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up.",
      },
      {
        q: "Can I extract images from a password-protected PDF?",
        a: "Yes, if you know the password: enter it when asked. A file whose owner has switched off copying is not processed, because taking its images out is a form of copying.",
      },
      {
        q: "What do I get from a scanned PDF?",
        a: "A scanned page is usually stored as one picture, so you get each page's scan as an image at the resolution it was scanned at. To save pages at a resolution you choose, use PDF to image.",
      },
    ],
    related: ["pdf-to-jpg", "pdf-to-text", "jpg-to-pdf", "extract-pdf-pages", "compress-pdf", "split-pdf"],
  },
  "pdf-to-text": {
    lead: "Turn a PDF to text when you need the words without the layout, for example to paste a report into an email or to work on it in a plain text editor. The text of every page is read in order and saved as a .txt file, and you can also copy it straight from the page. It is a quick way to extract text from PDF files made on a computer.",
    featuresTitle: "PDF to text you can copy in one click",
    features: [
      { title: "Preview and copy on the page", text: "When the text is ready, the start of it shows on the result with a Copy text button and a count of the words found. You can check that it reads well before you download the .txt file." },
      { title: "Many files, one ZIP", text: "Add up to 20 PDFs and each gets its own .txt file, named after the PDF, in one ZIP. A file with no text, such as a scan, is skipped and named in the result, so the rest still come through." },
      { title: "Reads scans that have had OCR", text: "A scan that has been through OCR carries a hidden layer of text, and that layer is read like any other text. Run OCR PDF on a scan first and bring the result here, or let OCR make a text file directly." },
      { title: "Copy restrictions are respected", text: "If the owner of a file has switched off copying, its text is not extracted here. A file that needs a password to open asks for it first and is then read as normal, page after page." },
    ],
    howTo: "How to extract text from a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop one or more PDF files on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Extract", text: "Select Extract text. The text of every page is read in order." },
      { name: "Copy or download", text: "Copy the text to the clipboard, or download it as a plain .txt file." },
    ],
    faq: [
      {
        q: "How do I copy all the text out of a PDF?",
        a: "Add the PDF and select Extract text. You can then copy the whole text in one click or download it as a .txt file.",
      },
      {
        q: "Does it keep line breaks and paragraphs?",
        a: "Yes. Lines end where they end on the page, paragraphs are separated by a blank line, and pages follow each other in order.",
      },
      {
        q: "Why is there no text in my PDF?",
        a: "Scanned PDFs are pictures of pages, so there is no text to copy out. They need OCR first, which turns the pictures into text.",
      },
      {
        q: "Does it work with other languages?",
        a: "Yes. The text file is saved as UTF-8, so accents, Hindi, Arabic, Chinese and other scripts come through as they are stored in the PDF.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The text is read in your browser, so your files stay on your device.",
      },
      {
        q: "Is there a page or size limit?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up.",
      },
      {
        q: "Can I extract text from only some pages?",
        a: "The whole file is read. To get a few pages only, take them out first with Extract pages, then run the new PDF here.",
      },
      {
        q: "Are tables and formatting kept?",
        a: "No. A .txt file holds only characters, so bold type, fonts and pictures are dropped and tables come out as plain lines of text. To keep tables, use PDF to Excel; to keep the layout, use PDF to Word.",
      },
    ],
    related: ["pdf-to-jpg", "extract-images", "ocr-pdf", "extract-pdf-pages", "split-pdf", "pdf-to-word"],
  },
  "pdf-to-word": {
    lead: "Convert PDF to Word when a document has to be edited and the file it was made from is gone, such as a contract that needs one clause changed or a report you want to reuse. Each PDF becomes a .docx with text you can type into, laid out like the PDF or as one flowing document. The conversion happens in your browser, so the file is never uploaded.",
    featuresTitle: "PDF to Word with the layout you choose",
    features: [
      { title: "Same as the PDF holds every page in place", text: "Same as the PDF puts each paragraph in a text box at the spot it had on the page, with its size, weight, slant and colour. Pictures, lines and coloured areas sit behind the text, and each page keeps its own size and orientation." },
      { title: "Flowing text for heavy rewriting", text: "Flowing text builds one continuous document in reading order, down each column in turn. Larger type becomes headings, bullets and numbers become lists, and ruled or clearly aligned tables become Word tables. Headers, footers and page numbers that repeat move into the document's own header and footer." },
      { title: "A scan is named before you convert", text: "A scanned PDF holds pictures of pages, with no text to edit. This page says so as soon as the file is in and offers OCR PDF with the same file already loaded. You can still convert the scan as it is, and each page arrives in Word as a picture." },
      { title: "Several PDFs at once, with no hourly limit", text: "Add up to 20 PDFs and each becomes its own .docx, named after its PDF, in one ZIP. The work is done by your own device, so there is no queue and no count of conversions per hour or per day." },
    ],
    howTo: "How to convert a PDF to Word",
    steps: [
      { name: "Add your PDF", text: "Drop one or more PDF files on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Choose a layout", text: "Keep Same as the PDF to hold every page as it looks, or pick Flowing text for a document that is easy to rewrite." },
      { name: "Convert", text: "Select Convert to Word. The pages are read and the Word file is written on your device." },
      { name: "Download", text: "Download the .docx, or one ZIP when you converted several PDFs, and open it in Word or another editor." },
    ],
    faq: [
      {
        q: "How do I convert a PDF to an editable Word document?",
        a: "Add the PDF, choose a layout and select Convert to Word. You get a .docx named after the PDF, with text you can change in Word, LibreOffice, Google Docs or Pages.",
      },
      {
        q: "Which layout should I choose?",
        a: "Same as the PDF suits small corrections on a page that must look as it did, such as a form letter or a flyer. Flowing text suits long documents you plan to rewrite, because the text runs on from paragraph to paragraph and page to page.",
      },
      {
        q: "Can I convert a scanned PDF to Word?",
        a: "A scan has no text to edit, only pictures of pages, and the page tells you when your file is one. Run OCR PDF first to get text, then convert the result here. Converting the scan as it is gives a Word file with a picture on each page.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The PDF is read and the Word file is written in your browser, so your files stay on your device.",
      },
      {
        q: "Is there a limit on files or conversions?",
        a: "Up to 20 PDFs at a time, up to 100 MB each, 500 MB and 1,000 pages in total. There is no limit on conversions per hour or per day. It is free, with no sign-up.",
      },
      {
        q: "Will the fonts look the same in Word?",
        a: "The Word file names the PDF's own font when it is a common one, and a stand-in of the same width when it is not, so lines keep their length. Fonts are not stored inside the .docx, so a computer without a font shows its own nearest match.",
      },
      {
        q: "Can I convert a password-protected PDF?",
        a: "Yes. Enter the password when asked, and it stays on your device. A file whose owner has switched off copying asks for its owner password before it is converted.",
      },
      {
        q: "What does not carry over to Word?",
        a: "Form fields do not become Word form fields, footnotes are not linked as footnotes, and equations arrive as text, not as Word equations. Text turned on the page stays text you can edit, in a box turned the same way. Links on text are kept as links. Check the result against the PDF before you send it on.",
      },
    ],
    related: ["ocr-pdf", "pdf-to-text", "word-to-pdf", "pdf-to-excel", "pdf-to-ppt", "pdf-to-jpg"],
  },
  "pdf-to-ppt": {
    lead: "Convert PDF to PPT when slides reach you as a PDF and you need to present or rework them, such as a lecture handout, a pitch deck or a report to show on a screen. Each PDF becomes a PowerPoint file with one slide per page, the text in boxes you can type into and the pictures in place. The conversion happens in your browser, so the file is never uploaded.",
    featuresTitle: "PDF to PPT with every page as an editable slide",
    features: [
      { title: "One slide per page, laid out as the page", text: "Each page of the PDF becomes one slide that looks as the page did. Every paragraph is a text box at its own spot, with its font, size, weight, slant and colour, so you can click into a line and retype it." },
      { title: "Slides take the size of your pages", text: "The presentation takes the size and orientation of the first page of the PDF, so a widescreen deck stays widescreen and an A4 report stays A4. A page of another size is scaled to fit that slide and centred on it." },
      { title: "Pictures and backgrounds stay in place", text: "Photos, charts and logos are placed where they stood, and a JPEG is carried over as it is, without being compressed again. The lines and coloured areas of a page sit behind its text as the background of that slide." },
      { title: "Headings become slide titles", text: "The heading of a page is written as the title of its slide, at its place and with its look, so PowerPoint's outline view lists the slides by name. A page without a clear heading becomes a slide with no title." },
    ],
    howTo: "How to convert a PDF to PowerPoint",
    steps: [
      { name: "Add your PDF", text: "Drop one or more PDF files on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Convert", text: "Select Convert to PowerPoint. There is nothing to set: the pages are read and the slides are written on your device." },
      { name: "Download", text: "Download the .pptx, or one ZIP when you converted several PDFs, and open it in PowerPoint or another slide editor." },
    ],
    faq: [
      {
        q: "How do I convert a PDF to PowerPoint?",
        a: "Add the PDF and select Convert to PowerPoint. You get a .pptx named after the PDF, with one slide for each page. It opens in PowerPoint and in other editors that read .pptx files, such as LibreOffice Impress.",
      },
      {
        q: "Can I edit the text on the slides?",
        a: "Yes. Each paragraph is its own text box, so you can select it, retype it, restyle it or move it. Lines break where they broke in the PDF, so after a longer rewrite you may want to widen a box or join two lines.",
      },
      {
        q: "Can I convert a scanned PDF to PowerPoint?",
        a: "A scan has no text to edit, only pictures of pages, and the page tells you when your file is one. Run OCR PDF first to get text, then convert the result here. Converting the scan as it is gives slides that each show a picture of the page.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The PDF is read and the PowerPoint file is written in your browser, so your files stay on your device.",
      },
      {
        q: "How many PDFs can I convert at once?",
        a: "Up to 20 PDFs at a time, up to 100 MB each, 500 MB and 1,000 pages in total. Each PDF becomes its own .pptx, and several come in one ZIP. There is no limit on conversions per hour or per day. It is free, with no sign-up.",
      },
      {
        q: "Will the slides use the same fonts as the PDF?",
        a: "Each text box names the font of the PDF when it is a common one, and a stand-in of the same width when it is not. Fonts are not stored inside the .pptx, so a computer that lacks a font shows its own nearest match.",
      },
      {
        q: "Can I convert a password-protected PDF?",
        a: "Yes. Enter the password when asked, and it stays on your device. A file whose owner has switched off copying asks for its owner password before it is converted.",
      },
      {
        q: "What does not carry over to the slides?",
        a: "A PDF holds no animations, transitions or speaker notes, so the slides have none. A table arrives as text boxes over its ruled lines, not as a PowerPoint table, and a drawn chart is part of the slide's background, not a chart you can edit. Links on text are kept as links.",
      },
    ],
    related: ["pdf-to-word", "pdf-to-excel", "ocr-pdf", "pdf-to-jpg", "extract-images", "compress-pdf"],
  },
  "pdf-to-excel": {
    lead: "Convert PDF to Excel when the figures you need are locked in a PDF, such as a bank statement, an invoice or a price list. The tables of each PDF become sheets of an .xlsx workbook, with numbers, dates and amounts as real values, so sums and sorting work at once. You can also get CSV files. Everything runs in your browser, so the file is never uploaded.",
    featuresTitle: "PDF to Excel with numbers that add up",
    features: [
      { title: "Numbers, dates and amounts as values", text: "A cell becomes a number or a date when its text can be read in only one way, and its format keeps the decimals and the currency sign the PDF showed. Percentages, negative amounts in brackets and Indian digit groups such as 1,25,000 are read as numbers too." },
      { title: "Codes and account numbers stay text", text: "Text that only looks like a number is left alone. A value with leading zeros, such as a postcode or an invoice code, and any run of ten or more digits, such as an account or phone number, stays text, so no zero is dropped and no digit is rounded away." },
      { title: "A table that runs over pages is one table", text: "When a table goes on from one page to the next, its rows are joined into one table on one sheet, and the header the PDF repeats at the top of each page is kept once. Header rows are bold and frozen, and merged cells stay merged." },
      { title: "Tables only, or the whole page", text: "Tables only takes what is laid out as a table and leaves the text around it. Whole page puts every line of the page in the columns its text stands in, for pages whose figures are not in a clear table. Sheets can be one per table, one per page or a single sheet." },
    ],
    howTo: "How to convert a PDF to Excel",
    steps: [
      { name: "Add your PDF", text: "Drop one or more PDF files on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Choose what to take", text: "Keep Tables only, or pick Whole page for every line of text. Open More options to get CSV files or to choose how the sheets are split." },
      { name: "Convert", text: "Select Convert to Excel. The tables are found and the workbook is written on your device." },
      { name: "Download", text: "Download the .xlsx or .csv, or one ZIP when there are several files, and open it in Excel or another spreadsheet app." },
    ],
    faq: [
      {
        q: "How do I convert a PDF to Excel?",
        a: "Add the PDF and select Convert to Excel. You get an .xlsx named after the PDF with a sheet for each table. It opens in Excel and in other spreadsheet apps that read .xlsx files, such as LibreOffice Calc.",
      },
      {
        q: "Can I convert a PDF to CSV?",
        a: "Yes. Open More options, set Format to CSV and select Convert to CSV. Each sheet becomes its own .csv file, and several come in one ZIP. Numbers are written plain and dates as year, month and day, and a cell that starts with a sign such as = gets a single quote in front, so no spreadsheet runs it as a formula.",
      },
      {
        q: "Can I convert a bank statement PDF to Excel?",
        a: "Yes, when the statement is a PDF with text, as downloaded from the bank. Dates become dates, amounts become numbers, and reference and account numbers stay text. A statement that runs over several pages comes out as one table.",
      },
      {
        q: "What if no table is found?",
        a: "The page says that no tables were found and nothing is downloaded. Switch Content to Whole page and convert again to get every line of text in columns. When only some pages have no table, the result names those pages.",
      },
      {
        q: "Can I convert a scanned PDF to Excel?",
        a: "A scan holds pictures of pages with no text to read, so there is nothing to put in cells, and the page tells you when your file is one. Run OCR PDF first, then convert the result here.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The PDF is read and the workbook is written in your browser, so your files stay on your device.",
      },
      {
        q: "Is there a limit on files or conversions?",
        a: "Up to 20 PDFs at a time, up to 100 MB each, 500 MB and 1,000 pages in total. Each PDF becomes its own workbook, and several come in one ZIP. There is no limit on conversions per hour or per day. It is free, with no sign-up.",
      },
      {
        q: "What does not carry over to Excel?",
        a: "A PDF holds results, not formulas, so a total arrives as its value and not as a SUM. Pictures, charts and cell colours are not carried. Check the figures against the PDF before you rely on them.",
      },
    ],
    related: ["pdf-to-word", "pdf-to-ppt", "ocr-pdf", "pdf-to-text", "extract-pdf-pages", "split-pdf"],
  },
  "extract-pdf-pages": {
    lead: "Extract pages from PDF files when only part of a document matters, such as the signature page of a contract or one chapter of a long manual. Click the pages you want or type them, and you get a new, smaller PDF that holds just those pages. As a PDF page extractor it also works on several files at once, and your original file is left exactly as it was.",
    featuresTitle: "Extract pages from PDF files into a new document",
    features: [
      { title: "Odd, Even or a typed list", text: "Next to the page grid, Odd and Even take every other page in one tap, and Custom reads a list such as 1-3, 5, 8-last. Clicking a page on the grid adds it to the choice or drops it." },
      { title: "Only what the pages use comes along", text: "The new file takes just the fonts and pictures that its own pages draw with. Pulling three pages out of a heavy brochure gives a small file, not one that still carries the weight of the whole document." },
      { title: "Names that say which pages", text: "By default the new PDF keeps the original file name. Under More options, a name pattern such as {name}-{pages} adds the page range, so report.pdf comes out as report-2-5.pdf." },
      { title: "Links and document details follow", text: "Links between the pages you keep still work, and links to pages left behind are removed, so nothing points nowhere. The title and author stored in the original file are carried over to the new one." },
    ],
    howTo: "How to extract pages from a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop one or more PDF files on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Pick the pages", text: "Click the pages to keep, pick Odd or Even, or type ranges such as 1-3, 5, 8-last." },
      { name: "Download", text: "Select Extract and download a new PDF with only those pages, in their original order." },
    ],
    faq: [
      {
        q: "How do I extract pages from a PDF?",
        a: "Add the PDF, click the pages you want or type them, for example 2-5, 9, then select Extract. You get a new PDF with only those pages.",
      },
      {
        q: "Can I select a range of pages quickly?",
        a: "Yes. Click one page and Shift+click another to pick everything between them, or type a range. The words odd, even and last work too.",
      },
      {
        q: "Does extracting pages reduce quality?",
        a: "No. Pages are copied, not re-rendered. Bookmarks that point to a kept page come along, unless you turn on Remove bookmarks.",
      },
      {
        q: "Can I extract pages from several PDFs at once?",
        a: "Yes. The same pages are taken from every file, or you can click pages per file. Each file gives its own PDF, and they download together as a ZIP.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. Extracting runs in your browser, so your files stay on your device.",
      },
      {
        q: "Is there a page or size limit?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up and no watermark.",
      },
      {
        q: "Can I extract pages in a different order?",
        a: "Extracted pages keep the order they have in the original file. To change it, pick Organize under Keep going with this file and drag the pages into place.",
      },
      {
        q: "How do I save one page of a PDF as its own file?",
        a: "Click that page, or type its number, and select Extract. You download a one-page PDF. To save the page as a picture instead, use PDF to JPG.",
      },
    ],
    related: ["split-pdf", "delete-pdf-pages", "organize-pdf", "merge-pdf", "rotate-pdf"],
  },
  "split-pdf-by-bookmarks": {
    lead: "Split PDF by bookmarks when a long document, such as a manual or a thesis, already has a contents list built in. Each top-level bookmark starts a new file, which makes it easy to split a PDF by chapters without typing a single page number. Choose a deeper level for one file per section instead, and check every split on the pages before you download.",
    featuresTitle: "Split a PDF by bookmarks, one file per chapter",
    features: [
      { title: "See how many bookmarks each level has", text: "The Bookmark level list shows every level the file has and how many bookmarks sit on it, for example Level 2 · 14 bookmarks. You can judge how many files you will get before choosing." },
      { title: "File names cleaned from titles", text: "Characters that file systems refuse, such as slashes and colons, are replaced in bookmark titles, and long titles are cut at 80 characters. Two chapters with the same title get (2) after the second name, so none is overwritten." },
      { title: "Broken bookmarks are skipped", text: "A bookmark that points to a missing page cannot mark a split, so it is ignored and the task carries on. Two bookmarks that open the same page start one file, named after the first of them." },
      { title: "Each chapter keeps its own outline", text: "A chapter file keeps the bookmarks of its own sections, so the outline still works inside it. Under More options you can rename any file before downloading, or switch on Remove bookmarks." },
    ],
    howTo: "How to split a PDF by bookmarks",
    steps: [
      { name: "Add your PDF", text: "Drop a PDF that has bookmarks on the page, or choose it from your device. Nothing is uploaded." },
      { name: "Pick the bookmark level", text: "Level 1 gives one file per chapter; a deeper level gives one per section. The pages show where each file starts, and you can move any split." },
      { name: "Download", text: "Select Split and download the files, each named after its bookmark." },
    ],
    faq: [
      {
        q: "How do I split a PDF into chapters?",
        a: "Add the PDF and keep Level 1. A new file starts at every top-level bookmark, so each chapter becomes its own PDF, named after the chapter.",
      },
      {
        q: "Can I split at only some bookmarks?",
        a: "Yes. Type part of a title, such as Chapter or Appendix, and only bookmarks with that text start a new file. You can also click between two pages to add or remove a split.",
      },
      {
        q: "What happens to pages before the first bookmark?",
        a: "They are kept as a file of their own, so no page is lost.",
      },
      {
        q: "What if my PDF has no bookmarks?",
        a: "The page tells you so. Use Split to cut by page ranges, or every few pages, instead.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. Splitting runs in your browser, so your files stay on your device.",
      },
      {
        q: "Is there a size limit?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up and no watermark.",
      },
      {
        q: "Can I split several PDFs by bookmarks at once?",
        a: "Yes. Add up to 20 PDFs. Each one is split at its own bookmarks, and you download every chapter file in one ZIP.",
      },
      {
        q: "Does it work with password-protected PDFs?",
        a: "Yes. Enter the password when asked, and the bookmarks are read as usual. The chapter files are saved without a password.",
      },
    ],
    related: ["split-pdf", "extract-pdf-pages", "organize-pdf", "merge-pdf", "delete-pdf-pages", "compress-pdf"],
  },
  "split-pdf-by-size": {
    lead: "Split PDF by size when a file is too big to email or to send through a form with an upload cap. Type the largest size each part may be, in MB or KB, and the document is cut into the fewest parts that fit, with the pages kept in order. Splitting a large PDF this way leaves every page untouched, while compressing repacks its pictures.",
    featuresTitle: "Split PDF by size to fit email and upload limits",
    features: [
      { title: "Sizes measured on the real files", text: "Each part is sized by actually writing it, then checked again once its bookmarks and links are added. A part that still comes out over your limit is cut again before you download anything." },
      { title: "Small files are left whole", text: "A PDF that is already under your limit is not cut at all. It keeps its own name, and the result tells you that it stayed one file." },
      { title: "Your limit is remembered", text: "Type any whole number from 20 KB up and pick KB or MB. The tool keeps your last limit on this device, which saves time when you always send to the same inbox or portal." },
      { title: "Batches come back in one ZIP", text: "Add up to 20 PDFs and each is split against the same limit. Parts are named after their file and page range, such as report-1-38.pdf, and download together as one ZIP." },
    ],
    howTo: "How to split a PDF by file size",
    steps: [
      { name: "Add your PDF", text: "Drop a large PDF on the page, or choose it from your device. Nothing is uploaded." },
      { name: "Set the largest file size", text: "Type the limit in MB or KB, for example 10 MB for an email attachment." },
      { name: "Download", text: "Select Split and download the parts. Each one is under your limit and the pages stay in order." },
    ],
    faq: [
      {
        q: "How do I split a PDF into smaller files for email?",
        a: "Add the PDF, set the largest size your email allows, such as 10 or 20 MB, and select Split. You get the fewest files that each stay under that size.",
      },
      {
        q: "Does splitting by size lower the quality?",
        a: "No. Pages are copied as they are, with the same text, images and fonts. Only the number of pages per file changes.",
      },
      {
        q: "What if a single page is bigger than my limit?",
        a: "That page becomes a file of its own and the result tells you which page it is. Compressing the PDF first can bring it under the limit.",
      },
      {
        q: "Will the parts be the same size?",
        a: "Each part takes as many pages as fit under the limit, so most parts are close to it and the last one is usually smaller.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. Splitting runs in your browser, so even very large files stay on your device.",
      },
      {
        q: "Is there a size limit?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up and no watermark.",
      },
      {
        q: "Should I split or compress a large PDF?",
        a: "Compressing makes pictures lighter and keeps one file, while splitting keeps every page exactly as it is and gives you several files. If the recipient needs a single file, compress first; if quality matters more, split.",
      },
      {
        q: "Can I set the limit in KB?",
        a: "Yes. Switch the unit to KB for small limits, such as 500 KB for a web form. The smallest limit is 20 KB, and 1 MB counts as 1,024 KB.",
      },
    ],
    related: ["compress-pdf", "split-pdf", "split-pdf-by-bookmarks", "extract-pdf-pages", "merge-pdf", "delete-pdf-pages"],
  },
  "split-pdf-by-text": {
    lead: "Split PDF by text when one file holds many separate documents, like a print run of invoices or payslips. Draw a box where the changing detail sits, such as the invoice number, and a new file starts every time the text in that box changes. Each file is named after the text it found, a simple way to split PDF by content without opening every page.",
    featuresTitle: "Split a PDF by text into one file per document",
    features: [
      { title: "See what the box catches", text: "While you place the box, the line under the page shows the text it catches, and the arrows step through the file so you can check a few pages. Arrow keys move the box and Shift with an arrow key resizes it." },
      { title: "Names taken from the page", text: "The text in the box becomes the file name, so the pages of invoice INV-0042 are saved as INV-0042.pdf. Characters a file name cannot hold are replaced, and text that comes up twice gets (2) after the second name." },
      { title: "Read the way the page is shown", text: "The box is placed on each page as you see it, rotation included. A page that is stored on its side but shown upright is read in the same spot as the rest of the file." },
      { title: "Batches with the same layout", text: "Add up to 20 PDFs that share a layout and the one box is read on every page of each. All the resulting files come back together in a single ZIP." },
    ],
    howTo: "How to split a PDF by text",
    steps: [
      { name: "Add your PDF", text: "Drop a PDF on the page, such as a batch of invoices or statements, or choose it from your device. Nothing is uploaded." },
      { name: "Mark the text that changes", text: "Select Choose text area and drag a box around the text that is different in each document, such as an invoice number or a customer name." },
      { name: "Download", text: "The pages show where each file starts. Select Split and download the files, each named after its text." },
    ],
    faq: [
      {
        q: "How do I split a PDF of invoices into one file per invoice?",
        a: "Add the PDF, select Choose text area and drag a box around the invoice number. A new file starts on every page where that number changes, so each invoice becomes its own PDF.",
      },
      {
        q: "What happens to pages where the box has no text?",
        a: "They stay with the document before them. A second or third page with no number in that spot is kept with its first page.",
      },
      {
        q: "Does it work on scanned PDFs?",
        a: "The pages need real text. A scan is a picture of text, so run OCR on it first; after that the text can be read and the PDF split.",
      },
      {
        q: "Can I change where the files start?",
        a: "Yes. The lines between pages show each split, and you can click between two pages to add or remove one before you download.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The text is read and the PDF is split in your browser, on your device. The file never leaves it.",
      },
      {
        q: "What if the same number comes back later in the file?",
        a: "A new file starts whenever the text differs from the last page that had text there. So a number that returns after another one starts a new file again, named with (2) after it.",
      },
      {
        q: "Can I split bank statements by account number?",
        a: "Yes, if the account number sits in the same place on each statement. Draw the box around it, and every change of number starts a new file named after that number.",
      },
      {
        q: "Is there a size limit?",
        a: "You can add up to 20 PDFs in one go, each up to 100 MB, with 500 MB and 1,000 pages in total across them. It is free, and no sign-up is needed.",
      },
    ],
    related: ["split-pdf", "split-pdf-by-bookmarks", "split-pdf-by-size", "extract-pdf-pages", "organize-pdf", "merge-pdf"],
  },
  "crop-pdf": {
    lead: "Use this tool to crop PDF pages when the white border around the text is too wide, or when only part of a page matters, such as a chart or a receipt. Trim margins finds the edges for you, and Choose area lets you draw the box yourself. It is a quick way to trim PDF margins before you read a document on a small screen.",
    featuresTitle: "Crop PDF pages by margin or by a box you draw",
    features: [
      { title: "Margins found from what is drawn", text: "Each page is measured from a small picture of itself, so text, photos and scanned pages are all seen the same way. Anything that is not near-white counts as content, a little room is kept around it, and a blank page stays whole." },
      { title: "A box you can fit to the content", text: "Choose area opens the page in a dialog. Drag the box, or move it with the arrow keys and resize it with Shift and the arrows. Fit to content snaps it to what is printed, and the dialog shows the size you will get in millimetres." },
      { title: "A preview of every page first", text: "While the margins are measured, the status counts the pages done. Each tile then dims the part that will be cut, so you can check a page with a stamp or a page number near the edge before you select Crop PDF." },
      { title: "Turned pages and locked files", text: "A page that is stored on its side is cropped the way you see it on screen, so the box never lands on the wrong edge. A password-protected PDF opens once you enter its password, and the cropped copy is saved without one." },
    ],
    howTo: "How to crop a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop a PDF on the page, or choose it from your device. Nothing is uploaded." },
      { name: "Trim the margins or choose an area", text: "Trim margins finds the white edges of every page for you. Choose area lets you drag a box around the part to keep." },
      { name: "Download", text: "The pages show what will be left. Select Crop PDF and download the file." },
    ],
    faq: [
      {
        q: "How do I remove the white margins from a PDF?",
        a: "Add the PDF and keep Trim margins. Every page is measured and the white edges are cut away, so the text fills the page. It helps most on phones and e-readers.",
      },
      {
        q: "Can I crop every page to the same size?",
        a: "Yes. Same crop on every page is on to begin with: one box is used that keeps the content of all pages. Switch it off in More options to trim each page as far as it goes.",
      },
      {
        q: "Is the cropped part deleted from the file?",
        a: "Cropping changes what a page shows and prints. The part outside the box is hidden, not erased, so do not use cropping to hide private details.",
      },
      {
        q: "Does cropping lower the quality?",
        a: "No. Nothing is redrawn: text stays sharp and selectable, and pictures keep their resolution.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The PDF is measured and cropped in your browser, on your device. The file never leaves it.",
      },
      {
        q: "How do I crop a PDF on my phone?",
        a: "Open this page in your phone's browser and add the PDF. Keep Trim margins, or tap Choose area and drag the box with your finger, then select Crop PDF and download the file.",
      },
      {
        q: "Why does it say there are no white margins to trim?",
        a: "Trim margins only cuts paper that is close to white. A scan with a grey border or a page with a coloured background has content right up to the edge, so draw the box with Choose area instead.",
      },
      {
        q: "Can I crop several PDFs at once?",
        a: "Yes, up to 20 files at a time, up to 100 MB each and 1,000 pages in total. With Trim margins each file is measured on its own, and several files download together as one ZIP.",
      },
    ],
    related: ["resize-pdf", "split-pdf-in-half", "rotate-pdf", "delete-pdf-pages", "organize-pdf", "compress-pdf"],
  },
  "resize-pdf": {
    lead: "Resize PDF pages when a file has to match a paper size, for example a Letter document that must be printed or handed in on A4. You can also change PDF page size by adding margins, which makes room for binding holes or a stamp without shrinking anything. Click the pages to change, or leave none picked to resize them all.",
    featuresTitle: "Resize PDF pages to a paper size or add margins",
    features: [
      { title: "Six paper sizes to choose from", text: "The list holds A3, A4, A5, Letter, Legal and Tabloid. Each page is scaled to fit the paper you pick, and the links and notes on it are moved and scaled along with the content, so they stay over the words they belong to." },
      { title: "Margins on the sides you see", text: "On a page that the file stores turned, Top means the top as it shows on screen. Leave a side empty in More options and it takes the common margin. A point or a comma both work for decimals, up to 500 mm a side." },
      { title: "Content the page hid stays hidden", text: "Some PDFs hold more than the page shows, such as trim marks or the rest of a cropped photo. When a page gets larger, that hidden part is not revealed in the new space. It stays out of sight, as it was before." },
      { title: "Text stays text after resizing", text: "Pages are not turned into pictures. The content is placed on the new paper through a scale, so text stays selectable and searchable, and photos keep every pixel they had." },
    ],
    howTo: "How to resize PDF pages",
    steps: [
      { name: "Add your PDF", text: "Drop a PDF on the page, or choose it from your device. Nothing is uploaded." },
      { name: "Pick a page size or margins", text: "Choose a paper size such as A4 or Letter, or switch to Margins and type how much space to add around each page." },
      { name: "Download", text: "Select Resize and download the file. Click pages first if only some of them should change." },
    ],
    faq: [
      {
        q: "How do I change a PDF from Letter to A4?",
        a: "Add the PDF, keep Page size and pick A4. Each page is scaled to fit the new paper and centred, so nothing is cut off.",
      },
      {
        q: "How do I add margins to a PDF?",
        a: "Switch to Margins and type a size in millimetres or inches. The page grows by that much on every side and the content keeps its size. More options lets you set each side on its own.",
      },
      {
        q: "Does resizing stretch the page?",
        a: "No. The content keeps its proportions. When the new paper has a different shape, the page is centred with space on two sides.",
      },
      {
        q: "What happens to pages that lie on their side?",
        a: "A page that is wider than tall gets the paper on its side too, so a landscape slide stays landscape.",
      },
      {
        q: "Is there a size limit?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up and no watermark.",
      },
      {
        q: "Can I type a custom page size?",
        a: "Not at the moment. Pick one of the six paper sizes, or use Margins to make each page larger by an exact amount on each side.",
      },
      {
        q: "Will small pages be enlarged to fill the paper?",
        a: "Yes. With Page size, every picked page is scaled to fill the new paper as far as its shape allows: pages smaller than the paper grow, and larger ones shrink.",
      },
      {
        q: "Can I resize a password-protected PDF?",
        a: "Yes. Enter the password when asked. The resized copy is saved without a password, so keep the original if the file must stay locked.",
      },
    ],
    related: ["crop-pdf", "n-up-pdf", "rotate-pdf", "compress-pdf", "organize-pdf", "merge-pdf"],
  },
  "flip-pdf": {
    lead: "Flip PDF pages to get a mirror image of them, left to right or top to bottom. People mirror PDF pages for iron-on transfers and for designs that are printed on the back of clear film. You can flip every page or only the ones you click, and the pages on screen show the mirrored result before anything is saved.",
    featuresTitle: "Flip PDF pages like a mirror, all or a few",
    features: [
      { title: "A live mirror on every tile", text: "As soon as you pick a direction, the page tiles on screen turn into their mirror image. Click a page to include it and click again to leave it out. Escape clears the picks and Ctrl+A picks every page." },
      { title: "Turned pages flip the way you see them", text: "Some PDFs store a page on its side and turn it for display. Left to right always means left to right as the page appears on your screen, so a landscape page is never mirrored along the wrong axis." },
      { title: "Links follow the mirrored content", text: "Links, notes and form fields move to their mirrored spot, so a link still sits over the words it belongs to. The drawing of a stamp or a filled-in field is moved there but is not itself reversed." },
      { title: "Up to 20 files in one go", text: "Add up to 20 PDFs, up to 100 MB each and 1,000 pages in total. The same direction is used for all of them. One file downloads as a PDF under its own name, and several come back together in a ZIP." },
    ],
    howTo: "How to flip a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop a PDF on the page, or choose it from your device. Nothing is uploaded." },
      { name: "Choose the direction", text: "Left to right mirrors each page like a reflection. Top to bottom turns it over the other way. The pages on screen show the result." },
      { name: "Download", text: "Select Flip and download the mirrored file. Click pages first to flip only those." },
    ],
    faq: [
      {
        q: "How do I mirror a PDF for iron-on transfer printing?",
        a: "Add the PDF, keep Left to right and select Flip. The text reads backwards on paper and the right way round once it is pressed onto fabric.",
      },
      {
        q: "What is the difference between flipping and rotating?",
        a: "Flipping mirrors the page, so text reads backwards. Rotating turns the page in quarter turns and the text stays readable. To turn pages, use Rotate.",
      },
      {
        q: "Can I flip only some pages?",
        a: "Yes. Click the pages to flip; the others stay as they are. With no page picked, every page is flipped.",
      },
      {
        q: "Does flipping lower the quality?",
        a: "No. The page is mirrored as it is, not turned into a picture, so text and drawings stay sharp at any zoom.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The PDF is flipped in your browser, on your device. The file never leaves it.",
      },
      {
        q: "How do I turn a PDF upside down?",
        a: "That is a half turn, which Rotate does: the page goes round 180 degrees and the text stays readable. Top to bottom here mirrors the page instead, so the text reads upside down and backwards.",
      },
      {
        q: "Can I flip a scanned PDF?",
        a: "Yes. A scanned page is a picture inside the PDF, and it is mirrored like any other content, without being compressed again.",
      },
      {
        q: "Can I undo a flip?",
        a: "Yes. Flip the downloaded file again in the same direction and the pages are back the way they were.",
      },
    ],
    related: ["rotate-pdf", "crop-pdf", "resize-pdf", "organize-pdf", "n-up-pdf", "merge-pdf"],
  },
  "add-page-numbers": {
    lead: "Add page numbers to PDF files so readers can cite a page or put loose printouts back in order. Pick a spot along the top or bottom edge and a format such as Page 1 of 9, and start the count at any number you like. It is the quick way to number PDF pages after merging chapters into one file or scanning a stack of paper.",
    featuresTitle: "Add page numbers to a PDF, on every page or some",
    features: [
      { title: "Totals count only numbered pages", text: "When you leave the cover out, it is not counted. Number the other nine pages of a ten-page file from 1 and Page 1 of 9 ends at Page 9 of 9, so the total matches what readers see." },
      { title: "Upright on turned pages", text: "A landscape page that the file stores on its side still gets its number along the edge you see, reading the right way up. Each number is placed for its own page's size, so a file with mixed sizes lines up too." },
      { title: "Font, size and colour of the numbers", text: "Numbers come in a sans, serif or mono face, plain or bold, from 8 to 24 pt. Black, grey, red, blue, green and white are on offer, and white works well on pages with a dark footer band." },
      { title: "Each file counted on its own", text: "Add up to 20 PDFs and each one is numbered from the first number you set, then they download together as a ZIP. If the count should run on from one file to the next, use Bates numbering instead." },
    ],
    howTo: "How to add page numbers to a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop a PDF on the page, or choose it from your device. Nothing is uploaded." },
      { name: "Choose where and how", text: "Pick a corner or the middle of the top or bottom edge, a format such as Page 1 of 9, and the first number. The pages on screen show the numbers." },
      { name: "Download", text: "Select Add page numbers and download the numbered file." },
    ],
    faq: [
      {
        q: "How do I start numbering on the second page?",
        a: "Click the pages that should get a number and leave the cover out. Numbering starts at the first number on the first page you picked.",
      },
      {
        q: "Can I start at a number other than 1?",
        a: "Yes. Set First number to the number the first page should get, for example 5 for a chapter that follows page 4.",
      },
      {
        q: "Which formats can I use?",
        a: "Plain numbers, Page 1, 1 of 9, Page 1 of 9, 1 / 9, a number between dashes, and Roman numerals in capitals or small letters.",
      },
      {
        q: "Will the numbers cover my text?",
        a: "They sit in the margin, at the distance from the edge you choose. If a page has text there too, pick another corner or a smaller distance; the preview shows each page before you download.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The text is added in your browser, on your device. The file never leaves it.",
      },
      {
        q: "Is there a size limit?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up.",
      },
      {
        q: "How do I add page numbers to a PDF on my phone?",
        a: "Open this page in your phone's browser and add the PDF. Position is in the bar, and the format, first number and look are under More options. Tap the Number button and download the file.",
      },
      {
        q: "How do I number the front pages i, ii, iii and the rest 1, 2, 3?",
        a: "Run the tool twice. First click the front pages and pick the small Roman format, then choose Keep going with this file, click the remaining pages and pick plain numbers from 1.",
      },
    ],
    related: ["pdf-header-footer", "watermark-pdf", "organize-pdf", "merge-pdf", "resize-pdf", "edit-pdf"],
  },
  "bates-numbering": {
    lead: "Bates numbering PDF files gives every page of a document set one running number, such as ACME 000001, ACME 000002 and on through the last page of the last file. Law firms use this legal page numbering so any page can be found and cited by its number alone. Add one file or up to 20, then set the text before the number and where the count begins.",
    featuresTitle: "Bates numbering for PDF sets, file after file",
    features: [
      { title: "Padded numbers from 1 to 8 digits", text: "Choose 1, 3, 4, 5, 6 or 8 digits, and the number is filled with leading zeros to that length: six digits, the default, gives 000001. A number that outgrows the padding is written in full, so the count never wraps round." },
      { title: "Exhibit lines that count the files", text: "The Exhibit styles add a file number, so the third file reads Exhibit 3 before its Bates number, and the page styles add a page count that starts again in each file. Files from sets the first exhibit number; a file with no picked pages takes none." },
      { title: "Case details are not remembered", text: "Line style, digits, font and position are kept in this browser for your next set. The text before the number, the start numbers and the result name are cleared on each visit, so one matter's details never turn up on the next." },
      { title: "Pick pages in any file", text: "Click pages to number only those, in any of the files. The count skips the pages you leave out and runs on through the next file, and each page tile shows the exact number it will get before you start." },
    ],
    howTo: "How to add Bates numbers to PDF files",
    steps: [
      { name: "Add your PDFs", text: "Drop one PDF or a whole set on the page, in the order they should be numbered. Nothing is uploaded." },
      { name: "Set the number", text: "Choose the line, the digits, the text before the number and where the count starts, then the font, size and colour. The pages on screen show their numbers." },
      { name: "Download", text: "Select the Number pages button and download the files. The count runs on from each file to the next." },
    ],
    faq: [
      {
        q: "What is Bates numbering?",
        a: "One running number stamped on every page of a set of documents, so any page can be cited by its number alone. Law firms use it for disclosure and exhibits; it works for any large set of papers.",
      },
      {
        q: "Does the count continue from one file to the next?",
        a: "Yes. If the first file has 12 pages and you start at 1, the second file starts at 13. Drag the files into the order you need before you run it.",
      },
      {
        q: "Can I pick up where an earlier set stopped?",
        a: "Yes. Set Starts at to the next number in your sequence, and Files from if your line counts the files as exhibits.",
      },
      {
        q: "Can I write my own line?",
        a: "Yes. Set Line to Your own and type it, with {bates} where the number goes. You can also use {doc} for the file number, {n} for the page in its file, {file} for the file name and {date} for today.",
      },
      {
        q: "Will the number cover what is on the page?",
        a: "It sits in the margin, at the distance from the edge you choose. For pages printed to the edge, set From the edge to Added strip: the page grows by a strip at that edge and nothing on it is covered or shrunk.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The numbers are added in your browser, on your device. The files never leave it.",
      },
      {
        q: "Is there a limit?",
        a: "Up to 20 PDFs at a time, up to 100 MB each, 500 MB and 1,000 pages in total. It is free, with no sign-up and no cap on tasks per hour.",
      },
      {
        q: "Can I add the case name to the downloaded file names?",
        a: "Yes. Type it in Result name starts with, and ACME- turns report.pdf into ACME-report.pdf. Characters a file name cannot hold are dropped.",
      },
    ],
    related: ["add-page-numbers", "pdf-header-footer", "watermark-pdf", "merge-pdf", "organize-pdf", "protect-pdf"],
  },
  "pdf-header-footer": {
    lead: "Add header and footer to PDF pages when a document needs the same line on each page, for example a report title at the top and a confidentiality note at the bottom. Type into any of the six places along the two edges, and page numbers or the file name fill themselves in. It also covers the simple case of a PDF header with one line of text.",
    featuresTitle: "Add a header and footer to PDF pages in six places",
    features: [
      { title: "Lines that share an edge never overlap", text: "A line alone on an edge may use its full width. Add a left and a right line and each takes half; add a centre line too and each gets a third. A line longer than its space is drawn smaller to fit." },
      { title: "Roman numerals and today's date", text: "Type {roman} for i, ii, iii or {ROMAN} for I, II, III. {date} prints today's date the way your browser writes dates, and {file} prints the file's name without .pdf, so each file in a batch gets its own." },
      { title: "Counting starts on the first chosen page", text: "When you click pages to leave a cover out, {n} counts only the pages that get the lines. The first of them shows 1, and {total} is the number of pages you picked." },
      { title: "Your lines are kept for next time", text: "The six lines, the font and the distance from the edge are saved in this browser, so a footer you use every month is ready when you come back. Each line holds up to 120 characters." },
    ],
    howTo: "How to add a header and footer to a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop a PDF on the page, or choose it from your device. Nothing is uploaded." },
      { name: "Type your lines", text: "Fill in any of the six places: left, centre and right of the top and of the bottom edge. Use {n} for the page number, {total} for the last one, {file} for the file name and {date} for today." },
      { name: "Download", text: "Select Add header and footer and download the file. Click pages first to change only those." },
    ],
    faq: [
      {
        q: "Can I have a header and a footer at the same time?",
        a: "Yes. There are three places along the top and three along the bottom, and you can fill in as many as you need in one go.",
      },
      {
        q: "How do I add the date or the file name?",
        a: "Type {date} or {file} where it should appear. Each is replaced on every page; {n} and {total} give Page {n} of {total}.",
      },
      {
        q: "Can I skip the first page?",
        a: "Yes. Click the pages that should get the lines and leave the others out. With no page picked, every page gets them.",
      },
      {
        q: "Does it work for Hindi, Arabic and other scripts?",
        a: "Yes. Text is written with open fonts that cover many scripts, and joined or right-to-left writing is shaped properly, the same way as in our editor.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The text is added in your browser, on your device. The file never leaves it.",
      },
      {
        q: "Is there a size limit?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up.",
      },
      {
        q: "Can I change the font and size of the header?",
        a: "Yes. Choose Sans, Serif or Mono, each also in bold, and a text size between 8 and 24 pt. All six lines share that look and one of six colours.",
      },
      {
        q: "What if the header covers text on my page?",
        a: "Set From the edge to Close to move the lines nearer the edge. If the page has no free margin at all, add room first with the Margins option of Resize PDF, then add the header to the result.",
      },
    ],
    related: ["add-page-numbers", "watermark-pdf", "edit-pdf", "resize-pdf", "merge-pdf", "organize-pdf"],
  },
  "remove-pdf-annotations": {
    lead: "Remove annotations from PDF files when a reviewed document has to go out without the notes and highlights added along the way. Each group of markup has its own switch, so you can delete PDF comments and keep the highlights, or the other way round. Form fields and the page underneath are left as they are.",
    featuresTitle: "Remove annotations from PDF pages by type",
    features: [
      { title: "Replies and pop-ups go with their note", text: "A note is removed together with its pop-up window and every reply in its thread, so nothing is left hanging. A pop-up is never removed on its own, which keeps the notes you chose to keep complete." },
      { title: "Less common kinds included", text: "Squiggly underlines count with highlights, and carets with notes. Sound, video and 3D content sits under Stamps and attachments, together with any kind of annotation the tool does not recognise, so nothing slips through." },
      { title: "Gone from the file, not just hidden", text: "A removed annotation is deleted from the file, text and all, so another program cannot bring a comment back. When two pages share the same annotation, it is only taken off the pages you clean." },
      { title: "Batches report what they found", text: "Clean up to 20 PDFs in one go. A file with nothing of the chosen kinds is named in the result and comes back unchanged, and if none of the files has any, you get a message instead of an empty download." },
    ],
    howTo: "How to remove annotations from a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop a PDF on the page, or choose it from your device. Nothing is uploaded." },
      { name: "Choose what goes", text: "Highlights, drawings, notes and stamps are switched on. Switch off what you want to keep, and switch on Links if those should go too." },
      { name: "Download", text: "Select Clean pages and download the clean file. Click pages first to clean only those." },
    ],
    faq: [
      {
        q: "Which annotations can I remove?",
        a: "Highlights, underlines and strikeouts; drawings and shapes; notes, comments and text boxes; stamps and attached files; and links. Each group has its own switch.",
      },
      {
        q: "Will my links be removed?",
        a: "Only if you switch Links on. Links are how readers move around a file, so they stay unless you ask.",
      },
      {
        q: "Are form fields removed?",
        a: "No. Fields you can fill in stay as they are. To lock what is typed in them, use Flatten.",
      },
      {
        q: "Can I clean only some pages?",
        a: "Yes. Click the pages to clean before you run the tool. With none picked, every page is cleaned.",
      },
      {
        q: "Does it change the text or pictures on the page?",
        a: "No. Only what was added on top of the page is taken off. The page itself is not redrawn.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The file is cleaned in your browser, on your device. It never leaves it.",
      },
      {
        q: "Can I remove only the links?",
        a: "Yes. Switch Links on and the other groups off. The words and pictures stay where they were; they just stop being clickable.",
      },
      {
        q: "How do I remove annotations from a PDF on my phone?",
        a: "Open this page in your phone's browser and add the PDF. The switches are under More options: turn off what you want to keep, then tap the Clean button and download the file.",
      },
    ],
    related: ["flatten-pdf", "edit-pdf-metadata", "edit-pdf", "protect-pdf", "merge-pdf", "organize-pdf"],
  },
  "pdf-bookmarks": {
    lead: "Add bookmarks to PDF files so readers can jump to a chapter from the panel beside the pages, much like the contents page of a printed book. You can rename existing PDF bookmarks, point them at other pages, put sections inside chapters and delete the ones you no longer need. It suits a long report or a scanned book that came with no outline at all.",
    featuresTitle: "Add bookmarks to a PDF and nest them in chapters",
    features: [
      { title: "Every action in a menu", text: "Each row has a menu to add a bookmark below or inside it, move it up or down, move it in or out a level, or delete it. Moving or deleting a bookmark takes the ones under it along, and a new row starts on the page of the row above." },
      { title: "Checks before you save", text: "The save button waits, and says why, until something has changed, every bookmark has a name and every page number is a page of the file. Mistakes are caught on screen rather than in a broken outline." },
      { title: "Room for long, deep outlines", text: "A file can hold up to 2,000 bookmarks, nested up to twelve levels deep, with names of up to 300 characters. A file with more is not cut short: the tool tells you it cannot edit that outline." },
      { title: "Bookmarks that open no page", text: "Some bookmarks open a web address or are only headings. They are listed with an empty page field and keep working as before, until you give one a page number of its own." },
    ],
    howTo: "How to add or edit bookmarks in a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop a PDF on the page, or choose it from your device. Nothing is uploaded." },
      { name: "Edit the list", text: "Select Edit bookmarks. Type a name and a page for each bookmark. The menu on a row adds a bookmark below or inside it, moves it, nests it or deletes it." },
      { name: "Download", text: "Select Save bookmarks and download the file. Readers show the list beside the pages." },
    ],
    faq: [
      {
        q: "What are PDF bookmarks?",
        a: "They are the clickable contents list a PDF reader shows beside the pages, also called the outline. Each one jumps to a page.",
      },
      {
        q: "Can I nest bookmarks to make chapters and sections?",
        a: "Yes. Choose Add inside on a row to put a bookmark under it, or Move in a level to nest an existing one. Up to twelve levels.",
      },
      {
        q: "Does it keep the bookmarks the file already has?",
        a: "Yes. They are listed when the file opens. The ones you leave alone keep their colour, bold or italic style and the exact place they jump to.",
      },
      {
        q: "Can I remove all bookmarks?",
        a: "Yes. Delete every row and save. A deleted bookmark's name is taken out of the file, not just hidden.",
      },
      {
        q: "Will the file open with the bookmarks showing?",
        a: "A file that gets bookmarks is set to open with the bookmarks panel, unless it already asks for another view.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The bookmarks are read and written in your browser, on your device. The file never leaves it.",
      },
      {
        q: "Can I edit PDF bookmarks on my phone?",
        a: "Yes. The list opens the same way on a small screen, and every action is in the menu on each row, so no dragging is needed.",
      },
      {
        q: "Can I add bookmarks to several PDFs at once?",
        a: "No. This tool works on one PDF at a time, up to 100 MB. Save it, then add the next file.",
      },
    ],
    related: ["split-pdf-by-bookmarks", "edit-pdf-metadata", "add-page-numbers", "organize-pdf", "merge-pdf", "edit-pdf"],
  },
  "rename-pdf": {
    lead: "Rename PDF by content when a folder is full of files called scan_0042.pdf or invoice(3).pdf and the real name is printed on the first page. Draw a box around the text once, such as an invoice number or a title, and every file is named after what its own first page has there. It is a quick way to bulk rename PDF files without opening each one.",
    featuresTitle: "Rename PDF files by content, many at a time",
    features: [
      { title: "The box starts where titles usually are", text: "Choose text area opens the first file's first page with a box already across the top, where a title usually sits. Drag or resize it, and the line under the page shows the text it catches as you go." },
      { title: "Names a file system accepts", text: "Characters such as slash, colon and question mark become a dash, line breaks become spaces and hidden characters are dropped. Text longer than 100 characters is cut at a word, so a box that caught a paragraph still gives a usable name." },
      { title: "One file direct, several in a ZIP", text: "A single file downloads under its new name. With up to 20 files, all of them come back in one ZIP, and the result names any file that kept its old name because its box held no text." },
      { title: "Your pattern is kept for next time", text: "The name pattern you type, such as Invoice {text} ({name}), is saved in this browser and is there on your next visit. The box itself is drawn fresh for each new set of files." },
    ],
    howTo: "How to rename PDF files by their content",
    steps: [
      { name: "Add your PDFs", text: "Drop your PDFs on the page, or choose them from your device. Up to 20 at a time. Nothing is uploaded." },
      { name: "Mark the text", text: "Select Choose text area and drag a box around the text to use, such as a title or an invoice number. The first file's new name is shown at once." },
      { name: "Download", text: "Select Rename and download the files under their new names, together in one ZIP." },
    ],
    faq: [
      {
        q: "Where is the text read from?",
        a: "From the first page of each file, inside the box you drew. Every file is named after what its own first page has there.",
      },
      {
        q: "Can I keep part of the old name?",
        a: "Yes. In the name pattern, {text} is the text found, {name} the old name and {n} the file's number. For example: {n} - {text}.",
      },
      {
        q: "What if a file has no text there?",
        a: "It keeps its old name, and you are told which files did. Scanned pages have no text to read until they have been through text recognition.",
      },
      {
        q: "What if two files have the same text?",
        a: "The second gets a number after its name, so no file replaces another.",
      },
      {
        q: "Are the files themselves changed?",
        a: "No. Only the names change. The contents stay exactly as they were.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The text is read in your browser, on your device. The files never leave it.",
      },
      {
        q: "Can I rename password-protected PDFs?",
        a: "Yes. Enter the password so the text can be read. The file you download is the same one you added, so it still needs that password to open.",
      },
      {
        q: "How many PDFs can I rename at once?",
        a: "Up to 20 files at a time, up to 100 MB each and 500 MB in total. It is free, with no sign-up.",
      },
    ],
    related: ["edit-pdf-metadata", "split-pdf-by-text", "merge-pdf", "organize-pdf", "extract-pdf-pages", "protect-pdf"],
  },
  "flatten-pdf": {
    lead: "Flatten PDF online when a filled-in form or a marked-up file has to go out exactly as it looks. Form fields, highlights, notes and stamps are drawn into the page, so the next person cannot retype an answer or delete a comment. It is a common last step before you send a signed application or a contract with comments on it.",
    featuresTitle: "Flatten PDF forms and comments for good",
    features: [
      { title: "Fields only, or fields and comments", text: "Form fields only locks every answer into the page and leaves highlights and notes as normal annotations, so a reviewer can still read and reply to them. Choose Form fields and annotations to draw both in. Attached files and redaction marks are left as they are." },
      { title: "Whole pages as pictures", text: "For the firmest lock, each page becomes one picture at 75, 100, 150 or 220 dpi. Text, fields and hidden layers are gone and only what the page showed is kept, along with the document title. Pick 220 dpi if the file will be printed." },
      { title: "Signed files are flagged", text: "If the file carries a digital signature, flattening keeps how the signature looks, but it can no longer be checked as valid. The result says so, so you can send the signed original instead when the signature has to be verified." },
      { title: "Nothing is dropped without a word", text: "An annotation that has no drawn look in the file stays an annotation, and hidden pop-up notes and replies are removed rather than drawn. Each case is counted in the result, and a file with nothing to flatten says so." },
    ],
    howTo: "How to flatten a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop a PDF on the page, or choose it from your device. You can add several. Nothing is uploaded." },
      { name: "Choose what to flatten", text: "Form fields and annotations together, form fields only, or whole pages as pictures." },
      { name: "Download", text: "Select Flatten PDF and download the file. What was filled in or added is now part of each page." },
    ],
    faq: [
      {
        q: "What does flattening a PDF do?",
        a: "It draws form fields, highlights, notes and stamps into the page itself. They look the same, but can no longer be filled in, moved or deleted.",
      },
      {
        q: "Will the text still be selectable?",
        a: "Yes, unless you choose whole pages as pictures. Then each page becomes one picture and its text can no longer be selected, copied or edited.",
      },
      {
        q: "Does a flattened form keep what I typed?",
        a: "Yes. Each field is drawn with the value it shows. A field that cannot be drawn safely stays fillable, and you are told.",
      },
      {
        q: "Can I undo flattening?",
        a: "No. Keep your original file if you may need to change the form or the notes later.",
      },
      {
        q: "Are links kept?",
        a: "Yes. Links stay clickable. Everything else that sits on top of the page becomes part of it.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The file is flattened in your browser, on your device. It never leaves it.",
      },
      {
        q: "How do I make a PDF non-editable?",
        a: "Flatten it so fields and comments can no longer be changed, then use Protect PDF and set Changes to No changes. For the firmest result, flatten whole pages as pictures: nothing on them can be selected or edited.",
      },
      {
        q: "Can I flatten a password-protected PDF?",
        a: "Yes. Enter the password when asked. The flattened copy is saved without a password, so protect it again if it needs one.",
      },
    ],
    related: ["remove-pdf-annotations", "protect-pdf", "edit-pdf", "create-fillable-pdf", "merge-pdf", "edit-pdf-metadata"],
  },
  "compress-pdf": {
    lead: "Compress PDF files when they are too large to email or to upload to a job or exam portal. To reduce PDF size, the pictures inside are resized to match how big they appear on the page and saved again, while text and drawings stay exactly as they were. Scans and photo-heavy reports shrink the most; a file of plain text may barely change.",
    featuresTitle: "Compress a PDF without touching the text",
    features: [
      { title: "Sharpness in pixels per inch", text: "Sharpness sets how many pixels a picture keeps for each inch it fills on the page: 72 ppi for screens, up to 300 ppi for fine print, or Keep every pixel. A photo shown 4 inches wide at 150 ppi keeps 600 pixels across." },
      { title: "Slimmer fonts, on by default", text: "TrueType fonts the file carries in full keep only the letters it actually uses. The pages are not rewritten, so nothing changes on screen or in print. Small fonts, and fonts a form field may type with, are left whole." },
      { title: "Remove video and sound", text: "Switch this on to take out embedded films, sound clips and the actions that play them. Attached files stay, and the result says how many clips were removed. It stays off unless you choose it." },
      { title: "Print colours left alone", text: "Pictures in CMYK, spot colours or Lab are not packed again, so a print-ready file keeps the colours its printer expects. One-bit line art and pictures under 3 kB are skipped too, and see-through edges keep their transparency." },
    ],
    howTo: "How to compress a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop a PDF on the page, or choose it from your device. You can add several. Nothing is uploaded." },
      { name: "Choose the picture quality", text: "Regular suits most files. Pick Low for the smallest file or Best to keep photos close to the original." },
      { name: "Download", text: "Select Compress and download the smaller file. The result shows how much room you saved." },
    ],
    faq: [
      {
        q: "How does it make a PDF smaller?",
        a: "Pictures are what makes most PDFs heavy. Each one is scaled to the size the page shows it at and packed again, and the file is written without anything it does not use. Scans and photo-heavy files shrink the most.",
      },
      {
        q: "Will the text get blurry?",
        a: "No. Text stays text and drawings stay drawings, exactly as sharp as before, and you can still select and search the text. Only pictures are packed harder.",
      },
      {
        q: "Can the file come out larger?",
        a: "No. If a PDF is already as small as this tool can make it, you get it back as it was, and the page says so.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The PDF is compressed in your browser, on your device. It never leaves it, so there is nothing to delete afterwards.",
      },
      {
        q: "Which setting should I pick for email or a web form?",
        a: "Start with Regular quality at 72 ppi. If the file is still over the limit, pick Low, or turn on Pictures in grey. For printing, pick 150 ppi or more.",
      },
      {
        q: "How do I compress a PDF to 100 KB?",
        a: "There is no box to type a target size into. Pick Low quality, set Sharpness to 72 ppi and turn on Pictures in grey, then check the size shown on the result. If it is still too large, the file may be mostly text and fonts, and Split PDF by size can cut it into parts that fit.",
      },
      {
        q: "Why did my PDF hardly get smaller?",
        a: "It is probably mostly text and drawings, which are already compact, or its pictures were packed tightly before. Pictures in print colours are left as they are too. Lowering quality or sharpness only helps when the file has pictures to give.",
      },
      {
        q: "Can I compress several PDFs at once?",
        a: "Yes. Add up to 20 PDFs, up to 100 MB each and 500 MB in total. They come back in one ZIP, and the result lists each file's size before and after.",
      },
    ],
    related: ["grayscale-pdf", "merge-pdf", "split-pdf", "pdf-to-jpg", "repair-pdf", "protect-pdf"],
  },
  "grayscale-pdf": {
    lead: "Make a grayscale PDF from a colour file when it will be printed in black and white or a form asks for no colour. Every colour in the document, in text, lines and photos alike, becomes a shade of grey inside the file. Text is not turned into a picture, so it stays sharp and searchable. It is how to turn a PDF to black and white and keep the shades in photos.",
    featuresTitle: "Grayscale PDF files that stay sharp in print",
    features: [
      { title: "Choose what loses its colour", text: "Convert everything, only text and drawings, or only pictures. With Pictures only, photos and scans turn grey while red headings and coloured charts drawn in the file keep their colour. Text and drawings only does the opposite." },
      { title: "Make text black", text: "This extra switch writes dark text in pure black instead of dark grey, which prints crisper on office printers. Light text on a dark background keeps its grey so it stays readable, and drawings are never blackened." },
      { title: "Smaller photos", text: "Turn on Smaller photos to pack the grey photos harder for a lighter file, useful when the converted PDF has to go by email. Text and drawings are not affected, and the switch is off unless you choose it." },
      { title: "Every kind of colour converted", text: "Screen colours, print colours (CMYK), spot inks and gradients all become grey, and so do the colours of comments, form text and bookmarks. Anything that keeps its colour, such as a very large picture, is counted in the result." },
    ],
    howTo: "How to convert a PDF to grayscale",
    steps: [
      { name: "Add your PDF", text: "Drop a PDF on the page, or choose it from your device. You can add several. Nothing is uploaded." },
      { name: "Choose what to convert", text: "Everything, only text and drawings, or only pictures." },
      { name: "Download", text: "Select Convert to grayscale and download the file. Every colour is now a shade of grey." },
    ],
    faq: [
      {
        q: "Is the result a real grayscale PDF?",
        a: "Yes. Colours are rewritten as grey values in the file itself, and pictures are saved as grey pictures. A printer needs only black ink for it.",
      },
      {
        q: "Will the text still be selectable and sharp?",
        a: "Yes. Text stays text and drawings stay drawings. Nothing is turned into a picture, so pages print as sharp as before.",
      },
      {
        q: "Does grayscale make a PDF smaller?",
        a: "Often, when the file has photos or scans: a grey picture holds one value per dot where a colour picture holds three or four. Files with only text stay about the same size.",
      },
      {
        q: "Is grayscale the same as black and white?",
        a: "Not quite. Grayscale keeps every shade between black and white, so photos and soft edges still look right. Pure black and white has no shades in between.",
      },
      {
        q: "Are links, bookmarks and form fields kept?",
        a: "Yes. Only colours change. Links, bookmarks, form fields and the text layer of a scan stay as they are.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The file is converted in your browser, on your device. It never leaves it.",
      },
      {
        q: "Can I convert a scanned PDF to grayscale?",
        a: "Yes. A scan is stored as a picture of each page, and every picture is rewritten as a grey one. Choose Everything or Pictures only; both convert scans.",
      },
      {
        q: "Can I convert several PDFs to grayscale at once?",
        a: "Yes. Add up to 20 PDFs, up to 100 MB each and 1,000 pages in total. They are converted with the same settings and come back together in one ZIP.",
      },
    ],
    related: ["compress-pdf", "flatten-pdf", "pdf-to-jpg", "protect-pdf", "merge-pdf", "edit-pdf"],
  },
  "deskew-pdf": {
    lead: "Deskew PDF scans when pages came out of the scanner or the phone at a slant. Crooked pages are harder to read and give worse OCR results. Each page is measured and shown straightened before you download, then turned by the angle it needs, so you can straighten PDF scans without redrawing them.",
    featuresTitle: "Deskew PDF pages with a preview before you save",
    features: [
      { title: "Found from text, rules and tables", text: "The tilt is read from lines of text and from ruled lines and table edges, up to 15° either way. Blank pages and photos give no clear direction, so they are left alone instead of being turned by a guess." },
      { title: "Straightened view before the run", text: "Every tilted page shows straightened in the grid with its turn as a badge, such as −3.0°, while the rest of the file is still being checked. You see the result before anything is saved." },
      { title: "Keep the fix to some pages", text: "Open More options and, under Pages, choose Odd or Even or type pages such as 2-4, 9 or last to limit the automatic fix to those pages. A page you set by hand is turned wherever it is, and pages left untouched stay byte for byte as they were." },
      { title: "Links and fields move with the page", text: "Links and form fields turn with the content, and the page keeps its size. Corners that swing outside the page are trimmed rather than the page being made bigger, so the paper size stays the same." },
    ],
    howTo: "How to deskew a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop the scanned PDF on the page, or choose it from your device. Nothing is uploaded." },
      { name: "Check the pages", text: "Every page is measured and shown straightened. Click a page to set its turn by hand with a slider, a tenth of a degree at a time." },
      { name: "Download", text: "Select Straighten and download the file. Pages that were already straight are left as they were." },
    ],
    faq: [
      {
        q: "How do I straighten a crooked scan?",
        a: "Add the PDF. The tilt of each page is found from its lines of text and corrected, and the pages on screen show the result before you download anything.",
      },
      {
        q: "Does straightening lower the quality?",
        a: "No. The page is turned, not redrawn: scanned pictures keep every pixel and the file barely grows. Tools that redraw the page as a new picture lose sharpness each time.",
      },
      {
        q: "Will searchable text still work after deskewing?",
        a: "Yes. A text layer from OCR turns with the page, so search and copy keep working and stay lined up with the picture.",
      },
      {
        q: "Can I straighten only some pages?",
        a: "Yes. Only pages found tilted are changed. Click any page to set its own turn, or set it to zero to leave it alone. Skip slight tilts leaves pages tilted by less than 1° as they are.",
      },
      {
        q: "What if a page is upside down or on its side?",
        a: "That is a rotation, not a skew. Use Rotate PDF for quarter turns, then deskew for the last few degrees. Tilts up to 15° are corrected here.",
      },
      {
        q: "Are my scans uploaded?",
        a: "No. Pages are measured and straightened in your browser, on your device. They never leave it.",
      },
      {
        q: "Why was a page not straightened?",
        a: "Either it had no clear lines to go by, such as a photo or a blank page, or it was tilted by less than 0.2°. Click the page to set its turn by hand, up to 15° either way.",
      },
      {
        q: "Should I deskew a scan before OCR?",
        a: "Yes. Text that sits level is read more accurately, so straighten the pages here first and then run OCR PDF on the result.",
      },
    ],
    related: ["rotate-pdf", "crop-pdf", "ocr-pdf", "split-pdf-in-half", "grayscale-pdf", "compress-pdf"],
  },
  "ocr-pdf": {
    lead: "OCR PDF scans when you need to search their words or copy them out. A scanner or phone camera saves each page as a picture, so the text in it cannot be found or quoted. Recognition reads the words and lays them over the page, invisible, which turns the file into a searchable PDF that looks just as before. You can also get the text as a plain file.",
    featuresTitle: "OCR PDF scans and keep every page as it was",
    features: [
      { title: "Language data fetched once", text: "Each language is a download of under 4 MB, fetched the first time you use it and then kept by your browser, so later runs start sooner. A first visit starts on your browser's language when it is one of the 72." },
      { title: "Searchable PDF, text file or both", text: "Choose a searchable PDF, a plain text file with every page in order, or both together in a ZIP. The text file includes the pages that already had text, so it holds the whole document." },
      { title: "Pages on their side handled", text: "A page saved on its side gets its text layer turned with it, so a selection lines up with the words as you see them. Pages are read at 300 dpi, up to three at a time, or fewer on a small device." },
      { title: "A clear count at the end", text: "The result says how many pages were read and how many already had their own text. If no text could be found at all, the file is handed back unchanged and you are told why." },
    ],
    howTo: "How to OCR a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop the scanned PDF on the page, or choose it from your device. Nothing is uploaded." },
      { name: "Pick the language", text: "Choose the language the pages are written in, and a second one if the document mixes two. Choose a searchable PDF, a text file, or both." },
      { name: "Download", text: "Select Read text and download the result. The pages look the same, and their text can now be searched, selected and copied." },
    ],
    faq: [
      {
        q: "How do I make a scanned PDF searchable?",
        a: "Add the PDF, pick its language and select Read text. The text found on each page is laid over it, invisible, exactly where the words are, so search, select and copy work in any PDF reader.",
      },
      {
        q: "Does OCR change how my pages look?",
        a: "No. The scan is not redrawn or compressed again. Only an invisible layer of text is added, so the file grows by a few kilobytes a page.",
      },
      {
        q: "Is there a page limit?",
        a: "Up to 20 files and 1,000 pages at a time, and there is no daily limit: every page is read on your own device. Long documents take longer, and you can cancel at any time.",
      },
      {
        q: "Which languages can it read?",
        a: "72 languages, among them English, Hindi, Spanish, French, German, Portuguese, Arabic, Russian, Chinese, Japanese and Korean. You can pick two at once for a mixed document.",
      },
      {
        q: "What about pages that already have text?",
        a: "They are left as they are, so a file that mixes typed and scanned pages does not end up with doubled text. If the text came from an earlier OCR, turn on Replace text from an earlier OCR: the old hidden text is taken out and the pages are read afresh.",
      },
      {
        q: "How accurate is it?",
        a: "Clean scans at 300 dpi read very well. Small, faint or tilted print reads worse, so check the result before relying on it. Straightening the pages first with Deskew PDF helps.",
      },
      {
        q: "Are my scans uploaded?",
        a: "No. The recogniser and its language data are downloaded to your browser once, and the pages are read there. They never leave your device.",
      },
      {
        q: "Can OCR read handwriting?",
        a: "No. It reads printed and typed text. Handwritten words are not recognised, so check any handwritten parts of a scan by eye.",
      },
    ],
    related: ["deskew-pdf", "pdf-to-text", "rotate-pdf", "grayscale-pdf", "compress-pdf", "extract-images"],
  },
  "repair-pdf": {
    lead: "Repair PDF files when a PDF won't open, shows an error or has fewer pages than it should. This usually happens after a download or copy stopped early, or when an email program added text to the file. The tool reads what is still in the file piece by piece and writes it out as a sound PDF, so you can get the pages back instead of asking for the file again.",
    featuresTitle: "Repair PDF files other apps refuse to open",
    features: [
      { title: "Takes files nothing else will open", text: "A file that cannot be read at all is still accepted. It shows as one placeholder page marked Damaged, and the repair works from the raw contents of the file instead of the broken parts that stop readers." },
      { title: "Lost page lists rebuilt", text: "When the list of pages is broken or gone, every page still in the file is found and put back in file order. Each page gets back the size and resources it inherited, and pages a damaged list skipped are added after the others." },
      { title: "Healthy files pass straight through", text: "A file that is not damaged comes back sound with nothing to report, so you can add several files without checking each one first. Up to 20 PDFs can be repaired in one go and come back in one ZIP." },
      { title: "No dead links left behind", text: "Bookmarks, links and form fields that pointed to a page that could not be saved are dropped with it, so the repaired file has nothing that leads nowhere. A damaged font or picture inside a page is kept as it is." },
    ],
    howTo: "How to repair a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop the damaged PDF on the page, or choose it from your device. A file that will not open anywhere is taken too. Nothing is uploaded." },
      { name: "Repair", text: "Select Repair PDF. The file is read piece by piece and written out as a sound PDF." },
      { name: "Download", text: "Download the repaired file. You are told when some pages could not be recovered." },
    ],
    faq: [
      {
        q: "What kind of damage can be repaired?",
        a: "A file that was cut short by a failed download or copy, has text in front of it from an email, or has a broken index. Every page that is still whole in the file is recovered.",
      },
      {
        q: "Can every damaged PDF be repaired?",
        a: "No. What is missing from the file cannot be brought back. If only half of it arrived, the pages in that half are recovered and you are told how many are gone.",
      },
      {
        q: "Will the text still be selectable?",
        a: "Yes. Pages are recovered as they were, with their text, fonts, pictures and links. Only when a file can be shown but not rebuilt are its pages saved as pictures, and you are told.",
      },
      {
        q: "My PDF opens in one app but not another. Will this help?",
        a: "Often. The repaired file gets a clean structure and a fresh index, which stricter apps need.",
      },
      {
        q: "Does it work on password-protected files?",
        a: "Yes, if you know the password. You are asked for it, and the repaired file is saved without one.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The file is repaired in your browser, on your device. It never leaves it.",
      },
      {
        q: "Why won't my PDF open?",
        a: "Most often the file was cut short by a download or copy that stopped early, or something was added to it on the way. Sometimes it is not a PDF at all, only named like one. Add it here: if PDF content is left in it, the repair recovers what it can.",
      },
      {
        q: "How large a PDF can I repair?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up.",
      },
    ],
    related: ["compress-pdf", "unlock-pdf", "merge-pdf", "extract-pdf-pages", "pdf-to-jpg", "flatten-pdf"],
  },
  "edit-pdf-metadata": {
    lead: "Edit PDF metadata to set the title, author, subject and keywords stored inside a file, the details a reader shows under Properties. Use it to change a PDF title that still says Untitled or the name of an old template, or to remove PDF metadata such as the author and the program that made the file before you send it outside your team.",
    featuresTitle: "Edit PDF metadata fields or clear them all",
    features: [
      { title: "Filled in from the file", text: "As soon as the PDF opens, the form shows what it already holds, including Made with and PDF made by, the two fields that name the programs behind it. Change one field and the others stay exactly as the file wrote them." },
      { title: "Remove all goes past the basics", text: "Besides the main details, Remove all clears the XML details stored on single pages and pictures, the private notes some programs leave behind and the file's identifier. Data written inside a photo's own file, such as camera details, is not touched." },
      { title: "Room for 20 fields of your own", text: "The form holds up to 20 custom fields next to the standard ones. A name can be up to 120 characters. It cannot repeat another field or use a name kept for the dates, and the form tells you before you save." },
      { title: "PDF/A files are flagged", text: "Some archives require the PDF/A standard, which keeps its mark in the XML copy of the details. That copy has to go when the details change, so the result tells you when a file loses its PDF/A claim." },
    ],
    howTo: "How to edit PDF metadata",
    steps: [
      { name: "Add your PDF", text: "Drop a PDF on the page, or choose it from your device. Its details are filled in for you. Nothing is uploaded." },
      { name: "Change the details", text: "Edit the title, author, subject and keywords, add fields of your own, or choose Remove all to clear everything." },
      { name: "Download", text: "Select Save metadata and download the file. The pages are not changed." },
    ],
    faq: [
      {
        q: "What is PDF metadata?",
        a: "Details stored inside the file: its title, author, subject, keywords, the program that made it and the dates it was made and changed. Readers show them under Properties.",
      },
      {
        q: "How do I remove all metadata from a PDF?",
        a: "Choose Remove all. The title, author, keywords, dates and the hidden XML copy of the same details are all taken out.",
      },
      {
        q: "Can I add my own fields?",
        a: "Yes. Select Add a field and give it a name and a value, for example a project code.",
      },
      {
        q: "Can I set the same details on several files?",
        a: "Yes. Add up to 20 PDFs and the same details are written to each one.",
      },
      {
        q: "Does editing metadata change the pages?",
        a: "No. Only the details about the file change. Pages, text and pictures stay as they are.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The details are read and written in your browser, on your device. The file never leaves it.",
      },
      {
        q: "Can I change the creation date of a PDF?",
        a: "No, dates cannot be typed in. Saving keeps the creation date and sets the modified date to the moment you save, and Remove all takes both out.",
      },
      {
        q: "Can I edit the metadata of a password-protected PDF?",
        a: "Yes. Enter the password when the file opens and its details are filled in as usual. The copy you download has no password.",
      },
    ],
    related: ["remove-pdf-annotations", "flatten-pdf", "protect-pdf", "merge-pdf", "edit-pdf", "organize-pdf"],
  },
  "watermark-pdf": {
    lead: "Watermark PDF pages with a word such as DRAFT or CONFIDENTIAL, or with your logo, so anyone who opens or prints the file sees its status. It works like a PDF stamp you can place once in the middle, along the top or bottom edge, or repeated across the page. Every page on screen shows the mark at its real size and strength before you download.",
    featuresTitle: "Watermark PDF files with text or your logo",
    features: [
      { title: "Angles and positions to choose from", text: "Lay the mark level, rising, falling or upright, and put it in the centre, at the top, at the bottom or repeated in rows. Strength goes from 10 to 100 percent. Out of the box you get a red, bold DRAFT at 30 percent, on a rising angle." },
      { title: "Text that never runs off the page", text: "Pick a sans, serif or mono face, plain or bold, from 24 to 144 pt in one of six colours. If the words are too long for the page at the size you chose, they are made smaller so the whole watermark stays on the paper." },
      { title: "Pictures keep their shape", text: "A PNG or JPG goes into the file as it is, and other pictures your browser can open, such as WebP, are turned into PNG first. Choose Small, Medium or Large: the logo keeps its proportions and stays inside the page, even when turned." },
      { title: "Joined and right-to-left scripts", text: "Watermark text is written with open fonts and shaped by the same engine as our editor, so Hindi, Arabic and other joined or right-to-left writing prints correctly. In those scripts a see-through mark is drawn in the lighter colour it would show on white paper." },
    ],
    howTo: "How to add a watermark to a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop a PDF on the page, or choose it from your device. Nothing is uploaded." },
      { name: "Type the text or choose a picture", text: "Type a word such as DRAFT, or pick a logo. Set where it goes, the angle and how strong it is. The pages on screen show the result." },
      { name: "Download", text: "Select Add watermark and download the file. Click pages first to mark only those." },
    ],
    faq: [
      {
        q: "Can I use my logo as a watermark?",
        a: "Yes. Switch to Picture and choose a PNG or JPG. A PNG with a see-through background blends in best. You can set its size and strength.",
      },
      {
        q: "How do I make the watermark lighter?",
        a: "Lower Strength. At 20 to 30 percent the watermark is clear to see while the page under it stays easy to read.",
      },
      {
        q: "Can I repeat the watermark across the page?",
        a: "Yes. Set Position to Repeated and it is laid out in rows that cover the whole page.",
      },
      {
        q: "Can the watermark be removed later?",
        a: "It becomes part of each page, so it does not come off by accident. Keep your original file if you may need a clean copy.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The watermark is added in your browser, on your device. The file never leaves it.",
      },
      {
        q: "Is there a size limit?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up.",
      },
      {
        q: "Does the watermark go over or under the text?",
        a: "Over it. The mark is drawn on top of each page, so a low Strength is what keeps the page underneath easy to read.",
      },
      {
        q: "How do I add a CONFIDENTIAL watermark to a PDF?",
        a: "Type CONFIDENTIAL as the text, keep it red and bold, and choose Centre or Repeated as the position. Select the Watermark button and every page you picked carries the word.",
      },
    ],
    related: ["add-page-numbers", "pdf-header-footer", "protect-pdf", "edit-pdf", "compress-pdf", "merge-pdf"],
  },
  "n-up-pdf": {
    lead: "N-up PDF printing puts several pages on one sheet: 2, 4, 8 or 16 of them. It saves paper when you print slides or long drafts, and gives you a review copy that shows many pages at a glance. This tool builds the new sheets as a PDF you can print anywhere or share, so you do not depend on a printer setting for multiple pages per sheet.",
    featuresTitle: "N-up PDF layouts with 2, 4, 8 or 16 pages a sheet",
    features: [
      { title: "The grid follows the page shape", text: "Upright pages sit side by side and wide pages stack, so the sheet stays close to the shape of a page. For upright pages, two make a 2 by 1 grid, four a 2 by 2, eight a 4 by 2 and sixteen a 4 by 4." },
      { title: "Sheet count before you run it", text: "The status line shows how many pages you added and how many sheets they will make, for example 37 pages and 10 sheets at 4 per sheet. A last sheet that is not full is fine." },
      { title: "Turned and mixed-size pages", text: "A page that was turned in the original is placed the way you saw it. Every page is scaled to fit its own cell and centred there, so a file that mixes sizes still lines up. The sheet size comes from the first page." },
      { title: "A lean file that keeps its details", text: "Fonts and pictures that the pages share are stored once in the new file, not once per page. The title, author and subject of the original are carried over to the arranged PDF." },
    ],
    howTo: "How to put several PDF pages on one sheet",
    steps: [
      { name: "Add your PDF", text: "Drop a PDF on the page, or choose it from your device. Nothing is uploaded." },
      { name: "Choose the pages per sheet", text: "Pick 2, 4, 8 or 16. More options sets the order, and whether the paper keeps its size." },
      { name: "Download", text: "Select Arrange pages and download the file, ready to print on fewer sheets." },
    ],
    faq: [
      {
        q: "How do I print two pages per sheet?",
        a: "Add the PDF and keep 2. Each sheet holds two pages side by side. Print the new file as usual, or switch on Keep the paper size to get the same paper with smaller pages.",
      },
      {
        q: "Will the pages become smaller?",
        a: "Not unless you ask. By default the sheet grows, so two A4 pages make one A3 sheet at full size. With Keep the paper size the pages shrink to share one sheet.",
      },
      {
        q: "Can I change the order of the pages on the sheet?",
        a: "Yes. Pages go across, then down. More options can fill each column first, or start from the right for documents that read right to left.",
      },
      {
        q: "Does the text stay sharp?",
        a: "Yes. Pages are placed as they are, not as pictures, so text stays text and prints crisply at any size.",
      },
      {
        q: "Do links still work?",
        a: "Web links keep working on the new sheets. Links that jump to another page, and form fields, are left out, because the pages they belonged to are now parts of a sheet.",
      },
      {
        q: "Is there a size limit?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up and no watermark.",
      },
      {
        q: "How do I put 4 pages on one page in a PDF?",
        a: "Add the PDF, pick 4 and select Arrange pages. Each sheet holds four pages in two rows, read across and then down.",
      },
      {
        q: "Can I arrange only some of the pages?",
        a: "Not in this tool: it places every page of the file. Take the pages you need out first with Extract pages, then arrange that file.",
      },
    ],
    related: ["resize-pdf", "merge-pdf", "organize-pdf", "split-pdf-in-half", "compress-pdf", "rotate-pdf"],
  },
  "split-pdf-in-half": {
    lead: "Split PDF pages in half when a scanner or copier caught two pages on every sheet, as happens when an open book or an A3 sheet goes on the glass. Each sheet is cut into two pages in reading order, so the file ends up with one page per page, easier to read on a phone or to print on A4. You can also cut a PDF page in half across, top from bottom.",
    featuresTitle: "Split PDF pages in half down the middle or across",
    features: [
      { title: "Auto reads each page as shown", text: "Auto judges every page by how it appears on screen, not how it is stored. A sheet saved with a rotation setting is still cut into left and right when it looks wide, and into top and bottom when it looks tall." },
      { title: "The file does not double in size", text: "Both halves point at the same page content and the same pictures, which are stored once. Cutting a 40-sheet scan gives 80 pages without making the file twice as heavy." },
      { title: "Bookmarks, links and fields follow", text: "Bookmarks keep working and open the first half of their old sheet. A link, note or form field moves to the half where its middle sits, so it stays on the page where you expect it." },
      { title: "Choose the cut yourself", text: "When Auto is not what you want, for example on a square sheet, pick Left / right or Top / bottom. That choice and the switches in More options are still set the next time you open the tool in this browser." },
    ],
    howTo: "How to split PDF pages in half",
    steps: [
      { name: "Add your PDF", text: "Drop a PDF with two pages on each sheet, such as a scanned book. Nothing is uploaded." },
      { name: "Choose the cut", text: "Auto cuts wide sheets into left and right pages and tall sheets into top and bottom. Click a cover or a fold-out to keep it whole." },
      { name: "Download", text: "Select Split in half and download a PDF with one page per page." },
    ],
    faq: [
      {
        q: "How do I split an A3 scan into two A4 pages?",
        a: "Add the PDF and select Split in half. Each A3 sheet is cut down the middle into two A4 pages, left page first.",
      },
      {
        q: "Does cutting pages in half reduce quality?",
        a: "No. Nothing is redrawn or recompressed. Each half is the same page shown through a smaller frame, so text stays sharp and searchable.",
      },
      {
        q: "Can I keep the cover as one page?",
        a: "Yes. Click the pages you want cut and leave the cover unpicked. Pages you do not pick stay whole and keep their place.",
      },
      {
        q: "My book reads right to left. Can the right page come first?",
        a: "Yes. Open More options and switch on Right page first.",
      },
      {
        q: "I scanned an unstapled booklet. Can the pages be put back in order?",
        a: "Yes. Switch on Booklet scan in More options. Sheets scanned as 12-1, 2-11, 10-3 and so on come out as pages 1 to 12.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The pages are cut in your browser, so your scans stay on your device.",
      },
      {
        q: "Will the two halves be the same size?",
        a: "Yes. Every sheet is cut exactly through its middle, so each half is half the sheet. If a scan sits off centre, trim it first with Crop PDF.",
      },
      {
        q: "Is the other half of the page deleted?",
        a: "No. Each new page frames one half of the sheet, and the other half stays in the file, hidden from view. Do not rely on it to remove private content.",
      },
    ],
    related: ["split-pdf", "crop-pdf", "organize-pdf", "rotate-pdf", "extract-pdf-pages", "split-pdf-by-size"],
  },
  "delete-pdf-pages": {
    lead: "Delete pages from PDF files when a scan has picked up blank backs, or a document holds pages that should not be sent on. Mark them on the page grid or type their numbers, then download the same PDF without them, under its original name. You can remove pages from a PDF this way without printing it again or rebuilding it in another program.",
    featuresTitle: "Delete pages from a PDF and keep the rest untouched",
    features: [
      { title: "Mark pages from the keyboard", text: "Space marks the focused page and Shift+Space marks the whole run up to it. Delete or Backspace marks a page too, and Escape clears every mark, so a long file can be cleaned without reaching for the mouse." },
      { title: "At least one page always stays", text: "If every page of a file is marked, the field asks you to keep at least one, naming the file when several are loaded, and the Delete button waits. You never download an empty PDF by accident." },
      { title: "The result counts what was removed", text: "When the run is done, the result line gives the new page count and file size, then how many pages were deleted. With several files, each comes back under its own name inside one ZIP." },
      { title: "Lighter files, optional bookmarks", text: "Pictures and fonts used only by the deleted pages are left out of the new file, so it usually gets lighter. Turn on Remove bookmarks in More options for a copy with no outline at all." },
    ],
    howTo: "How to delete pages from a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop one or more PDF files on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Mark the pages to delete", text: "Click each page to remove, or type them, for example 2, 5-7, last. Marked pages stay in view, so one more click brings a page back." },
      { name: "Download", text: "Select Delete and download the PDF without those pages." },
    ],
    faq: [
      {
        q: "How do I delete pages from a PDF?",
        a: "Add the PDF, click the pages you want gone (or type them), then select Delete. You download the same PDF without those pages.",
      },
      {
        q: "Can I undo a page I marked by mistake?",
        a: "Yes. Marked pages stay in place, dimmed with a bin badge. Click one again to keep it, or clear all marks at once.",
      },
      {
        q: "Can I delete the last page of several PDFs at once?",
        a: "Yes. Add the files and type last. Each file loses only its own last page, whatever its length.",
      },
      {
        q: "Does deleting pages change the rest of the PDF?",
        a: "No. The other pages are copied as they are, and bookmarks to them keep working. Bookmarks to a deleted page are dropped.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. Deleting pages runs in your browser, so your files stay on your device.",
      },
      {
        q: "Is there a size limit?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up and no watermark.",
      },
      {
        q: "How do I delete a blank page from a scanned PDF?",
        a: "Add the PDF, find the blank page among the thumbnails and click it so it is marked, then select Delete. The other pages are copied as they are.",
      },
      {
        q: "Can I delete pages from a password-protected PDF?",
        a: "Yes, if you know the password. Type it when the file asks for it; the copy you download opens without one.",
      },
    ],
    related: ["extract-pdf-pages", "split-pdf", "organize-pdf", "rotate-pdf", "merge-pdf", "compress-pdf"],
  },
  "rotate-pdf": {
    lead: "Rotate PDF pages that open sideways or upside down, which is common with scans and with phone photos saved as PDF. You can turn every page, only the odd or even ones, or a single page, and the new angle is written into the file. To rotate PDF and save it for good is the point: anyone you send it to sees the pages the right way up.",
    featuresTitle: "Rotate PDF pages and keep everything else as it was",
    features: [
      { title: "Odd and even counted per file", text: "Odd and Even count from the first page of each file. In a batch of double-sided scans, every back page can be turned in one go, even when the files have different lengths." },
      { title: "Bookmarks, links and forms untouched", text: "The file is edited in place rather than rebuilt, so bookmarks, links, form fields and the stored title stay as they were. A page that already had a turn saved simply gets your turn added to it." },
      { title: "Keyboard keys on every page", text: "Focus a page and press ] to turn it right or [ to turn it left. Each page also has its own pair of rotate buttons, and Reset puts every page back the way it opened." },
      { title: "Thumbnails turn as you click", text: "Every change shows on the page thumbnails straight away, so you can check the whole file before saving. Until a page has been turned, the tool says No changes yet." },
    ],
    howTo: "How to rotate a PDF",
    steps: [
      { name: "Add your PDF", text: "Drop one or more PDF files on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Rotate the pages", text: "Turn all, odd or even pages left or right, or use the arrows on a single page." },
      { name: "Save", text: "Select Rotate PDF and download the result. Several files come back as one ZIP." },
    ],
    faq: [
      {
        q: "How do I rotate a PDF and save it permanently?",
        a: "Rotate the pages here, then select Rotate PDF and download the file. The new orientation is saved in the PDF itself, so it opens the same way in every viewer.",
      },
      {
        q: "Does rotating a PDF reduce its quality?",
        a: "No. Only the page orientation setting changes. Text, images and fonts are not re-rendered or recompressed.",
      },
      {
        q: "Can I rotate just one page?",
        a: "Yes. Each page has its own rotate buttons, and you can also turn only the odd or the even pages.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. Rotation runs in your browser, so your files stay on your device.",
      },
      {
        q: "Can I rotate a password-protected PDF?",
        a: "Yes. Enter the password when asked and the file is rotated in your browser.",
      },
      {
        q: "How many files can I rotate at once?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up and no watermark.",
      },
      {
        q: "Why does my PDF open sideways?",
        a: "Scanners and phone cameras sometimes store a page with the wrong turn, or a landscape page was scanned upright. Rotating it here fixes the saved angle, so it opens the right way up everywhere.",
      },
      {
        q: "What if a scan is only a little crooked?",
        a: "Rotate turns pages in quarter turns only. For a slight tilt, use Deskew PDF, which straightens pages by a few degrees.",
      },
    ],
    related: ["organize-pdf", "delete-pdf-pages", "merge-pdf", "split-pdf", "crop-pdf", "compress-pdf"],
  },
  "organize-pdf": {
    lead: "Organize PDF pages when a document is nearly right but its pages are out of order or a few of them do not belong. Every page shows as a thumbnail you can drag, turn, duplicate or remove, and you can bring in pages from other PDFs and images. Rearrange PDF pages until the order reads well, then save the whole thing as one new file.",
    featuresTitle: "Organize PDF pages by dragging them into place",
    features: [
      { title: "Select pages by their position", text: "The Select menu picks every page in an odd or an even position, inverts the current choice, or takes them all. The chosen pages can then be moved, turned or removed together." },
      { title: "Keep only the pages of one file", text: "With several files loaded, the Remove menu offers Keep only for each of them, which clears every page that came from the others in one step. Remove all empties the board when you want to start again." },
      { title: "Blank pages that match their neighbour", text: "A blank page you insert takes the size of the page in front of it, so a notes page in a landscape deck comes out landscape too. Duplicate puts a copy of a page right after the original." },
      { title: "Full control from the keyboard", text: "Arrow keys move between pages and Alt with an arrow key moves the page itself. Move to position sends a page, or a whole selection, to a numbered place, which helps in files of several hundred pages." },
    ],
    howTo: "How to organize PDF pages",
    steps: [
      { name: "Add your files", text: "Drop one or more PDFs or images on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Arrange the pages", text: "Drag pages into order, rotate, duplicate or remove them, and add blank pages or pages from another file." },
      { name: "Save", text: "Select Save PDF and download one PDF with the pages in the order you set." },
    ],
    faq: [
      {
        q: "How do I rearrange pages in a PDF?",
        a: "Add the PDF and drag each page to its new place. You can also select several pages and move them together, or move a page to a numbered position.",
      },
      {
        q: "Can I reverse the page order?",
        a: "Yes. Sort, then Reverse order turns the whole document around. With pages selected, only those pages swap places, end for end.",
      },
      {
        q: "My scanner made all the fronts, then all the backs. Can I fix the order?",
        a: "Yes. Sort, then Two-sided scan order puts a scan of all fronts followed by all backs in reverse into the right order: front 1, back 1, front 2 and so on.",
      },
      {
        q: "Can I undo a change?",
        a: "Yes. Undo and Redo step back and forward through every change, and Ctrl+Z works too.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. Organizing runs in your browser, so your files stay on your device.",
      },
      {
        q: "Are bookmarks kept?",
        a: "Yes. Bookmarks follow their pages when you move them, and the links inside the document keep working.",
      },
      {
        q: "How many pages can I organize?",
        a: "Up to 50 files at a time, up to 100 MB each, 500 MB and 1,000 pages in total. It is free, with no sign-up and no watermark.",
      },
      {
        q: "Can I add pages from another PDF?",
        a: "Yes. Choose Add, then Pages from a file, and pick only the pages you need. Pages of a file you already loaded can be added again from the same menu.",
      },
    ],
    related: ["merge-pdf", "combine-reorder-pdf", "delete-pdf-pages", "rotate-pdf", "alternate-mix-pdf", "split-pdf"],
  },
  "combine-reorder-pdf": {
    lead: "Combine and reorder PDF pages when the finished document has to mix pages from several files, for example slides from one deck with appendix pages from another. Every page of every file sits on one board, so you can place them in any sequence before saving a single PDF. It suits anyone who wants to merge PDF pages in any order instead of file after file.",
    featuresTitle: "Combine and reorder PDF pages on a single board",
    features: [
      { title: "Every page labelled by its file", text: "Each file gets a letter, and each page shows that letter with its page number, such as A3 or B12. After plenty of dragging you can still tell at a glance where every page came from." },
      { title: "Dragging that works on touch screens", text: "On a phone or tablet, press and hold a page for a moment and it lifts, so ordinary swipes still scroll the board. Near the top or bottom edge, the board scrolls by itself while you drag." },
      { title: "All the merge settings included", text: "The options panel holds the same settings as Merge PDF: a clickable contents page, how bookmarks and form fields are handled, file names in the footer, equal page widths and padding for double-sided printing. Your choices are remembered on this device." },
      { title: "Pages copied as they are", text: "The result is saved under the first file's name with _merged added, and every page is copied rather than redrawn. Text stays selectable and pictures keep their resolution, however much you move them around." },
    ],
    howTo: "How to combine and reorder PDF pages",
    steps: [
      { name: "Add your files", text: "Drop PDFs and images on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Reorder the pages", text: "Every page of every file shows at once. Drag pages between files, rotate or remove them." },
      { name: "Combine and save", text: "Pick any options, select Combine PDF and download one PDF with your pages in order." },
    ],
    faq: [
      {
        q: "How do I combine pages from different PDFs in any order?",
        a: "Add the files and drag their pages into the order you want. Pages from different files can sit side by side, then Combine PDF saves them as one document.",
      },
      {
        q: "Can I take only some pages from a file?",
        a: "Yes. Remove the pages you don't need, or use Add pages to pick just a few pages from another file.",
      },
      {
        q: "Can I undo a change?",
        a: "Yes. Undo and Redo step back and forward through every change, and Ctrl+Z works too.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. Everything runs in your browser, so your files stay on your device.",
      },
      {
        q: "Can I add images too?",
        a: "Yes. JPG, PNG, GIF, BMP, WebP and TIFF images become pages, each on its own page.",
      },
      {
        q: "How many files can I combine?",
        a: "Up to 50 files at a time, up to 100 MB each, 500 MB and 1,000 pages in total. It is free, with no sign-up and no watermark.",
      },
      {
        q: "What is the difference between Merge and Combine & reorder?",
        a: "They do the same job. Merge PDF opens on the list of files, which suits joining whole documents; Combine & reorder opens on every page, which suits mixing pages from different files.",
      },
      {
        q: "Can I use the same page twice?",
        a: "Yes. Choose Duplicate in the page's menu. The copy appears right after it and can be dragged anywhere in the document.",
      },
    ],
    related: ["merge-pdf", "organize-pdf", "alternate-mix-pdf", "split-pdf", "jpg-to-pdf", "rotate-pdf"],
  },
  "alternate-mix-pdf": {
    lead: "Alternate PDF pages when one document arrives as two files, most often a stack scanned fronts first and backs second on a single-sided scanner. Add both, set the backs to reverse if needed, and the pages are put back into reading order. The same tool can collate PDF files such as questions and answers, or interleave a translation with its original, page by page.",
    featuresTitle: "Alternate PDF pages from two files into one",
    features: [
      { title: "Three or more files take turns", text: "Mixing is not limited to two files. Files take their turns in the order they are listed, round after round, and one that runs out early drops out while the others carry on." },
      { title: "Check the order before saving", text: "Switch to the Pages view to see the mixed order exactly as it will be saved. Pages there are read only, and Enter shows any page larger so you can check a scan." },
      { title: "A hint for single-file scans", text: "If you add only one PDF, the page offers to open it in Organize PDF. Its Two-sided scan order fixes a single file that holds all the fronts followed by all the backs in reverse." },
      { title: "Bookmarks left out on purpose", text: "Once pages from different files are woven together, their old bookmarks would point in a jumbled order, so the mixed file has none. Form fields are kept, and fields with repeated names get a number." },
    ],
    howTo: "How to alternate pages from two PDFs",
    steps: [
      { name: "Add two or more files", text: "Drop the PDFs or images on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Set each file", text: "Put the files in order, read any of them in reverse, and choose how many pages each gives per turn." },
      { name: "Mix and save", text: "Check the result in the Pages view, select Mix PDFs and download one PDF." },
    ],
    faq: [
      {
        q: "How do I combine odd and even pages into one PDF?",
        a: "Add the file with the odd pages first and the file with the even pages second, then select Mix PDFs. The pages alternate: 1 from the first file, 1 from the second, and so on.",
      },
      {
        q: "My back pages were scanned in reverse. What do I do?",
        a: "Set that file to Reverse. It is then read from its last page to its first, so the pages still come out in order.",
      },
      {
        q: "Can I take more than one page at a time from a file?",
        a: "Yes. Pages per turn sets how many pages each file gives before the next file's turn. When one file runs out, the rest of the other follows at the end.",
      },
      {
        q: "Can I put the same page between every group, like a separator?",
        a: "Yes. A one-page file has a Repeat switch, on by default: its page then comes back every round, but never after the last real page.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. Mixing runs in your browser, so your files stay on your device.",
      },
      {
        q: "How many files can I mix?",
        a: "Up to 50 files at a time, up to 100 MB each, 500 MB and 1,000 pages in total. It is free, with no sign-up and no watermark.",
      },
      {
        q: "How do I scan double-sided pages with a single-sided scanner?",
        a: "Scan the stack for the fronts, turn it over and scan the backs, then add both files here. Set the backs file to Reverse, since those pages come out last first, and select Mix PDFs.",
      },
      {
        q: "Can I add images as well as PDFs?",
        a: "Yes. JPG, PNG, GIF, BMP, WebP and TIFF files can go in the mix, and each picture becomes a page of the result. A TIFF with several pages gives several.",
      },
    ],
    related: ["merge-pdf", "organize-pdf", "combine-reorder-pdf", "split-pdf", "rotate-pdf"],
  },
  // Variant pages (src/tools/variants.ts).
  "pdf-to-png": {
    lead: "Convert PDF to PNG when a page has to stay sharp as a picture, such as a chart for a slide or a page of a manual for a help article. PNG is lossless, so text and thin lines keep clean edges with no compression marks. Each page you pick becomes one PNG, drawn straight from the PDF at the resolution you choose.",
    featuresTitle: "PDF to PNG with sharp text and clean lines",
    features: [
      { title: "Clean edges on text and lines", text: "PNG stores every pixel exactly as it was drawn, so small type, thin table lines and chart labels keep clean edges. It is the format to use when a page goes into a slide, a wiki or a bug report." },
      { title: "Sharper than a screenshot", text: "A screenshot is limited to the size of your screen. Here each page is drawn from the PDF itself at up to 300 dpi, so an A4 page comes out at 2480 × 3508 pixels, with no window edges to crop away." },
      { title: "Grey PNGs for documents", text: "Turn on Greyscale under More options and every page is saved in shades of grey. Text documents and scanned letters then carry no colour cast from the paper or the scanner." },
      { title: "Several PDFs in one go", text: "Add up to 20 PDFs at once. Every page becomes its own PNG, named after its file and page number, such as report-01.png, and all of them arrive together in one ZIP." },
    ],
    howTo: "How to convert a PDF to PNG",
    steps: [
      { name: "Add your PDF", text: "Drop one or more PDF files on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Keep PNG and pick a resolution", text: "PNG is already selected. Choose Medium (150 dpi) for screens or Print (300 dpi) for fine detail, and click pages to convert only those." },
      { name: "Download", text: "Select Convert. One page saves as a PNG, several come in one ZIP with an image per page." },
    ],
    faq: [
      {
        q: "How do I convert a PDF to PNG?",
        a: "Add the PDF, keep PNG selected and select Convert. Every page becomes a PNG image, or only the pages you clicked.",
      },
      {
        q: "Is PNG or JPG better for PDF pages?",
        a: "PNG is better for pages of text, charts and line drawings: it is lossless, so edges stay clean with no blur or speckles. JPG gives much smaller files for pages that are mostly photos.",
      },
      {
        q: "Will the PNG have a transparent background?",
        a: "No. Pages are drawn on white, the way they print, so the background is solid. To get a picture from inside the PDF with its transparency, use Extract images, which saves such images as PNG.",
      },
      {
        q: "What resolution should I pick for slides or a document?",
        a: "Medium (150 dpi) is sharp on most screens: a widescreen slide page of 13.33 × 7.5 inches comes out at 2000 × 1125 pixels. Pick Large (220 dpi) if people will zoom in, or Print (300 dpi) for printing.",
      },
      {
        q: "Why are PNG files bigger than JPG?",
        a: "PNG keeps every pixel exactly, while JPG drops detail the eye barely notices. Pages full of photos make large PNGs, so use JPG for those or pick a lower resolution.",
      },
      {
        q: "Can I convert just one page to PNG?",
        a: "Yes. Click that page before you select Convert, and it downloads as a single PNG instead of a ZIP.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The pages are drawn as PNGs in your browser, so your files stay on your device.",
      },
      {
        q: "Is there a page or size limit?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up and no watermark.",
      },
    ],
    related: ["pdf-to-jpg", "extract-images", "jpg-to-pdf", "pdf-to-text", "extract-pdf-pages", "compress-pdf"],
  },
  "pdf-to-tiff": {
    lead: "Convert PDF to TIFF when a print shop or a records system asks for TIFF images rather than a PDF. Each page is drawn from the PDF at up to 300 dpi and saved without loss. You can get one TIFF per page, or a single multi-page TIFF for each document, holding its pages in order.",
    featuresTitle: "PDF to TIFF files ready for print and archive",
    features: [
      { title: "One multi-page TIFF per PDF", text: "Switch on One TIFF file with all pages and each PDF becomes a single TIFF, named after it, with its pages in order. Only the pages you clicked go in, so you can leave out a cover or blank backs." },
      { title: "Lossless compression", text: "Pages are packed with Deflate, a lossless method that common image viewers and editors read. Nothing is blurred or speckled, so a page kept for the record shows exactly what the PDF showed at that resolution." },
      { title: "Resolution saved in the file", text: "Each TIFF records its dots per inch, so a page made at 300 dpi prints at its real paper size in programs that read the setting. A very large page reduced to fit the limits records the resolution it really has." },
      { title: "Grey pages, smaller files", text: "Greyscale under More options saves pages as 8-bit grey, with one value per pixel instead of three, so the files get smaller. It suits text documents and scanned letters that have no colour worth keeping." },
    ],
    howTo: "How to convert a PDF to TIFF",
    steps: [
      { name: "Add your PDF", text: "Drop one or more PDF files on the page, or choose them from your device. Nothing is uploaded." },
      { name: "Choose the resolution", text: "TIFF is already selected. Pick Print (300 dpi) for printing and archives, or Medium (150 dpi) for smaller files. Click pages to convert only those." },
      { name: "Choose one file or one per page", text: "Under More options, turn on One TIFF file with all pages to get a single multi-page TIFF for each PDF." },
      { name: "Download", text: "Select Convert and download the TIFF, or a ZIP when there are several files." },
    ],
    faq: [
      {
        q: "How do I convert a PDF to TIFF?",
        a: "Add the PDF, keep TIFF selected and select Convert. Each page becomes a TIFF image; click pages first to convert only those.",
      },
      {
        q: "Can I convert several PDFs to TIFF at once?",
        a: "Yes. Add up to 20 PDFs. Each page becomes its own TIFF, or each PDF one multi-page TIFF, and everything downloads together in one ZIP.",
      },
      {
        q: "Which resolution should I use for printing or archiving?",
        a: "Print (300 dpi) is the usual choice for both: an A4 page comes out at 2480 × 3508 pixels. Medium (150 dpi) is enough for reading on screen and has a quarter of the pixels.",
      },
      {
        q: "Can I use the TIFF to send a fax?",
        a: "Turn on Greyscale for grey pages. The files are 8-bit grey with Deflate compression, not 1-bit Group 4 fax files, so a fax service that asks for that exact format will need them converted.",
      },
      {
        q: "Why is the TIFF file so large?",
        a: "TIFF keeps every pixel, so a colour page at 300 dpi can run to several megabytes even after compression. Turn on Greyscale, or pick a lower resolution, for smaller files.",
      },
      {
        q: "Can I turn the TIFF back into a PDF?",
        a: "Yes. Image to PDF reads multi-page TIFF files and makes one PDF page from each page of the TIFF.",
      },
      {
        q: "Are my files uploaded?",
        a: "No. The pages are drawn and saved as TIFF in your browser, so your files stay on your device.",
      },
      {
        q: "Is there a page or size limit?",
        a: "Up to 20 PDFs at a time, up to 100 MB each and 1,000 pages in total. It is free, with no sign-up and no watermark.",
      },
    ],
    related: ["pdf-to-jpg", "jpg-to-pdf", "grayscale-pdf", "extract-pdf-pages", "ocr-pdf", "merge-pdf"],
  },
  "word-to-pdf": {
    lead: "Convert Word to PDF when a document has to look the same on every screen and printer: a CV, an invoice, a contract or coursework. Add a DOCX, DOC, ODT or RTF file and it is converted on our server with LibreOffice, the open office suite, then handed back as a PDF you can preview and download. The upload is deleted as soon as the conversion ends.",
    featuresTitle: "Word to PDF with line and page breaks kept",
    features: [
      { title: "Lines and pages break where Word broke them", text: "The converter carries open fonts with the same letter widths as the usual Office faces: Carlito for Calibri, Caladea for Cambria, and Liberation for Arial, Times New Roman and Courier New. Text takes up the same room, so a two page letter stays a two page letter." },
      { title: "DOCX, DOC, ODT and RTF", text: "Besides current Word files it takes the older DOC format, OpenDocument text from LibreOffice and similar apps, and Rich Text. One document per conversion, up to 100 MB. Noto fonts cover writing beyond the Latin alphabet, such as Arabic, Devanagari, Chinese and Japanese." },
      { title: "Your place in line, live", text: "Two conversions run at a time. When both are busy your document waits its turn, and the button shows your place in line with an estimate of the wait. Cancel at any point to leave the line: your upload is deleted at once." },
      { title: "Macros never run", text: "Every document is opened with macros switched off, and pictures or links that point to the internet are not fetched. Each conversion runs on its own in a fresh workspace with a two minute limit, so one document never meets another." },
    ],
    howTo: "How to convert Word to PDF",
    steps: [
      { name: "Add your document", text: "Drop a DOCX, DOC, ODT or RTF file on the page, or choose it from your device. One document at a time, up to 100 MB." },
      { name: "Wait while it converts", text: "There is nothing to press: the document is uploaded as soon as you add it and converted on our server. If others are ahead of you, the button shows your place in line. Cancel stops it and deletes the upload." },
      { name: "Download", text: "Preview the PDF and download it. It has the document's name with .pdf at the end." },
    ],
    faq: [
      {
        q: "Is my document uploaded?",
        a: "Yes. A browser cannot lay out a Word document faithfully, so this tool sends the file to our server over an encrypted connection and converts it there. Most BerryPDF tools work inside your browser and upload nothing. This one does upload, and says so.",
      },
      {
        q: "When is my file deleted?",
        a: "The document you upload is deleted as soon as it has been converted. The PDF stays ready for you to download and is deleted within 2 hours. If you cancel, everything is deleted at once.",
      },
      {
        q: "Which formats can I convert to PDF?",
        a: "DOCX and DOC from Word, ODT from LibreOffice and other OpenDocument apps, and RTF. Spreadsheets and slides are not converted by this tool.",
      },
      {
        q: "How large a document can I convert?",
        a: "Up to 100 MB, one document at a time. A conversion that takes longer than two minutes is stopped, and you are asked to try a smaller file.",
      },
      {
        q: "How many documents can I convert for free?",
        a: "6 an hour and 20 a day, with no sign-up and no payment. The servers run on a fixed monthly budget. When it is used up, this tool pauses and the page says when it is back, before you upload anything.",
      },
      {
        q: "Will the PDF look like my Word document?",
        a: "In most cases, yes. For Calibri, Cambria, Arial, Times New Roman and Courier New the server uses open fonts with matching letter widths, so the layout holds even where letter shapes differ a little. Any other font the server does not have is replaced with a similar one, which can move a line break.",
      },
      {
        q: "Do macros in my document run?",
        a: "No. Macros are switched off for every conversion, and content the document links to on the internet is not fetched. Only what is inside the file ends up in the PDF.",
      },
      {
        q: "Can I convert a password-protected document?",
        a: "Not as it is. Remove the password in Word first, then convert the copy without one. A file that Word itself cannot open cannot be converted either.",
      },
    ],
    related: ["jpg-to-pdf", "merge-pdf", "compress-pdf", "protect-pdf", "add-page-numbers", "watermark-pdf"],
  },
  "html-to-pdf": {
    lead: "Convert HTML to PDF when a page has to become a document: a public web page you want to keep, an invoice from a template, a report or a receipt. Give the address of a web page, add one HTML file, or paste the code. It is printed to PDF on our server by Chromium, the open browser engine, on the page size you choose.",
    featuresTitle: "HTML to PDF with your styles and colours kept",
    features: [
      { title: "Drawn by a real browser engine", text: "The page is laid out by Chromium, so modern CSS works as it does on screen: flexbox, grid, web colours, tables and print rules such as page breaks. Background colours and pictures are printed too, which a browser's own print dialog leaves out unless you ask." },
      { title: "A4, Letter, A3, A2 or Legal", text: "Choose the page size, the orientation and the margin. Auto orientation turns the paper when the layout is too wide for it. The margin is none, small, large or your own, up to 50 mm or 2 in. A CSS @page rule in the page wins for what it sets." },
      { title: "Print or screen styles, any screen width", text: "Print styles are the default; Screen prints the page as a browser window shows it. Screen width sets that window: Phone 390, Tablet 768, Laptop 1280, Desktop 1920 or your own, from 320 to 3840 px. One long page gives a single page as tall as the content." },
      { title: "A web address is loaded, a file is not", text: `A public web address is loaded with its pictures, fonts and scripts. ${pagesLoadFrom} Choose its language, skip common cookie notices, or print the address and date on every page. A file or pasted code is read as sent: nothing is fetched and its JavaScript is not run.` },
    ],
    howTo: "How to convert HTML to PDF",
    steps: [
      { name: "Add a web address or an HTML file", text: "Select Web address and type or paste the address of a public page, or paste the address anywhere on the page. Convert to PDF there converts it at once; Add address lets you set the options first. Or drop an .html or .htm file on the page, choose it from your device, or select Paste HTML and paste the code. One page at a time; a file can be up to 10 MB." },
      { name: "Choose the page", text: "Pick the page size, the orientation and the margin, print or screen styles, separate pages or one long page, and the screen width. For a web address there are three more: Language, Skip common cookie notices, and Address and date. The choices are remembered for next time." },
      { name: "Convert", text: "Select Convert to PDF. A file is uploaded and printed to PDF on our server. For a web address, our server loads the page and prints it. If others are ahead of you, the button shows your place in line." },
      { name: "Download", text: "Preview the PDF and download it. It has the file's name with .pdf at the end. Pasted code comes back as pasted.pdf, and a web page is named after its site, for example example.com-pricing.pdf." },
    ],
    faq: [
      {
        q: "Is my HTML file uploaded, and when is it deleted?",
        a: "Yes, it is uploaded. This tool sends the file to our server over an encrypted connection and prints it to PDF there. The HTML file you upload is deleted as soon as it has been converted. The PDF stays ready for you to download and is deleted within 2 hours. If you cancel, everything is deleted at once. Most BerryPDF tools work inside your browser and upload nothing. This one does upload, and says so. Code you paste is treated the same way, as a file named pasted.html.",
      },
      {
        q: "Can I convert a web address?",
        a: "Yes. Select Web address, enter the address of a public page, then select Convert to PDF. You can also paste the address anywhere on the page. One address at a time, starting with http or https. A page can load up to 60 MB and has about a minute to load and print; past that the page tells you so and no half-made PDF comes back. Convert only pages you have the right to save. The site is asked for the page in English (United States) unless you choose another of the 62 languages in Options; it is never taken from your own browser, so one address gives the same PDF everywhere. Address and date, off by default, prints the address the page ended at and the date at the foot of every page. The date is your own calendar day, written like 2026-12-07, not our server's.",
      },
      {
        q: "What happens to a web address I enter?",
        a: `This tool sends the address to our server, which loads the page from there. The site sees our server, not you: no cookie, no referrer and nothing about your browser goes with the request except the language chosen in Options, English unless you change it. So the page has to be public. A page behind a sign-in comes back as its sign-in page, and we do not take cookies or passwords to get past it. ${addressPrivacy} The PDF's name holds the site's name and the last part of the address. ${pagesLoadFrom}`,
      },
      {
        q: "Why is there still a cookie notice in my PDF, or why is the page empty?",
        a: "Skip common cookie notices is on by default for a web address. It leaves out notices that come from known consent services: our server does not connect to those services, so their notice is never drawn. It cannot catch a notice that a site serves from its own address, or one from a service that is not on our list, so those still print. We press no button for you and accept nothing. Some pages hide their content until the notice is answered, and can then print empty or dimmed. If that happens, switch the option off in Options and convert again.",
      },
      {
        q: "Why are pictures, styles or scripted content missing from my PDF?",
        a: "For a file or pasted code, the converter does not fetch anything, so a picture, font or style sheet that the file only links to is left out. Put the CSS in a style element and embed pictures and fonts as data URIs, and they are drawn. Files in a folder next to the HTML file are not uploaded with it. Scripts in a file are switched off too, so content a script would have added, such as a chart drawn at load time, is not there: render it into the HTML first. On a web address scripts do run, since most pages are drawn by them, and the page is printed once it has loaded and gone quiet. Pictures that a page loads only while you scroll can be missing.",
      },
      {
        q: "How do I control where pages break?",
        a: "With CSS, as for any printed page. Use break-before: page or break-after: page on an element to start a new page, and break-inside: avoid to keep a table row or a card together. Rules inside @media print apply, since the page is printed; with Screen styles chosen, the rules inside @media screen apply instead. One long page ignores page breaks. On a web address these are the site's own rules.",
      },
      {
        q: "How many pages can I convert for free?",
        a: "6 an hour and 20 a day across the tools that use our servers, with no sign-up and no payment. A file and a web address each count as one. The servers run on a fixed monthly budget. When it is used up, this tool pauses and the page says when it is back, before you send anything.",
      },
      {
        q: "I run a website. How do I stop my pages being converted here?",
        a: "Our server asks for a page as Chrome does, with a user agent that ends in BerryPDF/1 and a link to this page. Refuse requests that carry that token and your pages are not converted. Each request is for one page that a person named, as their own browser's Print would fetch it, so robots.txt is not read. You can also ask us to leave a host alone: our privacy policy has our contact details.",
      },
    ],
    related: ["word-to-pdf", "jpg-to-pdf", "merge-pdf", "compress-pdf", "pdf-header-footer", "add-page-numbers"],
  },
};

/** Page title for a tool: `${title} | BerryPDF`. */
export const toolPageTitle = (slug: string) => `${toolSeo[slug]?.title ?? slug} | BerryPDF`;
