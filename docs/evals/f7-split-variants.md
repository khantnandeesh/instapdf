# Key checks: F7 Split by bookmarks, by size, by text, in half

## Run 3 (29 Nov 2026, re-check of failures)

**Verdict: PASS for the item re-checked.** G-13 is closed: a box drawn by hand around text that is seen on the page now reads that text and splits by it, at 1280×632, 1280×720 and 390×664, by mouse and by touch. G-13 was the only thing Split by text lost in run 2, so it moves to PASS. Bookmarks, size and in half were not re-run on this build; their run 2 results stand.

| Item | Run 3 | Numbers |
|---|---|---|
| G-13 By text: hand-drawn box, 1280×632 | **PASS** | box around "Sheet 1 of 10" reads "Sheet 1 of 10"; 10 files, one page each (run 2: "No text in the box on this page", button waits) |
| G-13 By text: hand-drawn box, 1280×720 | **PASS** | same: 10 files |
| G-13 By text: hand-drawn box, 390×664 | **PASS** | same by mouse and by touch: 10 files each |
| Dialog stays on screen on a phone with the page scrolled | **PASS** | 390×664, page scrolled 570, 1,749 and 3,497 px (the end): dialog 20–370 × 34–630 px, Close and Done on screen and on top every time |

- Run: 2026-11-29, about 00:50–01:15 UTC, by parity-evaluator. Scope: only what failed in run 2 (G-13), plus the phone dialog check.
- Candidate: staging, `/api/health` reported `73294127408a36f368043bfcb43f40cb9897ed50` at the start and at the end.
- Reference: **no request sent, 0 tasks**. Nothing in this item needs the reference: the test is whether a box drawn on our own screen reads the text under it.
- Independent: read the run 1 and run 2 notes only. No source code, no builder notes.
- Harness: Playwright (headless Chromium, scale 1; 390×664 as a touch phone). Outputs checked with pikepdf and pypdfium2. 5 runs with an output, all with 0 non-GET requests, 0 page errors, 0 console errors.
- Evidence (not in git): `/mnt/project-files/evals-cache/f7-split-variants/run3/` (captures, outputs, logs, `scripts/`). Test file: `text.pdf`.

What the dialog looks like now: the page picture fills its frame at all three sizes (frame = picture = 232 × 329 px at 1280×632, 265 × 374 at 1280×720, 244 × 345 at 390×664; in run 2 the frame was 332 px, or 302 px on the phone, around a narrower picture).

Method: open `/split-pdf-by-text`, add `text.pdf`, Choose text area, then drag boxes over stated fractions of the page picture. Where the text really is on page 1 (from the file, with pypdfium2): "Sheet 1 of 10" at 74.9–84.7% across, 8.4–9.3% down; the eight body rows at 12.3–39.4% across, 22.8–34.9% down; row 3 at 26.0–27.1% down. Each box below was started outside the box already on show, so it is a new box, not a move.

| Box drawn (left–right × top–bottom) | What is there | 1280×632 | 1280×720 | 390×664 mouse | 390×664 touch |
|---|---|---|---|---|---|
| 50–70% × 50–60% | nothing | "No text in the box on this page" | same | same | same |
| 5–45% × 20–36% | the eight body rows | all eight rows, "P1 row 1: crates 100, baskets 10." to "P1 row 8: crates 107, baskets 17." | same | same | same |
| 72–89% × 5.5–11.5%, drawn right to left (the run 2 box) | "Sheet 1 of 10" | "Sheet 1 of 10"; next page "Sheet 2 of 10" | same | same | same |
| then Done, Split | | "10 pages · 10 files"; zip of 10 files, 12,494 B | 10 files, 12,493 B | 10 files, 12,493 B | 10 files, 12,494 B |

- Every zip holds `Sheet 1 of 10.pdf` to `Sheet 10 of 10.pdf`, one page each, each holding the sheet its name says, all syntax clean.
- Tighter boxes (1280×632 and 390×664, same result at both): 10–42% × 25.8–27.3%, a box one row high, reads only "P1 row 3: crates 102, baskets 12."; 76–84% × 7.5–10%, a box inside the words "Sheet 1 of 10", still reads them.
- Drawn with the page behind scrolled 1,749 px at 390×664: reads "Sheet 1 of 10", 10 files.
- Phone dialog: at 390×664 I scrolled the page by two finger swipes (570 px), to the middle and to the very end, then tapped "Change text area" on the bottom bar. Each time the dialog sat at 20–370 × 34–630 px inside the 390 × 664 window, with Close at 322–356 × 48–82 and Done at 279–346 × 572–610, both hit by a tap at their centre. Swiping up and down with the dialog open does not move the page behind it or the dialog. No sideways scroll.

Seen in passing (none loses a check):

- **G-16 (By text and Crop, dialog, minor).** Close (the ×) and Escape keep whatever was drawn, the same as Done (drawn "Sheet 1 of 10", pressed Close or Escape: "10 pages · 10 files"). There is no way to leave the dialog and throw a slip of the finger away, and on a phone a swipe that starts on the box or its handle moves or stretches it. Either make Close and Escape discard, or add an Undo or Reset in the dialog.
- **G-17 (By text, minor).** A box that covers less than half of a line reads nothing: 80–95% × 6–12% covers the right half of "Sheet 1 of 10" (74.9–84.7%) and says "No text in the box on this page", while the wider "Sheet 10 of 10" on the last page is read, so the tool offers "10 pages · 2 files". The rule looks like "the middle of the line must be in the box". It is a fair rule, but the line under the page only speaks for the page on show; saying how many pages have text in the box would show the surprise before the split.
- **G-18 (By text, phone wording, minor).** At 390 the line under the page cuts off after about 14 characters ("Text here: Grower: Maple F…"), so two values that differ only at the end look the same. Let it wrap to two lines.

Still open from earlier runs and not re-tested: G-5, G-6, G-8, G-9, G-10, G-12, G-14, G-15.

---

## Run 2 (2026-11-28): re-check of the lost checks

**Verdict: FAIL.** Split by bookmarks, Split in half and Split by size pass. Split by text has its "Text starts with" filter, but a box drawn by hand in its text-area dialog reads the wrong part of the page at 1280×632, 1366×657 and 390×664 (G-13).

| Tool | Run 2 verdict | Lost |
|---|---|---|
| Split by bookmarks | **PASS** | none |
| Split by size | **PASS** | none |
| Split in half | **PASS** | none |
| Split by text | **FAIL** | G-13: a hand-drawn text box is misread (G-4's option itself is in) |

- Run: 2026-11-28, 22:50–23:14 UTC, by parity-evaluator. Lean re-check (workflow step 5): only the run 1 gaps, plus one look that each page works end to end.
- Candidate: staging, `/api/health` reported `b2736849ce65f12a5696207c318cb1335ed3146d` at the start and at the end.
- Reference: **no request sent, 0 tasks**. Compared against the run 1 cache (`ref/`, captured 20:03–20:04 UTC).
- Independent: read the spec, `workflow.md`, `mission.md` and the run 1 note. No source code, no builder notes.
- Harness: Playwright (headless Chromium, scale 1), 1280×632 and 390×664; the text dialog also at 1366×657 and 1280×900. Outputs checked with pikepdf and pypdfium2. 13 runs with an output, all with 0 non-GET requests, 0 page errors, 0 console errors.
- Evidence (not in git): `/mnt/project-files/evals-cache/f7-split-variants/run2/` (captures, outputs, `scripts/`).

| Gap | Result | Evidence |
|---|---|---|
| G-1 Bookmarks: next page at the end of each file | **closed** | More options, "Overlap one page between files", `outline.pdf` level 2: 7 files holding source pages 1–2, 2–4, 4–6, 6–8, 8–10, 10–11, 11–12 (last file unchanged); level 1 at 390: 1–2, 2–6, 6–10, 10–12. Off: 1, 2–3, 4–5, 6–7, 8–9, 10, 11–12 as in run 1. Syntax clean |
| G-11 Bookmarks: files numbered | **closed** | `01 outline-1-2.pdf`, `02 Apples red.pdf` … `07 Plums pale.pdf` |
| G-2 In half: a cut line that moves | **closed** | More options, "Cut line" slider, 20–80. `half.pdf` at 30%: every tile shows the dashed line at 30.0% of its width and the output pages are 357 and 833 pt wide (30 / 70 of 1190.6), the turned spread included. 65% at 390: 774 / 417. Top / bottom at 70% on `outline.pdf`: 589 / 253 pt high. The line is not dragged on the page itself (the spec says so); the slider and the live line on every tile do the job |
| G-3 In half: single pages stay whole | **closed** | `mixed.pdf`, nothing picked: status "2 of 3 pages", button "Split 2 pages in half", no line on the cover, output 5 pages with the cover whole. "Leave single pages whole" off: "All 3 pages", 6 pages. Cover picked: "Split 1 page in half", only it is cut. Top / bottom at 40%: only the cover is cut (337 / 505 pt), the spreads stay whole |
| G-4 By text: "Text starts with" | **closed** | `text.pdf`, offered box on the heading: `Grower` gives 4 files as before; `grower: p` gives 2 files (1–6, 7–10 "Grower Pine Yard"); `Grower: Oak` gives 1–3 and 4–10; `GROWER: PINE` at 390 (field in More options) gives 1–6 and 7–10; `zzz` or `Oak`: "No text there starts with that", button waits |
| G-7 Size: 10 KB wording | **closed at 1280** | 10 KB typed: status "At least 20 KB", button waits. At 390 the button waits but no words are on screen (G-14) |
| G-5, G-6 (no decimals in size), G-9, G-10 | still open, not re-tested | |
| G-8 `og:image`, G-12 coverage | still open, not re-tested | |

New in run 2:

- **G-13 (By text, blocks; same fault as F8 G-13).** In the "Where does the text change?" dialog the page picture is narrower than its frame when the window is short (232 of 332 px at 1280×632, 242 at 1366×657, 244 of 302 at 390×664), but a drawn box is read against the frame. Steps: 1280×632, open `/split-pdf-by-text`, add `text.pdf`, Choose text area, drag a box around "Sheet 1 of 10" where it is seen at the top right of the page, starting from its right. The line under the page says "No text in the box on this page"; Done gives "No text in that area" and the button waits. The same drag at 1280×900, where the picture fills the frame, reads "Sheet 1 of 10" and gives 10 files. The offered box still works because it is placed the same wrong way it is read. The run 1 capture `shots/tx-edge-6-mouse-sheet.png` shows a box on empty space reading "Sheet 1 of 10"; I missed it then. Fix once in the shared dialog, then re-run this at 1280×632, 1366×657 and 390×664.
- **G-14 (Size and By text, phone wording, minor).** At 390 the status line is not on screen (1 px, for screen readers only), so "At least 20 KB" and "No text there starts with that" are never seen; the button just stays faded. Show the reason on the bottom bar when the button waits.
- **G-15 (Bookmarks, minor).** With Overlap on, the page tiles still label a shared page with one part only ("2 · Part 2"); the files list in More options does show "1-2" and "2-4".
- Layout and result screen: all four pages have their options in the top row and More options, no side panel, no sideways scroll at 1280 or 390, and the result screen's preview shows the output (first file, with a file stepper for zips).

To pass: fix G-13.

---

## Run 1 (2026-11-28)

**Verdict: FAIL.** Split by size passes. Split by bookmarks, Split in half and Split by text each lose one check, the same one: (1) options. The reference offers free options we do not have (bookmarks: include the next page at the end of each file; in half: a cut line the user can drag, and automatic detection of pages to leave whole; by text: a "text starts with" filter). The spec lists the cut line and the text filter under "Not yet" and no owner waiver is on record. Everything else is won or tied. Our output matched the reference page for page on size and in half, and was better on bookmarks, where the reference dropped the page before the first bookmark.

| Tool | Verdict | Checks | Lost |
|---|---|---|---|
| Split by bookmarks | **FAIL** | 4 win, 3 tie, 1 lose | 1 options (G-1) |
| Split by size | **PASS** | 4 win, 4 tie | none |
| Split in half | **FAIL** | 3 win, 4 tie, 1 lose | 1 options (G-2, G-3) |
| Split by text | **FAIL** | 3 win, 2 tie, 1 lose, 2 not compared (output, speed: no reference task) | 1 options (G-4) |

- Run: 2026-11-28, 20:01–20:32 UTC, by parity-evaluator. Lean key checks (workflow step 5), not an every-AC run.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app (`/split-pdf-by-bookmarks`, `/split-pdf-by-size`, `/split-pdf-by-text`, `/split-pdf-in-half`). `/api/health` reported `e6537783e29cb791c4fd44da8dbbe80f426cbdfe` at the start and at the end.
- Reference: its split by bookmarks, by size, in half and by text pages. **3 tasks used, at 20:03:02, 20:03:36 and 20:04:02 UTC** (bookmarks, size, in half; none for by text), all inside the booked 20:02–20:55 window. 4 page loads, one per tool. On the by-text page no file was chosen: its options come from the page and its form fields only. Only made-up files were sent.
- Independent: I read the spec, `workflow.md` (key checks), `mission.md` and the F8 eval for format. No source code, no builder notes.
- Harness: Playwright (headless Chromium), 1280×632 and 390×664; first-screen fit also at 1366×657, 1536×730 and 1920×969; Lighthouse 12.8.2 (mobile); axe-core injected. Outputs checked with pikepdf (boxes, links, bookmarks, metadata, syntax check) and pypdfium2 (text, renders).
- Evidence (not in git): `/mnt/project-files/evals-cache/f7-split-variants/` (`files/`, `ref/`, `out/`, `shots/`, `lh/`, `scripts/`). Side by side, reference left: `/mnt/project-files/comparisons/f7-split-variants/`. Notes and hashes: `docs/evals/cache/f7-split-variants/manifest.json`.

## Test files (all made up)

| File | Size | What it is |
|---|---|---|
| `outline.pdf` | 9,291 B | 12 A4 pages. Page 1 is a cover with no bookmark. Level 1: Apples red (p2), Pears soft (p6), Plums dark (p10). Level 2: six bookmarks at p2, 4, 6, 8, 10, 11 |
| `outline2.pdf` | 2.6 kB | 12 pages, level-1 titles with characters a file name cannot hold (`Pears / Quinces: "late" & early?`), level 2 with mixed case. Ours only |
| `text.pdf` | 7,224 B | 10 pages. A heading "Grower: …" that repeats and changes (Maple Farm p1–3, Oak Mill p4–5, none on p6, Pine Yard p7–9, Maple Farm again p10), and "Sheet n of 10" on every page |
| `size.pdf` | 1,842,226 B | 16 pages, one image each of 38–118 kB; page 9 alone is 701 kB |
| `half.pdf` | 201,274 B | 5 A3 landscape spreads with LEFT n / RIGHT n text, a link on each side and a bookmark each; spread 4 is a turned sheet (`/Rotate 270`, reads upside down: my mistake, both products saw the same page); spread 5 has an image across the fold |
| `mixed.pdf` | 1.6 kB | An A4 portrait cover followed by two A3 landscape spreads. Ours only |
| `nobookmarks.pdf`, `locked.pdf`, `broken.pdf`, `not-a-pdf.txt` | | No outline; an open password; a damaged file; a wrong-type file |

## Pass bar

| Gate | Bar | Result | OK |
|---|---|---|---|
| Key checks | none lost | Bookmarks, In half, By text: **1 lose each (options)**. By size: none | **no** |
| Real use on staging | works end to end | 60 runs, 4 tools, both widths, every option, 4 error files | yes |
| Lighthouse performance, mobile | ≥ 90 | Medians: bookmarks 94 (7 runs), size 96 (3), text 94.5 (8), in half 97.5 (8). Three single runs fell below 90 while the machine was busy (G-9) | yes, on medians |
| axe critical | none | 0 violations of any level in 32 states | yes |

## Reference tasks

| # | Time (UTC) | Tool, settings | File chosen → options shown | Click → Download shown | Outcome |
|---|---|---|---|---|---|
| 1 | 20:03:02 | By bookmarks, level 2, other defaults, `outline.pdf` | 0.45–0.71 s | 1.95 s | Zip of 6 files, 11,338 B, **11 of 12 pages**: the cover is not in any file |
| 2 | 20:03:36 | By size, 500 KB, `size.pdf` | 0.87 s | 1.44 s | Zip of 5 files, 1,849,695 B: pages 1–6, 7–8, 9, 10–15, 16 |
| 3 | 20:04:02 | In half, defaults (vertical, detect pages to exclude on), `half.pdf` | 0.39 s (preview settled at 1.23 s) | 1.44 s | One file, 200,277 B, 10 pages |

Each file choice sent `POST /api/files/upload-check` and `POST /api/files/upload`; each run sent `POST /api/tasks`. The download itself took a further 0.40–0.60 s.

## Key checks: Split by bookmarks

| # | Check | Reference | BerryPDF | Result | Captures |
|---|---|---|---|---|---|
| 1 | Options | Bookmark level (1 / 2), with the matching titles listed; Contains text; **Include extra page at the end** ("Missing paragraphs at the end"); result name pattern | Level with a count (`Level 1 · 3 bookmarks`); Title contains; the pages show every cut and any cut can be added or removed by hand; each file can be renamed; name pattern with `{name} {pages} {n} {first} {last} {date}`; Remove bookmarks. **No way to put the next page at the end of each file**: a page can only be in one file | **lose** (G-1) | `02-bookmarks-loaded-1280`, `02-bookmarks-loaded-390` |
| 2 | Output, level 2 | 6 files, 11 pages: **page 1, before the first bookmark, is lost**. Names `1_Apples red.pdf` … `6_Plums pale.pdf`. Text is text, syntax clean, 1.4–1.8 kB each. The zip is named with a random code | 7 files, 12 pages: `outline-1.pdf` holds the cover, then `Apples red.pdf` … `Plums pale.pdf`. Same pages in each as the reference, text identical, bookmarks kept for the pages in each file, creation date and author kept, syntax clean, 1.1–1.5 kB each. Zip `outline-split.zip`. Level 1: 4 files. Filter `pEARs` at level 2: 3 files, split only at the two Pears bookmarks. A title with `/ : " ?` gives `Pears Quinces late & early.pdf`. A mark added and one removed by hand both show in the result | win | `10-bookmarks-output-first-file`, `shots/bm-filter-1280-filter`, `shots/bm-mark-1280-mark` |
| 3 | Speed | About 2.4–2.7 s from file to Download shown, plus 0.44 s to fetch it | File chosen → Download, median of 3: **2.09 s** at 1280 (1.93, 2.12, 2.09), 1.84 s at 390 | tie | |
| 4 | Steps | Choose file, level, Split by bookmarks, Download: 4 | Choose file, level, Split into 7 files, Download: 4 | tie | |
| 5 | Privacy | Uploads the file, then posts a task | 0 non-GET requests and no request to another origin. CSP `connect-src 'self'`. "Done on this device. Never uploaded." | win | `ref/split-pdf-by-outline-netlog-*.json` |
| 6 | Limits and errors | Its page states 200 pages or 50 MB and 3 tasks an hour. Error states not run | 20 files, 100 MB each. No bookmarks: "This PDF has no bookmarks", button waits. `.txt`: named and skipped. Damaged file: named, with a Repair PDF link. Locked file: "Waiting for a password" | win | `shots/bm-none-1280-none`, `shots/err-bm-*` |
| 7 | Phone, 390 | No sideways scroll. Split by bookmarks is at y=713 with More options open, below the 664 fold | No sideways scroll in any state. Level and Split on a bottom bar (y=602–650); Title contains moves into More options | win | `02-bookmarks-loaded-390`, `03-bookmarks-result-390` |
| 8 | Lighthouse / axe | not run | Performance 93, 97, 92, 93, 94, 95, 95; accessibility 100, best practices 100. axe: 0 violations in 8 states | pass (tie) | `lh/split-pdf-by-bookmarks-*.json` |

## Key checks: Split by size

| # | Check | Reference | BerryPDF | Result | Captures |
|---|---|---|---|---|---|
| 1 | Options | One number (decimals allowed, 1.5 offered) and MB / KB | One number with a stepper (whole numbers, from 20 KB) and MB / KB. The same sizes can be reached: 1.5 MB is 1536 KB (G-6) | tie | `02-size-loaded-1280` |
| 2 | Output, 500 KB | 5 files: pages 1–6, 7–8, 9, 10–15, 16 (464,800 / 147,515 / 720,539 / 437,145 / 78,824 B). The 720 kB file is over the limit and the result does not say so. Names `1_size.pdf` … | **The same five page groups**, each file 0.7–3 kB smaller (461,870 / 146,367 / 719,830 / 434,216 / 78,114 B). The result says "Page 9 of size.pdf is over the limit alone, so its file is too." Names `size-1-6.pdf` … Text is text, syntax clean. 200 KB: 8 files, all under except page 9. 1 MB: 3 files. 10 MB: one file, name kept, "already under the limit, so it stays one file" | win | `03-size-result-1280`, `shots/sz-def-1280-def` |
| 3 | Speed | About 2.3 s from file to Download shown, plus 0.60 s to fetch 1.8 MB | File chosen → Download, median of 3: **1.75 s** at 1280 (1.68, 1.78, 1.75), 1.77 s at 390 | tie (0.5 s ahead on one reference run; not enough to call) | |
| 4 | Steps | Choose file, type size, unit, Split, Download: 5 | Choose file, type size, unit, Split PDF, Download: 5 | tie | |
| 5 | Privacy | Uploads the 1.8 MB file, then posts a task | 0 non-GET requests | win | `ref/split-pdf-by-size-netlog-*.json` |
| 6 | Limits and errors | 200 pages or 50 MB, 3 tasks an hour (its page). Not run | 1.5: "Use a whole number, at least 20 KB", button waits. 10 KB: button waits, but the only words are "Enter a size" (G-7). Locked file: password prompt | win | `shots/sz-baddec-1280-dec`, `shots/sz-bad10-1280b-bad` |
| 7 | Phone, 390 | No sideways scroll; Split PDF by size at y=432, in view | No sideways scroll; size, unit and Split PDF on the bottom bar | tie | `02-size-loaded-390` |
| 8 | Lighthouse / axe | not run | Performance 96, 96, 98; accessibility 100, best practices 100. axe: 0 violations in 6 states | pass (tie) | `lh/split-pdf-by-size-*.json` |

## Key checks: Split in half

| # | Check | Reference | BerryPDF | Result | Captures |
|---|---|---|---|---|---|
| 1 | Options | Split vertically / horizontally; **a large preview with a middle line the user drags to set where the cut falls**; **Automatically detect pages to exclude** (on by default); Re-paginate from booklet scan; Right to left document | Auto / Left / right / Top / bottom; click pages to cut only those; Right page first; Booklet scan. Every tile shows its cut line. **The cut is always the exact middle, and nothing is left whole unless the user picks pages**: on `mixed.pdf` Auto cut the portrait cover into a top and a bottom half | **lose** (G-2, G-3) | `02-half-loaded-1280`, `shots/hf-mixed-1280-mixed` |
| 2 | Output, defaults | 10 pages of 595 × 842 pt in the order left, right. 8 links, each on its own half; 5 bookmarks; 200,277 B from 201,274 B. Producer and ModDate rewritten. Each half still carries the whole spread's text (420 characters on every page) | **Same pages, same order, same picture** (rendered side by side). 8 links on the right halves, 5 bookmarks, 202,995 B: the file does not double. Producer and dates kept. Also 420 characters a page (G-5). Top / bottom: 10 pages of 1191 × 421. Right page first: halves swapped. Booklet: R1 L2 R3 L4 R5 L5 R4 L3 R2 L1, the right reading order. Pages 1 and 3 picked: 7 pages, the other three whole and in place. Same bytes in 6 runs | tie | `10-half-output-pages-1-2-7-8-9-10` |
| 3 | Speed | About 1.8–2.7 s from file to Download shown, plus 0.40 s to fetch it | File chosen → Download, median of 3: **2.08 s** at 1280 (1.56, 2.08, 2.14), 2.17 s at 390. A click made the instant the button is usable takes 1.0–1.2 s; after a pause, 0.5 s (G-10) | tie | |
| 4 | Steps | Choose file, Split, Download: 3 | Choose file, Split 5 pages in half, Download: 3 | tie | |
| 5 | Privacy | Uploads the file, then posts a task | 0 non-GET requests | win | `ref/split-pdf-down-the-middle-netlog-*.json` |
| 6 | Limits and errors | 200 pages or 50 MB, 3 tasks an hour. Not run | No limits hit. Damaged file: named, with Repair PDF | win | `shots/hf-broken-1280-err` |
| 7 | Phone, 390 | With the file in, the page is 906 px wide and scrolls sideways (measured after narrowing the same session, so treat with care); Split at y=604 | No sideways scroll; direction and Split on the bottom bar; pages can be picked by touch; More options sheet fits | win | `02-half-loaded-390` |
| 8 | Lighthouse / axe | not run | Performance 78, 98, 98, 99, 98, 95, 97, 96 (the 78 came with TBT 980 ms while the machine was busy); accessibility 100, best practices 100. axe: 0 violations in 8 states | pass (tie) | `lh/split-pdf-in-half-*.json` |

## Key checks: Split by text

No reference task was booked for this tool and no file was chosen on its page. The reference column is its page text and form fields only.

| # | Check | Reference | BerryPDF | Result | Captures |
|---|---|---|---|---|---|
| 1 | Options | An area picked on the page (`area[x,y,width,height]`); **Text should start with (optional)**, with the examples "Address:" and "Reference number:"; result name pattern with the text in it | Choose text area: a box is offered already on the first text of the page, moved by mouse, touch or keyboard; the line under the page says what the box catches on any page; the pages show the cuts before the run and any cut can be changed by hand; files named after the text; name pattern; Remove bookmarks. **No "starts with" filter** | **lose** (G-4) | `02-text-loaded-1280`, `02-text-loaded-390` |
| 2 | Output | not run | Heading box on `text.pdf`: 4 files, 3 + 3 + 3 + 1 pages: `Grower Maple Farm.pdf`, `Grower Oak Mill.pdf` (keeps page 6, which has no heading), `Grower Pine Yard.pdf`, `Grower Maple Farm (2).pdf`. Box on "Sheet n of 10": 10 files. Text identical to the source, syntax clean | not compared; correct on our side | `03-text-result-1280`, `shots/tx-edge-*` |
| 3 | Speed | not run | Choose text area usable 0.20–0.26 s after the file. Split → Download, median of 3: 0.66 s (0.66, 0.72, 0.63) | not compared | |
| 4 | Steps | Choose file, draw the area, Split PDF by text, Download: 4 (from its page; not run) | Choose file, Choose text area, Done (the offered box was right), Split into 4 files, Download: 5 clicks, no drawing | tie | |
| 5 | Privacy | Its page says files are uploaded and deleted after 2 hours | 0 non-GET requests | win | |
| 6 | Limits and errors | **10 pages** or 50 MB and 3 tasks an hour (its page) | 1,000 pages. No box: "Choose the text area", button waits. Box on empty space: "No text in the box on this page" / "No text in that area", button waits. `.txt` named and skipped | win | `shots/tx-edge-2-keys-down60`, `shots/tx-none-1280-nobox` |
| 7 | Phone, 390 | Landing only: no sideways scroll | No sideways scroll; Choose text area and Split on the bottom bar; the area dialog fits with Done at y=572 | win (landing only on the reference) | `02-text-loaded-390` |
| 8 | Lighthouse / axe | not run | Performance 82, 94, 88, 95, 94, 97, 97, 95 (82 and 88 came with TBT 700 and 470 ms while the machine was busy); accessibility 100, best practices 100. axe: 0 violations in 10 states, the area dialog included | pass (tie) | `lh/split-pdf-by-text-*.json` |

## Real use on staging

60 runs. No page error, no console error and no non-GET request in any run.

| Tool | Settings | Width | Out | Notes |
|---|---|---|---|---|
| Bookmarks | level 2 | 1280, 390 | 7 files, 10.9 kB | Bytes differ run to run by a few (ModDate is the run time) |
| Bookmarks | level 1; level 2 + `pEARs`; a mark added after p3 and the one after p1 removed | 1280 | 4 / 3 / 4 files | Part names follow: `outline-1-3.pdf`, `outline-4-5.pdf` for the hand-made parts |
| Bookmarks | `outline2.pdf` level 1 and 2 | 1280 | 4 / 5 files | Odd characters dropped from names; pages before the first bookmark kept |
| Bookmarks | `nobookmarks.pdf`, `.txt`, damaged, locked | 1280 | none | Each explained; button waits |
| Size | 500 KB | 1280, 390 | 5 files | Same bytes in 3 runs at each width |
| Size | 200 KB; 1 MB; 10 MB (default); 10 MB on a 9 kB file | 1280 | 8 / 3 / 1 / 1 | One file keeps its name and says why |
| Size | 10 KB; 1.5 MB | 1280 | none | Button waits |
| In half | Auto | 1280, 390 | 10 pages | Auto equals Left / right on wide sheets (same bytes) |
| In half | Top / bottom; Right page first; Booklet; pages 1 and 3 only | 1280 | 10 / 10 / 10 / 7 pages | |
| In half | `outline.pdf` (tall pages), `mixed.pdf` | 1280 | 24 / 6 pages | Tall pages are cut top and bottom, the cover included (G-3) |
| Text | offered box | 1280, 390 | 4 files | |
| Text | box moved 60 steps down by keyboard, widened with Shift; a box drawn by mouse on empty space; a box drawn on "Sheet n of 10"; next page in the dialog | 1280 | none / none / 10 files | The caught text updates per page |
| Text | `nobookmarks.pdf` | 1280 | 3 files | Named `Plain sheet 1.pdf` … |

First-screen fit, all four tools at 1366×657, 1280×632, 1536×730, 1920×969 and 390×664: the main button is in view on load, with a file in, after scrolling 900 px and on the result; the area dialog's Done is in view at all five. The pages area gets 89–97% of the width and 66–78% of the height on desktop, 84% of the height at 390. No sideways scroll anywhere.

Spec criteria touched by these runs: AC-900 to 905, 910 to 914, 920 to 926, 928, 940 to 944 behaved as written. Not exercised: AC-927 (form fields and tags; where each bookmark opens), AC-929, AC-930, the box on a turned page (AC-940), and "text that never changes" (AC-944).

## Lighthouse, axe, SEO

- Lighthouse mobile: 26 runs. Performance medians 94–97.5 (LCP 1.4–2.3 s, CLS 0, FCP 1.3 s, TBT 110–300 ms in 23 runs). Accessibility 100 and best practices 100 on all runs. One bookmarks run failed to record and was repeated.
- axe: 0 violations on landing, loaded, More options, the text-area dialog and result, at 1280 and 390, on all four tools (32 states).
- Lab values only; no field data exists yet.
- SEO: Lighthouse SEO 66 from one failed audit, `is-crawlable`: staging sends `x-robots-tag: noindex, nofollow` and `robots.txt` disallows all, which is right for staging. Each page has a unique title (41–50 characters), a description (136–142), one h1, a canonical to `https://www.berrypdf.com/<slug>`, `index, follow`, JSON-LD (WebApplication, BreadcrumbList, HowTo, FAQPage), a three-step guide and 5–6 questions, and is in the sitemap. The guide starts at y=692, below the first screen. One finding: G-8. Re-check on the public URL.

## Gaps

- **G-1 (Bookmarks, check 1, blocks).** The reference has "Include extra page at the end" for chapters whose last paragraphs sit on the next chapter's first page. We cannot put one page in two files. Add a switch in More options that ends each file with the page the next one starts on, or get a written owner waiver.
- **G-2 (In half, check 1, blocks).** The reference lets the user drag the cut line on a large preview; ours always cuts at the exact middle. A scan with an off-centre fold cannot be split cleanly here. The spec lists this as not yet built. Add a draggable cut line (the bigger page view is the natural place), or get a waiver.
- **G-3 (In half, check 1, blocks with G-2).** The reference detects pages to leave whole and has it on by default. Ours cuts every page unless the user picks pages, and picking means clicking every page to cut: on `mixed.pdf`, Auto cut the portrait cover into top and bottom halves. Leave pages whose shape differs from the spreads whole by default (and show it on the tiles), or offer "all except these". I did not see what the reference does with such a file.
- **G-4 (By text, check 1, blocks).** The reference has an optional "Text should start with" filter. We have none; the spec says so. Add the field, or get a waiver. Basis: the reference's page and form fields; no task was run on it.
- **G-5 (In half, output, both products).** Every half page still carries the whole spread's text: copy-all or search on a right-hand page also finds the left-hand text. The reference does the same, so it is a tie, and a chance to be better.
- **G-6 (Size, options, minor).** The size field takes whole numbers only; the reference takes 1.5. Accept one decimal place in MB.
- **G-7 (Size, wording).** With 10 KB typed the button waits and the status says "Enter a size", though a size is entered. Say "At least 20 KB", as the 1.5 case does.
- **G-8 (all four, SEO).** `og:image` on each tool page is the site-wide `https://www.berrypdf.com/opengraph-image`. A per-tool image answers 200 at `/<slug>/opengraph-image` but the page does not point to it (same as F8 G-5).
- **G-9 (By text, In half, speed).** Three Lighthouse runs out of 16 on these two pages scored 78, 82 and 88 with TBT of 470–980 ms; they came while the test machine's load was above 2, and 13 quiet runs scored 94–99. The other two pages, run in the same busy minutes, stayed at 93–98. Worth a look at what these two pages run on the main thread at start.
- **G-10 (all four, speed, does not block).** On small files we are level with the reference, not ahead: 1.75–2.09 s from file to Download against about 1.8–2.7 s. The button takes 1.0–1.4 s to become usable after the file is chosen, and in In half a click made at once takes twice as long as one made after a pause (same as F8 G-7).
- **G-11 (Bookmarks, By text, output, minor).** Files named after a bookmark or text carry no number, so in a folder they sort by name, not by document order (the reference prefixes `1_`, `2_`). The pattern field has `{n}`; consider it in the default when names come from titles. ModDate is set to the run time, so the same input gives different bytes each run.
- **G-12 (coverage).** Not compared on the reference: all of Split by text beyond its page and form; the title filter and the extra-page option in bookmarks; horizontal, booklet and right-to-left in half; what its detection does with a cover page; decimals and the smallest size in by size; any error or limit state (limits are from its own page text); files over a few MB. The turned spread in `half.pdf` reads upside down, so it shows only that both products cut it the same way.
