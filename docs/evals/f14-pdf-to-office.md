# Key checks: F14-O PDF to Word, PDF to PowerPoint, PDF to Excel (Beta)

**Verdict (after the Office on the web check, 2026-12-21, build `a2953748`): PASS for all three, as Beta.** Run 2 left one thing open for each tool: its files had not been opened in a real Microsoft Office program. The owner told the lead to make that check in his Chrome instead of asking him (owner, 21 Dec: "In the extension you can open Chrome, then open the Word, and then open that file. Everything you can do."). It is recorded at the end under "Opened in Office on the web (21 Dec)". What that check is and is not: it was made by the thread lead, not by the evaluator; in Word, PowerPoint and Excel **on the web** through Microsoft's own viewer (`view.officeapps.live.com`), not in the desktop programs; the `.csv` was not opened (the viewer takes no CSV). Run 2's verdict follows as the evaluator wrote it.

**Verdict (run 2, 2026-12-20, build `a2953748`): FAIL for all three, meaning not yet PASS. No known product defect blocks any of them; one check that cannot be made here does.**

| Tool | Verdict | Why |
|---|---|---|
| PDF to Word | **FAIL (cannot pass yet)** | D1, D2, D3, D4, D6 of run 1 are fixed. Both layouts beat the reference's two options in LibreOffice; no micro-check is a lose. **Not opened in real Word.** |
| PDF to PowerPoint | **FAIL (cannot pass yet)** | Reference output now kept and compared: ours is closer to the source in LibreOffice and ready in 1.85 s against 8.6 s. D3 and D4 fixed. **Not opened in real PowerPoint.** |
| PDF to Excel | **FAIL (cannot pass yet)** | Reference task now run: its workbook holds every cell as text and puts all 114 statement amounts in the wrong columns; ours is right on 114 of 114. D4 fixed. **Not opened in real Excel.** |

No micro-check is a recorded *lose*. Nothing here is waived by the owner. To pass, each tool needs either a person's check of its files in the real Office program or the owner's written waiver of that check, recorded here (see "Verdict (run 2) and what it takes to pass"). Open by the builders' decision: D5, D7, D8, D9. New, all low: N1, N2, N3.

**Read this first.** Outputs were opened **only in LibreOffice 24.2.7** (Writer, Impress, Calc by way of openpyxl) and by parsing the OOXML (python-docx, python-pptx, openpyxl, zipfile). Real Microsoft Word, PowerPoint and Excel are not on this machine. "Opens and looks right in real Word / PowerPoint / Excel" is **unverified** for all three and is not counted as passed anywhere below.

Run 1's verdict (build `a0f764fc`) was FAIL for all three: Word for D1 and D2, PowerPoint and Excel for reference halves not compared and D4. Its record follows unchanged; run 2 is at the end.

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

## Run 2 (2026-12-20)

- Run: 21:54–22:20 UTC, by parity-evaluator. Candidate: the same three staging pages; `/api/health` version `a29537489fc4390336ad59d00534c519cef7ccd1` (checked first).
- Harness as run 1 (Playwright 1.63, headless Chromium, LibreOffice 24.2.7, python-docx, python-pptx, openpyxl, pdfium, Lighthouse 12.8, axe-core 4.14.1). I read the spec, `mission.md`, `workflow.md` and run 1 above; no source, no builder notes, no PR text.
- All of our side was run again (50 conversions, the fit at seven sizes, keyboard, axe, Lighthouse). New test files, made for this run: `numtable.pdf` (ruled table whose first column is "1." to "5.", plus a numbered and a bulleted list), `ftrblock.pdf` and `hdrblock.pdf` (3 pages each, a boxed block of two rows and two columns as footer or header on every page).
- **Real Microsoft Word, PowerPoint and Excel are still not on this machine.** Every statement about an output below is from LibreOffice and from reading the files' parts. "Opens and looks right in real Word / PowerPoint / Excel" stays **unverified** and is counted as passed nowhere.
- Evidence, not in git: `/mnt/project-files/evals-cache/f14-pdf-to-office/berry-run2/` (`dl/` outputs, `lo/` LibreOffice prints, `lh/` Lighthouse JSON, `logs/`, `fx/`, `scripts/`, `shots/`) and `ref-run2/` (the three reference outputs, captures, network logs). For the owner: `/mnt/project-files/pdf-to-office/evals-run2/` (129 files) and reference-left / ours-right pairs `r2-*.png` in `/mnt/project-files/comparisons/f14-pdf-to-office/`.

### Reference runs: 3 tasks used, 3 outputs kept

The capture kept one browser context open, looked for the download link in every frame, saved through the download event of that context, and was tried first on our own staging flow and on the three reference landing pages without an upload.

| # | UTC | Tool | File | Result |
|---|---|---|---|---|
| 1 | 21:57 | PDF to PowerPoint | `slides.pdf` | Kept: `slides.pptx`, 159,283 B, SHA-256 `d771b255…c194`. Upload 1.0 s, task posted by itself 2.3 s after the file was chosen, ready 8.6 s after the task was posted. |
| 2 | 21:58 | PDF to Excel, "Keep style and layout" (its default) | `tables.pdf` | Kept: `tables.xlsx`, 65,755 B, SHA-256 `8fb02528…38b6`. Upload 0.8 s, ready 6.4 s after the task was posted. |
| 3 | 21:58 | PDF to Word, "Optimize for legibility" | `report.pdf` | Kept: `report.docx`, 3,412 B, SHA-256 `53e7c41d…f6db`. Upload 1.1 s, ready 1.7 s after the task was posted. |

One task was posted per run (three in all); no human check, no 430, 429 or 403. Besides the tasks: six landing-page loads without an upload. A correction to run 1: on the reference, pressing an option card starts the task at once; "Continue" is only for the default card. The task request for run 3 names no option, so that it ran in "Optimize for legibility" rests on my press of that card and on the output (a `.docx` of plain paragraphs, where "Keep layout" gave a binary `.doc`).

Not exercised on the reference, for want of tasks: its error states (locked, scan, damaged), the Excel tool's "Optimized for tables" path with its CSV and single-sheet choices, and its phone flow past the landing page.

### Run 1 defects

| # | Run 1 defect | Run 2 | Evidence |
|---|---|---|---|
| D1 | Flowing text breaks lists | **Fixed** | `report.docx`: six `List Paragraph` paragraphs with numbering (three bullets "•", three decimal), no paragraph holding only a bullet, items left-aligned. LibreOffice print: page 1 differs from the source in 5.2 % of pixels (run 1: 17.6 %). `word-flow-report.png` |
| D2 | Flowing text breaks a table without rules | **Fixed** | `statement.docx`: one table, 6 columns, header row marked to repeat, **114 of 114 data rows equal to the source** (date, reference, details, amount, balance; withdrawal or deposit in the right column on all 114); 3 pages in LibreOffice (run 1: 4). `word-flow-statement.png` |
| D3 | JPEG behind a second filter re-encoded as PNG | **Fixed** | The 8,273-byte JPEG of `report.pdf` and `slides.pdf` (`/ASCII85Decode /DCTDecode`) is in `.docx` (both layouts) and `.pptx` with the same SHA-256 (`4b9a397e…`); the scan's 68,106-byte JPEG likewise (`f2a7244e…`). `report.docx` 140 → 123 KB, `scan-only.docx` 130 → 72 KB. |
| D4 | Main button label overflows at 320 px | **Fixed** | 320x568: "Convert to Word", "Convert to PowerPoint", "Convert to Excel", "Convert to CSV" and "Download" each on one line inside the button with 15 to 41 px to spare on each side; also at 360, 375, 390. No sideways scroll. `d4-buttons-320-360.png` |
| D5 | Focus lands on "Add files" after a file is chosen | **Open by decision** | Unchanged: 4 Shift+Tabs back to Convert; 30 Tabs forward do not reach it. All three tools. |
| D6 | Footer "Page" and number on two lines; picture pushed to page 2 | **Fixed** | Footer is one paragraph, "Page " and a page field: "Page 1/2/3" on one line. The picture is back on page 1. Its caption now falls on page 2 (N1). |
| D7 | No Beta mark on the tool pages | **Open by decision** | Unchanged: BETA on the catalogue cards and the All tools menu only. |
| D8 | Stale "Reading 1 file" status | **Open by decision** | Unchanged after a damaged file and after a skipped locked file, on all three. |
| D9 | `/pdf-to-ppt` main text about 463 words | **Open by decision** | Unchanged: 463 by my count (Word 503, Excel 520). |

### Regression checks

| Check | Result |
|---|---|
| Ruled tables in Flowing text | `invoice.docx` is byte-identical to run 1 (10x6, all borders, three merged ranges, every cell). The ruled table in `report.pdf`: 5x4 with its borders; first and last rows read back equal to the source, the rest seen in the print. In `tables.pdf` the invoice and the statement come as two tables, the statement's "Page n of 3" numbered right. |
| Ruled table with "1.", "2." in the first column | `numtable.docx`: one 6x4 table, "1." to "5." in the first column, not taken as a list. The numbered and bulleted lists below it are lists. Same in Same as the PDF, PowerPoint and Excel (all 204 words). |
| Same as the PDF, PowerPoint, Excel against run 1 | 19 of the files are byte-identical to run 1 (every `.xlsx` and `.csv`, article, invoice, locked, non-Latin, mixed sizes). The others differ only in the picture part (PNG → the JPEG, D3) or are the fixed Flowing text files. LibreOffice prints of every one give the same per-page pixel difference from the source as run 1 to two decimals. No word lost anywhere. |
| Boxed two-row footer or header block | Text kept, in the Word footer (`ftrblock`) or header (`hdrblock`), in two tab-set columns, once per page, with a live page number ("Page 1/2/3 of 3"); none of it in the body; 3 pages; all 1,925 words. **The box itself (its rules) is not carried** (N2). |
| Network | 50 conversions: only GETs to our own origin and `blob:`; no POST, no other host, no console error. |

### Micro-checks (run 2)

Reference numbers are single runs (n = 1). Ours are medians of 3. "LO" = judged in LibreOffice only.

**PDF to Word** (Flowing text against the reference's "Optimize for legibility"; the other rows stand as in run 1, re-measured)

| # | Check | Reference | BerryPDF | Numbers | Result |
|---|---|---|---|---|---|
| M1 | Landing | 25 words before the action | 16 (10 on a phone) | FCP 0.51 s, load 0.79 s at 1280 (ours, median of 3) | **win** |
| M2 | Upload start | click, drop, three cloud sources, web address; file uploaded | click, drop, paste, Google Drive; nothing sent | – | **tie** |
| M3 | Loading progress | options while uploading (1.1 s); no page shown | first thumbnail 1.33 s | – | **win** |
| M4 | Document display | none | thumbnails 1.13x / 2.12x, enlarge view | – | **win** |
| M5 | Interaction | 2 presses (card, Download) | 2 presses; D5 open | – | **tie** |
| M6 | Options | Keep layout, Optimize for legibility | Same as the PDF, Flowing text | – | **tie** |
| M7 | Processing | spinner; 1.7 s after the task is posted, about 4.4 s from choosing the file | 1.33 s Flowing text (1.33, 1.33, 1.33), 1.85 s Same as the PDF | – | **win** |
| M8 | Output fidelity | Legibility: `report.docx` 3.4 KB, 33 plain paragraphs, **no table** (its rows are lines of text), **no picture**, no list, no link, no raised or lowered text ("H", "2", "O" on three lines), no header or footer, 2 pages | Flowing text: 15.7 KB, headings, lists, the table, the picture, 3 links, raised and lowered text, header and footer, 3 pages | pixels differing from the source per page (LO, 72 dpi): reference 20.7 / 10.7 % (2 pages for 3), ours 5.2 / 10.2 / 9.4 % | **win in LO; not checked in real Word** |
| M9 | Errors and limits | limits stated: 50 pages, 50 MB, 3 an hour; errors not exercised | as run 1, all re-run and unchanged | – | **win on limits; reference's errors not checked** |
| M10 | Privacy and cost | uploaded | no upload | – | **win** |
| M11 | Look and motion | – | – | – | **tie** (stills only) |
| M12 | First screen fit | no pages shown | main action in view at 1366, 1280, 1536, 1920, 390, 375, 320 on load, loaded, after scrolling, result; pages 41 % x 36 % at 1280, 83 % x 72 % at 390 | – | **win** |

**PDF to PowerPoint**

| # | Check | Reference | BerryPDF | Numbers | Result |
|---|---|---|---|---|---|
| M1 | Landing | 14 words on a phone | 10 | FCP 0.53 s at 390 (ours) | **tie** |
| M2 | Upload start | as Word; the task starts by itself | click, drop, paste, Drive | – | **tie** |
| M3 | Loading progress | "Selected: slides.pdf", then the result frame with a spinner; no page shown | first thumbnail 1.32 s | – | **win** |
| M4 | Document display | none ("Document cannot be previewed") | thumbnails, enlarge view; the first slide on the result card | – | **win** |
| M5 | Interaction | 1 press (Download) | 2 presses | – | **tie** (as run 1) |
| M6 | Options | none | none | – | **tie** |
| M7 | Processing | spinner, no percentage | result in place | **8.6 s** after the task is posted (10.9 s from choosing the file) vs **1.85 s** (1.87, 1.83, 1.85) | **win** |
| M8 | Output fidelity | `slides.pptx` 159 KB: 4 slides 960x540, no title placeholder, one blank layout, bullet lines merged into shared boxes, fonts named as subsets ("NAKROK+Liberation Sans") **with the fonts embedded in the file**, 14 PNGs (the photo as PNG) | `slides.pptx` 217 KB: 4 slides 960x540, a title placeholder on each, one box per line, Arial, the photo as its own JPEG | pixels differing from the source per slide (LO): reference 2.4 / 2.0 / 1.8 / 0.7 %, ours 0.4 / 1.4 / 0.9 / 0.4 %; all 65 words in both. In LO the reference wraps three lines that the source keeps on one | **win in LO; not checked in real PowerPoint.** LibreOffice does not use the embedded fonts, so it is **not a fair judge** of the reference's wrapping. Ours is 36 % larger (N3) |
| M9 | Errors and limits | 200 pages, 50 MB; errors not exercised | as run 1, unchanged | – | **win on limits; reference's errors not checked** |
| M10 | Privacy | uploaded, 3 an hour | no upload | – | **win** |
| M11 | Look | – | – | – | **tie** (stills only) |
| M12 | First screen fit | no pages shown | main action in view at all seven sizes and states; label fits at 320 | pages 56 % x 14 % at 1280, 83 % x 52 % at 390 | **win** |

**PDF to Excel**

| # | Check | Reference | BerryPDF | Numbers | Result |
|---|---|---|---|---|---|
| M1 | Landing | 24 words on a phone | 10 | FCP 0.54 s at 390 (ours) | **tie** |
| M2 | Upload start | as Word | click, drop, paste, Drive | – | **tie** |
| M3 | Loading progress | two option cards 1.4 s after choice; no page shown | first thumbnail 1.32 s | – | **win** |
| M4 | Document display | none | thumbnails, enlarge view | – | **win** |
| M5 | Interaction | 2 presses (card or Continue, Download) | 2 presses | – | **tie** |
| M6 | Options | "Keep style and layout" (default), "Optimized for tables"; Excel or CSV and a single-sheet choice exist behind the second path, which I did not run | Tables only / Whole page; sheets per table, per page or one; Excel / CSV | – | **tie** |
| M7 | Processing | spinner | result in place | **6.4 s** after the task is posted (8.3 s from choosing the file) vs **1.34 s** (1.36, 1.33, 1.34) | **win** |
| M8 | Output fidelity | `tables.xlsx` 66 KB: 4 sheets, one per page, **every cell text** (dates, amounts and quantities do not sum or sort). Statement: on **114 of 114 rows** the amount is under Withdrawal whether it was a withdrawal or a deposit, the balance is under Deposit and Balance is empty. Invoice: "Tax 8.5%" one column to the left; no merged cells. It does carry the text around the tables | `tables.xlsx` 9 KB: 2 sheets ("Table 1" 10x6 with 3 merged ranges, "Table 2" 115x6, the three pages joined), dates as dates, amounts as numbers with `$` or `#,##0.00`, 12-digit references as text, header row bold and frozen; 114 of 114 rows right (identical to run 1's file) | – | **win (openpyxl and LO); not checked in real Excel** |
| M9 | Errors and limits | **10 pages**, 50 MB; errors not exercised | as run 1, unchanged ("No tables were found. Try Whole page.", scan notice) | – | **win on limits; reference's errors not checked** |
| M10 | Privacy | uploaded, 3 an hour | no upload | – | **win** |
| M11 | Look | – | – | – | **tie** (stills only) |
| M12 | First screen fit | no pages shown | main action in view at all seven sizes and states; More options fits; labels fit at 320 | pages 56 % x 36 % at 1280, 83 % x 72 % at 390 | **win** |

**No micro-check is a lose.** What is not complete: the real-Office half of M8 on all three, and the reference's error wording in M9.

Captures: `r2-01-landing-*`, `r2-06-options-*`, `r2-07-processing-ppt-1280`, `r2-12-result-*`, `r2-08-output-*` in the comparisons folder.

### Staging criteria (run 2)

AC-1912, 1913, 1914, 1971, 1972, 1973, 1975, 1976, 1977, 1978: pass, re-run, as run 1. AC-1927: in part, as run 1. **AC-1916** (Word against the reference, no micro-check lost): both layouts now hold up against both of the reference's options in LibreOffice and no check is lost, but the criterion is about Word files and none was opened in Word: **not passed, not failed: unverified.** 10 pass, 1 in part, 1 unverified.

### Lighthouse, axe, SEO, Core Web Vitals (run 2)

| Page | Performance (mobile) | Accessibility | Best practices | SEO | LCP / TBT / CLS |
|---|---|---|---|---|---|
| `/pdf-to-word` | 99, 100, 100 (median **100**) | 100 | 100 | 66 | 1.4–2.0 s / 60–70 ms / 0 |
| `/pdf-to-ppt` | 100, 100, 100 (median **100**) | 100 | 100 | 66 | 1.4–1.5 s / 60 ms / 0 |
| `/pdf-to-excel` | 98, 100, 100 (median **100**) | 100 | 100 | 66 | 1.5–2.0 s / 50–100 ms / 0 |

- One Excel run ended with Lighthouse's own `NO_NAVSTART` and was run again; it is not counted.
- **axe:** 0 violations in empty, loaded, result (and Excel's open options) at 1280 and 390 on all three.
- **SEO 66 is staging only** (`is-crawlable`: `X-Robots-Tag: noindex, nofollow`, `robots.txt` disallows all). Titles 57–59 characters, descriptions, one `h1`, canonical to `https://www.berrypdf.com/<slug>`, `hreflang`, four JSON-LD types, all three in `sitemap.xml`: unchanged. No HSTS header on staging. Rich Results and index checks wait for the public URL.
- **Core Web Vitals, lab only** (4x CPU, 1.6 Mbit/s, 150 ms; no field data exists): LCP 1.03–1.17 s, CLS 0, 134–194 ms of blocking, 254–256 KB transferred of which 159–162 KB JS. INP not measured.

### New in run 2

None is high or medium.

**Low**

1. **N1. Flowing text: the caption parts from its picture.** `report.pdf`, Flowing text, in LibreOffice: the picture ends page 1 and "Figure 1: The reservoir at Elm Ridge" opens page 2. Keep the caption with the picture (keep-with-next on the picture's paragraph). May differ in Word.
2. **N2. Flowing text: a boxed header or footer block keeps its text but loses its box.** `ftrblock.pdf` or `hdrblock.pdf` (`berry-run2/fx/`), Flowing text: the four cells come as two lines with a tab between the columns; the outer rule and the inner rules are gone. Same as the PDF keeps the box. Carry it as a table in the header or footer part.
3. **N3. `slides.pptx` is 36 % larger than the reference's** (217 against 159 KB) for the same deck. The backdrop of slides 2 and 3 is stored twice (`image2.png` and `image4.png`, the same 50,335 bytes); storing it once saves 50 KB. In run 1 as well.

**Seen, not a finding against this feature**

4. **Enter on "Choose files" sometimes opens no file chooser** in headless Chromium: 6 of 20 tries over five tools (PDF to Word 1 of 4, PowerPoint 1 of 4, Excel 0 of 4, Merge 3 of 4, Compress 1 of 4); the click is sent every time. Space opened it in 5 of 5. It is in the shared flow and on older tools too, and may be the headless browser: a person should press Enter on the button in a real browser.
5. The enlarged page view is a lightbox over the page: while it is open the main button is dimmed behind it and takes no press until it is closed (Escape). Run 1 counted this as in view. I do not count it as a lose, because the reference shows no page at all in these tools; the owner may rule otherwise.

### Not verified (run 2)

1. **Real Word, PowerPoint and Excel.** Nothing was opened in them: repair prompts, text that moves, Word's own rendering of list indents, the repeating header row, the page field in headers and footers, the tab-set footer block, section page numbering (`w:start="0"` in `tables.docx`), PowerPoint's title placeholders, Excel's reading of dates and formats. Files to open, from `berry-run2/dl/`: `w-report-exact/report.docx`, `w-report-flow/report.docx`, `w-statement-flow/statement.docx`, `w-tables-flow/tables.docx`, `w-ftrblock-flow/ftrblock.docx`, `p-slides/slides.pptx`, `p-report/report.pptx`, `x-tables/tables.xlsx`, `x-statement-csv/statement.csv`; and the reference's `report.doc`, `report.docx`, `slides.pptx`, `tables.xlsx` beside them (the reference's `.pptx` embeds its fonts and its `.doc` is not fairly shown by LibreOffice).
2. The reference's error states and its "Optimized for tables" path (no task left).
3. A real Google Drive pick, a real phone, Safari and Firefox, motion (stills only), INP, files near the limits, the out-of-memory message.
4. Unit, oracle and CI criteria are CI's.

### Verdict (run 2) and what it takes to pass

**All three: FAIL, meaning not yet PASS. No product defect found in run 2 blocks any of them.** Every blocking defect of run 1 is fixed, no micro-check is a lose, Lighthouse is 100, axe is clean, and each reference comparison that LibreOffice can judge is a win for ours.

What stops a PASS is one thing, the same for all three. These tools exist to make Word, PowerPoint and Excel files, and whether the file opens and looks right in that program is the core of M8 and of AC-1916. The mission says a criterion is never marked passed without running it, and that the output is checked before a tool is called done. I cannot run that check here, so I cannot record it as passed, and a PASS that leaves it out would be a wrong verdict. Under the mission's rules there are two ways through, and no third:

- **a person opens the files listed above in real Word, PowerPoint and Excel** and reports what they see (no repair prompt, layout as in the LibreOffice captures); if that is clean, the tool passes on this run's evidence with no further work; or
- **the owner waives the real-Office check in writing**, recorded in this file, per tool.

Per tool:

- **PDF to Word:** the real-Word check (both layouts, `report`, `statement`, `tables`, `ftrblock`) or the owner's waiver. Nothing else blocks. N1 and N2 are low.
- **PDF to PowerPoint:** the real-PowerPoint check (`slides.pptx`, `report.pptx`, with the reference's `slides.pptx` beside them, since its embedded fonts may show it better there than LibreOffice does) or the owner's waiver. N3 is low.
- **PDF to Excel:** the real-Excel check (`tables.xlsx`, `statement.csv`) or the owner's waiver.

Left to the lead: the reference's error wording (M9) was not exercised; I recorded M9 as a win on the limits that the reference states on its pages and on our own messages meeting the spec, and I do not hold it as blocking. Closing it would take about three tasks per tool. D5, D7, D8 and D9 stay open by the builders' decision; D5 is the one a keyboard user will feel.

## Opened in Office on the web (2026-12-21)

By the thread lead, on the owner's instruction, in the owner's Chrome (not signed in to a Microsoft account, so through Microsoft's viewer `view.officeapps.live.com`, which opens a file from a web address in Word, PowerPoint or Excel on the web). The files are run 2's own outputs from staging `a2953748` (`berry-run2/dl/`), served for the check from a temporary folder on the work branch, removed afterwards. Screenshots: `/mnt/project-files/pdf-to-office/office-on-the-web/`.

| File | Program | Result |
|---|---|---|
| `w-report-exact/report.docx` (Same as the PDF) | Word | Opens with no repair or conversion prompt. 3 pages. Title, headings, justified text, link, bold, italic, raised and lowered text, bullets, numbers, picture with its caption, ruled table and "Signed on behalf of the board" all at their place. |
| `w-report-flow/report.docx` (Flowing text) | Word | Opens with no prompt. 3 pages. Real bullet and numbered lists, running header, footer "Page 1" on one line with a live number. Seen: the list numbers and the footer's page number are drawn in the body's serif face, not the sans face of the PDF (O1, low); the caption "Figure 1" starts page 2 (N1, known). |
| `w-statement-flow/statement.docx` (Flowing text) | Word | Opens with no prompt. 3 pages, one table, the header row said again by Word on pages 2 and 3, "Page n of 3" counts, amounts right-aligned in their columns. |
| `p-slides/slides.pptx` | PowerPoint | Opens with no prompt. 4 slides at 16:9; title slide, bullets with the picture, bar chart with its labels, footer text and slide numbers at their place (slides 1, 2 and 4 looked at). |
| `p-report/report.pptx` | PowerPoint | Opens with no prompt. 3 portrait slides; slide 2 looked at: headings, text, the ruled table and footer at their place. |
| `x-tables/tables.xlsx` | Excel | Opens with no prompt. Two sheets. Table 1: borders, dates right-aligned as dates, `$` amounts, merged total rows. Table 2: 6 columns, dates, 12-digit references kept whole as text, amounts in the Withdrawal, Deposit and Balance columns. |
| `x-statement-csv/statement.csv` | Excel | Not opened: the viewer takes no CSV. |

Not covered by this check: the desktop programs, editing a file (the viewer shows it; "Edit a copy" needs an account), and the CSV. New: O1 (low).

