# Key checks: F9 Page numbers, Header and footer, Watermark

**Verdict: FAIL for all three tools.** Each loses check 1 (options). Header and footer and Watermark also lose check 2 (output) on a run that fails outright with non-Latin text. Speed, steps, privacy and the phone layout are ours on all three. No owner waiver is on record (the spec's "not in this version" list is the builders' note, not a waiver).

| Tool | Verdict | Lost checks |
|---|---|---|
| Page numbers (`/add-page-numbers`) | **FAIL** | 1 options (G-1, G-2) |
| Header and footer (`/pdf-header-footer`) | **FAIL** | 1 options (G-1, G-2, G-3); 2 output (G-5) |
| Watermark (`/watermark-pdf`) | **FAIL** | 1 options (G-6); 2 output (G-4) |

- Run 1: 2026-11-29, 14:58–15:31 UTC, by parity-evaluator. Lean key checks (six checks set by the lead), not an every-AC run.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app, `/api/health` reported `e633dd8c6e2149f2d2cb5eadaef53e0fde539051`. The three pages were found in the sitemap.
- Reference: its three tools, free tier, no sign-in or payment. **3 tasks used, one per tool, all inside the booked 15:00–15:59 UTC slot:** page numbers at **15:02:29**, header and footer at **15:03:19**, watermark at **15:04:15**. Three page loads (15:00:04, 15:02:47, 15:03:28) and one file upload per tool. No task was refused. No reference request was made after 15:04:20.
- File on both sides: `three-pages.pdf` (3 pages, A4). Ours only, harder cases: `mixed-sizes-f4.pdf` (three sizes and a page stored on its side), `pre-rotated.pdf`, `sixty-pages.pdf`, and locked, damaged and wrong-type files. Used as input files only; I read no source.
- Same task on both: (PN) "Page n of total", bottom centre, sans 12. (HF) "Quarterly report, page n of total", top right, sans 12. (WM) DRAFT, centred, rising 45°, sans 60, black, 30%.
- Harness: Playwright (headless Chromium), 1280×720 and 390×844. Outputs checked with pypdfium2 (text, 2× renders against the source) and pikepdf (syntax, fonts, graphics states). `qpdf --check` not run.
- Evidence (not in git): `/mnt/project-files/evals-cache/f9-stamps/run1/` (`ref/`, `out/`, `shots/`, `scripts/`). Side by side, reference left: `/mnt/project-files/comparisons/f9-stamps/` (`01`–`06` options at 1280 and 390, `07`–`09` output page 1, `10`–`15` result screens, `16` the failing watermark run). Notes and hashes: `docs/evals/cache/f9-stamps/manifest.json`.

## Checks

| # | Check | Page numbers | Header and footer | Watermark |
|---|---|---|---|---|
| 1 | Options | Reference: 3 styles with label words that can be retyped; 6 positions; 3 fonts; 15 sizes, 6 to 28 pt; a colour picker; margins left alone or **increased**; typed page range; start number. Ours: 8 fixed formats; 6 positions; 6 fonts; first number; click pages; 20 files a run; **9 sizes, 8 to 24 pt; 6 fixed colours; no way to make room for the number; the word "Page" cannot be changed.** **FAIL** (lose) | Reference: one line a task (page-number styles, file name or free text); 6 positions; 3 fonts; sizes 6 to 28; colour picker; margins increased; page range; **start number**. Ours: six lines in one run with `{n}`, `{total}`, `{roman}`, `{ROMAN}`, `{file}`, `{date}`; 6 fonts; click pages; 20 files. **No start number for `{n}`; sizes 8 to 24; 6 fixed colours; no way to make room.** **FAIL** (lose) | Reference: the mark is dragged, resized and turned on the page; any angle 0–360; any opacity 0–100; any typed size; any colour; text and picture marks, several in one task; several texts for several versions; typed page range; saved templates. Ours: text or picture, one mark; **4 positions** (centre, top, bottom, repeated); **4 angles**; **6 strengths**; **7 sizes, 24 to 144 pt**; 6 colours; 6 fonts; picture in 3 sizes; click pages; 20 files. Repeated across the page is ours alone. **FAIL** (lose) |
| 2 | Output correctness | Reference: Page 1 of 3 to Page 3 of 3, real text, centred, 17.5 pt above the bottom edge, +494 B. Ours: the same three lines, real text that reads back exactly, centred (gaps 267.5 / 268 pt), 31.5 pt above the edge, only the number's box differs from the source, +2,769 B (embedded font). Harder: pages 2–4 picked, roman from 5 gives V, VI, VII top right, page 1 untouched, upright on the page stored on its side; two files come back numbered each from 1 in a ZIP. **PASS** | Reference: the line on every page, real text, 21 pt from the right, 17 pt from the top, +558 B. Ours: the same line, reads back exactly, 31 pt from the right, 32.5 pt from the top, +3,382 B. Harder: six lines with all tokens on four page sizes, none overlapping each other, long lines drawn smaller, upright on the turned page; Hindi alone, Arabic with digits, Hebrew and Japanese read back as typed. **But a line mixing Arabic with Latin letters or with Hindi fails the whole run (G-5).** **FAIL** (lose) | Reference: grey 180 on white, centred within 6 pt, drawn as a form (not selectable text), +3,697 B. Ours: grey 179, centred within 4 pt, real transparency (`/ca 0.3`), selectable text, +2,373 B; render differs from the source only in the mark's box. Harder: repeated at 50% on four page sizes, a 144 pt line shrunk to stay on the page, picture mark centred and inside every page, two files in a ZIP. **But Hindi or Arabic text at any angle except Level fails the whole run, and Rising is the default (G-4).** **FAIL** (lose) |
| 3 | Speed, click to Download | Reference 2.06 s (one run), after an upload of about 0.4 s. Ours **1.85 s** median of 3 (1.85, 1.85, 1.84); 390: 1.86 s; 60 pages 1.89 s. **PASS** (win) | Reference 2.26 s. Ours **1.85 s** median of 3 (1.84, 1.85, 1.85); 60 pages 1.89 s; lines in Hindi or Arabic 2.35–2.87 s. **PASS** (win) | Reference 1.84 s. Ours **1.85 s** median of 3 (1.85, 1.85, 1.84); 60 pages 1.88 s. **PASS** (tie) |
| 4 | Steps to finish | Reference: choose, open the style list, pick the style, pick the position (its default is the top centre), run, download. Ours: choose, run, download: a plain number at the bottom centre is the default, and every page shows its number first. **PASS** (win) | Reference: one line a task, so a header plus a footer is two tasks of the three an hour. Ours: type up to six lines, run once, download. For one line: the same count on both. **PASS** (win) | Reference: choose, type the text, run, download. Ours: choose, run, download (DRAFT, 30%, rising is ready), with every page previewed. **PASS** (win) |
| 5 | Privacy | Reference uploads the file on choosing it (two POSTs), then a POST starts the task. Ours: **0 non-GET requests, 0 requests to another origin, 0 websockets** in every logged run; CSP `default-src 'self'`; the wording ("Your files stay on this device", "Done on this device. Never uploaded.") matches. **PASS** (win) | Same measurements. **PASS** (win) | Same measurements, picture mark included. **PASS** (win) |
| 6 | Phone layout at 390 | Reference: fits the width; run button in view with the short form, below the fold (page 1,017 px) with more options open. Ours: no sideways scroll on landing, loaded, sheet or result; position and run button docked (y=782 of 844); the sheet ends at y=760 with Done at 788; Download at y=781. **PASS** (win) | Reference: landing 600 px wide, form 400 px wide and 1,099 px tall. Ours: no sideways scroll; one line and the run button docked; all six lines in the sheet. **PASS** (win) | Reference: 575 px wide and 2,123 px tall with a file in; the settings start off the left edge and the mark's toolbar lies over them. Ours: no sideways scroll; text and run button docked; the six controls fit the sheet. **PASS** (win) |

Also seen on ours, all three: 60 pages load with the run button fixed in view while scrolling; a locked file asks for its password, a damaged or empty one offers Repair, a text file is skipped with a plain reason; a header and footer with no line keeps the button waiting.

## Lighthouse, axe, SEO

- Lighthouse mobile performance, median of 3: page numbers **99** (98, 99, 99), header and footer **97** (97, 99, 96), watermark **98** (99, 98, 97). LCP 1.4–2.2 s, CLS 0, TBT 70–200 ms. Accessibility 100, best practices 100 on all nine audits. Lab numbers; no field data exists.
- axe: 0 violations on landing, loaded, options and result at 1280 and 390 on all three, except one **serious** (not critical) colour-contrast hit on the page-numbers result at 390 (`#ip-result-summary`); the same screen on the other two tools was clean (G-10).
- SEO: Lighthouse SEO 66 on each from `is-crawlable` alone: staging sends noindex, which is right for staging. Each page has one `h1`, a unique title and description, a canonical to the public host, `index, follow`, a sitemap entry and four JSON-LD types (WebApplication, BreadcrumbList, HowTo, FAQPage). Re-check on the public URL.
- First screen fit at 1280×632: run button at y=80 and Download at y=79 on all three; the options panel ends at y=489 (page numbers, watermark) and y=601 (header and footer).

## Gaps

1. **G-1 (check 1, blocking; page numbers and header and footer).** Sizes stop at 8 and 24 pt; the reference offers 6 to 28 (missing: 6, 7, 13, 20, 22, 26, 28). Bates already has 6 to 60 on the same controls. Repro: open either tool, add a file, More options, Text size.
2. **G-2 (check 1, blocking; page numbers and header and footer).** No way to make room for the line. The reference can increase the margins; Bates has "Added strip"; these two only have Close, Normal, Far. On `mixed-sizes-f4.pdf` our header is printed over the page's own heading (see `shots/out-hf-b-sheet.png`). Offer the added strip here too.
3. **G-3 (check 1, blocking; header and footer).** No start number: `{n}` always counts from 1. The reference has a start number on this tool. Add a "First number" field as on page numbers.
4. **G-4 (check 2, blocking; watermark).** Hindi or Arabic text fails unless the angle is Level. Repro at 1280 or 390: `/watermark-pdf`, add `three-pages.pdf`, type `गोपनीय` (or `مسودة`), leave everything else, run. The preview shows the mark on every page; the run ends in "That didn't work." and "Something went wrong while watermarking", console `[watermark-pdf] processing failed`. Fails with Rising (the default), with Position set to Top, and at 100% strength; works with Angle set to Level. Japanese and accented Latin work at the default angle. The page's own copy promises these scripts. Reference behaviour with these scripts was not measured.
5. **G-5 (check 2, blocking; header and footer).** A line that mixes Arabic with Latin letters or with Hindi fails the run the same way. Repro: `/pdf-header-footer`, add `three-pages.pdf`, More options, type `Draft مسودة` (or `नमस्ते مرحبا`) in Header, left, run. Works: Arabic alone, Arabic with `{n}` and digits, Hindi with Latin, Hindi and Arabic in two separate places. The error names no cause, so the user cannot tell which line to change.
6. **G-6 (check 1, blocking; watermark).** Placement and look are fixed lists where the reference is free: no dragging or custom position (ours: centre, top, bottom, repeated; no corners or sides), 4 angles against any, 6 strengths against any, no size under 24 pt against any typed size, 6 colours against any, and one mark a run against several text and picture marks together. Closest fixes in order of weight: a second mark (text plus logo), a typed size and angle, corner positions, a custom colour.
7. **G-7 (check 1, minor; page numbers).** The word "Page" in the formats cannot be changed (the reference lets the label be retyped, for another language say). A "Your own" format with `{n}` and `{total}`, as Bates has, would close it.
8. **G-8 (check 1, minor; all three).** Colour is a list of six with no custom value (Bates G-11).
9. **G-9 (layout, minor; header and footer).** In More options the centre fields are 70 px wide at 1280 and 80 px at 390, so a line shows as "Confic" or "{n} / {"; the side fields are 101–148 px. A line can run to 120 characters. Give each field a full row or let it grow on focus.
10. **G-10 (accessibility, minor; page numbers).** One serious colour-contrast hit on the result summary at 390. Seen once in one run; confirm and fix or rule out.
11. **G-11 (silent wait, minor; page numbers).** A first number of `abc`, an empty field, `-3` or `2.5` disables the run button with no message saying why (Bates G-8).
12. **G-12 (file size, minor).** Page numbers and header and footer add 2.1–3.4 KB for the embedded font against the reference's 0.5 KB. Watermark is smaller than the reference's (4.3 KB against 5.6 KB).
13. **G-13 (spec, minor; watermark).** A repeated see-through mark writes one graphics state per copy (six on a page) where the spec says one shared; and Repeated at 36 pt is drawn at 32 pt with no note that it was made smaller.
14. **G-14 (speed, note).** Click to Download is 1.84–1.89 s whatever the job (3 pages or 60), which reads as a fixed wait and not work. It ties or beats the reference today; it could be well under a second.

## Run 2 (29 Nov, 17:05–17:30 UTC, staging abde9ce, ours only)

By parity-evaluator, from the cached reference evidence of run 1 (no new reference requests). Evidence: `evals-cache/f9-stamps/run2/`, side by sides `comparisons/f9-stamps/run2/` in project files.

| Check | Page numbers | Header and footer | Watermark |
|---|---|---|---|
| Output | PASS | PASS | PASS |
| Options | PASS | PASS | **FAIL** |
| Speed | PASS | PASS | PASS |
| Steps | PASS | PASS | PASS |
| Privacy | PASS | PASS | PASS |
| Phone (390) | PASS | PASS | PASS |

**Page numbers PASS. Header and footer PASS. Watermark FAIL (options only).**

- Fixed: G-1 (sizes), G-2 (added strip; body pixel-identical), G-3 (first number), G-4 (turned Hindi and Arabic marks), G-5 (mixed-direction lines), G-8 (any colour). G-10 not reproduced. G-11 fixed at 1280.
- G-6 narrowed: any whole angle, strength, nine places. Still only on the reference: a free spot, several marks in one task, any typed size (G-20).
- Stand: G-7, G-9, G-12, G-13, G-14.
- New: **G-15** (medium) the preview ignores "Added strip" (the output is right). **G-16** (medium, 390) a wrong value disables the run button with no reason in view (the shared bottom bar hides the status). **G-17** (minor) "Enlarge page" shows the page without the stamp. **G-18** (minor, 1280×720) Header and footer's More options opens with its last row under the Done bar. **G-19** (minor) Strength cuts `33.3` to `33.`. **G-20** (medium) the rest of G-6.

## Run 3 (29 Nov, staging 0c33735, Watermark only, ours only, cached reference evidence)

| Check | Watermark |
|---|---|
| Output | PASS (run 1 task byte-identical to run 2) |
| Options | PASS (tie) |
| Speed | PASS (1.87 s at 1280, 1.85 s at 390; the reference 1.84 s) |
| Steps | PASS |
| Privacy | PASS (no non-GET, no off-origin request) |
| Phone (390) | PASS |

**Watermark PASS.** All three stamp tools now pass.

- Fixed: G-20 (own spot by typing, dragging and arrow keys, exact in the file on four page sizes and a turned page; up to three marks in one run; any typed size, picture width 5 to 100%), G-19.
- Options is a tie: the reference still has dragging, resizing and turning on the page itself, templates and batch texts (G-26); ours has repeated marks, six fonts and 20 files.
- New, minor: **G-21** (1280) with a second mark the status "Type the watermark text" is cut by the run button. **G-22** an empty second mark hides every mark in the preview. **G-23** `12.5` typed as a size becomes `125` (Strength `33.3` becomes `333`). **G-24** (1280×720) with "Your own spot" the last rows of More options sit under the Done bar until scrolled. **G-25** mark tabs move 4 to 16 px between a text and a picture mark; the phone dock row moves 3 px.
- Fixed after run 3 (not re-checked): G-21 (a one-part status wraps, never cut; shared), G-22 (the pages show the marks that are ready), G-23 (a decimal keeps its whole part).
- G-16 after run 3: the phone's bottom bar now shows the reason in a bubble over its top edge (shared, `e2e/ui/polish-guards.spec.ts`); inside the More options sheet the reason is still under Done. G-15, G-17, G-18 are open.

## Not checked

- Reference: increased margins, a typed page range, a start number, the colour picker, a second mark, a picture mark, templates, any non-Latin text, its error states and its limits. Its side of checks 1 and 6 comes from the live pages; only one task per tool was run.
- Ours: every AC (CI covers them); files near the stated limits; a locked file through to the download; picture marks other than one PNG; the real phone browsers; Lighthouse and axe on the public URL.
- Each reference timing is a single run; ours are medians of 3. `qpdf --check` not run; every output opens cleanly in pikepdf and PDFium.
- A re-check of our side needs no new reference tasks: the cache holds all three outputs and the option lists (captured 2026-11-29, good for 30 days).
