# F12: PDF to image, Image to PDF, PDF to text, Extract images

Routes: `/pdf-to-jpg`, `/jpg-to-pdf`, `/pdf-to-text`, `/extract-images`. All four run in the browser; nothing
is uploaded (rule 4). Reference pages:
`docs/discovery/pages/{pdf-to-jpg,jpg-to-pdf,extract-text-from-pdf,extract-images-from-pdf}.md`.

Built only from the shared components (`docs/design/berrypdf.md`, "Shared components"): `ToolFlow`,
the tile kit, `SegmentedControl`, `Select`, `MoreOptions`, `LinkButton`, the result card. No new
one-off controls; the one-off guard's baseline did not grow.

## 1. Where we beat the reference

| | Reference | BerryPDF |
|---|---|---|
| Privacy | Files are uploaded | Done on the device, CSP blocks uploads |
| PDF to image: pages | A typed page range | Click the pages; none picked means all |
| Formats | JPG, PNG, TIFF by separate tabs | The same three, one row; one multi-page TIFF as an option |
| Limits | Daily task and size limits | None |
| Image to PDF | Fixed order after upload, options on a second step | Drag to reorder, rotate, remove, undo/redo; size, orientation and margin in the same row (the one page-setup order, spec U3) |
| Extract images | Images re-saved by the server | A stored JPEG is saved byte for byte; the rest as lossless PNG with transparency; reused images once; pick pages by clicking |
| PDF to text | A .txt download | The .txt, a preview and Copy text; scanned files get a plain "needs OCR" message |

## 2. PDF to image (`/pdf-to-jpg`)

Layout C. Row: Format (JPG / PNG / TIFF), Resolution (Small 75, Medium 150, Large 220, Print 300 dpi),
More options (Black and white; with TIFF, one file
with all pages). Engine `lib/pdf/page-images.ts`: pdf.js draws one page at a time, capped at 40 megapixels
(a note says when a page was reduced); JPG quality 0.92 on white; TIFF is written by `lib/pdf/tiff-write.ts`
(Deflate, our own writer). One image downloads as itself, several as a ZIP.

- AC-700 With no page picked, every page is converted; the button says "Convert N pages".
- AC-701 Several images come as `<name>-images.zip`; entries are `<name>-<page>.<ext>`, zero-padded, in page order.
- AC-702 One picked page downloads as a single image, not a ZIP.
- AC-703 The format tabs choose JPG, PNG or TIFF; the bytes are that format.
- AC-704 Resolution sets the pixel size (Print is 4× Small); oversized pages are reduced, never failed.
- AC-705 TIFF pages are valid TIFF files; "One TIFF file" gives one multi-page file per PDF.
- AC-706 Picking a page never moves the row; Escape clears the picks (back to all pages).
- AC-707 A result can go on to the tools that accept it.
- AC-708 The format and resolution choices are never under another control, at any width: tabs on their own row below 800 px, the resolution as a list (with its dpi) from there.

## 3. Image to PDF (`/jpg-to-pdf`)

Organize's workspace for pictures (JPG, PNG, GIF, BMP, WebP, TIFF; a TIFF frame is a page). Row from
1280 px: Page size (Fit to image, A4, A3, A5, Letter, Legal), Margin (none, small 0.5 in, large 1 in),
Orientation (Auto, Portrait, Landscape; hidden in place for Fit to image), Undo│Redo. Below 1280 px the
three fields sit behind Options (sheet on phones). Tiles always show the whole image. Engine: Merge's,
with `imageLayout`.

- AC-710 Each image is one page, in the order shown; the file is named after the first image.
- AC-711 Default is A4, auto orientation, no margin; the image fills the page inside the margin, ratio kept.
- AC-712 Fit to image makes each page the size of its picture (plus the margin).
- AC-713 A file that is not an image is skipped with a plain message.
- AC-714 A JPEG stored on its side (EXIF orientation 2 to 8) is upright on the tile and in the PDF; the file's own JPEG bytes are kept and turned by the page, never re-encoded.
- AC-715 Page sizes: fit, A1 to A5, Letter, Legal, Tabloid, Executive, and a size of your own in millimetres (10 to 5,080); an unusable size makes the button wait and says why.
- AC-716 "A PDF for each image" (More options) gives one PDF per image in `berrypdf-pdfs.zip`.
- AC-717 The top row holds the same positions for every page size and for a size no page can have; changed options show as a dot on More options (the count is in its name), never as a label that pushes the row. In the sheet a line under the own-size fields says what a side may be.

## 4. PDF to text (`/pdf-to-text`)

Bare flow: pick, "Extract text", result. Engine `lib/pdf/page-text.ts`: pdf.js text in reading order,
lines rebuilt from positions, pages separated by a blank line; one PDF gives a `.txt`, several a ZIP.
Needs the copy permission (owner password asked when a file forbids copying).

- AC-720 The .txt holds the pages' text in page order and, within a page, in reading order whatever order it was drawn in: top to bottom, columns left then right, table rows kept on one line, a footnote drawn before the text above it placed at the foot; the result says the word count.
- AC-721 The result shows a preview and a Copy text button.
- AC-722 A PDF with no text (a scan) says so in a note and names OCR; nothing downloads and the tool is at rest (no "Try again").

## 5. Extract images (`/extract-images`)

Same flow as PDF to image (`PickPagesFlow`: click pages, none picked means all), no options. Engine
`lib/pdf/embedded-images.ts`: pdf.js lists and decodes the images each picked page draws; pdf-lib reads
the stored stream. A plain JPEG (one DCTDecode filter, grey or RGB, no mask, soft mask or /Decode) is
saved byte for byte; everything else (Flate, CCITT, JBIG2, JPEG 2000, masked or CMYK images) is saved
as PNG from the decoded pixels. Images under 2 px a side and stencil masks are not pictures and are
left out. Needs the copy permission.

- AC-730 Each stored image is saved once (a reused image is not repeated), named `<name>-p<page>-<n>.<ext>`.
- AC-731 A plain stored JPEG comes out identical to the bytes in the PDF.
- AC-732 Other images come out as PNG at their stored pixel size.
- AC-733 Only the picked pages are searched; one image downloads as itself, several as a ZIP.
- AC-734 Pages with no image say so and point to PDF to image; nothing downloads.

## 6. Tests

Unit: `tiff-write`, `page-text`, `page-images` (scale, names, layout), `embedded-images`. e2e: `e2e/f12/image-text.spec.ts`;
the shared guards in `e2e/ui` and `e2e/seo` cover the three pages like every tool.
