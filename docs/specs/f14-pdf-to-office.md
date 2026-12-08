# F14: PDF to Word, PowerPoint and Excel

Routes: `/pdf-to-word`, `/pdf-to-ppt`, `/pdf-to-excel`. Reference pages:
`docs/discovery/pages/{pdf-to-word,pdf-to-ppt,pdf-to-excel}.md`. Built one at a time (charter rule 2):
Word first (this PR, §1 to §4), then PowerPoint (§5), then Excel (§6); each of the two later tools
gets its acceptance criteria when its PR starts.

## 0. The decision: in the browser, on our own engine

These three were parked as "no good permissive engine" (pdf2docx is GPL through PyMuPDF, LibreOffice's
PDF import runs Poppler, marker and MinerU are GPL/AGPL). The answer is that we already own the hard
half. `berry-engine` (the editor's Rust engine, `crates/README.md`) reads every glyph with its exact
position, font, size and colour and groups it into words, lines, style runs and paragraphs, in logical
order for Hindi and Arabic too. pdf.js gives the pictures and the drawn lines with their placement
(`getOperatorList`). An Office file is a ZIP of XML, and `fflate` is already a dependency. So the
converter is our own TypeScript on top of parts we ship, with **no new dependency**:

| Part | Where | Shared by |
|---|---|---|
| Page reading: text (engine `page_text`), pictures and ruled lines (pdf.js operator list), one model per page | `lib/office/page-model.ts` | all three |
| Structure: reading order, columns, paragraphs with alignment, indents and spacing, lists, headings, tables from ruled lines and from aligned text | `lib/office/structure.ts`, `tables.ts` | all three |
| Office package: ZIP, content types, relationships, XML escaping, media parts | `lib/office/package.ts` | all three |
| Writers | `lib/office/docx.ts`, later `pptx.ts`, `xlsx.ts` | one each |
| Page background without its text (a copy of the page with the text operators removed, drawn by pdf.js) | `lib/office/page-backdrop.ts` | Word (exact layout), PowerPoint |
| The tool page: `ToolFlow`, one options row, the shared result card | `tools/office/` | all three, one component with a per-tool config |

Rule 4 is met without a side-by-side: no server engine is in play. Nothing is uploaded, the strict CSP
stays on these pages, there are no hourly limits and no cost. The registry entries move from
`onServer` to browser tools. Everything heavy (the engine, pdf.js, the writers) loads after a file is
chosen, so no page's first load grows beyond its registry line and options row.

## 1. PDF to Word: what the tool does

- Takes PDFs up to the shared browser limits, several at once (the reference: one file, 50 MB, 3 tasks
  an hour on its free tier). One `.docx` per PDF; several come as a ZIP, like PDF to text.
- One option, a segmented control in the options row, **Layout**:
  - **Same as the PDF** (default; the reference's "Keep layout"). Every page looks as it did. Each
    paragraph is an editable text box at its exact place with its font, size, weight, slant and
    colour; the page's pictures, lines and coloured areas sit behind as that page's backdrop; the
    page keeps its size and orientation.
  - **Flowing text** (the reference's "Optimize for legibility"). One continuous, easily edited
    document: paragraphs in reading order (columns read down, then across), headings by size, lists,
    alignment, indents and spacing, real Word tables where the page has a ruled or clearly aligned
    table, pictures in line where they stood, a page break only where the PDF's page ends a section.
    Running headers, footers and page numbers that repeat across pages are left out of the text flow
    and become the document's header and footer, from the page they first stand on (a title page
    without the header gets none). Columns of running text are real Word columns. A page that cannot
    read as running text (a form, a page of figures and labels, a vector chart: see §3 step 2) stays
    as it is, in "Same as the PDF" layout, as a section of its own inside the flowing document.
- Fonts: the file names the PDF's own family when it is a common Office or system face, otherwise the
  engine's metric-compatible stand-in when it names a true one (`FontInfo.stand_ins`), otherwise the
  common family of the font's class: serif → Times New Roman, monospace → Courier New, sans → Arial.
  The class and the weight and slant are read from the font's name where its flags are not set (TeX's
  Computer Modern and the URW Nimbus faces leave them unset), then from the flags.
- Raised and lowered text (exponents, indexes, footnote marks) stays in its line: raised or lowered
  by the PDF's own distance in Same as the PDF, as superscript or subscript in Flowing text.
- Links on text stay links. Bookmarks become heading levels in Flowing text when they point at a heading.
- A password-protected PDF asks for its password (shared prompt); "copy" must be allowed, as for PDF
  to text.
- **Scanned pages** (no text, one full-page picture). The reference stops with "Scanned documents are
  not supported". We say so before converting and offer the way through: "This PDF is a scan. Run OCR
  first to get text you can edit." with the shared hand-over to OCR; converting anyway gives the page
  as a picture.
- The result card names the `.docx`, its size and page count, and downloads it. No preview of the Word
  file (we don't render Word); the card shows the first page of the PDF as the tile.
- A scan that went through OCR (a page picture with its text laid over it unseen) is text: that text
  is written as text you can edit, at its place, and the page picture that shows the same words is
  left out. It is never dropped and never called a scan.
- Errors, in the shared words: damaged PDF, wrong type, over the size limit, out of memory on a huge
  file ("This file is too large to convert on this device. Split it and convert the parts."). A
  password that does not open the file says so ("The password did not open <name>. ..."), from the
  same pdf.js answer the shared password dialog reads.

Not in this version, said in the gap list: form fields as Word fields, footnotes linked as footnotes,
embedded fonts inside the `.docx`, tables without rules that span pages, vector figures on a page
that flows (a page with 30 or more shapes is kept as it is; a smaller drawing on a flowing page is
not carried), equations as Word equations (they come as text with raised and lowered runs), a line
broken by a hyphen at the line end is joined with its hyphen kept. Text turned on the page is
written as text in a turned text box at its place, in both layouts (LibreOffice draws only quarter
turns turned; Word draws every angle).

## 2. Where we beat the reference

| | Reference | BerryPDF |
|---|---|---|
| Privacy | Uploaded | On the device, CSP blocks uploads |
| Limits | 1 file, 50 MB, 3 tasks an hour, then pay | Several files, no hourly limit, free |
| Speed | Upload, queue, download | No upload; a 10-page file in a few seconds |
| Scans | Refused | Explained, with OCR one press away |
| Complex scripts | To be measured | Hindi and Arabic in reading order from the engine |

## 3. How a page becomes Word

1. **Read** each page into the page model: lines and runs from the engine, picture placements and
   path segments from pdf.js, links from the annotations (only the address pdf.js has validated,
   which must parse and be `http`, `https`, `mailto` or `tel`; any other link is dropped and its
   text stays). Rotated pages are turned upright first. A page with a side over 22 inches, the
   largest Word takes, is made smaller to fit, and the result says so.
2. **Structure** (pure functions, unit-tested on recorded page models): small raised or lowered lines
   that touch a line (an exponent, an index, a footnote mark) are put back into it as raised or
   lowered runs; a line starts at its first inked character; columns by the whitespace between text
   blocks (two to four side by side, each six or more lines long and of like width, are the page's
   columns); paragraphs from the engine, merged across a line wrap and split on a style or indent
   change; alignment from the lines' edges against the column (a justified paragraph may have its
   first line set in or out); lists by their markers; tables from crossing rules (a line belongs to
   the innermost grid around it, and to one table only), or from three or more rows whose cell edges
   line up. A running header or footer is a line in the top or bottom band that 90% or more of the
   pages from its first one repeat; a line only some pages repeat stays in their text.
   **Pages kept as they are** (Flowing text): the structure pass measures each page (`PageStats`:
   its characters; the share of them that is turned, side by side, in stray short lines, or in a
   table found only by alignment; ruled lines outside tables; shapes drawn). A page with 300 or more
   characters is kept when a sixth of its text is turned, two fifths is placed, it has a dozen loose
   rules and a twentieth of its text placed or aligned, or it draws 30 or more shapes.
3. **Write**. Same as the PDF: one section per page with the page's size and zero margins, the backdrop
   as a behind-text picture, each paragraph an anchored text box (`wps:txbx`, with a small fallback, see
   "Size and memory") with exact line spacing. A text box never wraps or clips a line: where the
   widths of the named family are known (Times New Roman, Arial, Courier New and their metric twins,
   from the advance widths of Liberation Fonts 2.1.5, SIL OFL 1.1, written to `font-widths.ts` by
   `scripts/office-font-widths.mjs`), each word is held at its PDF place by character scale (`w:w`) on
   the blank before it, or on the word itself where its face is wider or narrower than the family,
   and the box is written unjustified with room to spare; where they are not known, a line is set
   closer by spacing until it fits. Raised and lowered runs keep their own size with `w:position`.
   Flowing text: styles `Normal`, `Heading 1` to `3`, `List`, tables as `w:tbl` (an aligned table's
   last left-aligned column runs to the end of the measure), pictures as inline drawings, margins
   taken from the text's own edges, sections for column changes (`w:cols` in a continuous section)
   and for a change of running header or footer (a new page, each section with its own header and
   footer reference, an empty one where it has none), raised and lowered runs with `w:vertAlign`,
   turned text in a turned text box hung on its page's first paragraph, and each kept page as a
   section in exact layout with its backdrop. Backdrops are drawn by pdf.js on the page's thread,
   which is given back to the browser between two pages.
4. **Check** before the download is offered: the package is read back, every part parses as XML,
   the text of the document equals the text read from the PDF (order aside in exact layout), and
   the picture count and the backdrop count match. The check reads the package part by part as a
   stream and never unpacks the pictures. A failed check is our fault and says so; no broken file
   is handed out. A page whose backdrop could not be drawn is not a failed check: the file is
   offered with the shared warning "the lines, shapes and shading on n pages could not be kept.
   The text is all there."

### Size and memory

Same as the PDF used to write every run's full properties twice (once in the text box, once in its
VML fallback): 106 MB of `document.xml` and 1.2 GB of memory for 200 pages of the article fixture.
Now:

- **Character styles.** Each distinct look (family, size, bold, italic, colour) is one character
  style (`cN`, "PDF text N", hidden from the style gallery); a run names it with `w:rStyle` and
  carries only what is its own (spacing, scale, position, direction). Flowing text keeps direct
  properties: a person edits that file.
- **Merged runs.** Neighbouring pieces of a line with the same look, rise, spacing and scale are one
  run.
- **A small fallback, kept.** The fallback is what a reader without `wps` shows in place of the box:
  Word 2007, and other readers that only know VML. MS-ODRAWXML 2.2.7.3 defines the pair (`mc:Choice
  Requires="wps"`, `mc:Fallback` with a `w:pict`), and the markup-compatibility rules say a reader
  takes only the alternative it understands, so with no fallback such a reader shows nothing where
  the box was: the page's text would be gone. Word 2010 and later, LibreOffice and Google Docs take
  the Choice. Word 2007 left support in October 2017, so the fallback need not look the same, but it
  must not lose words. It is therefore the box's words only, at the box's place, with no run or
  paragraph properties: under 12% of the document part (unit-tested). Sources: Microsoft Learn,
  MS-ODRAWXML "wps" (learn.microsoft.com/openspecs/office_standards/ms-odrawxml/1ba79d37-c640-41dc-ba4e-9180ed31651e),
  "Introduction to markup compatibility" (learn.microsoft.com/office/open-xml/general/introduction-to-markup-compatibility)
  and "Office 2007 end of support" (learn.microsoft.com/lifecycle/announcements/office-2007-end-of-support).
  Known cost: a text extractor that ignores markup compatibility reads the words twice, as it does
  with a text box Word itself saves.
- **Written and checked as a stream.** The document part goes through the deflater page by page
  (`OfficePackage.openXml`), so the whole XML is never one string; the check inflates one part at a
  time in 16 KB steps into a SAX-style reader.

Measured in Node (`node scripts/office-memory.mjs 40 200 1000`, the article fixture repeated, Same
as the PDF; the process with the engine and the page models loaded stands at about 290 MB before a
page is written):

| Pages | `document.xml` | `.docx` | Write | Check | Peak RSS: model built | after write | after check |
|---|---|---|---|---|---|---|---|
| 40 | 4.2 MB | 0.2 MB | 0.3 s | 0.2 s | 294 MB | 304 MB | 315 MB |
| 200 | 21.1 MB | 1.1 MB | 1.2 s | 0.8 s | 305 MB | 319 MB | 368 MB |
| 1,000 | 105.3 MB | 5.2 MB | 5.7 s | 3.3 s | 448 MB | 469 MB | 712 MB |

Before: 200 pages 106 MB of XML and 1.2 GB, 1,000 pages 527 MB and 5.4 GB. **Page cap: the shared
1,000 pages in total stays** (registry `maxTotalPages`, the FAQ says the same number); 1,000 pages
fit in well under 1 GB.

### Word's limits

Word refuses or misreads values outside its ranges, so the writer holds them: a page side is 0.1 to
22 inches (`w:pgSz` 144 to 31,680; a larger page is scaled as a whole in the page model, with the
warning "n pages are larger than Word allows (22 inches) and were made smaller to fit."), a font
size is 1 to 1,638 pt (`w:sz` 2 to 3,276), exact line spacing is at most 31,680. Property elements
are written in the schema's order (`w:pPr`: its `w:rPr` before `w:sectPr`); a test holds every
fixture's output in both layouts to the order of `w:pPr`, `w:rPr`, `w:sectPr`, `w:tblPr` and
`w:tcPr`. Sizes that come from the file (points of a path, lines of a page) never go through
`Math.min(...list)`: `extent.ts` has the loops.

Test oracle (dev and CI where LibreOffice is present, never shipped): `scripts/office-roundtrip.mjs`
converts fixtures, prints them back to PDF with LibreOffice and compares text and line positions
with the source through `berry text`. A line's start is where its first inked word starts on its
baseline (turned text: where its baseline starts); a source line is found in a printed line that
holds it whole, or that it starts at a word boundary, or that is a start of it (the engine may group
the print's lines otherwise than the source's).

## 4. Acceptance criteria (PDF to Word)

- AC-1904 (unit) The package opens: `[Content_Types].xml`, `_rels/.rels`, `word/document.xml`, styles
  and every relationship target exist; every part is well-formed XML; text with `&`, `<`, control
  characters and astral characters survives.
- AC-1905 (unit) Same as the PDF: one section per page with the page's size and orientation; each
  paragraph is a text box within 1 pt of its place in the PDF, with its font family, size, bold,
  italic and colour; the backdrop holds no text.
- AC-1906 (unit) Flowing text: a two-column page reads down the first column, then the second; a
  wrapped paragraph is one `w:p`; centred, right-aligned and justified paragraphs are marked so; a
  bulleted and a numbered list become list paragraphs; the largest text on a page is a heading.
- AC-1907 (unit) A ruled table becomes a `w:tbl` with the same rows, columns and cell text, merged
  cells included; a table without rules whose columns line up over three rows does too.
- AC-1908 (unit) Pictures: each placed picture appears once at its place (exact) or in line (flowing);
  a stored JPEG is kept byte for byte, others are PNG.
- AC-1909 (unit) Fonts: a common family keeps its name; an unknown subset font names the stand-in;
  Hindi and Arabic text is in reading order with the run marked complex-script or right-to-left.
- AC-1910 (unit) Running headers, footers and page numbers repeated on three or more pages go to the
  header and footer in Flowing text, and appear once.
- AC-1911 (unit) The read-back check refuses a package whose text differs from the PDF's.
- AC-1912 (e2e) Pick a PDF, press Convert to Word: the result card offers `<name>.docx`; the file is
  a ZIP holding the fixture's text; two PDFs give a ZIP of two; nothing is sent anywhere (no request
  beyond our origin's static files); the layout option is a segmented control from the shared kit.
- AC-1913 (e2e) A scanned PDF shows the scan message with the OCR hand-over before converting; a
  password-protected PDF asks once and converts; a damaged PDF and a wrong type show the shared words.
- AC-1914 (e2e) Phone and desktop fit (F25 guards), no serious axe finding, first-load JS in budget.
- AC-1915 (oracle, where LibreOffice is present) For the fixture set, the `.docx` printed back to PDF
  has the same page count in exact layout, the same text, and line starts within 3 pt in exact layout.
- AC-1916 (staging, key checks) Real files end to end against the reference at 1280 and 390, the
  outputs opened in Word or LibreOffice: no micro-check lost.
- AC-1917 (unit) A font Office does not know is named by its class: serif Times New Roman, monospace
  Courier New, sans Arial; the class, weight and slant come from the name where the flags are not set
  (NimbusRomNo9L-Medi is bold Times New Roman, CMTI10 italic, CMTT10 Courier New, CMSY10 upright).
- AC-1918 (unit) Same as the PDF: a justified line whose blanks the maker squeezed or stretched keeps
  every word within 0.5 pt of its place by character scale, in an unjustified box wider than its
  text; a face narrower than its family is scaled to it; a line set in by blanks starts at its first
  inked character; a line of much larger type than its paragraph gets its own box.
- AC-1919 (unit) An exponent, an index and a footnote mark go back into their line: `w:position`
  with their own size in Same as the PDF, `w:vertAlign` in Flowing text; text of the same size, a line
  far off and a line one step down are left alone.
- AC-1920 (unit) Flowing text keeps a page as it is by its measured numbers (`keepsExact`): a form of
  labels over ruled lines and a page of figures are kept, written in exact layout as a section of
  their own with only their backdrop drawn; running text, a ruled table and a short page flow.
- AC-1921 (unit) A running header starts on the page it first stands on (sections before it have an
  empty header), and a line only some pages repeat stays in their text; no line of text is lost.
- AC-1922 (unit) The columns of a page are Word columns (`w:cols`, the PDF's gap) in a continuous
  section, read down the first column, then the second; short side-by-side pieces are not columns.
- AC-1923 (unit) One function drops the characters XML cannot carry (package.ts `cleanText`, used by
  the escaper, the page model and the check); the parser refuses them.
- AC-1924 (unit) A password that does not open the file says so, and a missing one asks for it,
  never "could not be read".
- AC-1925 (unit) The text of an OCR'd scan is written as shown text in both layouts, without the page
  picture; a page with no text at all is the scan that goes in as a picture.
- AC-1926 (unit) Drawing backdrops gives the page's thread back between two pages.
- AC-1927 (e2e) In the browser, with the default engine build, Hindi and Arabic lines are in the
  downloaded `.docx` whole and in reading order in both layouts; the shaping build is not fetched.
- AC-1928 (unit) Turned text in Flowing text stays at its place in a turned text box and moves no
  flowing text or margin.
- AC-1929 (unit) Every property element of every fixture's output, in both layouts, has its children
  in the schema's order (`w:pPr`, `w:rPr`, `w:sectPr`, `w:tblPr`, `w:tcPr`); the paragraph that ends
  a section has its `w:rPr` before its `w:sectPr`.
- AC-1930 (unit) A path of 200,000 points and a page of 200,000 lines convert without a range error:
  no file-sized list is spread into `Math.min`, `Math.max` or `push`; 3,000 rows that are not a
  table, and 20,000 lines with raised marks, are structured within the time bound.
- AC-1931 (unit) The width table is generated from Liberation Fonts 2.1.5 (named in its header and
  in the third-party notices), regenerates byte for byte where the fonts are installed, holds no
  other foundry's metrics, and covers Latin, Greek, Cyrillic and the common maths signs.
- AC-1932 (unit) Same as the PDF: a look is a character style written once; like neighbours are one
  run; the fallback is the box's words only and under 12% of the document part; the document part is
  written through the deflater in pieces; the check reads parts as a stream and inflates no picture.
- AC-1933 (unit) A backdrop that could not be drawn is counted, the check expects the true number of
  backdrops, and the result warns with the shared words.
- AC-1934 (unit) A page over 22 inches is scaled to fit with a warning; `w:sz`, `w:pgSz` and exact
  `w:line` stay inside Word's ranges for any input.
- AC-1935 (unit) The structure of a document is worked out once per conversion, and again only after
  a page is added.
- AC-1936 (unit) A link is written only for an address pdf.js validated that parses and is `http`,
  `https`, `mailto` or `tel`.

## 5. PDF to PowerPoint (next PR)

One slide per page, the slide the page's size; the page backdrop as the slide's background picture;
each paragraph an editable text box at its place (the same structure pass and placement as §3, exact
layout); pictures as pictures. No options (the reference has none). `.pptx` written by `lib/office/pptx.ts`.

## 6. PDF to Excel (after that)

Tables found by `lib/office/tables.ts`, one sheet per table or all on one sheet; numbers, dates and
currency typed as such, not as text; `.xlsx` or `.csv` (the reference's two buttons and its "keep
layout" / "tables only" choice). Written by `lib/office/xlsx.ts`.
