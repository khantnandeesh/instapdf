# Key checks: F10 Metadata, Bookmarks, Rename, Clear annotations, Flatten

## Run 1 (29 Nov 2026)

**Verdict: FAIL.** Three of the five tools lose a micro-check against the reference and no owner waiver is on record. Metadata and Flatten pass. Everything that was built works end to end on staging at both widths; what fails is the set of things the reference lets a user do and ours does not.

| Tool (route) | Verdict | Lost check | Blocking gaps |
|---|---|---|---|
| Metadata (`/edit-pdf-metadata`) | **PASS** | none | none |
| Flatten (`/flatten-pdf`), pictures included | **PASS** | none | none |
| Clear annotations (`/remove-pdf-annotations`) | **FAIL** | M6 | G-3 |
| Bookmarks (`/pdf-bookmarks`) | **FAIL** | M5, M6 | G-2 |
| Rename by content (`/rename-pdf`) | **FAIL** | M4, M6 | G-1, G-4 |

- Run: 2026-11-29, 01:20–02:04 UTC, by parity-evaluator. Lean key checks (workflow step 5), not an every-AC run.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app. `/api/health` reported `73294127408a36f368043bfcb43f40cb9897ed50` at 01:20 and `4186c8a1ac405a2f53ba76387f4a0a5b50718f20` at 02:01: **a new build went live during the run.** I then re-ran all five tools once per width on `4186c8a` (18 runs): every output that is deterministic is byte-identical to the earlier one (annotations, flatten, bookmarks, remove-all, the rename zip), the rest have the same size, and the fit and timing results are the same. The findings below hold for both builds.
- Reference: pages `edit-pdf-metadata`, `delete-pdf-annotations`, `flatten-pdf`, `rename-pdf`, `pdf-bookmarks`. **6 tasks used, the whole booking**: 01:22:07, 01:23:12 and 01:23:46 UTC (metadata, annotations, flatten to pictures), then 02:00:26, 02:00:40 and 02:00:50 UTC (flatten fields only, rename, bookmarks). 6 page loads, one at a time.
- Independent: I read the spec, `mission.md`, `workflow.md`, the design standard, the discovery notes and the F8 and F13 evals for format. No application source, no builder notes.
- Harness: Playwright (headless Chromium) at 1280×720 and 390×664 (phone: touch, scale 2), plus the M12 viewports; Lighthouse 12.8.2 mobile, 3 runs per route; axe-core 4.14.1 injected, 42 states. Outputs checked with pikepdf (structure, syntax) and pypdfium2 (text, render).
- Test files (made up for this run): `harbour.pdf` (4 pages, 14,732 B: 6 details, 4 bookmarks on 2 levels, 2 form fields, 11 annotations of 9 kinds, 4 links), `second.pdf`, `third.pdf`, `blank.pdf`, `nomode.pdf`, `locked.pdf`, `broken.pdf`, `not-a-pdf.txt`.
- Evidence (not in git): `/mnt/project-files/evals-cache/f10-doc-tools/run1/` (`files/`, `ref/`, `out/`, `shots/`, `lh/`, `micro/`, `scripts/`). Side by side, reference left: `/mnt/project-files/comparisons/f10-doc-tools/`. Notes and hashes: `docs/evals/cache/f10-doc-tools/manifest.json`.

## Pass bar

| Gate | Bar | Result | OK |
|---|---|---|---|
| Micro-checks | no lose | Metadata and Flatten: none lost. **Annotations M6, Bookmarks M5 and M6, Rename M4 and M6 lost** | **no** |
| Real use on staging | works end to end | all five tools, both widths, 40+ runs with an output, 0 non-GET requests, 0 page errors | yes |
| P0 ACs | pass | not re-run here (CI proves them); every browser AC I exercised behaved as the spec says | yes |
| Lighthouse performance, mobile | ≥ 90 | 94–100 on all five routes | yes |
| axe critical | none | 0 critical; 1 serious and 1 moderate (G-9) | yes |

## Reference tasks

One run each (task budget), so single values, not medians. Time is from the click to the Download button showing, polled every 50 ms.

| # | UTC | Tool | Settings | Click → result | Outcome |
|---|---|---|---|---|---|
| 1 | 01:22:07 | Metadata | "Change" as offered, then Continue | not timed | 9,248 B. **Every detail gone** (title, author, dates, the own field); no edit form was shown before the task ran. Pages, form, annotations, bookmarks kept. See G-12 |
| 2 | 01:23:12 | Annotations | All (all 14 boxes ticked), all pages | 1.04 s | 6,981 B. Removed 10 of the 11 annotations and the 4 links. **The stamp stayed.** Form fields stayed. Text identical |
| 3 | 01:23:46 | Flatten | Everything (the offered choice), 150 dpi | 3.36 s | 400,049 B. 4 lossless pictures of 1240×1753, no text, title kept, bookmarks gone |
| 4 | 02:00:26 | Flatten | Form fields only | 1.79 s | 13,990 B. Fields drawn, form emptied, all annotations kept |
| 5 | 02:00:40 | Rename | 3 files, two text areas, pattern as filled in for me | 1.81 s | Zip of 3, files untouched. Names join both texts and end in `..pdf` (two dots) |
| 6 | 02:00:50 | Bookmarks | Rename one, delete one, add one on page 4 | 1.22 s | 16,860 B. Outline as edited; the deleted name is gone from the file |

## Micro-checks

Numbers are 1280×720 unless marked. Ours: median of 3 fresh runs for speed.

| # | Check | Reference | BerryPDF | Result | Captures (`micro/`) |
|---|---|---|---|---|---|
| M1 | Landing | Load 0.76–1.53 s. One button at y=293 (1280) / 379 (390) under a title and a subtitle | Load 0.87–1.19 s. One button at y=350 / 336 under the title only | tie | `01-landing-*` |
| M2 | Upload start | Click, drop, cloud menu. The file uploads on choice (2 POSTs per file) | Click, drop, Drive menu. Nothing leaves the tab. Cloud picks not exercised on either side | tie | `02-loaded-*` |
| M3 | Loading progress | Options 0.58–0.85 s after choosing; rename's page 1.9 s | Top row in 0.20–0.25 s, first page thumbnail in 1.04–1.18 s, all five tools | win | `02-loaded-*` |
| M4 | Document display | Metadata, Annotations, Flatten: no pages shown. Rename: the page 1,180 px wide with page arrows. Bookmarks: the page beside the tree, 740 px wide, with search | Page grid on every tool. **Rename's area dialog shows the page at 265×374 px (244×345 at 390): 11 pt text is about 5 px tall** | win on Metadata, Annotations, Flatten; **lose on Rename (G-4)**; Bookmarks under M5 | `03-options-rename-*`, `03-options-bookmarks-*` |
| M5 | Interaction | Bookmarks: click a bookmark to see its page, search the page text, a right-click menu, a parent picker when creating; its guide also describes making a bookmark from clicked text and reordering by drag (not tried live) | Bookmarks: a list in a dialog with a menu per row; all by keyboard and on a phone; focus and announcements as the spec says. No page beside the list, no bookmark from text, no drag. Other tools: same number of clicks as the reference | **lose on Bookmarks (G-2)**; tie elsewhere | `03-options-bookmarks-*` |
| M6 | Options | Annotations: 13 kinds one by one, page ranges. Flatten: pictures at 4 qualities, or fields only. Rename: any number of named text areas, on any page, 5 files. Metadata: remove all or change; one file | Annotations: 5 groups, page picking, stamps and attachments covered. Flatten: fields and annotations as text, fields only, pictures at 4 qualities; 20 files. Rename: one area on page 1, old name and number tokens, 20 files, the new name shown first. Metadata: 6 standard and 20 own fields, remove all, 20 files | win on Flatten and Metadata; **lose on Annotations (G-3) and Rename (G-1)**; Bookmarks with M5 | `03-options-*` |
| M7 | Processing | 1.04 s (annotations), 3.36 s (pictures), 1.79 s (fields), 1.81 s (rename), 1.22 s (bookmarks) | 0.60 s, 1.08 s, 0.63 s (fields and annotations), 0.41 s, 0.68 s; metadata 0.58 s. Truthful % and Cancel | win | `shots/*-result-*` |
| M8 | Output fidelity | See the table below | See the table below. All 10 checked outputs pass the syntax check | win on Annotations, Flatten, Metadata; tie on Bookmarks and Rename; sizes in G-7 | `08-output-flatten-pictures-crop` |
| M9 | Errors and limits | Not exercised (no task budget) | Password prompt with a plain wrong-password line; unreadable and wrong-type files named; a 21st file named and left out; "nothing to remove", "nothing to flatten", "no text there, keeps its name" all said in words | tie (ours only; G-5, G-12) | `09-errors-*`, `shots/err-*`, `shots/edge-*` |
| M10 | Privacy and cost | Every file uploaded; 3 tasks an hour; one file on Metadata, 5 on Rename | 0 non-GET requests in every run; up to 20 files stated on four tools (limit checked on Rename: the 21st is named and left out); zip for several | win | `ref/*-netlog.json` |
| M11 | Look and motion | Plain, clear | On theme, clear; no sideways scroll at any size | tie | |
| M12 | First screen fit | Annotations: the button's lower edge sits exactly on the fold at 1280×720 after the page scrolls itself; at 390 (same session resized) it is below the fold at y=766 and the page scrolls sideways (474 px). Others in view | Picker, primary and Download in view at 1366×657, 1280×632, 1536×730, 1920×969, 1280×720 and 390×664 on all five tools (30 of 30), also after scrolling a 40-page file and in the bigger page view. Pages get 77–79% of the height on desktop, 83% on the phone | win | `shots/m12-*`, `out/m12.json` |

### Output comparison (M8)

| Task | Reference | BerryPDF |
|---|---|---|
| Annotations, everything plus links | 6,981 B. Stamp left in | 11,753 B. Stamp gone too; pop-up and reply go with their note; fields, bookmarks, text untouched |
| Annotations, as offered | removes links | 12,507 B. Links kept (4 of 4), the rest as above |
| Annotations, page 2 only | not run | 14,366 B. Page 1 untouched (12 of 12), page 2 keeps its link |
| Flatten, fields only | 13,990 B. Render against the source: 0.02% of pixels differ | 14,746 B. Same render figure, 0.02% |
| Flatten, fields and annotations | no such choice | 12,956 B. Text stays text (569 characters on page 1, the note and stamp words now among them), links kept, 0.09% of pixels differ (the note's icon is drawn from the file's own drawing) |
| Flatten, pictures at 150 dpi | 400,049 B, 1240×1753 lossless, 3.36 s | 378,186 B, 1240×1754 JPEG, 1.08 s. Side by side at 2× the text edges look the same; mean difference between the two pictures 1.2 of 255. 75 dpi: 135,855 B. 220 dpi: 651,281 B |
| Metadata, edit | all details removed (task 1) | 14,860 B. Title changed, emptied Subject removed, new field added, own field and creation date kept, change date set |
| Metadata, remove all | as above | 14,379 B. No details, no identifier; none of the old values left anywhere in the bytes |
| Bookmarks | 16,860 B. Summary, Arrivals › Berth table, Appendix → page 4 | 14,962 B. Same outline, kept bookmarks keep their exact target, deleted name gone. A file with no view setting opens with the bookmarks panel |
| Rename, 3 files | Names from two areas; `:` dropped; ends `..pdf` | `Harbour Log Quay Seven.pdf`, `Tide Table North Pier.pdf`, `Cargo Manifest Week Nine.pdf`; files byte-identical to the inputs. 20 equal texts get ` (2)` … ` (20)` |

## Real use on staging

| Tool | What I did | 1280×720 | 390×664 |
|---|---|---|---|
| Metadata | Change title, empty subject, add a field; remove all; 2 files; locked file; duplicate field name | works; duplicate name stops the button with the reason | works (edit and remove all) |
| Annotations | As offered; links on; page 2 only; nothing to remove; 2 files with one clean | works; the clean file is named in the result | works |
| Flatten | All three choices, pictures at 75, 150, 220; nothing to flatten | works; quality select off until pictures is chosen | works, short names in the bar |
| Bookmarks | Rename, delete, add, move out and in, wrong page number, keyboard only, file with none, back to editing | works; focus lands where the spec says; edits survive Back to editing | works; dialog 350×453, menu inside the screen |
| Rename | Resize the box by mouse, touch and keyboard; 1, 3 and 20 files; pattern with all three tokens; file with no text; 21 files | works | works, touch drag included |

## Lighthouse, axe, SEO

- Lighthouse mobile performance, 3 runs: Metadata 96, 97, 99 (a first run died in the tool itself with `NO_NAVSTART` and was repeated); Annotations 98, 100, 98; Flatten 96, 98, 94; Bookmarks 97, 97, 97; Rename 97, 96, 97. LCP 1.4–2.2 s, TBT 70–260 ms, CLS 0. Accessibility 100 and best practices 100 on all five.
- axe: 42 states (landing, loaded, options, dialogs, menu, result; both widths). 0 critical. 2 findings, see G-9.
- SEO: Lighthouse SEO 66 on all five from one audit, `is-crawlable`: staging sends `x-robots-tag: noindex` and a disallow-all `robots.txt`, which is right for staging. Each page has a unique title (50–60 characters) and description (133–144), one `h1`, a canonical to the public host, `index, follow` in the page, an OG image, four JSON-LD blocks that parse (WebApplication, BreadcrumbList, HowTo, FAQPage), about 740–790 words, no skipped heading level, and is in the sitemap. Re-check on the public URL.
- Core Web Vitals: lab only (the figures above). No field data exists for staging, so INP is not measured; TBT is the stand-in.

## Gaps

Blocking means the tool cannot pass without a fix or a written owner waiver. The spec lists G-1 to G-3 as intended differences; a spec line is not a waiver (`mission.md`, pass rule).

1. **G-1 (Rename, M6, blocking; all widths).** One text area, on page 1 only. The reference takes several named areas and joins them in the pattern, and its page arrows reach other pages. Steps on ours: `/rename-pdf` → add a file → Choose text area: one box, no way to add a second, no page control. Wanted: more than one area with a token each, and a page choice. What we already do better: 20 files against 5, the new name shown before running, clean names, and a file with no text is named.
2. **G-2 (Bookmarks, M5 and M6, blocking; all widths).** No page beside the bookmark list. The reference shows the page, jumps to a bookmark's page on click, has a text search, and per its guide makes a bookmark from clicked text and reorders by drag. Steps on ours: `/pdf-bookmarks` → add `harbour.pdf` → Edit bookmarks: a 380 px dialog at 1280×720 (350 px at 390) with name and page fields only; the user must already know each page number. Wanted at least: see the page a row points to, and make a bookmark from text on the page.
3. **G-3 (Clear annotations, M6, blocking; all widths).** Five group switches against the reference's 13 kinds. Steps: `/remove-pdf-annotations` → add a file → More options: "Highlights and underlines" is one switch, so strikeouts cannot be removed while highlights stay; "Drawings and shapes" likewise for ink against squares. The spec says the engine already works by kind, so finer switches are a panel change.
4. **G-4 (Rename, M4, blocking at 1280×720, minor at 390×664).** The page in "Which text names the file?" is 265×374 px at 1280×720 (244×345 at 390×664) while the screen has room: body text of 11 pt is about 5 px tall, so an invoice number cannot be read or boxed with any care. The reference draws the page 1,180 px wide. Wanted: the page at reading size (the dialog can use the screen), or a zoom.
5. **G-5 (Clear annotations, wording, minor; 1280×720).** With nothing to remove (`second.pdf`, as offered) the top row turns red with "That didn't work." and "Try again", which can only end the same way, next to the correct notice "No annotations of the chosen kinds were found…". A "Removing 25%" status line also stays in the page. Wanted: a plain notice and Start over, no failure state.
6. **G-6 (Metadata, minor; all widths).** The fields are behind More options: after a file loads the screen shows Edit / Remove all and an enabled "Save metadata" with no field in sight; at 390×664 the way in is an icon-only button 44 px wide. Pressing Save without opening it writes a file with only the change date touched. At 1280×720 the form is a 358 px popover on a 1280 px screen, so the own-field name reads "Departmen" and the producer value is cut. Wanted: the main fields in view once a file is in (or the form opened for the user), a wider popover on desktop, and Save waiting for a change as Bookmarks does.
7. **G-7 (M8 size, minor).** Same job, larger file: annotations with links on 11,753 B against 6,981 B (+68%); flatten fields only 14,746 B against 13,990 B. Ours is smaller on bookmarks (14,962 against 16,860) and on pictures (378,186 against 400,049).
8. **G-8 (Rename, minor; all widths).** The box as offered spans the title and the first body line on a normal page, so the offered name for `harbour.pdf` is `Harbour Log Quay Seven P1 line 1- vessel 100 moored at quay 1, cargo 7 tonnes.pdf` until the box is made smaller. A shallower starting box would name most files right at once.
9. **G-9 (axe, minor).** Serious `color-contrast` on the "4 bookmarks" note (`.ip-doc-note`, 13 px, `rgb(122, 100, 104)`) in the bar at 390×664 on `/pdf-bookmarks` once a file is in. Moderate `heading-order` in the More options popover of `/remove-pdf-annotations` at 1280×720.
10. **G-10 (speed, minor).** Every tool holds for about 0.4 s between the work ending and Download showing (work done at 0.17–0.35 s, Download at 0.54–0.75 s; Rename is done at 20 ms and shows Download at 410 ms). We still win M7, so this is polish.
11. **G-11 (spec text, minor).** The spec says the options sit in a side panel from 1024 px. The build follows the newer layout rule (top row plus More options, no side panel). The spec should say what was built.
12. **G-12 (coverage).** Not compared: the reference's metadata edit form (my one task there ran from the first screen and removed everything; no task was left to try again), its error states, and cloud imports on either side. The reference's 390 px captures come from resizing a desktop session. A re-check after fixes needs no new reference task unless G-1 or G-2 are re-measured against behaviour the cache does not hold.
