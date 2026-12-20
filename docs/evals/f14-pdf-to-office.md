# Key checks: F14-O PDF to Word, PDF to PowerPoint, PDF to Excel (Beta)

**Verdict (run 1, 2026-12-20): FAIL for all three, for different reasons.**

| Tool | Verdict | Why |
|---|---|---|
| PDF to Word | **FAIL** | Product defects in **Flowing text** on real files: a bulleted list comes out as three stray centred "•" paragraphs with no list formatting (D1), and a table without rules comes out as four broken tables with two columns run together (D2). "Same as the PDF" is very good: in LibreOffice it is closer to the source than the reference's file. Not opened in real Word. |
| PDF to PowerPoint | **FAIL (cannot pass yet)** | No blocking defect found in the product; the output is excellent in LibreOffice Impress. It cannot pass because the reference half of M3, M7 and M8 was **not compared** (my harness lost the reference's output, see "Reference runs"), the file was not opened in real PowerPoint, and the main button's label overflows at 320 px (D4). |
| PDF to Excel | **FAIL (cannot pass yet)** | No blocking defect found; values, dates, text references, merged cells and the multi-page table are all right (114 of 114 statement rows equal to the source). It cannot pass because **no reference task was run** (the hour's three were spent), the workbook was not opened in real Excel, and the main button's label overflows at 320 px (D4). |

No micro-check is a recorded *lose*. The FAILs come from defects against the spec (Word) and from checks that were not made (all three). Nothing here is waived by the owner.

**Read this first.** Outputs were opened **only in LibreOffice 24.2.7** (Writer, Impress, Calc by way of openpyxl) and by parsing the OOXML (python-docx, python-pptx, openpyxl, zipfile). Real Microsoft Word, PowerPoint and Excel are not on this machine. "Opens and looks right in real Word / PowerPoint / Excel" is **unverified** for all three and is not counted as passed anywhere below.

## Run 1 (2026-12-20)

- Run: 17:37–18:25 UTC, by parity-evaluator.
- Candidate: staging `https://web-staging-qzq5fa2g7q-uc.a.run.app` `/pdf-to-word`, `/pdf-to-ppt`, `/pdf-to-excel`; `/api/health` version `a0f764fc35ff51bd6e6b5ddd63332768b1748822`.
- Harness: Playwright 1.63, headless Chromium; 1280x632, 1366x657, 1536x730, 1920x969, 390x664 and 320x568 (phone emulation, 2x, touch); also 360 and 375 for the button fit. Lighthouse 12 (mobile, default throttling), axe-core 4.14.1. I read the spec, `mission.md`, `workflow.md` and one earlier verdict; no source, no builder notes, no PR text. From `apps/web/tests/fixtures/` I used only the binary fixtures `non-latin.pdf`, `mixed-sizes.pdf`, `typed-sixty.pdf`, `big-250.pdf`, `too-many-pages.pdf`.
- Test files (made for this run with reportlab, in the cache): `report.pdf` (3 pages A4: title, headings, justified text, a link, bold, italic, raised and lowered text, a bulleted and a numbered list, a JPEG, a ruled table, running header and "Page n" footer), `invoice.pdf` (ruled table with merged cells, dates, dollar amounts), `statement.pdf` (3 pages, 114 rows, columns aligned without rules, 12-digit references), `tables.pdf` (invoice + statement), `slides.pdf` (4 pages 960x540: title slide, bullets, picture, bar chart), `article.pdf` (2 columns), `letter.pdf` (no table), `scan-only.pdf` (one page picture), `locked.pdf` (AES-256, user password), `damaged.pdf`, `notes.txt`, `barejpeg.pdf`.
- Evidence, not in git: `/mnt/project-files/evals-cache/f14-pdf-to-office/` (reference captures, network log and `pdf-to-word-final/report.doc`; `berry-run1/` with our outputs in `dl/`, LibreOffice prints in `lo/`, fixtures, scripts, result JSON, Lighthouse JSON; `manifest.json`). Screenshots for the owner: `/mnt/project-files/pdf-to-office/evals/` (102 files) and side-by-sides (reference left, ours right) in `/mnt/project-files/comparisons/f14-pdf-to-office/`.

### Reference runs: 3 tasks used, 1 output kept

| # | UTC | Tool | File | What happened |
|---|---|---|---|---|
| 1 | 17:40 | PDF to Word, Keep layout | `report.pdf` | Converted. **Output not kept**: the result opens in a frame my script did not look into; the result link is tied to the browser session, which was gone ("These files have expired"). My error. |
| 2 | 17:42 | PDF to PowerPoint | `slides.pdf` | Task posted 2.1 s after the file was chosen. **Output not kept**: my script stopped on a click that the result frame covered. My error. |
| 3 | 17:43 | PDF to Word, Keep layout | `report.pdf` | Converted and kept: `report.doc`, 618,496 B, SHA-256 `d92a7204…6466c`, ready 10.3 s after the task was posted. |

No human check and no 430 was met. No further task was run. **PDF to Excel has no reference task at all, and PDF to PowerPoint has no reference output.** A re-run needs two booked slots (one PowerPoint, one Excel; a third for the reference's "Optimize for legibility" if Flowing text is to be compared). Besides the tasks: 12 page loads and one upload without a task (Word, to read the options).

## Micro-checks

Reference numbers are from task 3 and the page loads. "n/c" = not checked.

### PDF to Word

| # | Check | Reference | BerryPDF | Numbers | Result | Captures |
|---|---|---|---|---|---|---|
| M1 | Landing | Heading, one Upload button, 25 words before it (14 on a phone) | Heading, Choose files, 16 words before it (10 on a phone); guide below the first screen | load 0.90 s / FCP 0.74 s vs 0.75 s / 0.48 s (median of 3, 1280, no throttling) | **win** | `01-landing-word-1280`, `-390` |
| M2 | Upload start | Click, drop, Dropbox, Google Drive, OneDrive, web address. The file is uploaded on choice (`POST /api/files/upload`) | Click, drop, paste (Ctrl+V, checked), Google Drive in the menu. Nothing leaves the tab. Drive pick not exercised | – | **tie** (F3 ruling: one working cloud source ties) | `02-upload-ways-word-1280` |
| M3 | Loading progress | Options 0.05 s after choice while the upload runs (0.8 s); no page shown | First thumbnail 1.3 s after choice; pages drawn | 1.31–1.35 s | **win** (pages are shown at all) | `06-options-word-1280` |
| M4 | Document display | **No page preview** in this tool | All pages as thumbnails, 1.13x at 1x and 2.12x at 2x device pixels, enlarge view, 250 pages opened in 1.3 s | – | **win** | `pdf-to-word-loaded-*`, `-enlarged-*` |
| M5 | Interaction | 2 presses after the file (Continue, Download) | 2 presses (Convert to Word, Download). Arrow keys move the layout choice; focus goes to Download when ready; Enter downloads. Gap: after choosing a file, focus is on "Add files" and Convert is 4 Shift+Tabs back (D5) | – | **tie** | – |
| M6 | Options | Keep layout (default), Optimize for legibility | Same as the PDF (default), Flowing text | – | **tie** | `06-options-word-1280` |
| M7 | Processing | "Your task is processing", spinner, no percentage | Result in place, no upload | **10.3 s** (n=1, plus 0.8 s upload) vs **1.84 s** median of 3 (1.87, 1.84, 1.84) | **win** | `07-processing-word-1280` |
| M8 | Output fidelity | `report.doc` (old binary .doc, 618 KB). In LibreOffice: 3 pages, all words kept, but the layout falls apart (text at the page edge, table text outside its grid). **LibreOffice is not a fair judge of that file** | Same as the PDF: `report.docx` 140 KB, 3 pages A4, every word kept, link, raised and lowered text, table drawn. Flowing text: **D1, D2** | pixels differing from the source, per page, LibreOffice print at 72 dpi: reference 8.7 / 12.8 / 12.9 %, ours (Same as the PDF) 3.3 / 3.0 / 6.1 % | **Same as the PDF: win in LibreOffice, n/c in Word. Flowing text: n/c against the reference, and defective (D1, D2)** | `08-output-word-report-p1…p3-libreoffice` |
| M9 | Errors and limits | n/c (no task spent on errors). Limits stated: 50 pages or 50 MB | Locked: asks, wrong password "That password didn't work. Check it and try again.", right one converts. Scan: notice with OCR PDF button before converting; converting gives the page as a picture with a warning. Damaged: "couldn't be opened… Repair PDF". Wrong type: "isn't a PDF, so it was skipped". Over 1,000 pages: refused with the reason | – | **win on limits; errors n/c on the reference** | `pdf-to-word-wrong-password-1280`, `probe-*`, `w-scan-result` |
| M10 | Privacy and cost | File uploaded; 3 tasks an hour, 50 pages, 50 MB | 15 conversions watched: only GETs to our own origin (static chunks, the engine's `.js` and `.wasm`) and `blob:`; no POST, no other host; `connect-src 'self'`. 20 files, 1,000 pages, no hourly limit | – | **win** | result JSON in the cache |
| M11 | Look and motion | Plain option cards | BerryPDF look, quiet chrome, result card with the first page | – | **tie** (judged from stills only) | `12-result-word-1280` |
| M12 | First screen fit | Upload, Continue and Download all in view at 1280x632; no pages shown | Choose files, Convert and Download in view at all six sizes, on load, loaded, enlarged and result; stays in view while scrolling; no sideways scroll down to 320 | pages area with a 3-page file: 41 % x 36 % at 1280, 83 % x 72 % at 390 (reference: 0) | **win** | `pdf-to-word-{empty,loaded,enlarged,result}-{1366,1280,1536,1920,390,320}` |

### PDF to PowerPoint

| # | Check | Reference | BerryPDF | Numbers | Result |
|---|---|---|---|---|---|
| M1 | Landing | Heading, Upload, 14 words before it on a phone | Heading, Choose files, 10 words | FCP 0.46 s vs 0.49 s at 390 | **tie** |
| M2 | Upload start | As Word. **The task starts by itself** once the upload ends (posted 2.1 s after choice) | Click, drop, paste, Drive; nothing sent | – | **tie** |
| M3 | Loading progress | "Files are still uploading, please wait…" | First thumbnail 1.3 s | – | **n/c** (reference flow seen once, output lost) |
| M4 | Document display | No page preview seen | Thumbnails, enlarge view | – | **win** |
| M5 | Interaction | 1 press (Download) after the file | 2 presses (Convert to PowerPoint, Download) | – | **tie** (ours lets you add files and check pages first; the reference spends one of 3 hourly tasks on choosing a file) |
| M6 | Options | None | None; no options row drawn | – | **tie** |
| M7 | Processing | **n/c** (ready time not measured) | 1.83 s median of 3 (1.85, 1.83, 1.83) | – | **n/c** |
| M8 | Output fidelity | **n/c** (output lost) | `slides.pptx` 234 KB: 4 slides 960x540, title placeholder on each ("Title Only"), text boxes, picture at its place, backdrop; LibreOffice print differs from the source in 0.4 / 1.4 / 0.9 / 0.4 % of pixels; all 65 words. `report.pptx`: 3 slides A4, 1.9–2.7 %. Mixed sizes: scaled, with the warning | – | **n/c** against the reference; ours very good in Impress |
| M9 | Errors | n/c. Limit stated: 200 pages or 50 MB | As Word (scan notice, password, damaged, wrong type) | – | **win on limits; errors n/c** |
| M10 | Privacy | Uploaded; 3 tasks an hour | No upload (same evidence as Word) | – | **win** |
| M11 | Look | – | – | – | **tie** (stills only) |
| M12 | First screen fit | Upload in view | Main action in view at all six sizes and states; **label overflows its button at 320** (D4) | – | **win at the mission's sizes**, defect at 320 |

### PDF to Excel

| # | Check | Reference | BerryPDF | Numbers | Result |
|---|---|---|---|---|---|
| M1 | Landing | Heading, Upload, 24 words before it on a phone | Heading, Choose files, 10 words | FCP 0.56 s vs 0.50 s at 390 | **tie** |
| M2 | Upload start | As Word | Click, drop, paste, Drive | – | **tie** |
| M3 | Loading progress | **n/c** | First thumbnail 1.3 s | – | **n/c** |
| M4 | Document display | **n/c** | Thumbnails, enlarge view | – | **n/c** |
| M5 | Interaction | **n/c** | 2 presses; Content by arrow keys; Sheets and Format behind More options (popover at 1280, sheet on a phone), remembered after reload; button reads "Convert to CSV" | – | **n/c** |
| M6 | Options | Per the spec: Excel or CSV, keep layout or tables only (not seen by me) | Tables only / Whole page, One per table / per page / One sheet, Excel / CSV | – | **n/c** (on the spec's description we offer one more) |
| M7 | Processing | **n/c** | 1.33 s median of 3 (1.34, 1.33, 1.32) | – | **n/c** |
| M8 | Output fidelity | **n/c** | `statement.xlsx`: one sheet "Table 1", 115 rows, header bold row frozen; **114 of 114 rows equal to the source** (date typed `dd/mm/yyyy`, 12-digit reference as text, amounts as numbers `#,##0.00`, empty cells empty); the 3-page table joined, repeated headers dropped. Invoice: 10 rows, 3 merged ranges, dates, `$` formats, `Paper cups 12 oz (1,000)` kept as text. Report's table: brackets negative, percentages as fractions with `0.0%`, pages without a table named. CSV: BOM, ISO dates, plain numbers, quoted commas; two tables give a ZIP | – | **n/c** against the reference; ours right on every cell I checked |
| M9 | Errors | n/c. Limit stated: **10 pages** or 50 MB | No table: "No tables were found. Try Whole page." and Whole page then converts. Scan: notice, then "This PDF is a scan… Run OCR first." A file without a table among others is named in the warnings | – | **win on limits; errors n/c** |
| M10 | Privacy | Uploaded; 3 tasks an hour | No upload | – | **win** |
| M11 | Look | – | – | – | **tie** (stills only) |
| M12 | First screen fit | Upload in view | Main action in view at all sizes and states; More options fits at 1280 and 390; **label overflows at 320** (D4) | – | **win at the mission's sizes**, defect at 320 |

## Staging criteria

Unit and oracle criteria are CI's; these are the ones visible from outside.

| AC | Result on staging | Pass? |
|---|---|---|
| AC-1912 Word end to end | `report.docx` offered and downloaded; a ZIP holding the text; two PDFs give `berrypdf-word.zip` with two documents; only GETs to our origin; Layout is a two-part control with radio roles | yes |
| AC-1913 Word scan, password, damaged, wrong type | all four as specified | yes |
| AC-1914 Word fit, axe, JS | fits at 1280 and 390; axe 0 violations in empty, loaded, result at both; 160 KB JS on first load | yes |
| AC-1916 Word against the reference, no micro-check lost | Same as the PDF holds up; **Flowing text fails on real files (D1, D2)**; reference compared in one layout only; not opened in Word | **no** |
| AC-1927 Hindi/Arabic in the browser | `non-latin.pdf`: Cyrillic, Greek, CJK and Arabic words all present in both layouts (LibreOffice print); reading order of the Arabic and whether the shaping build is fetched were not examined | partly |
| AC-1971 PowerPoint end to end | `slides.pptx`, one slide per page with the text; two PDFs give `berrypdf-powerpoint.zip`; GETs only; no options row | yes |
| AC-1972 PowerPoint scan, password, damaged, wrong type, result card | as specified ("4 pages, 229 KB", first page shown) | yes |
| AC-1973 PowerPoint fit, axe | fits at 1280 and 390, axe 0; at 320 the label overflows (D4, outside the AC's two sizes) | yes |
| AC-1975 Excel end to end | on my statement: one sheet "Table 1", typed cells, `statement.csv` with BOM, "Convert to CSV", ZIP of two workbooks, GETs only, `connect-src 'self'` | yes |
| AC-1976 Excel no table, scan, password | as specified | yes |
| AC-1977 Excel controls, memory of choices, fit, axe | arrow keys, More options (popover / sheet), CSV remembered after reload, axe 0 with options open | yes |
| AC-1978 Beta marks | BETA on the three catalogue cards and in the All tools menu. No Beta mark on the tool pages themselves (not asked by the AC; D7) | yes |

11 of 12 pass or pass in part; **AC-1916 fails**.

## Lighthouse, axe, SEO, Core Web Vitals

| Page | Performance (mobile, valid runs) | Accessibility | Best practices | SEO | LCP / TBT / CLS |
|---|---|---|---|---|---|
| `/pdf-to-word` | 99, 95, 99 (median **99**) | 100 | 100 | 66 | 1.9–2.0 s / 50–230 ms / 0 |
| `/pdf-to-ppt` | 100, 100, 100, 99 (median **100**) | 100 | 100 | 66 | 1.3–2.0 s / 40–70 ms / 0 |
| `/pdf-to-excel` | 99, 100, 100 (median **100**) | 100 | 100 | 66 | 1.4–1.7 s / 50–70 ms / 0 |

- Three Lighthouse runs ended with its own trace error (`NO_NAVSTART`) and were run again; they are not counted.
- **axe:** 0 violations on every page in empty, loaded, result (and Excel's open options) at 1280 and 390.
- **SEO 66 is staging only:** the one failing audit is `is-crawlable` (staging sends `X-Robots-Tag: noindex, nofollow` and `robots.txt` disallows all, as it should). Per page: one `h1`, headings without a skipped level, unique title (57–59 characters) and description (150–155), canonical to `https://www.berrypdf.com/<slug>`, `hreflang` en and x-default, an OG image of its own, JSON-LD `WebApplication`, `BreadcrumbList`, `HowTo`, `FAQPage` that parses, all three in `sitemap.xml`. No HSTS header on staging. Rich Results and index checks wait for the public URL.
- **Core Web Vitals (lab only, no field data exists):** my own throttled loads (4x CPU, 1.6 Mbit/s, 150 ms) gave LCP 0.98–1.06 s, CLS 0, 136–188 ms of blocking, 253–255 KB transferred of which 159–162 KB JS, on all three. INP not measured.

## Defects and gaps

**High (blocks PDF to Word)**

1. **D1. Flowing text breaks a bulleted list.** Steps: `/pdf-to-word`, choose `report.pdf` (cache `berry-run1/fx/`), Flowing text, Convert to Word, open `report.docx`. Seen: under "1.1 Decisions asked of the board" three paragraphs holding only "•", each **centred**, then the three items as plain `Normal` paragraphs. The numbered list is plain text "1 Publish the review." No paragraph in the document has numbering (`w:numPr` count 0) or a list style. Expected (spec §1, AC-1906): bullets and numbers become list paragraphs. The PDF draws each bullet as its own piece of text to the left of its item, which is how reportlab and many other makers write lists. Same as the PDF is not affected. Capture: `cmp-08-output-word-report-p1-libreoffice.png` (right-hand column).
2. **D2. Flowing text breaks a table that has no rules.** Steps: `/pdf-to-word`, `statement.pdf`, Flowing text. Seen: four tables (38x5, 38x5, 5x6, 34x5) instead of one of 6 columns; in the 5-column ones Deposit and Balance share a cell ("17,144.33 128,088.06"); each page's header row is a tab-separated paragraph outside its table; 3 pages become 4 in LibreOffice. PDF to Excel reads the same file perfectly, so the table is findable. Expected (spec §1): "real Word tables where the page has a ruled or clearly aligned table".

**Medium**

3. **D4. The main button's label overflows at 320 px** on PDF to PowerPoint ("Convert to PowerPoint", 200 px of text in 194) and PDF to Excel ("Convert to Excel", 146 in 142): white letters run past both ends of the red button. Steps: 320x568, choose a file. Fine at 360, 375 and 390; "Convert to Word" and "Convert to CSV" fit. Captures: `defect-320-convert-to-powerpoint-overflow.png`, `defect-320-convert-to-excel-overflow.png`.
4. **D5. Keyboard: focus after choosing a file lands on "Add files", past the main button.** Tab forward goes through the pages, the guide and the footer (25 stops and more) and never reaches Convert; it is 4 Shift+Tabs back. All three tools (shared flow). Put focus on the main button, or on the first option, once the file is ready.
5. **D3. A JPEG stored behind a second filter is re-encoded as PNG, three times the size.** `report.pdf` and `slides.pdf` hold their photo as `[/ASCII85Decode /DCTDecode]`: the 8,273-byte JPEG comes out as a 25,599-byte PNG in `.docx` and `.pptx`; the scan's 68 KB JPEG as a 126 KB PNG. A bare `/DCTDecode` JPEG **is** kept byte for byte (checked with `barejpeg.pdf`, same SHA-256 in both formats). The PowerPoint guide says "a JPEG is carried over as it is"; either unwrap the outer filter or soften the sentence.

**Low**

6. **D6. Flowing text, in LibreOffice:** the footer shows "Page" and the number on two lines; the picture that stood on page 1 moves to page 2 and leaves a third of page 1 empty. May differ in Word.
7. **D7. No Beta mark on the tool pages themselves**, only on the cards and the menu. Someone arriving from a search result never sees that the tool is in Beta.
8. **D8. A stale "Reading 1 file" status** stays in the page's status text after a file was refused (damaged) or skipped (locked).
9. **`/pdf-to-ppt` main text is about 463 words by my count** (the checklist asks for 500; CI's own count decides).

## Not verified

1. **Real Word, PowerPoint and Excel:** none of the files was opened in them. Open `report.docx` (both layouts), `slides.pptx`, `report.pptx`, `tables.xlsx` and `statement.csv` from `berry-run1/dl/` in Office and look for a repair prompt, text that moves, and the spec's own open points (AC-1949: spacing, the 0.2 baseline, 58 % raised text; AC-1969: Excel).
2. **Reference output for PowerPoint, and everything about the reference's Excel tool** (flow, options, time, output). Two tasks to book.
3. **The reference's "Optimize for legibility"** against our Flowing text; the reference's file judged in Word rather than LibreOffice.
4. **The reference's error states** (locked, scan, damaged) and its phone flow past the landing page: no task was spent on them.
5. A real Google Drive pick; real hands on a real phone; Safari and Firefox; motion (judged from stills); scrolling smoothness; INP; files near 100 MB or 1,000 pages (largest run: 250 pages in 2.5 s); the out-of-memory message; hourly-limit and paywall prompts on the reference.
6. Unit, oracle and CI criteria (AC-1904 to AC-2007 other than the twelve above) are CI's and were not re-run.

## What it takes to pass

- **Word:** fix D1 and D2, re-run our side against the cached `report.doc`; one person opens both layouts in Word.
- **PowerPoint and Excel:** one reference task each with the output kept, D4 fixed, one person opens the files in PowerPoint and Excel. On what was seen, neither has a blocking defect.
