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
    and become the document's header and footer.
- Fonts: the file names the PDF's own family when it is a common Office or system face, otherwise the
  engine's metric-compatible stand-in (`FontInfo.stand_ins`), so text keeps its width in Word.
- Links on text stay links. Bookmarks become heading levels in Flowing text when they point at a heading.
- A password-protected PDF asks for its password (shared prompt); "copy" must be allowed, as for PDF
  to text.
- **Scanned pages** (no text, one full-page picture). The reference stops with "Scanned documents are
  not supported". We say so before converting and offer the way through: "This PDF is a scan. Run OCR
  first to get text you can edit." with the shared hand-over to OCR; converting anyway gives the page
  as a picture.
- The result card names the `.docx`, its size and page count, and downloads it. No preview of the Word
  file (we don't render Word); the card shows the first page of the PDF as the tile.
- Errors, in the shared words: damaged PDF, wrong type, over the size limit, out of memory on a huge
  file ("This file is too large to convert on this device. Split it and convert the parts.").

Not in this version, said in the gap list: form fields as Word fields, footnotes linked as footnotes,
embedded fonts inside the `.docx`, tables without rules that span pages, vertical text (kept in the
backdrop as drawn).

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
   path segments from pdf.js, links from the annotations. Rotated pages are turned upright first.
2. **Structure** (pure functions, unit-tested on recorded page models): columns by the whitespace
   between text blocks; paragraphs from the engine, merged across a line wrap and split on a style
   or indent change; alignment from the lines' edges against the column; lists by their markers;
   tables from crossing rules, or from three or more rows whose cell edges line up.
3. **Write**. Same as the PDF: one section per page with the page's size and zero margins, the backdrop
   as a behind-text picture, each paragraph an anchored text box (`wps:txbx`, with the VML fallback
   older Word needs) with exact line spacing. Flowing text: styles `Normal`, `Heading 1` to `3`,
   `List`, tables as `w:tbl`, pictures as inline drawings, margins taken from the text's own edges.
4. **Check** before the download is offered: the package is read back, every part parses as XML,
   the text of the document equals the text read from the PDF (order aside in exact layout), and
   the picture count matches. A failed check is our fault and says so; no broken file is handed out.

Test oracle (dev and CI where LibreOffice is present, never shipped): `scripts/office-roundtrip.mjs`
converts fixtures, prints them back to PDF with LibreOffice and compares text and line positions
with the source through `berry text`.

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

## 5. PDF to PowerPoint (next PR)

One slide per page, the slide the page's size; the page backdrop as the slide's background picture;
each paragraph an editable text box at its place (the same structure pass and placement as §3, exact
layout); pictures as pictures. No options (the reference has none). `.pptx` written by `lib/office/pptx.ts`.

## 6. PDF to Excel (after that)

Tables found by `lib/office/tables.ts`, one sheet per table or all on one sheet; numbers, dates and
currency typed as such, not as text; `.xlsx` or `.csv` (the reference's two buttons and its "keep
layout" / "tables only" choice). Written by `lib/office/xlsx.ts`.
