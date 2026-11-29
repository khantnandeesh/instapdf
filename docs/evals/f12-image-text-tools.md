# Key checks: F12 PDF to image, Image to PDF, PDF to text, Extract images

Latest: **Run 3, FAIL** on one tool: Image to PDF, by one clipped label (G-18). PDF to text and PDF to image now pass (section "Run 3" at the end). Runs 1 and 2 are kept below as written.

## Run 1 (29 Nov 2026)

**Verdict: FAIL.** Three of the four tools lose a micro-check and no owner waiver is on record. Extract images passes and clearly beats the reference. All four tools do their job end to end on staging at 1280×720 and 390×664; what fails is one wrong output each on Image to PDF and PDF to text, a missing set of options on Image to PDF, and a broken top row on PDF to image at tablet widths.

| Tool (route) | Verdict | Lost check | Blocking gaps |
|---|---|---|---|
| Extract images (`/extract-images`) | **PASS** | none | none |
| PDF to image (`/pdf-to-jpg`, also `/pdf-to-png`, `/pdf-to-tiff`) | **FAIL** | M11 | G-3 |
| Image to PDF (`/jpg-to-pdf`) | **FAIL** | M4, M6, M8 | G-1, G-4 |
| PDF to text (`/pdf-to-text`) | **FAIL** | M8 | G-2 |

- Run: 2026-11-29, 08:02–09:10 UTC, by parity-evaluator. Lean key checks (workflow step 5), not an every-AC run.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app. `/api/health` reported `26b8cc174bc18aca3f47e261c364cfa0ae288618` at 08:02, 08:30 and 09:07 UTC: one build for the whole run.
- Reference: pages for PDF to image, image to PDF, text extraction and image extraction. **6 tasks used, the whole booking**: 08:05:38, 08:06:11, 08:06:33 UTC, then 09:05:44, 09:06:18, 09:06:51 UTC. Never more than 3 in a clock hour. 8 page loads, one at a time. The reference answered with a gateway error page at 09:00:11 (its own outage); I waited four minutes and went on. No task was lost to it.
- Independent: I read the spec, `mission.md`, `workflow.md`, the discovery notes and my own F10 eval for format. No application source, no builder notes.
- Harness: Playwright (headless Chromium) at 1280×720 and 390×664 (phone: touch, scale 2), plus 1366×657, 1280×632, 1536×730, 1920×969 for M12 and a width sweep from 1279 down to 360; Lighthouse 12.8.2 mobile, 3 runs per route; axe-core 4.14.1, 36 states. Outputs checked with Pillow, pikepdf and pypdfium2. Every run on ours: 0 non-GET requests, 0 console errors.
- Test files (made for this run): `quay.pdf` (5 pages: text with two columns and a footnote, a table, a colour JPEG, a transparent PNG, a grey JPEG, the same JPEG reused, a CMYK JPEG, a 1-bit picture, a Letter landscape page, a page with Rotate 90), `scramble.pdf` (one page drawn out of reading order), `scan.pdf`, `noimg.pdf`, `long.pdf` (64 pages), `poster.pdf` (3370×4768 pt), `locked.pdf`, `nocopy.pdf`, `broken.pdf`; images `photo1.jpg`, `exif6.jpg`, `clean-exif3/6/8.jpg`, `alpha.png`, `tall.png`, `two.tif` (2 frames), `pic.gif`, `pic.bmp`, `pic.webp`, `cmyk.jpg`, `big.jpg` (6000×4000, 3.7 MB), `not-an-image.txt`.
- Evidence (not in git): `/mnt/project-files/evals-cache/f12-image-text-tools/run1/` (`files/`, `ref/`, `out/`, `shots/`, `lh/`, `micro/`, `logs/`, `scripts/`). Side by side, reference left: `/mnt/project-files/comparisons/f12-image-text-tools/` (31 images). Notes and hashes: `docs/evals/cache/f12-image-text-tools/manifest.json`.
- A note on the evidence store: the shared mount adds a provenance block to image files written to it (a JPEG grew from 208,065 to 213,836 B; a TIFF gained an extra directory). Our outputs were therefore saved and hashed on local disk and stored on the mount only inside `out/our-outputs-run1.tgz`. Image test files were uploaded from one local copy to both sites, so both got the same bytes.

## Pass bar

| Gate | Bar | Result | OK |
|---|---|---|---|
| Micro-checks | no lose | Extract images: none lost. **PDF to image M11; Image to PDF M4, M6, M8; PDF to text M8** | **no** |
| Real use on staging | works end to end | all four tools, both widths, 40+ runs with an output | yes |
| P0 ACs | pass | not re-run one by one (CI proves them). Seen to hold: AC-700 to 707, 710 to 713, 721, 730 to 733. **Not met as the spec words them:** AC-720's engine line "reading order, lines rebuilt from positions" (G-2); AC-722 and AC-734 say the reason but offer no way to the other tool (G-8) | partly |
| Lighthouse performance, mobile | ≥ 90 | 93–100 on all four routes | yes |
| axe critical | none | 36 states, 0 findings of any level | yes |

## Reference tasks

One run each, so single values. Time is from the click to the Download button showing, polled every 50 ms.

| # | UTC | Tool | Input and settings | Click → result | Outcome |
|---|---|---|---|---|---|
| 1 | 08:05:38 | PDF to image | `quay.pdf`, JPG, 150 dpi, all pages | 3.33 s | Zip 2,154,279 B, 5 JPEGs at 150 dpi (1240×1753), dpi written in the files, entries not in page order (3, 4, 1, 5, 2) |
| 2 | 08:06:11 | Image to PDF | 6 images, A4, auto, no margin | 2.77 s | 4,837,513 B, 7 pages, files sorted by name. EXIF turn applied. JPEGs re-compressed (1600×1200: 517,614 → 402,014 B). Small GIF kept at its own size in the middle of the page. A warning said the TIFF was skipped, yet both frames are in the file |
| 3 | 08:06:33 | PDF to text | `quay.pdf` | 1.40 s | 4,038 B, CRLF. All 755 words. Footnotes last on each page; the two columns are joined line by line |
| 4 | 09:05:44 | Extract images | `quay.pdf`, single images | not timed (choosing the option starts the task) | Zip 7,257,137 B, 6 PNGs. The reused JPEG saved twice, each 2,379,909 B (it is 215,209 B in the PDF). Transparency dropped from the PNG |
| 5 | 09:06:18 | PDF to text | `scramble.pdf` | 1.26 s | 524 B. Reading order: heading, lines 1 to 8, the three pieces of one line joined with spaces, footer last; columns joined line by line |
| 6 | 09:06:51 | Image to PDF | 3 EXIF JPEGs, CMYK JPEG, WebP, BMP; fit to image, small margin | 1.70 s | 279,504 B, 6 pages the size of each picture, EXIF 3, 6 and 8 all turned upright, everything re-compressed to RGB JPEG (27 KB → 13 KB) |

Without a task I also read the reference's options with TIFF picked and timed its first thumbnail once (09:07).

## Micro-checks

Numbers are 1280×720 unless marked. Ours: median of 3 fresh runs for speed. Short names: p2j PDF to image, j2p Image to PDF, txt PDF to text, xi Extract images.

| # | Check | Reference | BerryPDF | Result | Captures (`micro/`) |
|---|---|---|---|---|---|
| M1 | Landing | Load 0.77–1.60 s. One button at y=293 (1280), 293–362 (390), under a title and a subtitle | Load 0.83–1.01 s. One button at y=350 / 336 under the title only | tie | `01-landing-*` |
| M2 | Upload start | Click, drop, a cloud menu. Every file uploads on choice (2 POSTs each) | Click, drop, Google Drive in the menu. Nothing leaves the tab. Cloud picks and paste not exercised on either side | tie | `02-loaded-*` |
| M3 | Loading progress | Options 0.85–0.89 s after choosing; first page thumbnail drawn at about 2.0 s (one sample) | Top row in 0.15–0.18 s; first thumbnail at 1.00–1.19 s on all four tools, even for a 27 KB picture | win | `02-loaded-*` |
| M4 | Document display | Pages 165 px wide, right way up; EXIF photos shown upright | Pages 160 px wide (181 px drawn; 316 px for 152 at scale 2), rotation and landscape right; 64 pages scroll in their own area with the button fixed. **j2p: an EXIF photo is shown turned but squeezed into the unturned shape** | tie on p2j, txt, xi; **lose on j2p (G-1)** | `02-loaded-j2p-*`, `08-output-exif-j2p` |
| M5 | Interaction | p2j: click pages, a save button per page. j2p: drag to reorder, sorted by name. txt: one click. xi: a choice screen, then it runs | p2j and xi: click pages, Shift for a run, Ctrl+A, Escape, arrow keys and Space. j2p: drag (checked), rotate, remove, undo, sort four ways, insert between, TIFF frames as pages. txt: one click | win on xi and j2p; tie on p2j, txt | `shots/j2p-drag-1280`, `shots/p2j-pick*` |
| M6 | Options | p2j: 75/150/220 dpi, JPG/PNG/TIFF, one TIFF file, TIFF colours full/grey/black and white, a file-name pattern. j2p: fit, **custom size**, A5 to A1, Letter, Legal, Ledger, Tabloid, Executive; orientation; margin; **one PDF per picture** | p2j: 75/150/220/**300** dpi, the three formats, one TIFF file, a grey switch for every format. j2p: fit, A4, A3, A5, Letter, Legal; orientation; margin | tie on p2j (G-6); **lose on j2p (G-4)**; no options on txt and xi on either side | `06-options-*` |
| M7 | Processing | 3.33 s (p2j), 2.77 s and 1.70 s (j2p), 1.40 s and 1.26 s (txt) | 1.07 s (p2j), 1.61 s (j2p, same six files), 0.46 s (txt), 1.06 s (xi); 64 pages to JPG in 4.35 s; truthful % shown | win | `07-result-*` |
| M8 | Output fidelity | See the table below | See the table below | win on xi; tie on p2j (G-5); **lose on j2p (G-1) and txt (G-2)** | `08-output-exif-j2p`, `out/our-scramble.txt`, `ref/*ref2-scramble.txt` |
| M9 | Errors and limits | Not exercised (no task budget) | Password prompt and a plain wrong-password line; damaged and wrong-type files named; no-copy files ask for the owner password; a scan and a file with no pictures say why | tie (ours only; G-8) | `09-errors-*`, `shots/p2j-err-*` |
| M10 | Privacy and cost | Every file uploaded; states 20 pages, 50 MB and 3 tasks an hour | 0 non-GET requests in every run; 64 pages, 40 pictures and a 6000×4000 photo all done; no limit met | win | `ref/*-netlog*.json` |
| M11 | Look and motion | Plain, clear | On theme and clear at 1280 and 390. **p2j: from 640 to 900 px and at 1040–1080 px wide the resolution choices sit under other controls and cannot be pressed** | tie on j2p, txt, xi; **lose on p2j (G-3)** | `11-covered-controls-p2j-*`, `11-more-options-overlap-p2j-1280` |
| M12 | First screen fit | Convert in view at 1280×720 (y=660) and 390 (y=604, same session resized); pages get about 40% of the height | Picker, primary and Download in view at 1366×657, 1280×632, 1536×730, 1920×969, 1280×720 and 390×664 on all four tools (72 of 72 states), also after scrolling 64 pages. Pages get 66–78% of the height on desktop, 59% above the bar on the phone | win | `shots/m12-*`, `logs/m12.json` |

### Output comparison (M8)

| Task | Reference | BerryPDF |
|---|---|---|
| p2j, JPG 150 dpi, 5 pages | 2,154,279 B. 1240×1753. dpi tag 150. Mean difference from a true render 1.3–3.3 of 255 | 981,817 B (46%). 1240×1754. **No dpi tag.** Difference 1.2–3.4, edge sharpness the same. Entries `quay-1.jpg` … in page order; the rotated page comes out turned (1754×1240) |
| p2j, other formats | not run | PNG 220 dpi 1819×2572 (stored with an unused alpha channel, no dpi tag); JPG 300 dpi 2480×3508; TIFF valid, Deflate, dpi tag present; one TIFF holds 5 frames of the right sizes; grey switch gives 256 greys (TIFF one channel, JPG three equal channels) |
| p2j, poster page | not run | 5317×7523 (40 megapixels) with the note "1 large page was saved at a lower resolution", 1.4–1.6 s |
| j2p, 6 files, A4 | 7 pages, true A4 (595.28×841.89). **EXIF photo upright (900×1200).** JPEG re-compressed. Small GIF at its own size | 6,244,469 B, 7 pages in the order shown, 595×842, named after the first picture. JPEGs byte for byte, alpha kept. **EXIF photo on its side.** Small GIF blown up to fill the page |
| j2p, EXIF 3, 6, 8 | all three upright | **all three as stored (wrong)**; no page rotation written |
| j2p, fit to image | page = picture, margin taken out of the picture | page = picture plus the margin (1600×1200 picture → 1672×1272 pt page) |
| txt, `quay.pdf` | 755 of 755 words; footnotes last; columns joined line by line | 755 of 755 words; columns kept apart; **footnote before the columns and before the table** |
| txt, `scramble.pdf` | reading order | **drawing order**: footer first, lines 8 to 1, `third piece.second piece,First piece,`, heading last |
| xi, `quay.pdf` | 6 PNGs, 7,257,137 B; reused picture twice; alpha lost | 5 files, 2,623,400 B; JPEG identical to the bytes in the PDF (sha `222210851e89172b…`); alpha kept; reused picture once; stored pixel sizes; page 4 alone gives its 3 pictures |

## Real use on staging

| Tool | What I did | 1280×720 | 390×664 |
|---|---|---|---|
| PDF to image | JPG, PNG, TIFF, one TIFF, 75 to 300 dpi, grey, one page, Shift run, Escape, keyboard, 2 files, 64 pages, poster, locked, no-copy, damaged, wrong type; `/pdf-to-png` and `/pdf-to-tiff` open with their format picked | works | works; options in a sheet |
| Image to PDF | 6 and 8 mixed files, A4, fit plus margin, Letter landscape, rotate, drag, remove, undo, sort menu, 40 pictures, 6000×4000 photo, CMYK (colours right), a text file | works, except G-1 | works, except G-1; options in a sheet |
| PDF to text | `quay.pdf`, Copy text (clipboard equals the file), scan, no-copy, 3 files with one scan | works, except G-2 | works, except G-2 |
| Extract images | all pages, page 4 only, file with no pictures, scan, no-copy | works | works |

## Lighthouse, axe, SEO

- Lighthouse mobile performance, 3 runs: PDF to image 93, 100, 97; Image to PDF 98, 96, 94; PDF to text 99, 97, 99; Extract images 99, 99, 98. LCP 1.4–2.2 s, TBT 70–280 ms, CLS 0, script transfer 155–167 KB. Accessibility 100 and best practices 100 on all four.
- axe: 36 states (landing, loaded, options, picked, result, three error states; both widths). 0 findings.
- SEO: Lighthouse SEO 66 on all four from one audit, `is-crawlable`: staging sends `x-robots-tag: noindex, nofollow` and a disallow-all `robots.txt`, which is right for staging. Each page has a unique title (55–60 characters) and description (130–144), one `h1`, a canonical to the public host, `index, follow` in the page, an OG image, one JSON-LD graph that parses (WebApplication, BreadcrumbList, HowTo, FAQPage with 8 answers), 776–817 words, and is in the sitemap, as are `/pdf-to-png` and `/pdf-to-tiff`. CSP is present with `connect-src 'self'`. Re-check on the public URL.
- Core Web Vitals: lab only (the figures above). No field data exists for staging, so INP is not measured; TBT is the stand-in.

## Gaps

Blocking means the tool cannot pass without a fix or a written owner waiver.

1. **G-1 (Image to PDF, M8 and M4, blocking; all widths).** EXIF orientation is ignored in the PDF and half-applied on the tile. Steps: `/jpg-to-pdf` → add `clean-exif6.jpg` (1200×900 stored, orientation 6) → Convert. Ours: a landscape 842×595 page with the picture on its side; orientations 3 and 8 are wrong the same way. The reference gives 900×1200 upright for 6 and 8 and turns 3. On the tile the picture is drawn turned but squeezed into a 160×120 landscape box; after one "Rotate right" the tile shows it upside down relative to the file, which then happens to be upright. So the tile and the PDF never agree. Wanted: apply the EXIF turn to the tile shape and to the page (a page rotation or a turned draw keeps the JPEG bytes), and have the user's rotation add to it. Capture: `08-output-exif-j2p`.
2. **G-2 (PDF to text, M8, blocking; all widths).** Text comes out in drawing order, not reading order. Steps: `/pdf-to-text` → `scramble.pdf` → Extract text. Ours: `Footer drawn first.` / lines 8 down to 1 / `third piece.second piece,First piece,` (no spaces) / right column / left column / `Heading drawn last`. Reference: heading, lines 1 to 8, `First piece, second piece, third piece.`, footer last. On `quay.pdf` the same fault puts each footnote above the columns and above the table. The spec says lines are rebuilt from positions; that is not what the build does. Wanted: sort by position (top to bottom, then left to right within a line, a space between pieces), and keep the column handling, which is better than the reference's.
3. **G-3 (PDF to image, M11, blocking; 640–900 px and 1040–1080 px wide).** The top row does not fit and controls are drawn over each other. Measured with `quay.pdf` loaded: at 1080 "Print" is under the More options icon; at 1040 under the "All 5 pages" text; at 900 and 840 "Print" is covered; at 800 and 768 "Large" and "Print" are covered (by More options, Add files and Convert); at 720 and 680 three of the four; at 640 all four resolution choices are covered and cannot be pressed. 1120–1279, 960–1000, 600 and below, and 390 are fine. These widths are outside the mission's list, so the owner may waive it; a tablet user cannot pick Large or Print. Capture: `11-covered-controls-p2j-1280-1100-1024-768`.
4. **G-4 (Image to PDF, M6, blocking; all widths).** Fewer page choices than the reference's free tier: no custom size, no A2, A1, Ledger, Tabloid or Executive, and no "one PDF per picture" (the reference has a merge switch). Wanted: a custom width and height, the missing sizes, and a separate-files choice.
5. **G-5 (PDF to image, M8, minor).** JPG and PNG carry no resolution tag (the reference's JPEGs say 150 dpi; our TIFFs do carry it). A 150 dpi page placed in a document comes in at the wrong physical size. PNG pages also carry an alpha channel that is fully opaque.
6. **G-6 (PDF to image, M6, minor).** "Black and white" gives greyscale (256 greys; JPG keeps three channels). The reference offers full colour, greyscale and true black and white for TIFF, and a file-name pattern. Wanted: call it Greyscale, add a 1-bit choice for TIFF. The resolution names show no dpi figure (Small, Medium, Large, Print).
7. **G-7 (PDF to image, minor; 1280×720).** The More options button's box starts 11 px inside the resolution control (control ends at x=769, button box starts at 758, icon at 772), so its hover and open background covers the control's rounded end; the gap to the icon is 3 px against 12 px between the two controls. Capture: `11-more-options-overlap-p2j-1280`.
8. **G-8 (errors, minor; all widths).** (a) A scan on PDF to text and a file with no pictures on Extract images turn the top row red with "That didn't work." and "Try again", which can only end the same way. (b) The notices name OCR and PDF to image in words but offer only "Start over"; the spec says they point there. (c) On Image to PDF the "…isn't an image we can read, so it was skipped" notice stays on the result screen and lies over the preview (y=638–704). Captures: `09-errors-txt-scan-1280`, `09-stale-notice-j2p-1280`.
9. **G-9 (Extract images, minor).** Every non-JPEG comes out as RGBA: the grey picture 637,874 B, the CMYK one 1,739,957 B, the 1-bit one 1,756 B (the reference writes that one as 501 B grey). A JPEG stored behind a second, lossless filter (the grey one here, and both scan pages) is decoded and re-saved as PNG although its JPEG bytes are intact. Wanted: grey and 1-bit PNGs without alpha when there is none; unwrap a lossless outer filter and keep the JPEG.
10. **G-10 (Image to PDF, minor).** Same six files: 6,244,469 B against 4,837,513 B. Ours keeps JPEGs exact (good) but packs PNG and TIFF pixels less tightly (`tall.png` 2,531,252 B in ours, 1,966,031 B in the reference). A4 is written as 595×842 (true A4 is 595.28×841.89). A 400×300 GIF is stretched to the full page; the reference leaves small pictures at their size.
11. **G-11 (polish, minor).** The primary button changes width when pages are picked (202 → 190 px, right edge fixed), so the count beside it moves. A list of 5 files shows 4 and a "Show all 5" row. PDF to text names its page buttons "Page 1 of 5, no change". The first thumbnail takes about 1.1 s whatever the file size. At 390×664 Image to PDF shows two tiles fully; the first row starts at y=232.
12. **G-12 (coverage).** Not compared: the reference's error and limit states, cloud imports and paste on either side. The reference's 390 px captures come from resizing a desktop session. The automated focus-ring check flagged the thumbnail slider, the Drive caret and the insert buttons as having no ring; I did not confirm these by eye, and they are shared controls, so they are not listed as gaps. A re-check after fixes needs no new reference task: the cache holds the reference's EXIF, reading-order and option behaviour.

## Fix order

1. G-1 EXIF on Image to PDF (output and tile).
2. G-2 reading order in PDF to text.
3. G-3 top row of PDF to image between 640 and 1100 px.
4. G-4 page sizes, custom size and separate files on Image to PDF (or an owner waiver).
5. G-8 notices, then G-5 and G-6 (dpi tag, greyscale naming), G-9, G-7, G-10, G-11.

A re-check runs only Image to PDF, PDF to text and PDF to image on ours against the cached reference evidence.

## Run 2 (29 Nov 2026, re-check)

**Verdict: FAIL.** The fixes for wrong outputs and missing options on Image to PDF hold, the scan and no-pictures notes are right, and PDF to image is clean at 13 of the 14 widths. Three things still stop a pass: PDF to text still puts a line that was drawn early in the wrong place (`quay.pdf` comes out byte for byte as in run 1), the new Image to PDF top row clips and shifts at 1280 and 1366, and at 768 the More options button sits on the end of the resolution list.

| Tool (route) | Run 1 | Run 2 | Still blocking |
|---|---|---|---|
| Extract images (`/extract-images`) | PASS | **PASS** (only G-8(a) re-checked: fixed) | none |
| PDF to image (`/pdf-to-jpg`) | FAIL | **FAIL**, narrowly | G-3 at 768 to 788 px only |
| Image to PDF (`/jpg-to-pdf`) | FAIL | **FAIL** | G-13 (new, 1280 and 1366); G-1 and G-4 are closed |
| PDF to text (`/pdf-to-text`) | FAIL | **FAIL** | G-2, half fixed |

- Run: 2026-11-29, about 11:05 to 11:42 UTC, by parity-evaluator. Candidate: staging at `fb10f38cdf20169c549c45cb53d99e4e54748855`, read from `/api/health` at the start and at 11:41 UTC.
- Reference: **no requests and no tasks.** Everything is compared with the run 1 cache (tasks 2, 3, 5 and 6 and the option captures).
- Scope: only what failed in run 1, on ours, at 1280×720 and 390×664 (phone: touch, scale 2), plus the 14 widths named for PDF to image. I also looked at 1366×657, 1536×730 and 1920×969 for the new Image to PDF row, because the first two are mission viewports.
- Independent: no application source, no builder notes.
- Harness: Playwright (headless Chromium); Pillow, pikepdf and pypdfium2 for outputs; Lighthouse 12.8.2 mobile, 3 runs on the three re-checked routes; axe-core 4.14.1 on 14 states. Every run: 0 non-GET requests, 0 requests to another host, 0 console errors. Outputs at 390 are byte for byte the outputs at 1280 (13 pairs).
- One test file added: `probe-order.pdf` (5 pages; a footnote placed at the foot of the page but drawn early, with plain text, two columns or a table after it). Used on ours only.
- Evidence (not in git): `/mnt/project-files/evals-cache/f12-image-text-tools/run2/` (`scripts/`, `logs/`, `shots/`, `out/`, `lh/`, `micro/`, `files/`). Side by side, reference left where the cache has it: `/mnt/project-files/comparisons/f12-image-text-tools/r2-*.png` (13 images).

### What was re-checked

| Gap | Tool | Result | What I measured |
|---|---|---|---|
| G-1 EXIF | Image to PDF | **fixed**, 1280 and 390 | `clean-exif6/3/8.jpg`: tiles are upright and in the right shape (160×213, 160×120, 160×213; they match the correctly turned picture with a mean difference of 1 to 4 of 255, the next best turn is 66 or more). PDF at A4: pages 595×842, 842×595, 595×842, each picture upright. Fit to image: 900×1200, 1200×900, 900×1200, as the reference. The JPEG bytes in the PDF are the input bytes (27,329, 27,327 and 27,332 B); the reference re-compresses. One "Rotate right" on the first tile turns the tile and the page a quarter turn from upright, so tile and PDF agree. The run 1 six-file set gives the same 7 pages (6,244,461 B) with `exif6.jpg` now upright |
| G-4 options | Image to PDF | **fixed**, 1280 and 390 | Size list: Fit to image, A4, A3, A5, A2, A1, Letter, Legal, Tabloid, Executive, Own size. Pages measured: A2 1191×1684 pt, A1 1684×2384, Tabloid 792×1224, Executive 522×756, A3 842×1191, A5 420×595, Letter 612×792, Legal 612×1008. Own size 100 × 150 mm gives 283.46×425.20 pt (exact); 215.9 × 279.4 gives 612×792; `100,5` is read as 100.5; limits are 10 and 5,080 mm (9.9 and 5,081 are refused). "A PDF for each image" gives a ZIP with `clean-exif6.pdf`, `clean-exif3.pdf`, `clean-exif8.pdf`, one upright page each. No Ledger entry: it is the Tabloid sheet on its side, which Tabloid with Landscape gives, so I do not count it |
| Own-size fields | Image to PDF | works; **new G-13, G-14** | 1280: width and height take the Orientation place in the top row (460 to 587 px). 390: they take the Orientation place in the options sheet, with "Width (mm)" and "Height (mm)" labels; the sheet keeps its height (476 px) for A4, Fit, Own size and a bad value. A bad size (5) turns the field red and switches Convert off at both widths. What is wrong is in G-13 and G-14 |
| G-2 reading order | PDF to text | **half fixed** | `scramble.pdf`: now heading, lines 1 to 8, `First piece, second piece, third piece.`, left column, right column, footer. Same order as the reference, with the columns kept apart, which is better. `quay.pdf`: the output is byte for byte the run 1 file (sha `821191f8…`). Footnote 1 sits at 796 pt from the top of the page, yet it is written before the columns (325 to 494 pt); Footnote 2 before the table (234 to 360 pt). The reference writes both last. Table rows are in order, one row per line, cells left to right. See G-2 below for the smallest case |
| Ordinary files | PDF to text | no regression | `quay.pdf` 755 of 755 words, `long.pdf` 20,736 of 20,736 (64 pages, 0.87 s), `noimg.pdf` 243 of 243, `scramble.pdf` 106 of 106. Three files with one scan: ZIP with two text files and the "was skipped" line |
| G-3 covered controls | PDF to image | **fixed at 13 of 14 widths** | At each width, in three states (as loaded; TIFF with both More options switches on; one page picked) I tested every control in the row at five points. 1280, 1100, 1080, 1040, 1024, 900, 840, 800, 720, 680, 640, 600, 390: no overlap, nothing covered, no sideways scroll. **768: the More options button (407 to 451 px) lies over the last 21 px of the resolution list (252 to 428 px).** A click 8 px inside the list's right end opens More options. The overlap shrinks from 21 px at 768 to 1 px at 788 and is gone at 792 |
| List and tabs | PDF to image | as described | A list ("Small · 75 dpi" to "Print · 300 dpi") from 768 px up; four tabs at 767 px and below |
| G-7 | PDF to image | **fixed** at 1280 | List ends at 603 px, More options starts at 619 px |
| Outputs | PDF to image | match | JPG at 75, 150, 220, 300 dpi: 620×877, 1240×1754, 1819×2572, 2480×3508 (landscape page 825×638 to 3300×2550; rotated page turned). PNG 220 and TIFF 75 also right. Chosen from the list at 1280 and 768 and from the tabs at 390; the 150 dpi ZIP is the same size as in run 1 (981,817 B) |
| G-8(a) notes | PDF to text, Extract images | **fixed**, 1280 and 390 | `scan.pdf` and `noimg.pdf` now end in a blue note with a close button ("This PDF has no text to copy out. Scanned pages are pictures of text and need OCR first." and "No images were found on these pages. …"). The top row stays as it was: the button keeps its label and colour, no "That didn't work.", no "Try again" |
| G-6 naming | PDF to image | reads right | The switch says "Greyscale" and gives 256 greys, so the name now matches the result. The list shows the dpi. Still open from G-6: no true black and white for TIFF, no file-name pattern, and the tabs below 768 px show no dpi |

### Micro-checks that changed

| # | Tool | Run 1 | Run 2 | Why |
|---|---|---|---|---|
| M4 | Image to PDF | lose | tie | EXIF tiles upright and in shape |
| M6 | Image to PDF | lose | tie | Sizes, own size and separate files are there |
| M8 | Image to PDF | lose | tie | EXIF pages upright, JPEG kept exact; G-10 still open |
| M11 | Image to PDF | tie | **lose (G-13)** | The new top row clips a label and shifts at 1280 and 1366 |
| M9 | Image to PDF | tie | tie, with G-14 | The cache holds no reference behaviour for a bad size |
| M8 | PDF to text | lose | **lose (G-2)** | `quay.pdf` unchanged |
| M9 | PDF to text, Extract images | tie (G-8) | tie | G-8(a) fixed; (b) and (c) open |
| M11 | PDF to image | lose | **lose, at 768 to 788 px only (G-3)** | One overlap left; outside the mission's widths, so the owner may waive it |

### Lighthouse and axe, run 2

- Lighthouse mobile performance, 3 runs: PDF to image 94, 97, 96; Image to PDF 96, 91, 95; PDF to text 96, 98, 99. LCP 1.4 to 2.2 s, TBT 110 to 350 ms, CLS 0. Accessibility 100 and best practices 100. SEO 66 for the same reason as in run 1 (staging is `noindex`).
- axe, 14 states (the own-size row, a bad size, the 390 sheet, the resolution list at 1280 and 768, the tabs at 390, the four notes): 0 critical. One serious rule on three Image to PDF states (G-16).

### Gaps after run 2

Closed: **G-1, G-4, G-7, G-8(a)**. Carried open without a re-test, as asked: G-5, G-9, G-10, G-11, G-8(b) and (c). G-6 is open for the parts named above. G-12 stands.

2. **G-2 (PDF to text, M8, blocking; all widths). Half fixed.** A page drawn fully backwards is now right, but a single line drawn out of turn is still written where it was drawn. Smallest case, `probe-order.pdf` page 1: three body lines, then a footnote placed at the foot of the page, then three more body lines straight under the first three. Ours writes lines 1 to 3, the footnote, lines 4 to 6, so the footnote splits the paragraph. Pages 4 and 5 show the same with columns and with a table after the footnote; page 3, where the footnote is drawn last, is right. Wanted: order the blocks of a page by where they sit (top to bottom), whatever order they were drawn in, and keep the column handling. Check: `quay.pdf` must end each of pages 1 and 2 with its footnote, as the reference does. Captures: `r2-08-output-text-quay`, `r2-08-output-text-scramble`.
3. **G-3 (PDF to image, M11, blocking; 768 to 788 px).** One overlap is left. With `quay.pdf` loaded at 768×900 the More options button starts at 407 px and the resolution list ends at 428 px, so the last 21 px of the list, beside its arrow, open More options instead. Wanted: keep the list and the button apart at these widths as they are from 792 px (move the switch to tabs up to about 800 px, or let the list shrink). Outside the mission's widths; 768 is the upright tablet width. Captures: `r2-11-rows-p2j-14-widths`, `r2-11-list-edge-p2j-768`.
13. **G-13 (Image to PDF, M11, blocking; 1280×720 and 1366×657).** The top row has no room for its new parts, so it clips and moves. Measured at 1280: (a) picking any size other than A4 shows a "1 changed" label beside More options; the three lists shrink from 146 to 128 px, Margin moves 18 px left, Orientation 36 px, More options 54 px. (b) With "Fit to image" picked the list shows "Fit to imag" (the text needs 80 px, 73 px are left) while the Orientation place beside it is empty. (c) The "1 changed" label ends 2 px under the Undo button. (d) With a bad own size the row squeezes again to make room for the message: the lists drop to 112 px and read "Own siz" and "No marg", the fields move 32 px left, and the label is 24 px under Undo ("1 chang"). (e) The two fields show "210 × 297" with no unit in sight; "mm" is only in the screen-reader label and inside More options. At 1536 and 1920 nothing clips, but Undo and Redo jump 82 px right when the label appears. Changing between sizes other than A4 moves nothing, and the own-size fields sit exactly where Orientation was, which is right. Wanted: a row that holds the same positions for every size and for the error state, with the full name of the picked size readable and "mm" visible. Capture: `r2-11-row-states-j2p-1280`.
14. **G-14 (Image to PDF, M9, not blocking alone; 390×664).** A bad own size switches Convert off without saying why. In the sheet the field turns red and both Convert buttons grey out; no text appears. After "Done" the bar shows a greyed Convert and nothing else. The sentence used at 1280 ("Give the page a width and height from 10 to 5,080 mm") is in the page but not visible at 390. Wanted: show that sentence under the two fields in the sheet, and tie it to the fields for screen readers (the fields carry no `aria-describedby` at either width). Captures: `r2-06-options-j2p-390`, `r2-09-notes-390`.
15. **G-15 (shared bar: PDF to image, PDF to text, Extract images; not blocking; 640 to 1023 px).** The "Add files" button is an empty white box: its plus sign is hidden from 640 px and its label does not show until 1024 px. At 639 px and below the plus shows; from 1024 px the full button shows. It still works when pressed. Run 1 captures show the same box, so this is not new in this build; I missed it then. Outside the mission's widths and not part of the three verdicts above. Image to PDF is not affected. Capture: `r2-11-blank-add-files-640-1023`.
16. **G-16 (Image to PDF, axe serious, minor; 1280).** When the "1 changed" label shows, the More options button is named "More options, 1 change" for screen readers while the text on it reads "More options 1 changed" (axe `label-content-name-mismatch`, 1 element, 3 states). Wanted: the same words in both.
17. **G-17 (Image to PDF, wording, minor).** The ZIP from "A PDF for each image" is called `berrypdf-images.zip`, though it holds PDFs.

### Fix order, run 2

1. G-2: order blocks by position, so `quay.pdf` and `probe-order.pdf` come out right.
2. G-13 with G-14 and G-16: one pass over the Image to PDF top row and sheet.
3. G-3 at 768 to 788 px, with G-15 in the same bar.
4. Then the open minors: G-5, G-6, G-8(b, c), G-9, G-10, G-11, G-17.

A third run needs no reference task: it re-runs PDF to text (`quay.pdf`, `scramble.pdf`, `probe-order.pdf`), the Image to PDF row at 1280, 1366 and 390, and PDF to image at 768 to 800 px against the same cache.

## Run 3 (29 Nov 2026, second re-check)

**Verdict: FAIL, by one small thing.** PDF to text and PDF to image now pass. Every Image to PDF gap from run 2 is fixed, but the fix made the three lists 6 px narrower, and the Margin list now cuts the last letter of "Small margin" and "Large margin" at every desktop width (G-18).

| Tool (route) | Run 2 | Run 3 | Still blocking |
|---|---|---|---|
| Extract images (`/extract-images`) | PASS | **PASS** (not re-run) | none |
| PDF to text (`/pdf-to-text`) | FAIL | **PASS** | none; G-2 closed |
| PDF to image (`/pdf-to-jpg`) | FAIL | **PASS** | none; G-3 closed |
| Image to PDF (`/jpg-to-pdf`) | FAIL | **FAIL**, narrowly | G-18 (new; 1280, 1366, 1536, 1920). G-13, G-14, G-16, G-17 closed |

- Run: 2026-11-29, about 13:20 to 13:33 UTC, by parity-evaluator. Candidate: staging at `f11483b082c4595fc1fb213baeedc0b8b7de2795`, read from `/api/health` at the start and at 13:33 UTC.
- Reference: **no requests and no tasks.** Compared with the run 1 cache only.
- Scope: only what run 2 left open, on ours. Not re-run: Lighthouse, the other outputs, Extract images.
- Independent: no application source, no builder notes.
- Harness: Playwright (headless Chromium); pypdfium2 and pikepdf for outputs; axe-core 4.14.1 on 8 Image to PDF states. Every run: 0 non-GET requests, 0 requests to another host, 0 console errors.
- Evidence (not in git): `/mnt/project-files/evals-cache/f12-image-text-tools/run3/` (`scripts/`, `logs/`, `shots/`, `out/`, `micro/`). Captures for the owner, ours only: `/mnt/project-files/comparisons/f12-image-text-tools/r3-*.png` (5 images).

### What was re-checked

| Gap | Tool | Result | What I measured |
|---|---|---|---|
| G-2 reading order | PDF to text | **fixed**, 1280 and 390 | `quay.pdf`: page 1 now ends with Footnote 1, after both columns; page 2 ends with Footnote 2, after the eight table rows; page 5 ends with Footnote 5. Against the run 2 file the only change is the place of the two footnotes. `probe-order.pdf`: all five pages end with their footnote; body lines 1 to 6 are unbroken on pages 1 and 2; left column before right on pages 3 and 4; table rows 1 to 3 in order on page 5, one row per line. `scramble.pdf`: byte for byte the run 2 file (heading, lines 1 to 8, the joined line, left column, right column, footer) |
| Ordinary files | PDF to text | no regression | Words: `quay.pdf` 755 of 755, `scramble.pdf` 106 of 106, `probe-order.pdf` 390 of 390, `long.pdf` 20,736 of 20,736, `noimg.pdf` 243 of 243. `long.txt` and `noimg.txt` are byte for byte the run 2 files. Three files with one scan: a ZIP and the "was skipped" line. Outputs at 390 equal those at 1280. 0.47 to 0.57 s; 64 pages in 1.4 to 1.6 s |
| G-13 top row | Image to PDF | **fixed**, 1280×720 and 1366×657 | 19 states at each width: A4, Fit to image, Executive, A3, Own size, a bad own size (5), an empty field, 5080 × 5080, other margins, Landscape, after a rotate, separate files. The size list, margin list, third place, More options, Undo, Redo and Convert do not move at all (0 px) and keep their widths. Undo and Redo were already in the row when the files loaded, and stayed put. "Fit to image" needs 80.5 px and has 84; "Executive" and "Own size" fit. "mm" shows after the two fields (13 px, not covered). A bad size turns the field red, switches Convert off and puts "10 to 5,080 mm" where the page count was; nothing moves. No control overlaps another |
| G-14 reason at 390 | Image to PDF | **fixed** | In the sheet, "Each side from 10 to 5,080 mm" sits under the two fields and turns dark red and bold for 5, an empty field and 6000. Both fields point to it for screen readers. The sheet stays 502 px high in every state. Convert is off in the sheet and in the bar |
| G-16 name | Image to PDF | **fixed** | The count label is gone. A red dot shows on More options (on Options at 390) when anything differs from the defaults and goes when all are back. The button reads "More options" and is named "More options, 1 changed". axe on 8 states: 0 findings |
| G-17 ZIP name | Image to PDF | **fixed** | `berrypdf-pdfs.zip`, holding `clean-exif6.pdf`, `clean-exif3.pdf`, `clean-exif8.pdf`, one upright page each |
| G-3 covered controls | PDF to image | **fixed**, all six widths | 768, 780, 788, 799: the format and resolution tabs have their own row; More options, Add files and Convert sit on the row below. 800 and 820: one row with the list ("Small · 75 dpi" to "Print · 300 dpi"), which ends at 428 px; More options starts at 439 px (800) and 459 px (820). I tested every control at 105 points along its four edges and middle, as loaded and with TIFF, both switches on and one page picked, at 900 and 600 px height: nothing covered, nothing outside the window, no sideways scroll. Clicks 3, 8 and 20 px inside the list's right end open the list; a click 3 px inside each tab's right edge picks that tab |
| G-15 blank Add files | shared bar | **still there** at 700 px | On PDF to image, PDF to text and Extract images the button is a 44 px white box with no plus and no label. Not re-tested further |

### Micro-checks that changed

| # | Tool | Run 2 | Run 3 | Why |
|---|---|---|---|---|
| M8 | PDF to text | lose | tie | Same order as the reference, with the columns kept apart |
| M11 | PDF to image | lose | tie | No overlap at any of the six widths |
| M9 | Image to PDF | tie, with G-14 | tie | The reason shows at 390 |
| M11 | Image to PDF | lose (G-13) | **lose (G-18)** | The row is steady, but two margin names are cut |

### Gaps after run 3

Closed: **G-2, G-3, G-13, G-14, G-16, G-17**. Carried open without a re-test, as asked: G-5, G-6, G-8(b) and (c), G-9, G-10, G-11. G-15 is still there (above). G-12 stands.

18. **G-18 (Image to PDF, M11, blocking; 1280×720, 1366×657, 1536×730, 1920×969).** The Margin list in the top row is too narrow for two of its three names. Steps: `/jpg-to-pdf` → add a picture → Margin → "Large margin" or "Small margin". The list is 140 px wide with 84 px for text; "Small margin" needs 87.7 px and "Large margin" 89.8 px, so they read "Small margir" and "Large margiı". "No margin" (69.7 px) fits. In run 2 the lists were 146 px in the A4 state and both names fitted, so this came in with the G-13 fix. Not affected: the sheet at 390 (302 px of room) and the same list inside More options. Wanted: at least 6 px more room for the text in that list (a wider list or less padding beside the arrow), with the row still steady. Capture: `r3-11-margin-label-clipped-j2p`. This is the only thing between Image to PDF and a pass; the owner may waive it in writing.

A fourth run needs no reference task and only one check: the Margin list at 1280 and 1366 with each of its three names, and the row positions again.

## Run 4 (29 Nov 2026, third re-check)

**Verdict: PASS.** G-18 is fixed: every name in the top-row lists shows whole at 1280, 1366, 1536 and 1920, and the row is still steady. With run 3's results for the other three tools, all four F12 tools now pass.

| Tool (route) | Run 3 | Run 4 | Still blocking |
|---|---|---|---|
| Extract images (`/extract-images`) | PASS | **PASS** (not re-run) | none |
| PDF to text (`/pdf-to-text`) | PASS | **PASS** (not re-run) | none |
| PDF to image (`/pdf-to-jpg`) | PASS | **PASS** (not re-run) | none |
| Image to PDF (`/jpg-to-pdf`) | FAIL (G-18) | **PASS** | none; G-18 closed |

- Run: 2026-11-29, by parity-evaluator. Candidate: staging at `e633dd8c6e2149f2d2cb5eadaef53e0fde539051`, read from `/api/health` at the start and the end.
- Reference: **no requests and no tasks.** Nothing here needed it.
- Scope: two checks on ours only, as asked. Not re-run: outputs, Lighthouse, axe, SEO, the other three tools, 390 on Image to PDF. Those stand as measured in runs 1 to 3, on earlier builds.
- Independent: no application source, no builder notes.
- Harness: one Playwright script (headless Chromium, device scale 2). 0 non-GET requests, 0 requests to another host, 0 console errors.
- Evidence (not in git): `/mnt/project-files/evals-cache/f12-image-text-tools/run4/` (`scripts/r4.cjs`, `logs/r4.log`, `shots/`).

### What was re-checked

| Check | Tool | Result | What I measured |
|---|---|---|---|
| G-18 names cut | Image to PDF | **fixed**, 1280, 1366, 1536, 1920 (×800) | `delta.jpg` added. The lists are now 146.7 px wide with 91 px for text at 1280 and 1366 (140 and 84 in run 3), and 156 px with 100 px at 1536 and 1920. Needed: "Large margin" 89.8, "Small margin" 87.7, "No margin" 69.7, "Fit to image" 80.5, "Landscape" 74, "Executive" 65, "Own size" 60.9, "Tabloid" 50; every other size name is shorter. I selected all 3 margins, all 11 page sizes and all 3 orientations at each width and read the zoomed captures: every name is whole, with clear space before the arrow. The tightest is "Large margin" at 1280 and 1366, with 1.2 px to spare. Captures: `shots/c1-sheet-zoom-all-widths.png`, `shots/c1-<width>-zoom-*.png` |
| G-13 top row steady | Image to PDF | **still fixed**, all four widths | 18 states at each width. The size list, margin list, More options, Undo, Redo and Convert moved 0 px and kept their widths in every state. The third place holds the orientation list, the two own-size fields with "mm", or stays empty for Fit to image; what follows does not shift. No sideways scroll. Captures: `shots/c1-sheet-rows-1280.png`, `shots/c1-sheet-rows-1366.png` |
| Overlap in the row | Image to PDF | **none** | No control covers another. Undo and Redo are one joined pair that shares its middle border (boxes meet by 1.5 px); that is how the pair is drawn, both arrows are whole. Capture: `shots/c1-1280-undo-redo-zoom.png` |
| Full-screen button | Rotate (result screen) | **pass**, 1280×800, 1024×768, 390×844 | `three-pages.pdf`, page 1 turned right, run. The button ("Open the preview full screen", 34 px) sits in the pill bar at the bottom middle of the preview box, inside it: at 1280 the box is 73 to 727 px across and 165 to 773 down, the pill 353 to 447 and 721 to 761; at 1024 the box is 73 to 471, the pill 225 to 319; at 390 the box is 29 to 361, the pill 170 to 220. Nothing covers it. A click (a tap at 390) opens a modal viewer that fills the window (1280×800, 1024×768, 390×844) with the file name, a close button and the pages. Escape closes it and focus goes back to the button. Captures: `shots/c2-sheet-result-and-viewer.png`, `shots/c2-<width>-*.png` |

### Micro-checks that changed

| # | Tool | Run 3 | Run 4 | Why |
|---|---|---|---|---|
| M11 | Image to PDF | lose (G-18) | tie | All names whole, row steady, no overlap |

No micro-check is a lose on any of the four tools.

### Gaps after run 4

Closed: **G-18** (and, from before, G-2, G-3, G-13, G-14, G-16, G-17). Nothing blocks.

Carried open as minors, not re-tested: **G-5, G-6, G-8(b) and (c), G-9, G-10, G-11, G-15**. G-12 stands.

Seen in passing, not gaps:

1. "Large margin" has 1.2 px to spare at 1280 and 1366. It fits in headless Chromium with the page's own font; a fallback font or a longer name added later would cut again. A few more pixels of room would make it safe.
2. At 390 the result pill on Rotate holds only the full-screen button; at 1280 and 1024 it also shows the page count ("1 / 3"). The 390 preview shows page 1 alone, with about 120 px of empty space above the page and 70 px between the page and the pill.
