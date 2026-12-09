# F14: PDF to Word, PowerPoint and Excel

Routes: `/pdf-to-word`, `/pdf-to-ppt`, `/pdf-to-excel`. Reference pages:
`docs/discovery/pages/{pdf-to-word,pdf-to-ppt,pdf-to-excel}.md`. Built one at a time (charter rule 2):
Word first (§1 to §4), then PowerPoint (§5), then Excel (§6); each of the two later tools has its
converter's acceptance criteria and its page's ("The page" in §5 and §6).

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

## 5. PDF to PowerPoint

Each PDF becomes a `.pptx`, in the browser, with the engine, the page model and the worker of §3:
**one slide per page, the page as it looked**, every paragraph a text box that can be edited. The
tool has no options (the reference has none). Several PDFs come back as one ZIP
(`berrypdf-powerpoint.zip`). `lib/office/powerpoint.ts` is the tool page's way in
(`pdfsToPowerPoint`, `warmPowerPoint`), `lib/office/pptx.ts` the writer, `checkPptx` in
`lib/office/check.ts` the read-back.

**What is shared with Word, and how.** Nothing of §3 is copied. `office-run.ts` holds the page's
side of every converter (reading, backdrops, messages, the ZIP); `word.ts` and `powerpoint.ts` each
hand it an `OfficeTarget` (the worker's writer, the file's extension and MIME type, the program's
name and its largest page). `convert.ts` keeps the writers in a table by kind (`word`,
`powerpoint`, `excel`): a kind is its writer, its read-back and the largest page side it takes.
The read-back (`check.ts`) reads any package the same way (parts, relationships, well-formed XML,
pictures and backdrops counted apart, the text line for line); a file format is a `Dialect` (which
elements are text, a line end, a picture). A slide's boxes are `exactBoxes` of "Same as the PDF",
its runs `linePieces` and `scriptSegments` of the Word writer, a turned box `turnedFrame`.

### Slide size

A presentation has one slide size. It is the **first page's**, within what PowerPoint takes: each
side from **1 to 56 inches** (ECMA-376 Part 1 §19.2.1.39 `sldSz`, whose `cx` and `cy` are an
`ST_SlideSizeCoordinate` of 914,400 to 51,206,400 EMU; the same range in Microsoft's
[MS-OI29500] 2.1.1110, and what PowerPoint's Slide Size dialog accepts). A page larger than 56
inches is scaled when it is read, as Word's 22 inches are (`fitPage` with the writer's limit), and
the result says so. A later page of **another size or shape** stands whole on its slide, as large
as fits, in the middle (`placeOnSlide`), and the result says how many pages that was: "`name.pptx`:
2 pages have another size than the first page and were scaled to fit the slide."

### What a slide holds

In this order, back to front:

1. **The backdrop**: the page without its text and its placed pictures (lines, shapes, shading,
   clipped or turned pictures), as one picture over the whole page, named "Page n" (the read-back
   counts backdrops apart from pictures).
2. **Each placed picture** as a `p:pic` at its place and size. A stored JPEG is in the package byte
   for byte; a picture several pages show is stored once.
3. **Each paragraph as a text box** (`p:sp` with `txBox="1"`) at its place: every run with its font
   (`a:latin`, `a:cs` for a complex script, `a:ea` for CJK), size, weight, slant and colour; the
   paragraph's alignment and first-line indent; `wrap="none"`, no autofit (`a:noAutofit`), all four
   insets 0, exact line spacing (`a:lnSpc`/`a:spcPts`), no space before or after, no bullet. A
   justified paragraph is written from the left with each line as wide as in the PDF (below):
   nothing wraps on a slide, so nothing can be justified by the reader. Text turned on the page is
   a box turned about its centre (`rot`). A link is `a:hlinkClick` with an external relationship.
   Right-to-left paragraphs carry `rtl="1"`. Raised and lowered text keeps the PDF's own distance
   (`baseline`, in thousandths of a percent of the size).
4. **The page's heading as the slide's title placeholder** (`p:ph type="title"`), at its place and
   with its look, on the "Title Only" layout; a page with no heading uses the blank layout. So the
   outline, the slide sorter and a screen reader have a title, and the page still looks the same.
   The heading (`slideTitle`) is the largest upright text that starts in the upper half of the
   page (the topmost of two as large), at most 3 lines and 200 characters, and either at least 1.15
   times the size that half of the page's other letters are set at, or the page's only text. The
   text of an OCR layer is never a title.

A scanned page is its picture over the slide, and the result says so (the words of §1 "Scanned
pages"); the text of an OCR'd scan is written as text boxes without the page's picture.

### Where a line stands, and how it keeps its width

PowerPoint cannot be run here; LibreOffice Impress 24.2 is the oracle, and these are measured in it:

- **Baseline.** In a line of exact height the baseline is the line's foot less **0.2 × the largest
  size on the line**, whatever the font (Liberation Serif, Liberation Sans, Noto Naskh Arabic; line
  heights from two thirds of the size to four times it). A box's top is therefore
  `baseline − (pitch − 0.2 × size)`. (Word goes by the font's own descent; `turnedFrame` takes
  either.)
- **Width.** DrawingML has character spacing (`spc`, hundredths of a point after each character)
  and no character scale. A line whose family's widths are known here (§3, `fit.ts`) and that is a
  little wider or narrower in the PDF than the family makes it is set wider or closer **evenly**,
  by at most 0.015 em a character (`trackLine`): too little to see, and every reader applies one
  value alike. A line whose blanks are stretched further (a justified line with few words), or one
  with a character of unknown width, is held word by word (`pinLine` in its `track` mode): the
  spacing goes on the last letter of a word and the blank after it, so it falls into the gap and
  never between two letters. A blank is never spaced alone: Impress sets a run of one character
  closer by none of a negative spacing and a run of n by n − 1 of it.
- **Gaps a blank cannot make** (the cells of a row, a label and its amount): the line is cut at
  the gap and each piece is a box of its own in the column it starts in (`slideLines`); the
  read-back expects the same pieces. A tab would hold the gap only while the text before it is no
  wider than in the PDF.
- **Raised and lowered text** is drawn by the reader at 58% of the run's size, so a run is written
  at the size that comes out as the PDF's, but never larger than the text it stands in (a line's
  place goes by its largest size); what the reader then draws too narrow is made up by spacing.

Known differences, in Impress: a line with lowered text stands up to 3 pt higher than in the PDF;
a negative spacing is half applied on a run of two characters; a family we cannot measure (one
that is not metric-compatible with a Liberation family) is not held to its width, so its lines end
where the reader's font ends them (their starts are right).

### The package

The least a presentation needs and nothing else: `ppt/presentation.xml`, one slide master, two
layouts (blank, title only), one theme, a slide part per page with its relationships, the media. No
`docProps` (no author, no title, no clock: the same model gives the same bytes). Slide ids from
256, the master's 2,147,483,648 and the layouts' after it, shape ids unique within a slide. Sizes
are held to the schema's ranges (`sz` 1 to 4,000 pt, `spcPts` to 1,584 pt, `spc` ±4,000 pt). The
children of every element are written in the schema's order (pml.xsd, dml-main.xsd), which
PowerPoint insists on and LibreOffice does not: the lists of AC-1929 now hold `p:presentation`,
`p:sld`, `p:sldMaster`, `p:sldLayout`, `p:cSld`, `p:spTree`, `p:sp`, `p:pic`, `p:spPr`, `p:txBody`,
`a:bodyPr`, `a:p`, `a:pPr`, `a:rPr` and the theme's elements.

Each slide part is written to the package and packed as it is made (`OfficePackage.openXml`), and
the read-back scans part by part without a tree. Measured with
`node apps/web/scripts/office-memory.mjs --kind powerpoint` (article.pdf repeated; Node 22, peak
resident set of the whole process, which starts near 310 MB with the engine and Vite loaded):

| Slides | Slide parts, unpacked | `.pptx` | Write | Check | Peak after write | Peak after check |
|---|---|---|---|---|---|---|
| 40 | 3.2 MB | 0.2 MB | 0.5 s | 0.2 s | 357 MB | 362 MB |
| 200 | 15.8 MB | 1.0 MB | 1.3 s | 0.5 s | 415 MB | 441 MB |
| 1,000 | 78.5 MB | 5.0 MB | 9.4 s | 2.3 s | 554 MB | 745 MB |

(Word, same pages, 1,000: 105.3 MB of `document.xml`, peak 491 MB after the write and 753 MB after
the check.)

### What the page model now puts right for every writer

Found on real slide decks, fixed in `page-model.ts`, so Word, Excel and the read-back have them too:

- **Text drawn more than once at one place** (decks exported with their build steps): the engine
  reads it as one line with each character k times over, or as lines lying on one another.
  `mergeRepeats` keeps one of each: a line folds only if every character, blanks too, stands k
  times in a row *and* the line is as wide as its characters once (by the family's widths where
  known, else narrower than 0.3 em a character), so "aabb" set side by side is never touched.
- **List bullets whose font names no character** arrive as U+FFFD: two or more of one size that
  start at one place down the page become "•" (`nameBullets`); a lone one is left as it is.
- **A large bullet is no base for raised text**: `attachScripts` only attaches a raised or lowered
  piece to a line that has a letter or a digit.

Not put right (the engine gives no clip or paint order): text a later drawing covers or a clip
hides is still written; text drawn twice with the two drawings interleaved irregularly
("nn  nn   uuuullllllll") stays as the engine reads it.

### Acceptance criteria (PDF to PowerPoint)

- AC-1937 (unit) The package: exactly the parts above, no `docProps`; every relationship resolves;
  slide, master, layout and shape ids as PowerPoint takes them, each once; markup and astral
  characters carried, control characters dropped; the same model gives the same bytes; each slide
  is a part of its own, written as it is made. (`pptx.test.ts`)
- AC-1938 (unit) The slide is the first page's size, clamped to 1 to 56 inches (914,400 to
  51,206,400 EMU); a page of another size is scaled to fit and centred, and counted; a 30-inch page
  is kept and a 60-inch page scaled when read, while Word's limit stays 22 inches.
- AC-1939 (unit) A paragraph is a text box within 0.01 pt of its place by the baseline rule above,
  with each run's font, size, weight, slant and colour, its alignment and hanging indent,
  `wrap="none"`, zero insets, `a:noAutofit`, exact line spacing and no space around; the line break
  and the paragraph's end carry the text's size; turned text is a turned box whose baseline starts
  where the PDF's does; sizes and line heights stay in the schema's ranges.
- AC-1940 (unit) The backdrop is the first shape, over the whole page, named "Page n"; each placed
  picture follows at its place; a stored JPEG is in the package byte for byte; a picture several
  slides show is stored once; a picture with no bytes fails the read-back.
- AC-1941 (unit) The page's heading is the title placeholder on the "Title Only" layout, at its
  place with its look; a page without one uses the blank layout; `slideTitle` picks and refuses as
  described (low text, text barely larger, turned text, body text alone, an OCR layer).
- AC-1942 (unit) A link is `a:hlinkClick` with an external relationship and never on a line break
  or the paragraph's end; right-to-left paragraphs carry `rtl="1"` and end at their right edge;
  complex scripts name `a:cs`, CJK `a:ea`, only where needed; raised and lowered runs are written
  at size ÷ 0.58, capped at the line's size, with `baseline` and the spacing that makes up the rest.
- AC-1943 (unit) `trackLine` leaves a natural line alone, tracks a slightly wide or narrow one
  evenly, and hands a far-stretched one to `pinLine`'s `track` mode, whose spacings always cover a
  letter and its blank; unmeasurable, turned and right-to-left lines are untouched; Word's `scale`
  mode is unchanged; `slideLines` cuts at wide gaps into column pieces and no tab is written.
- AC-1944 (unit) Every `ppt/**/*.xml` part of every fixture and of hand-made slides (title, link,
  raised, right-to-left and turned text, pictures, backdrop) has its children in the schema's
  order; the order check finds each kind of fault in PresentationML and DrawingML, and allows
  shapes and pictures in any order.
- AC-1945 (unit) `checkPptx` passes every fixture with a slide per page, and refuses: a changed
  digit, a lost word, a doubled line, a missing slide, a lost picture, a lost or renamed backdrop,
  a relationship to a missing part, a missing required part, XML that does not parse, and bytes
  that are no package.
- AC-1946 (unit) A scanned page is one picture of the page's shape and no text box, counted in
  `scanPages`; an OCR'd scan is text boxes without the picture; losing that text fails the check.
- AC-1947 (unit) `pdfsToPowerPoint`: one PDF gives `name.pptx` with the PresentationML MIME type and
  its page count; several give `berrypdf-powerpoint.zip` ("3 presentations") with names that do not
  clash; the worker is asked `open` (kind `powerpoint`), `page`…, `backdropPdf` (exact),
  `powerpoint`, `close`; the warnings for scans, lost backdrops, pages over 56 inches and pages of
  another size; a failed read-back hands out nothing and says the fault is ours.
  (`powerpoint.test.ts`)
- AC-1948 (unit) `mergeRepeats` folds k-fold text (k = 2, 3) to its words and runs, drops a line
  drawn again at its place, and leaves "aabb", "1100", plain lines and turned text alone;
  `nameBullets` names a list's unmapped bullets and leaves a lone one; a large bullet takes no
  text for raised text, and a real exponent still attaches.
- AC-1949 (unit + oracle) Every box of report.pdf is within 0.05 pt of its place by the baseline
  rule, and its JPEG is kept byte for byte (unit). `node apps/web/scripts/office-roundtrip.mjs
  --kind powerpoint` prints each fixture's `.pptx` back to PDF with LibreOffice and must find the
  page count kept, the text the same, and every line start within 3 pt, or exits 1. PowerPoint
  itself is not run in CI: `spc` adding its value after each character of a run, the 0.2 × size
  baseline and the 58% script size are Impress's measured behaviour and the schema's wording, to
  be confirmed in PowerPoint by the evaluator.

### The page (`/pdf-to-ppt`)

`tools/office/PdfToPowerPointTool.tsx` is a `kind` on the one `OfficeTool` (§0), as Word's is: nothing
of the page is copied. The registry entry is a browser flow tool in Beta ("PDF to PowerPoint",
"Convert to PowerPoint", several files, "copy" must be allowed). The kind has no choices, so no
options row is drawn. The scan notice with its hand-over to OCR, the password prompt, the shared
words for a damaged file or a wrong type, and the result card (the PDF's first page as its picture,
"Your PowerPoint file is ready") are `OfficeTool`'s. The three tools fetch their converters' page
side as one lazy part (`tools/office/run.ts`), which also holds what the page does once a file is
in (`work.ts`: the run with its preview, and the scan notice), so none of it is in a page's first load.

- AC-1970 (unit) `pdf-to-ppt` is a browser tool on the shared flow, in Beta, with the labels above,
  PDFs only, up to 20, "copy" required and no output name of its own; its kind has no choices, no
  More options and no label of its own, and hands the converter each file's name, bytes and
  password. The three PDF to Office tools are `beta`. (`registry.test.ts`, `office.test.ts`)
- AC-1971 (e2e) Pick a PDF, press Convert to PowerPoint: the result offers `<name>.pptx`, a package
  with one slide per page that holds the PDF's text; two PDFs give `berrypdf-powerpoint.zip` with a
  `.pptx` each; nothing is sent beyond GET requests to our origin and the policy is
  `connect-src 'self'`; the page draws no options row, no More options button and no empty row in
  its bar.
- AC-1972 (e2e) A scanned PDF shows the scan notice with the OCR hand-over before converting; a
  password-protected PDF asks once and converts; a damaged PDF and a wrong type show the shared
  words; the result card names the `.pptx` with its page count and size and shows the PDF's first
  page.
- AC-1973 (e2e) Empty, loaded and result screens fit a laptop and a phone (F25 guards) with no
  serious axe finding; first-load JS in budget.

### UI (PDF to PowerPoint)

No options, so the loaded screen is the pages and the main button alone: from 1024 px the top row
holds the `h1`, the status and "Convert to PowerPoint"; below it the bottom bar is one row, status
and button. Nothing stands where an options row would be. Screens checked at 1280 and 390: empty,
loaded, result.

## 6. PDF to Excel

The tables of a PDF as a workbook whose cells are values: numbers that sum, dates that sort, text
that stays text. Runs in the browser on the same page model, table finder, package writer, worker
and read-back check as Word and PowerPoint (`convert.ts` kind `"excel"`); nothing is uploaded.
Library: `lib/office/excel.ts` (entry), `sheets.ts` (what goes on which sheet), `cell-values.ts`
(what a cell's text is), `xlsx.ts` and `csv.ts` (the writers), `workbook.ts` (model to bytes),
`xlsx-mime.ts` (the MIME constants, import-free). The page is `tools/office/PdfToExcelTool.tsx` ("The page" below).

### Options

| Option | Values | What it does |
|---|---|---|
| `content` | `tables` (default), `page` | `tables`: only what the table finder takes for a table. `page` ("Whole page"): every line of the page, placed in the columns its text stands in, tables or not. |
| `sheets` | `per-table` (default), `per-page`, `one` | A sheet per table ("Table 1", …), a sheet per page that has something ("Page 3", …; its tables one under the other, a blank row between), or all on one sheet. With `page` content, `per-table` reads as `per-page`. |
| `format` | `xlsx` (default), `csv` | One workbook, or one `.csv` per sheet (several in a ZIP). |

These are the reference's two buttons and its "keep layout" / "tables only" choice, plus the sheet
choice it does not have. Several PDFs give a workbook each, in `berrypdf-excel.zip`. The result
line says what was found: "4 tables, 212 rows" (or "3 pages, 96 rows" for whole pages).

### Typed values (`cell-values.ts`)

The first rule: never change what a value means. A cell becomes a number or a date only when its
text can be read one way; the number format then shows it as the PDF did, so the sheet looks like
the page and still sums. Every cell is first read on its own (`readCell`), then decided with its
column (`decideColumn`): where a text can be read two ways the evidence of its column decides,
then its table's, then the document's, and when none of them says anything, or they disagree, the
cell stays text.

| Written | Becomes | Shown as |
|---|---|---|
| `1,234.50`, `1234.5`, `.5` | 1234.5, 0.5 | as written (`#,##0.00`, `0.0`) |
| `12,34,567.00` (Indian lakh and crore groups) | 1234567 | `[>=10000000]##\,##\,##\,##0.00;[>=100000]##\,##\,##0.00;##,##0.00` |
| `1.234,50`, `1 234,50` is refused (below), `1'234.50` | 1234.5 | grouped, two decimals (the reader's own separators) |
| `(1,234.50)`, `1,234.50-`, `−12`, `–12` | negative | brackets, a trailing minus or a leading one, as written |
| `+3.2` | 3.2 | `+0.0;-0.0;0.0` |
| `12.5%` | 0.125 (moved on the digits, not by division) | `0.0%` |
| `$1,234.50`, `₹ 1,234`, `1,234.50 EUR`, `Rs. 500`, `1,234.50 Cr` / `Dr` | the number | the sign or word kept before or after as quoted text in the format |
| `$` in a column of its own beside the amounts (`foldSigns`) | folded into the amount | as above |
| `12/03/2024`, `12-Mar-2024`, `12 March 2024`, `March 12, 2024`, `2024-03-12`, with a time | a date (serial number) | its own order, separators and month form (`dd/mm/yyyy`, `dd mmm yyyy`, …) |

Refusals, each with a test:

- **Leading zeros** (`007`, `0123`) are text, and so are the bare whole numbers of a column that
  holds any (`ids`).
- **Long digit runs**: 10 or more digits with no separator, sign or decimals (account, phone,
  reference numbers) are text; so is anything over Excel's 15 significant digits.
- **One separator before exactly three digits** (`1,234`, `1.234`) reads both ways. A column whose
  other cells read one way only (`1,234.50`; three or more groups; a dollar, rupee or pound sign)
  decides; then the table; then the document. No evidence, or evidence both ways: text.
- **`03/04/2025`** is day-first or month-first by the column's unambiguous dates (`13/04/2025`),
  then the table's, then the document's; with none, text. Two-digit years follow Excel's own rule
  (00 to 29 are 2000 to 2029).
- **Dates Excel cannot hold** (before 1 March 1900, because of its 29 February 1900; not a real
  day such as 31/02) are text.
- **Mixed text** (`12 kg`, `Q3 2024`, `A-102`, `1,234.50 (b)`, `1 234,50` with a blank as the
  group) is text. A lone dash, `n.a.`, `nil`, dots are text and do not count against a column.
- **Header cells** are text, even where they read as years or dates.
- **A text that starts with `=`** is the text, never a formula (below).

### Tables found well (`tables.ts`, `sheets.ts`)

Ruled tables are read from their rules as for Word. Where a PDF only aligns its columns, the grid
finder (`gridTables`) builds each table up from the aligned pieces `findTables` gives:

- pieces one under the other whose columns agree are one table; a row that only heads columns (a
  group heading across several) joins as a row with its span, and does not merge the columns;
- a line the engine read as one although it stands in several columns is cut: at a blank wider
  than 1.2 word spaces of its own line (`cutAtStarts`), at a wide strip that stays free of words
  down the rows, at the columns of the rows that were not joined (`splitAtColumns`, `splitAtGaps`);
  never after a lone sign, and never inside a date written in words;
- a right-aligned number column is parted from long names that reach under its widest number
  (`partRightColumns`);
- a row belongs to the table when no text of it bridges two columns; a row that does, and any text
  over 45 characters under the page's lowest full-width rule, ends the table (footnotes, sources);
- a grid drawn only around columns or the header (cells holding five or more lines) is not taken
  for a drawn table, and the rows inside it are found by alignment;
- footnote marks set raised against a text (`attachScripts(lines, true)`) go into that cell as a
  superscript character, never into a cell of their own;
- no row is in two tables.

Structure on the sheet: the header rows (bold, or the rows over the first row of values) are bold
and frozen (`pane ySplit`); merged cells are merged (`mergeCells`); column widths follow the PDF's
columns; numbers are right-aligned as written, text keeps left, centre or right; bold and italic
cells keep them. A wrapped cell is one cell with a line break. **A table that goes on over pages**
(`continuation`) is one table: the next page's rows are added and its repeated header rows
dropped. A row numbered `1`, `2.` or `1)` in the first column never joins the row above.

### Nothing found, scans

A page with no table is named in a warning ("statement.pdf: no table was found on pages 2, 5-7.
Whole page keeps their text."). No table in the whole PDF: nothing is handed out; the error is
`NOTHING_TO_DO` with "No tables were found. Try Whole page.". Scanned pages hold no text: they are
counted and warned about with the OCR hint, and a PDF of scans only fails with "… pictures, with
no text to read. Run OCR first." Page pictures are never read for Excel (`textOnly` in the shared
runner), so a scan costs no memory.

### A valid minimal workbook (`xlsx.ts`)

Parts: `[Content_Types].xml`, `_rels/.rels`, `xl/workbook.xml`, `xl/_rels/workbook.xml.rels`,
`xl/styles.xml`, `xl/sharedStrings.xml`, `xl/worksheets/sheetN.xml`; no `docProps`, no theme, no
macro, no formula, no external link. The same model gives the same bytes.

- **Text is a shared string** (`t="s"`), never `t="inlineStr"` and never `<f>`. Excel, LibreOffice
  and Google Sheets read inline strings, but readers that lose them are on record (Okapi
  Framework issue 1116, "XLSX: inline strings are not extracted when the shared strings part is
  absent"; read-excel-file issue 118, "throws on inlineStr cells with no `<is>` child"), and Excel
  itself always writes the shared table. The cost is one map of the distinct texts.
- **Numbers** are `<v>` with the shortest digits that give the value back; **dates** are serial
  numbers in the 1900 system with a date format. Styles are made once for each mix of number
  format, bold, italic, alignment and wrap.
- **Sheet names**: at most 31 characters (cut on characters, not code units), none of `: \ / ? * [ ]`,
  no apostrophe at either end, not empty, not "History", unique without regard to case
  (`sheetNames`).
- **Excel's limits** (`withinLimits`): 1,048,576 rows (a longer table goes on on a further sheet,
  "Table 1 (2)"), 16,384 columns (cells beyond are dropped) and 32,767
  characters a cell (cut). Each is counted and said in a warning; none is silent.
- Each sheet goes through the deflater as its rows are written (`OfficePackage.openXml`).
- Children of every element stand in the schema's order (ECMA-376 Part 1, §18): in a worksheet
  `sheetPr`, `dimension`, `sheetViews`, `sheetFormatPr`, `cols`, `sheetData`, `mergeCells`, ….

### CSV (`csv.ts`)

One file per sheet, as RFC 4180: a field with a comma, a quote, a line break or a leading
apostrophe is quoted and its quotes doubled; lines end with CR LF; every line has the same number
of fields; UTF-8 with a byte order mark, so Excel reads the characters right. A CSV holds values:
a number is written plain (`1234.50` for `1,234.50` and for `1.234,50`; `-12` for `(12)`; `12.5%`
as it is), a date as `2024-03-12`. One sheet gives `name.csv`; several give `name-csv.zip` holding
`name-Table 1.csv`, ….

**Formula injection.** A text cell a spreadsheet would run as a formula is made harmless as the
OWASP page "CSV Injection" (https://owasp.org/www-community/attacks/CSV_Injection) says: a single
quote is put before a cell that starts with `=`, `+`, `-`, `@`, a tab, a carriage return or a line
feed (we add the full-width forms of the four signs), and the field is quoted with its quotes
doubled. Our own plain numbers (`-12`, `+3.2`) and a lone dash are left as they are. In `.xlsx`
the same text is a string cell, which no spreadsheet runs.

### Read-back check (`check.ts`: `checkXlsx`, `checkCsv`)

Before anything is handed out the bytes are opened again: the package and every relationship, the
sheet count, and every cell against the plan: the text of a text cell, the value of a number or a
date. A changed digit, a lost cell, a lost sheet, a string index that points nowhere or XML that
does not parse hands out nothing and says the fault is ours. The CSV is parsed back by the RFC's
rules and compared field by field.

### Size and memory

`node apps/web/scripts/office-memory.mjs --kind excel 40 1000` builds a 1,000-page statement
(about 24,000 rows) and must stay well under 1 GB of resident memory; the model is the cost, the
sheets a few megabytes.

### Not done

- European formats (`1.234,50`) are typed right, but shown with the separators of the reader's own
  locale: an Excel format cannot hold another locale's separators.
- Indian-grouped negatives are shown with a leading minus (the conditional format has no place for
  brackets); numbers grouped by a blank stay text; the CSV drops the currency sign of a typed
  amount; a lone `(12)` with no other evidence of an amount column stays text.
- A value with a footnote mark of its own size on the line (`1,234 (b)`) stays text.
- Hand-filled forms come out as grids of labels, not as data; charts' labels can be taken for a
  small table; a table whose every row the engine reads as one line with single blanks cannot be
  cut.

### Acceptance criteria (PDF to Excel)

- AC-1950 (unit) Numbers: plain, grouped by thousands, Indian groups, the Swiss apostrophe, decimals
  kept as written, a leading decimal point; the format shows each as the PDF did; 15 significant
  digits at most. (`cell-values.test.ts`)
- AC-1951 (unit) `1.234,50` is 1234.5; `1,234` and `1.234` are decided by the column, then the
  table, then the document, and stay text with no evidence or with evidence both ways.
- AC-1952 (unit) Negatives in brackets, with a trailing minus, with a typographic minus; a plus
  sign kept; percent moved on the digits (12.3% is 0.123 exactly); currency signs and words before
  and after, `Cr` and `Dr`; a blank astray before a separator is tolerated.
- AC-1953 (unit) Refusals: leading zeros and their column's bare numbers, digit runs of 10 or more,
  more than 15 digits, mixed text, blank-grouped numbers, dates Excel cannot hold, a formula's
  text.
- AC-1954 (unit) Dates: numeric with `/`, `-`, `.`; month names short and long, either order;
  ISO; with a time; two-digit years; day-first against month-first by the column's evidence, text
  without; the format repeats the PDF's order and separators.
- AC-1955 (unit) Tables found whole: aligned columns with no rules; joined lines cut at their
  columns; close numeric columns; a number column parted from long names; raised footnote marks in
  their cell; a currency-sign column folded; a table all in bold has no header of amounts; a date
  in words stays one cell; text around a table stays out. (`sheets.test.ts`)
- AC-1956 (unit) Rows: a wrapped cell is one cell with a line break; a numbered row never joins the
  one above; totals stay in the table; blank cells stay blank.
- AC-1957 (unit) Headers and merges: header rows bold and frozen; a group heading spans its
  columns; merged cells are in `mergeCells`; header cells are text.
- AC-1958 (unit) A table that goes on over pages is one table with the repeated header dropped; a
  different table on the next page is not joined.
- AC-1959 (unit) Options: `per-table`, `per-page` and `one` place the same tables as described;
  `page` content puts every line in its column and drops empty columns; pages without a table are
  listed.
- AC-1960 (unit) Sheet names by Excel's rules, unique without case; over-long tables go on on a
  further sheet; columns and characters over the limits are cut and counted.
- AC-1961 (unit) The package: exactly the parts above; every relationship resolves; text cells are
  shared strings, each distinct text once; `=1+1` is a string; numbers and dates are values with
  their formats; the same model gives the same bytes. (`xlsx.test.ts`)
- AC-1962 (unit) Every `xl/**/*.xml` part of every fixture and of hand-made sheets (merges, frozen
  header, widths, styles) has its children in the schema's order; the order check finds each kind
  of fault in SpreadsheetML.
- AC-1963 (unit) CSV: the byte order mark, CR LF, quoting and doubled quotes, equal field counts,
  plain numbers and ISO dates, the single quote before `=`, `+`, `-`, `@`, tab, CR, LF and the
  full-width signs, numbers and a lone dash left alone. (`csv.test.ts`)
- AC-1964 (unit) `checkXlsx` and `checkCsv` pass what the writers give and refuse: a changed digit,
  a lost cell, a lost sheet, a bad string index, XML that does not parse, bytes that are no
  package.
- AC-1965 (unit) The five fixtures (`ledger`, `statement`, `totals`, `side-by-side`, `prices-eu`):
  the tables a person counts, and for the statement every cell equal to its HTML source (71 rows,
  6 columns: dates typed, references text, Indian grouping, the running balance).
  (`excel-fixtures.test.ts`)
- AC-1966 (unit) `pdfsToExcel`: one PDF gives `name.xlsx` (or `name.csv`, or a ZIP of them) with
  its MIME type and the lead "n tables, m rows"; several give `berrypdf-excel.zip`; the warnings
  for pages without a table, scans and limits; no table at all is `NOTHING_TO_DO` with "No tables
  were found. Try Whole page."; a failed read-back hands out nothing. (`excel.test.ts`)
- AC-1967 (unit + script) A 20,000-row table is written in pieces, never as one string; the memory
  script's 1,000 pages stay well under 1 GB.
- AC-1968 (unit) The shared runner asks the worker `open` (kind `excel`), `page`…, `excel`, `close`
  and reads no page picture (`textOnly`).
- AC-1969 (oracle) `node apps/web/scripts/office-tables.mjs` converts each fixture, opens the
  workbook with LibreOffice and must find every cell's value equal to the plan and the tables the
  fixture's source has, or exits 1; `--cells` prints what is shown differently from the PDF (the
  locale cases above). Excel itself is not run in CI: to be confirmed by the evaluator.

### The page (`/pdf-to-excel`)

`tools/office/PdfToExcelTool.tsx` is a `kind` on the one `OfficeTool`, with the three choices of
"Options" above, each remembered. The registry entry is a browser flow tool in Beta ("PDF to Excel",
"Convert to Excel", several files, "copy" must be allowed). With Format on CSV the main button reads
"Convert to CSV" (the shared flow's `primaryLabel`, as PDF to image's "Convert n pages"). A run that
finds nothing ends in the shared note ("No tables were found. Try Whole page.") with the tool back
at rest; pages without a table and files without a workbook are the result's warnings. A scan gets
`OfficeTool`'s notice with the hand-over to OCR as soon as it is in, and converting it anyway ends
in "This PDF is a scan: its pages are pictures, with no text to read. Run OCR first.": the run reads
no picture, so the worker keeps where each picture stands, without its bytes, to tell a scan from a
page with no table.

- AC-1974 (unit) `pdf-to-excel` is a browser tool on the shared flow, in Beta, as AC-1970; its kind
  has Content ("Tables only", "Whole page"), Sheets ("One per table", "One per page", "One sheet")
  and Format ("Excel", "CSV"), each on its first value; Content is in the row, Sheets and Format
  behind More options, whose count is the choices there that were changed; the button's words are
  "Convert to CSV" for CSV; the converter is handed the three values.
- AC-1975 (e2e) Pick the statement, press Convert to Excel: `statement.xlsx` is a workbook with one
  sheet, "Table 1", of 71 rows; an amount is a number, a date a date, a reference of 12 digits a
  string. With CSV chosen the button reads "Convert to CSV" and the file is `statement.csv`, with
  the byte order mark and the same rows. Two PDFs give `berrypdf-excel.zip` with a workbook each.
  Nothing is sent beyond GET requests to our origin and the policy is `connect-src 'self'`.
- AC-1976 (e2e, unit) A PDF without a table ends in the note "No tables were found. Try Whole
  page." with the tool at rest and no error; Whole page then gives its workbook; a file without a
  table among others is named in the result's warnings. A scanned PDF shows the scan notice with the
  OCR hand-over before converting, and converting it says it is a scan (unit: a scanned page is
  counted as one though no picture is read). A password-protected PDF asks once and converts; a
  damaged PDF and a wrong type show the shared words.
- AC-1977 (e2e) Content is the shared segmented control, moved with the arrow keys; Sheets and
  Format are the shared lists behind the shared More options button (a sheet on a phone, a popover
  from 1024 px) with its count; every choice is remembered and reaches the converter; the empty,
  loaded and result screens and the open options fit a laptop and a phone (F25 guards) with no
  serious axe finding; first-load JS in budget.
- AC-1978 (e2e) PDF to Word, PDF to PowerPoint and PDF to Excel each show the Beta mark on their
  catalogue card and in the All tools menu.

### UI (PDF to Excel)

Three sets of tabs in one row do not fit a phone (two already overflow 390 px), so the page follows
the shared layout for a tool with several options (Compress, Grayscale; F25 rules 5 and 6):

- **Content** is the primary choice and the only one in the options row, as tabs ("Tables only",
  "Whole page"): in the top row from 1024 px, in the bottom bar below it. It is the choice the
  "nothing found" note points at, so it is never more than one press away from that note.
- **Sheets** and **Format** are one press away behind the shared **More options** button, each a
  list under its name: a popover under the button from 1024 px, a dialog from 640 px, a bottom
  sheet on a phone. The button's count says how many of the two were changed, and the main button
  names the format ("Convert to CSV"), so a remembered CSV is in sight without opening anything.
- The same arrangement at every width: nothing moves between the row and More options as the
  window changes.

Screens checked at 1280 and 390: empty, loaded, result, and the options open on 390.
