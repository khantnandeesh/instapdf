# Key checks: F12 PDF to image, Image to PDF, PDF to text, Extract images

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
