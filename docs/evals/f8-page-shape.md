# Key checks: F8 Crop, Resize, Flip, N-up

## Run 3 (29 Nov 2026, re-check of failures)

**Verdict: PASS for the item re-checked.** G-13 is closed: a box drawn by hand in Crop's "What should stay?" dialog now gives the crop that was drawn, at 1280×632, 1280×720 and 390×664, shared and per page, by mouse and by touch. G-13 was the only thing Crop lost in run 2, so Crop moves to PASS. Resize, Flip and N-up were not re-run on this build; their run 2 results stand.

| Item | Run 3 | Numbers |
|---|---|---|
| G-13 Crop: hand-drawn box, 1280×632 | **PASS** | drawn 5–95% × 4–96%: 189.0 × 273.3 mm (run 2: 89 mm wide); worst edge error 0.05 pt |
| G-13 Crop: hand-drawn box, 1280×720 | **PASS** | same box: 189.0 × 273.3 mm; worst edge error 0.02 pt |
| G-13 Crop: hand-drawn box, 390×664 | **PASS** | same box: 189.0 × 273.3 mm (run 2: 113 mm wide); worst edge error 0.05 pt |
| Dialog stays on screen on a phone with the page scrolled | **PASS** | 390×664, page scrolled 570, 1,424 and 2,848 px (the end): dialog 20–370 × 16–648 px, Close and Done on screen and on top every time |

- Run: 2026-11-29, about 00:50–01:15 UTC, by parity-evaluator. Scope: only what failed in run 2 (G-13), plus the phone dialog check.
- Candidate: staging, `/api/health` reported `73294127408a36f368043bfcb43f40cb9897ed50` at the start and at the end.
- Reference: **no request sent, 0 tasks**. Nothing in this item needs the reference: the test is whether our output matches the box drawn on our own screen.
- Independent: read the run 1 and run 2 notes only. No source code, no builder notes.
- Harness: Playwright (headless Chromium, scale 1; 390×664 as a touch phone). Outputs checked with pikepdf (boxes, syntax) and pypdfium2 (page 1 of the output rendered and compared with the same region of the source page). 11 runs with an output, all with 0 non-GET requests, 0 page errors, 0 console errors.
- Evidence (not in git): `/mnt/project-files/evals-cache/f8-page-shape/run3/` (captures, outputs, logs, `scripts/`). Test file: `shape.pdf`.

What the dialog looks like now: the page picture fills its frame at all three sizes (frame = picture = 157 × 222 px at 1280×632, 219 × 310 at 1280×720, 180 × 254 at 390×664; in run 2 the frame was 332 px wide). The picture is the page itself, not a stretched one: the page's blue frame lines sit at 14.7–84.6% of the picture's width on screen and at 14.9–85.0% in the source.

Method: open `/crop-pdf`, add `shape.pdf`, Choose area, drag a box over stated fractions of the page picture, Done, Crop PDF, download. Expected box = those fractions of the A4 page (595.3 × 841.9 pt). "Edge error" is the largest gap between any of the four output box edges and the expected one. "Render diff" is the mean difference between the output's page 1 and the same region of the source page, both rendered at 144 dpi (0 = same picture, 255 = opposite).

| Size | Box drawn (left–right × top–bottom) | Fields after drawing (T / R / B / L mm) | Output page 1 box, pt | Output size | Expected | Edge error | Render diff |
|---|---|---|---|---|---|---|---|
| 1280×632 | 5–95% × 4–96% | 11.9 / 10.5 / 11.9 / 10.5 | `[29.7 33.6 565.6 808.2]` | 189.0 × 273.3 mm | 189.0 × 273.2 mm | 0.05 pt | 1.1 |
| 1280×720 | 5–95% × 4–96% | 11.9 / 10.5 / 11.9 / 10.5 | `[29.8 33.6 565.5 808.2]` | 189.0 × 273.3 mm | 189.0 × 273.2 mm | 0.02 pt | 1.1 |
| 390×664 | 5–95% × 4–96% | 11.9 / 10.5 / 11.9 / 10.5 | `[29.8 33.7 565.5 808.3]` | 189.0 × 273.3 mm | 189.0 × 273.2 mm | 0.05 pt | 1.0 |
| 1280×632 | 4–60% × 5–55% | 14.8 / 84 / 133.6 / 8.4 | `[23.8 378.8 357.2 799.8]` | 117.6 × 148.5 mm | 117.6 × 148.5 mm | 0.05 pt | 2.0 |
| 1280×720 | 4–60% × 5–55% | 14.8 / 84 / 133.6 / 8.4 | `[23.8 378.8 357.2 799.8]` | 117.6 × 148.5 mm | 117.6 × 148.5 mm | 0.02 pt | 1.9 |
| 390×664 | 4–60% × 5–55% | 14.8 / 84 / 133.7 / 8.4 | `[23.8 378.9 357.2 799.8]` | 117.6 × 148.5 mm | 117.6 × 148.5 mm | 0.05 pt | 1.6 |
| 390×664, touch | 4–60% × 5–55% | 14.8 / 84 / 133.7 / 8.4 | `[23.8 378.9 357.2 799.8]` | 117.6 × 148.5 mm | 117.6 × 148.5 mm | 0.05 pt | 1.6 |
| 1280×632, per page | p1 4–60% × 5–55%; p2 40–97% × 50–97% | p1 14.8 / 84 / 133.6 / 8.4; p2 148.5 / 6.3 / 8.9 / 84 | p1 `[23.8 378.8 357.2 799.8]`; p2 `[238.1 25.2 577.5 420.9]` | 117.6 × 148.5 mm; 119.7 × 139.6 mm | 117.6 × 148.5 mm; 119.7 × 139.6 mm | 0.05 pt; 0.06 pt | 2.0; 0.1 |
| 1280×720, per page | same | same | p1 `[23.8 378.8 357.2 799.8]`; p2 `[238.1 25.2 577.4 420.9]` | 117.6 × 148.5 mm; 119.7 × 139.6 mm | 117.6 × 148.5 mm; 119.7 × 139.6 mm | 0.02 pt; 0.02 pt | 1.9; 0.1 |
| 390×664, per page | same | same | p1 `[23.8 378.8 357.2 799.8]`; p2 `[238.1 25.2 577.4 420.9]` | 117.6 × 148.5 mm; 119.7 × 139.6 mm | 117.6 × 148.5 mm; 119.7 × 139.6 mm | 0.02 pt; 0.03 pt | 1.9; 0.1 |

- Per page ("A box per page" on, page 1 drawn from the top left, page 2 drawn backwards from the bottom right): pages 1 and 2 each get their own box as drawn, and pages 3–6 keep the offered box (168 × 237.6 mm on A4), at all three sizes.
- Touch at 390×664 (a finger drag sent as touch events): same fields and a byte-identical output to the mouse run (`e4051b88…`).
- Drawn with the page behind scrolled 1,424 px at 390×664: same fields (14.9 / 84 / 133.7 / 8.4) and page 1 box `[23.8 378.9 357.2 799.8]`.
- Other page sizes with one shared box: the box is applied as the same share of each page as seen (the turned page, the landscape page and the Letter page each get 4–60% × 5–55% of their own width and height). All six pages are syntax clean.
- Phone dialog: at 390×664 I scrolled the page by two finger swipes (570 px), to the middle and to the very end, then tapped "Edit area" on the bottom bar. Each time the dialog sat at 20–370 × 16–648 px inside the 390 × 664 window, with Close at 322–356 × 30–64 and Done at 279–346 × 590–628, both hit by a tap at their centre. With "A box per page" on it is 26–638 px high. Swiping up and down with the dialog open does not move the page behind it (scroll stays at 570) or the dialog. No sideways scroll.

Seen in passing (none loses a check):

- **G-15 (Crop and By text, dialog, minor).** Close (the ×) and Escape keep whatever was drawn, the same as Done. There is no way to leave the dialog and throw a slip of the finger away. On a phone a swipe that starts on the box moves it (that is how I noticed: one swipe over the picture moved the crop box to Top 59.4, Bottom 0, and it was still there after Close). Either make Close and Escape discard, or add an Undo or Reset in the dialog.

Still open from earlier runs and not re-tested: G-5, G-7, G-8, G-9, G-11, G-12, G-14.

---

## Run 2 (2026-11-28): re-check of the lost checks

**Verdict: FAIL.** Resize, N-up and Flip pass. Crop still fails: the two options it lacked are there and write the right boxes, but a box drawn by hand in the crop dialog lands on the wrong part of an upright page at 1280×632, 1366×657 and 390×664 (G-13).

| Tool | Run 2 verdict | Lost |
|---|---|---|
| Crop | **FAIL** | G-13: a hand-drawn box is misplaced (G-1's options themselves are in) |
| Resize | **PASS** | none (G-14 open, does not lose a check) |
| Flip | **PASS** | none (not re-run; run 1 result stands) |
| N-up | **PASS** | none |

- Run: 2026-11-28, 22:50–23:14 UTC, by parity-evaluator. Lean re-check (workflow step 5): only the run 1 gaps, plus one look that each page works end to end.
- Candidate: staging, `/api/health` reported `b2736849ce65f12a5696207c318cb1335ed3146d` at the start and at the end.
- Reference: **no request sent, 0 tasks**. Compared against the run 1 cache (`ref/`, captured 19:03–19:07 UTC).
- Independent: read the spec, `workflow.md`, `mission.md` and the run 1 note. No source code, no builder notes.
- Harness: Playwright (headless Chromium, scale 1), 1280×632 and 390×664; the dialog also at 1366×657, 1280×900 and 1920×969. Outputs checked with pikepdf and pypdfium2. 22 runs with an output, all with 0 non-GET requests, 0 page errors, 0 console errors.
- Evidence (not in git): `/mnt/project-files/evals-cache/f8-page-shape/run2/` (captures, outputs, `scripts/`). New made-up test file: `files/plain40.pdf` (40 numbered A4 pages).

| Gap | Result | Evidence |
|---|---|---|
| G-1 Crop: typed margins | **closed** | "Cut per side, mm" Top 10, Right 20, Bottom 30, Left 40 on `shape.pdf`: the A4 pages come out `[113.4 85.0 538.6 813.5]` pt, which is 40 / 30 / 20 / 10 mm from left / bottom / right / top; result line "150 × 257 mm"; syntax clean |
| G-1 Crop: a box per page | **closed as an option; drawing it by hand fails (G-13)** | "A box per page" on, page 1 cut 10 mm a side, page 2 Top 50 and Left 60, page 4 Top 5 and Right 70: output page 1 is 190 × 277 mm, page 2 140 × 237 mm at left 60 mm, page 4 212.9 × 197.9 mm, pages 3, 5 and 6 keep the shared box; going back shows each page's own values |
| G-2 Resize: typed size | **closed** | Custom 100 × 150 mm gives 283.5 × 425.2 pt on all six pages (the turned page reads 100 × 150 too); 5 × 7 in at 390 gives 360 × 504 pt. 5 mm or letters: "Enter a width and a height, 10 to 5,080 mm", button waits |
| G-2 Resize: papers and size labels | **closed** | List is A1, A2, A3, A4, A5, A6, Letter, Legal, Tabloid / Ledger, Executive: every paper in the cached reference list (its Ledger and Tabloid are one entry here, and a page gets it the way it lies: 792 × 1224 upright, 1224 × 792 for the landscape and the turned page). A1 1683.8 × 2383.9, A2 1190.5 × 1683.8, A6 297.6 × 419.5, Executive 522 × 756 pt. Tiles read "A4 → A6", "Letter → 100 × 150 mm" |
| G-3 N-up: 32 per sheet | **closed** | `plain40.pdf`, 32: status "40 pages · 2 sheets"; sheet 1 holds pages 1–32, eight across and four down in reading order, sheet 2 holds 33–40; syntax clean; same at 390 |
| G-4 Resize description "or any size" | closed by G-2 (now true); the wording itself was not re-read | |
| G-5 `og:image` | still open, not re-tested | |
| G-6 N-up rewrote dates, Producer, Creator | **closed** | Title, Author, Subject, Creator, Producer, CreationDate and ModDate of the output equal the source's on `plain40.pdf` and `shape.pdf`; three runs (two at 1280, one at 390) give the same SHA-256 `2356253e…` |
| G-7 speed, G-8 output size, G-12 coverage | still open, not re-tested | |
| G-9 Fit to content cut other pages | not re-tested; the button now reads "Fit to all pages" when one box is used | |
| G-10 spec wording, G-11 tile wording | spec now says "one size per page size" (closed); G-11 not re-tested | |

New in run 2:

- **G-13 (Crop, blocks).** In the "What should stay?" dialog the page picture is narrower than its frame whenever the window is short (frame 332 px wide; the A4 picture is 157 px at 1280×632, 175 px at 1366×657, 180 of 302 px at 390×664), but the box is placed and read against the frame, not the picture. Seen two ways. (a) The box for typed cuts is drawn off the page: with Left 40, Right 20 it sits 63–300 px into the frame while the page ends at 157 px. (b) A box drawn by mouse gives a different crop from the one drawn: at 1280×632, open `/crop-pdf`, add `shape.pdf`, Choose area, Set area, drag from 5% to 95% of the page picture's width and height, Done, Crop PDF. The fields then read Left 5, Right 115.7 mm and the output page is 89 mm wide (`[14.1 33.3 267.4 807.9]`), not about 189 mm. Same at 1366×657 (100 mm) and 390×664 (113 mm). At 1280×900 and 1920×969 the picture fills the frame and the crop matches. Heights are right everywhere. Fix: size the box layer to the page picture (or make the picture fill the frame) so that the box, the mouse and the output agree at every window size. The run 1 capture `shots/crop-area-1280-area.png` shows the same misfit; I missed it then.
- **G-14 (Resize, UI, does not lose a check).** In Custom mode at 1280, 1366 and 1920 px the width and height fields are 37 px wide (30 px at 1024) and show one digit: "100" and "150" read "1" and "1" (`run2/rz-c100x150-loaded.png`). The tiles do show "→ 100 × 150 mm". Make the fields wide enough for five characters. At 390 they are 101 px and fine.
- Layout and result screen: all three pages have their options in the top row and More options, no side panel, no sideways scroll at 1280 or 390, and the result screen's preview shows page 1 of the output (checked on Crop, Resize custom and N-up 32).

To pass: fix G-13. Then re-run Crop's dialog at 1280×632, 1366×657 and 390×664 with a drawn box, per page and shared.

---

## Run 1 (2026-11-28)

**Verdict: FAIL.** Flip passes. Crop, Resize and N-up each lose one check, the same one: (1) options. The reference offers free options we do not have (Crop: a different box per page by hand and typed crop margins; Resize: a typed custom size and five more paper sizes; N-up: 32 per sheet). The spec lists all three under "Not yet" and no owner waiver is on record. Everything else is won or tied, and our output is better than the reference's on a file with mixed and turned pages in all three tools it was compared on. Speed is a tie on a small file, not a win.

| Tool | Verdict | Checks | Lost |
|---|---|---|---|
| Crop | **FAIL** | 4 win, 3 tie, 1 lose | 1 options (G-1) |
| Resize | **FAIL** | 5 win, 2 tie, 1 lose | 1 options (G-2) |
| Flip | **PASS** | 4 win, 3 tie, 1 not compared (output: no reference task) | none |
| N-up | **FAIL** | 4 win, 3 tie, 1 lose | 1 options (G-3) |

- Run: 2026-11-28, 19:02–19:35 UTC, by parity-evaluator. Lean key checks (workflow step 5), not an every-AC run.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app (`/crop-pdf`, `/resize-pdf`, `/flip-pdf`, `/n-up-pdf`). `/api/health` reported `56b8d5251b389c4a4cdcad0efd5e7d114a91a544` at the start and at the end.
- Reference: https://www.sejda.com/crop-pdf, /resize-pdf, /n-up-pdf, /flip-pdf. **3 tasks used, at 19:03:40, 19:07:09 and 19:07:42 UTC** (one each for Crop, Resize, N-up; none for Flip), all inside the booked 19:02–19:55 window. 4 page loads, one per tool (the Flip load at about 19:22:22 chose the file to read the options and started no task). Only made-up files were sent.
- Independent: I read the spec, `workflow.md`, `mission.md`, the four discovery pages (URLs and the reference's own guide text) and the F6 eval for format. No source code.
- Harness: Playwright (headless Chromium), 1280×632 and 390×664; first-screen fit also at 1366×657, 1536×730 and 1920×969; Lighthouse 12.8.2 (mobile, 3 runs per page); axe-core injected. Outputs checked with pikepdf (boxes, links, bookmarks, metadata, syntax check) and pypdfium2 (text, and a render of every page to find where the content sits).
- Evidence (not in git): `/mnt/project-files/evals-cache/f8-page-shape/` (`files/`, `ref/`, `out/`, `shots/`, `lh/`, `scripts/`). Side by side, reference left: `/mnt/project-files/comparisons/f8-page-shape/`. Notes and hashes: `docs/evals/cache/f8-page-shape/manifest.json`.

## Test files (all made up)

| File | Size | What it is |
|---|---|---|
| `shape.pdf` | 7,654 B | 6 pages: A4 upright ×3 (content in different places), one A4 page turned 90° (`/Rotate 90`), one A4 landscape, one Letter. Each page has a frame, a red square at the content's top left and a green one at its bottom right, 7 lines of text, a web link, an in-file link and a bookmark |
| `plain8.pdf` | 10,821 B | 8 identical A4 pages, numbered, for N-up order |
| `blank.pdf` | 1,308 B | One empty page: nothing to trim |
| `locked.pdf` | 12,761 B | `plain8.pdf` with an open password |
| `broken.pdf`, `not-a-pdf.txt` | 34 B, 22 B | A damaged file and a wrong-type file |

## Pass bar

| Gate | Bar | Result | OK |
|---|---|---|---|
| Key checks | none lost | Crop, Resize, N-up: **1 lose each (options)**. Flip: none | **no** |
| Real use on staging | works end to end | 57 runs, 4 tools, both widths, every option, picked pages, 5 error files | yes |
| Lighthouse performance, mobile | ≥ 90 | Crop 98 / 100 / 100, Resize 100 / 99 / 96, Flip 99 / 98 / 98, N-up 99 / 100 / 99 | yes |
| axe critical | none | 0 violations of any level in 30 states | yes |

## Reference tasks

| # | Time (UTC) | Tool, settings | File chosen → options shown | Click → Download shown | Outcome |
|---|---|---|---|---|---|
| 1 | 19:03:40 | Crop, "Automatic" (same crop size across all pages; the preselected choice) | 0.46 s | **not captured** (task accepted at 0.78 s, first status poll at 1.51 s; my probe did not look inside the result frame) | 7,190 B, 6 pages. One crop box `[59 70 743 782]` on every page |
| 2 | 19:07:09 | Resize, Change page size → Letter, all pages | 0.52 s | 1.57 s | 5,245 B, 6 pages, all Letter; the landscape page stays landscape |
| 3 | 19:07:42 | N-up, 4 per sheet, Horizontal, other defaults | 0.36 s | 1.36 s | 5,599 B, 2 sheets of 1190.6 × 1683.8 pt |

All three used `shape.pdf`. Each file choice sent `POST /api/files/upload-check` and `POST /api/files/upload`; each run sent `POST /api/tasks`.

## Key checks: Crop

| # | Check | Reference | BerryPDF | Result | Captures |
|---|---|---|---|---|---|
| 1 | Options | Automatic (one size for all pages); Automatic maximum (each page as tight as possible); Preview pages & select. Its guide and form fields also list **cropping pages separately** and **typed crop margins** (`marginTop…`, `areaWidth`, `areaHeight`, `unit`). I did not open the preview mode live | Trim margins with Same crop on every page (on) or each page on its own; Choose area: one box for every page, moved by mouse or keyboard, Fit to content, result size in mm. The tiles show what stays before the run. **No box per page by hand, no typed values** | **lose** (G-1) | `02-crop-loaded-1280`, `11-crop-area-dialog-ours-1280` |
| 2 | Output | One box for all six pages, the union of every page's content whatever the page size: it is wider than the A4 pages (743 > 595 pt), so upright pages keep a 30–90 pt band on the right. On the turned page the content ends up flush against the right edge with 60 pt spare on the left. Text, 12 links, 6 bookmarks kept; syntax clean | One box per page size: the three A4 upright pages 486 × 732 pt, the turned and the landscape page both 687 × 518, Letter 500 × 689. All content inside with 8–55 pt around it; the turned page is balanced. Each page on its own: 7–15 pt around the content on every page. Text identical, 12 links, 6 bookmarks, metadata kept; syntax clean. An off-centre box lands on the reader's side of the turned page (AC-1021) | win | `10-crop-output-auto` |
| 3 | Speed | Options 0.46 s after the file; run time not captured | File chosen → button usable 1.14–1.49 s. File chosen → Download, median of 3: **1.96 s** at 1280 (1.83, 1.96, 2.19), 2.10 s at 390 | tie (G-7) | |
| 4 | Steps | Choose file, Continue, Download: 3 | Choose file, Crop PDF, Download: 3 | tie | |
| 5 | Privacy | Uploads the file, then posts a task | 0 non-GET requests. CSP `connect-src 'self'`. "Done on this device. Never uploaded." | win | `ref/crop-pdf-netlog-*.json` |
| 6 | Limits and errors | Its page states 200 pages or 50 MB and 3 tasks an hour. Error states not run | 20 files, 100 MB each. Empty page: "No white margins to trim", button waits. `.txt`: named and skipped. Damaged file: named, with a Repair PDF link. Locked file: password prompt, Skip this file | win | `shots/crop-blank-1280-blank`, `shots/err-crop-*` |
| 7 | Phone, 390 | No sideways scroll. Continue is at y=1020, below the 664 fold | No sideways scroll in any state. Crop PDF and Download on a bottom bar (y=602–650). The area dialog and More options fit the screen | win | `02-crop-loaded-390`, `03-crop-result-390` |
| 8 | Lighthouse / axe | not run | Performance 98 / 100 / 100, accessibility 100, best practices 100. axe: 0 violations in 10 states | pass (tie) | `lh/crop-pdf-*.json` |

## Key checks: Resize

| # | Check | Reference | BerryPDF | Result | Captures |
|---|---|---|---|---|---|
| 1 | Options | Add margins (four sides, inch / cm) or Change page size: **Custom size (typed width and height), A1, A2**, A3, A4, A5, **A6**, Letter, Legal, **Ledger**, Tabloid, **Executive**. Click pages to change only those. **Each page is labelled with its size now and after** | Page size: A3, A4, A5, Letter, Legal, Tabloid. Margins: one value or each side, mm / in. Click pages to change only those. No custom size, 6 papers against 11, no size shown on the pages | **lose** (G-2) | `02-resize-loaded-1280`, `02-resize-loaded-390` |
| 2 | Output, Letter | Scaled to fit and centred on five pages. **On the turned page the content is 26 pt off centre both ways** (left gap 138 pt, right 67). Links moved with the content, 6 bookmarks; syntax clean | The same five pages match the reference to the point. **The turned page is centred** (112 / 93 pt). Links moved with the content, 6 bookmarks, metadata kept; syntax clean. Margins 10 mm, per-side, inches, A3, A5 on two picked pages and the default A4 all measure right; sides are the reader's on the turned page | win | `10-resize-output-letter` |
| 3 | Speed | Options 0.52 s after the file; click → Download 1.57 s: about 2.1 s | File chosen → Download, median of 3: **1.85 s** at 1280 (1.54, 1.86, 1.85), 1.79 s at 390 | tie (G-7) | |
| 4 | Steps | Choose file, Change page size, pick a size, Resize PDF, Download: 5 | Choose file, pick a size, Resize, Download: 4 | win | |
| 5 | Privacy | Uploads the file, then posts a task | 0 non-GET requests | win | `ref/resize-pdf-netlog-*.json` |
| 6 | Limits and errors | As Crop. Not run | A margin that is empty or negative: "Enter a margin", button waits. File errors as Crop | win | `shots/resize-bad-1280-bad` |
| 7 | Phone, 390 | No sideways scroll with a file loaded; Resize PDF at y=604 | No sideways scroll; options and Resize on the bottom bar; the per-side sheet fits | tie | `02-resize-loaded-390` |
| 8 | Lighthouse / axe | not run | Performance 100 / 99 / 96, accessibility 100, best practices 100. axe: 0 violations in 6 states | pass (tie) | `lh/resize-pdf-*.json` |

## Key checks: Flip

No reference task was booked for Flip; its options come from one page load with the file chosen.

| # | Check | Reference | BerryPDF | Result | Captures |
|---|---|---|---|---|---|
| 1 | Options | Horizontally / Vertically, one choice for the whole file, no page view | Left to right / Top to bottom; the pages on screen show the mirror at once; click pages to flip only those | win | `02-flip-loaded-1280` |
| 2 | Output | not run | Every marker lands at its mirror position on all six pages, both directions; on the turned page the direction is the reader's. Links move with the content. Two picked pages: the other four unchanged. Text still text (311 characters a page), 6 bookmarks, metadata kept; syntax clean. Same bytes in all 6 runs | not compared; correct on our side | `shots/flip-pick-1280-pick` |
| 3 | Speed | Options 0.59 s after the file; run not timed | File chosen → Download, median of 3: 2.09 s at 1280 (1.60, 2.14, 2.09), 2.01 s at 390 | tie (not measured on the reference) | |
| 4 | Steps | Choose file, Flip PDF, Download: 3 | Choose file, Flip, Download: 3 | tie | |
| 5 | Privacy | Uploads the file on choosing it | 0 non-GET requests | win | `ref/flip-pdf-netlog-load.json` |
| 6 | Limits and errors | As Crop. Not run | No limits hit; file errors as Crop | win | |
| 7 | Phone, 390 | No sideways scroll; Flip PDF at y=402 | No sideways scroll; direction and Flip on the bottom bar; pages can be picked by touch | win | `02-flip-loaded-390` |
| 8 | Lighthouse / axe | not run | Performance 99 / 98 / 98, accessibility 100, best practices 100. axe: 0 violations in 6 states | pass (tie) | `lh/flip-pdf-*.json` |

## Key checks: N-up

| # | Check | Reference | BerryPDF | Result | Captures |
|---|---|---|---|---|---|
| 1 | Options | Style tiles (2-up, 4-up, 8-up, each also vertical). Pages per sheet 2 / 4 / 8 / 16 / **32**. Horizontal / Vertical order. Preserve original page size. Right to left | Pages per sheet 2 / 4 / 8 / 16. Keep the paper size. Fill down, then across. Start from the right. The status shows pages and sheets. No 32 | **lose** (G-3), by one value | `02-nup-loaded-1280` |
| 2 | Output, 4 per sheet | 2 sheets, 1190.6 × 1683.8 pt. Cells take the first page's size and pages are not fitted: **the landscape page runs off the sheet and is cut, and the turned page overlaps it**. Web links kept, some listed twice (4 syntax warnings); in-file links kept but all point at sheet 1; bookmarks dropped | 2 sheets of the same size. **Every page is fitted inside its cell**, the turned page placed as the reader saw it. Web links kept and moved with their page; in-file links and bookmarks dropped (the FAQ says so). Text still text. Syntax clean. 2, 8 and 16 per sheet, Keep the paper size, Fill down and Start from the right all place pages in the right order | win | `10-nup-output-4up` |
| 3 | Speed | Options 0.36 s after the file; click → Download 1.36 s: about 1.7 s | File chosen → Download, median of 3: **1.66 s** at 1280 (1.52, 1.66, 1.80), 1.63 s at 390 | tie (G-7) | |
| 4 | Steps | Choose file, 4-up tile, N-up PDF, Download: 4 | Choose file, 4, Arrange pages, Download: 4 | tie | |
| 5 | Privacy | Uploads the file, then posts a task | 0 non-GET requests | win | `ref/n-up-pdf-netlog-*.json` |
| 6 | Limits and errors | As Crop. Not run | Locked file: password prompt. Others as Crop | win | `shots/err-nup-locked-err` |
| 7 | Phone, 390 | No sideways scroll. With More options open N-up PDF is at y=978, below the fold | No sideways scroll; choices and Arrange pages on the bottom bar; the More options sheet fits | win | `02-nup-loaded-390` |
| 8 | Lighthouse / axe | not run | Performance 99 / 100 / 99, accessibility 100, best practices 100. axe: 0 violations in 8 states | pass (tie) | `lh/n-up-pdf-*.json` |

## Real use on staging

57 runs, `shape.pdf` unless noted. No page error, no console error and no non-GET request in any run.

| Tool | Settings | Width | Out | Notes |
|---|---|---|---|---|
| Crop | default | 1280, 390 | 8,460 B | Same bytes in all 6 runs |
| Crop | Same crop off | 1280, 390 | 8,494 B | Each page trimmed on its own; same bytes at both widths |
| Crop | Choose area, box as offered | 1280 | 8,412 B | 10% in from every side, scaled to each page size |
| Crop | Choose area, Fit to content | 1280, 390 | 8,506 B | Box is page 1's content; cuts into pages 2 and 5 (G-9) |
| Crop | Choose area, box moved left and narrowed by keyboard | 1280 | 8,286 B | Reader's left 65% kept on every page, the turned one included |
| Crop | `blank.pdf` | 1280 | none | "No white margins to trim", button waits |
| Resize | Letter | 1280, 390 | 10,172 B | Same bytes in all 6 runs |
| Resize | A4 (default), A3 | 1280 | 10,309 / 10,379 B | Letter page scaled and centred |
| Resize | Margins 10 mm; 1 in; top 20 and left 5 with the rest 10 | 1280, 390 | 8,540 / 7,944 / 8,552 B | Page grows by exactly the typed amounts; content keeps its size |
| Resize | A5 on pages 2 and 3 | 1280 | 8,725 B | Only those two changed; the turned one reads as landscape A5 |
| Flip | Left to right; Top to bottom | 1280, 390 | 9,633 / 9,632 B | |
| Flip | Pages 1 and 3; page 2 top to bottom | 1280, 390 | 8,494 / 8,197 B | Others untouched |
| N-up | 4 | 1280, 390 | 8,997 B | Bytes differ run to run (G-6) |
| N-up | 2; 4 with Keep the paper size | 1280 | 9,303 / 9,003 B | 3 sheets; 2 A4 sheets |
| N-up | `plain8.pdf`: 4, 4 down, 4 from the right, 8, 16 | 1280, 390 | 11.4–11.7 kB | Order right in each; 8 and 16 give one sheet |
| any | `not-a-pdf.txt`, `broken.pdf`, `locked.pdf` | 1280, 390 | none | Named and skipped; named with Repair PDF; password prompt |

First-screen fit, all four tools at 1366×657, 1280×632, 1536×730, 1920×969 and 390×664: the main button is in view on load, with a file in, after scrolling 900 px and on the result. The pages area gets 89–97% of the width and 66–78% of the height on desktop, 84% of the height at 390. No sideways scroll anywhere.

## Lighthouse, axe, SEO

- Lighthouse mobile, 3 runs a page: performance 96–100 (LCP 1.4–2.2 s, TBT 60–210 ms, CLS 0, FCP 1.3–1.4 s). Accessibility 100 and best practices 100 on all 12 runs.
- axe: 0 violations on landing, loaded, More options, the area dialog and result, at 1280 and 390, on all four tools (30 states).
- Lab values only; no field data exists yet.
- SEO: Lighthouse SEO 66 from one failed audit, `is-crawlable`: staging sends `x-robots-tag: noindex, nofollow` and `robots.txt` disallows all, which is right for staging. Each page has a unique title, a description, one h1, a canonical to `https://www.berrypdf.com/<slug>`, `index, follow`, JSON-LD (WebApplication, BreadcrumbList, HowTo, FAQPage), 5–6 FAQ answers, and is in the sitemap. The guide starts at y=692, below the first screen. Two findings: G-4 and G-5. Re-check on the public URL.

## Gaps

- **G-1 (Crop, check 1, blocks).** The reference lets a user set a different crop box on different pages by hand, and type exact crop margins; both free. We offer one hand-drawn box for all pages and no typed values. A file whose pages need different crops, where auto trim cannot find them (scans, pages with marks in the margin), can be done there and not here. Add a per-page box in the area dialog (it already steps through pages) and number fields for the box, or get a written owner waiver. Basis: the reference's own guide ("Crop PDF pages separately", "Specify precise crop margins in inches") and its form fields; I did not open that mode live.
- **G-2 (Resize, check 1, blocks).** The reference has a typed custom size and A1, A2, A6, Ledger and Executive; we have six papers and no custom size. It also labels every page with its size now and after. Add custom width and height (mm / in), the missing papers, and the size under each tile; or get a waiver.
- **G-3 (N-up, check 1, blocks, the smallest of the three).** The reference offers 32 per sheet; we stop at 16. Add 32, or get a waiver.
- **G-4 (Resize, SEO, wording).** The meta description says "Resize PDF pages to A4, Letter **or any size**". That is not true today. Fixing G-2 makes it true; otherwise change the line.
- **G-5 (all four, SEO).** `og:image` on each tool page is the site-wide `https://www.berrypdf.com/opengraph-image` with the alt "BerryPDF: free, private PDF tools". A per-tool image exists and answers 200 at `/<slug>/opengraph-image` but the page does not point to it.
- **G-6 (N-up, output).** N-up writes a new CreationDate and ModDate and sets Producer and Creator to `pdf-lib (https://github.com/Hopding/pdf-lib)`. The other three tools and the reference keep the file's creation date and creator. Keep them, and the output will also be the same bytes on every run.
- **G-7 (all four, speed, does not block).** On an 8 kB file we are not faster than the reference: 1.6–2.1 s from file to Download against about 1.7–2.1 s. The button takes 1.0–1.5 s to become usable after the file is chosen (the reference shows its options in 0.36–0.59 s), and a click made the moment it is usable takes 0.6–1.1 s against 0.5 s after a pause. Find what the first second is spent on. Large files were not timed on either side.
- **G-8 (Crop, Resize, Flip, output size, minor).** Outputs are larger than the input and than the reference's: Resize 10,172 B against 5,245 B from a 7,654 B file; Crop 8,460 against 7,190; Flip 9,633. Resize leaves some streams unpacked. Small here; worth checking on a long text file.
- **G-9 (Crop, behaviour).** Fit to content fits the page on show, and the box then applies to every page: fitted on page 1 it cut the top of page 2 and the frame of page 5. The tiles do show it. When one box is used for all pages, fit to the content of all of them, or say which pages lose content.
- **G-10 (Crop, spec wording).** AC-1024 says Same crop gives every page of a file one size. On a file with mixed page sizes we give one size per page size (three here). That is the sensible result and the reference also ends up with three; the spec should say so.
- **G-11 (Crop, wording, minor).** With trim marks on show the tile's label still reads "Page 1 of 6, no change". "Enter a margin" for a negative margin could say that a margin cannot be negative.
- **G-12 (coverage).** Not compared on the reference: Flip output, Crop's run time, its preview crop mode, its other Crop and N-up settings, margins in Resize, and any error or limit state (limits are from its own page text). Same-size files were not sent to the reference, so the output wins rest on the mixed file. At 390 the reference's Resize and N-up landings reported a 600 px wide page straight after I narrowed the window; I did not count it, as it may come from the resize.
