# Key checks: F14 HTML to PDF

**Verdict (run 2, 2026-12-06): FAIL.** One micro-check is lost and three are still not compared. M2 (ways in): the reference takes web addresses; ours takes a file or pasted code. No owner waiver is on record, so by the pass rule it is a loss. M3, M7 and the reference half of M8 are **not compared**: the reference answered my one task with its human check again, this time on the first task call in six hours, so automation cannot get its output. Two run 1 losses are closed: Chinese, Japanese and Korean text is drawn (M8), and the three options I named (Screen styles, One long page, a custom margin) are built and work (M6, now a tie). Ours converts in 4.2–4.9 s, Lighthouse is 99 and axe is clean.

**Owner's waiver (bhargav, 2026-12-06, in the project chat, asked for one reference conversion timed by hand or a waiver): "skip do yuor best now we will beat sejtain time but not at an scale so that my be an issue".** The reference half of M3, M7 and M8, which its human check kept from being compared, is waived. His note on throughput under load stands as an open point for both server tools.

Run 1 (2026-12-05) was FAIL; it is kept below.

## Run 2 (2026-12-06)

- Run: 02:41–03:56 UTC, by parity-evaluator. Lean key checks: our side in full, plus the one reference task run 1 could not finish.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app/html-to-pdf, `/api/health` version `17146d5` at the start and at the end.
- Reference: **1 task attempted, 0 completed**, 1 page load. At 02:43:46 UTC, with `order-summary.html` uploaded (its upload calls answered 200) and the convert button pressed, the task call was answered with HTTP 430 after 0.28 s and the page dimmed for its human-check overlay: the same answer as run 1. No reference task had been made from this machine for six hours, so it is not the task rate; it looks like a check on automated browsers on this tool. I stopped there and made no second attempt, as the rules say. New on its side: with a file chosen and the options closed, its convert button is in view at 1280×632 (this corrects run 1's M12 note, where my script had opened the options first).
- Files: run 1's `order-summary.html` and `scripts-test.html` (pasted as code this time), a PDF and an 11 MB file.
- Our jobs: **4 on this tool**, 10 across both server tools: 5 at 02:50–02:52 UTC and 5 at 03:53–03:55 UTC. None was refused for the limit.
- Harness: as run 1. I read no source and no builder notes.
- Evidence (not in git): `/mnt/project-files/evals-cache/f14-html-to-pdf/` (`ref2-*`: today's reference captures, network log and task log; `run2/`: our outputs, captures, logs with job ids removed, `lighthouse/`; scripts are in `f14-word-to-pdf/run2/scripts/`). Side by sides: `/mnt/project-files/comparisons/f14-html-to-pdf/` (run 1's moved to `run1/` there). Notes and hashes: `docs/evals/cache/f14-html-to-pdf/manifest.json`.

### Micro-checks

Captures are file names in `/mnt/project-files/comparisons/f14-html-to-pdf/`.

| # | Check | Reference | Ours (run 2) | Numbers | Result | Captures |
|---|---|---|---|---|---|---|
| M1 | Landing | Heading, subtitle, two promotion links, three tabs, a text box, a button, two lines of limits | Heading, one button, "Paste HTML", two short lines | Load event: reference 765 ms (run 1) and 1,425 ms (today); ours 897, 720, 779 ms | tie | `01-landing`, `01-landing-390` |
| M2 | Upload start | **Web addresses** (up to 20 a task), an HTML file (click, drop, cloud menu), pasted HTML code | An HTML file (click, drop, paste a file, Google Drive) and **pasted code** ("Paste HTML" opens a text box; the code becomes `pasted.html`, nothing is sent until Convert). `.html` and `.htm`. **No web address** | 3 sources vs 2 | **lose** (gap 1; the spec defers it, no waiver on record) | `02-upload-start`, `02-upload-start-390`, `02-cloud-menu` |
| M3 | Progress | Not seen (human check) | Upload percentage, place in line with an estimate in seconds ("About 10 sec", the wait was 1.5 s), "Converting", each with Cancel | – | not compared | `07-processing` |
| M4 | Document display | File name, options behind a link | Blank sheet with an HTML badge, name and size; options in the top row. Result: the pages in a viewer with zoom | – | tie (neither shows the page before converting) | `04-document-display` |
| M5 | Interaction | Choose file → Convert → Download: 3 actions (the last not seen) | Choose file → Convert to PDF → Download: 3 actions. Pasted code: Paste HTML → paste → Add HTML → Convert → Download, 5 actions, where the reference's page needs 4 (gap 4). Keyboard: 9 Tab stops to the picker, 11 to Paste HTML; the dialog takes focus in the text box, Esc closes it and returns focus | 3 vs 3 on a file | tie on the core task | `04-document-display`, `02-upload-start` |
| M6 | Options | Page size: one long page (default), A4, A3, A2, Letter, Legal. Orientation: auto, portrait, landscape. Viewport width. Margin as a number in px, in, cm or mm. Start delay, region, language, hide cookie notices. Screen or print styles. Address and date on the page | Page size A4, Letter, A3, Legal. Orientation. Margin: small, none, large or **custom 0–50 mm**. **Styles: Print or Screen. Pages: Paged or One long page.** All remembered after a reload. Sent as chosen and applied: custom 30 mm measured 30.0 mm on every side; Screen shows the screen-only line that Print hides; One long page gave 1 page of 210.2×156.0 mm where Paged gave 2 | 5 fields vs 10 | tie (the three options run 1 named are built and work; what is left is small or belongs to web addresses: gap 5) | `06-options`, `06-options-390`, `08-output-long-page`, `08-output-custom-margin` |
| M7 | Processing time | Not measured (human check) | Convert → Download ready: 4.24 s (default), 4.17 s (Screen, one long page), 4.88 s (Letter landscape, custom margin), 6.86 s (pasted 13-script page, 107 KB of fonts) | Median 4.24 s of the three `order-summary.html` runs (run 1: 8.7 s) | not compared | `07-processing` |
| M8 | Output fidelity | No output (human check) | Default: 2 pages A4, qpdf clean, tagged, title kept, 50,036 B; text complete on both pages; table, band, background, embedded picture and page break right; screen-only line hidden; linked picture and script text absent, as the page says. **Pasted `scripts-test.html`: all 13 lines drawn, Chinese, Japanese and Korean included**; emoji in one colour | 13 of 13 scripts readable (run 1: 10) | not compared; passes on its own terms (run 1 G-1 closed) | `08-output-page-1`, `08-output-page-2`, `08-output-scripts` |
| M9 | Errors and limits | Not run | A PDF and an 11 MB file: refused before any upload, 0 non-GET requests, file named, at 1280 and 390. A margin of 51 or an empty one: "A whole number from 0 to 50" and Convert is held back | – | tie (reference side not run; ours matches its spec) | `09-errors-wrong-type`, `06-options-390` |
| M10 | Privacy and cost | Uploads the file on choosing it. 3 tasks an hour; a human check on the first task call | Uploads only after Convert (0 non-GET requests before it, pasted code included); says so on the card, in the dialog and in the cloud menu. 6 an hour and 20 a day, no payment asked, no prompt in 5 jobs in 2 minutes | – | win | `02-upload-start`, `07-processing` |
| M11 | Look and motion | Tabs and a form with labels | Three selects, "More options" and the button in one row; result shows the document | – | win | `04-document-display`, `11-result` |
| M12 | First screen fit | Landing and file-chosen: the button is in view at 1280×632 with the options closed. Result and other sizes not seen | Picker, Paste HTML, the selects, Convert and Download in view at 1366×657, 1280×632, 1536×730, 1920×969. At 390×664 Convert is docked at y=602 with the options behind a button beside it. No sideways scroll | – | tie (run 1 said win; corrected, see Reference above) | `04-document-display`, `06-options-390`, `12-result-390` |

### P0, Lighthouse, axe, SEO

- Staging AC (AC-1854): a real HTML file converts end to end at 1280 and 390 (pasted code at 390), 4 of 4, and downloads as `<name>.pdf` (`pasted.pdf` for pasted code); the picture linked from the internet comes back absent. **Not checked:** the worker's logs for outbound requests (lead). The other ACs are CI's.
- Lighthouse mobile performance: **99** median of 3 (99, 99, 98). LCP 1.4 s, CLS 0, TBT 110–150 ms. Accessibility 100, best practices 100.
- axe: 0 violations on landing, the cloud menu, file-loaded, the options with a custom margin, the Paste HTML dialog, the pasted file (1280 and 390) and the result (1280 and 390). One scan taken 0.5 s after the dialog opened flagged the contrast of "Add HTML" (serious, not critical); the same scan 2.5 s after opening is clean (white on rgb(217, 43, 75)), so it was the fade-in.
- SEO: Lighthouse SEO 66, `is-crawlable` only, right for staging. One `h1`, a 55-character title, a 149-character description that now says "an HTML file or pasted HTML code" and that files are deleted after 2 hours, canonical and hreflang to the public host, `index, follow`, OG image 200 on staging, a sitemap entry, one JSON-LD graph that parses (WebApplication, BreadcrumbList, HowTo with 4 steps, FAQPage with 8 answers), headings in order, guide below the first screen. The guide matches what I measured: file or pasted code, nothing fetched, no scripts, the five options, custom margin 0 to 50 mm, 1280 px for Screen on A4, `pasted.pdf`, and an answer that says web addresses are not taken. No open crawl, canonical or structured-data finding. The public host answered 503 today, so the public-URL checks are still to do.
- Core Web Vitals: lab only. LCP 1.4 s, CLS 0, TTFB 0.06–0.16 s, 310 KB transferred.

### Run 1 gaps: closed or open

| Run 1 gap | State |
|---|---|
| G-1 CJK as empty boxes | **Closed.** |
| G-2 no web address, no pasted code | **Half closed.** Pasted code is built and works. Web addresses are not: M2 stays a loss until built or waived |
| G-3 options | **Closed for the three named** (Screen styles, One long page, custom margin). A viewport width and A2 are left: gap 5 |
| G-4 speed | Much better (median 4.24 s, was 8.7 s). Still cannot be judged against the reference |
| G-5 "About 1 min" | **Closed.** |
| G-6 cloud menu wording | **Closed.** |
| G-7 reference re-run | **Open, and automation cannot close it**: the human check came on the first task call |

### What blocks PASS

1. **Web addresses (M2, blocks unless waived).** The owner's written waiver recorded in this note, or the address source built to its own spec (a fetcher that cannot reach private addresses). Nothing else on our side blocks.
2. **Reference output and timing (M3, M7, M8; not compared).** One task with `order-summary.html` on the reference, done by a person in an ordinary browser: note the seconds from Convert to Download and save the PDF to `/mnt/project-files/evals-cache/f14-html-to-pdf/`. I then compare against today's outputs with no new conversion. Or the owner waives the comparison in writing. Our numbers alone (4.2–4.9 s, complete output) give no reason to expect a loss, but that is not a measurement.

### Other gaps, in order of weight

3. **Cold start (M7).** Not met on this tool today (each run found a running worker), but it shares Word to PDF's worker, where the first job after an idle hour took 16.7 s. See that note's gap 1.
4. **Pasted code takes one more press (M5).** After "Add HTML" the visitor still has to press Convert. Offer "Convert to PDF" in the dialog as its main button (with "Add HTML" beside it for those who want the options first). Also: Ctrl+V of code on the empty page does nothing; it could open the dialog with the code in it. Pressing "Add HTML" on an empty box does nothing and says nothing.
5. **Options still missing (M6, small).** A viewport width for Screen styles (ours is fixed at 1280 px for A4 portrait, so a phone layout cannot be captured), A2, margin units other than mm. The delay, region, language, cookie-notice and address-and-date options only matter with web addresses.
6. **Margin field rewrites what is typed (M6, small).** Typing 2.5 gives 25 and typing -1 gives 1, with no message. Either refuse the character visibly or show the message it shows for 51.
7. **No delete-now on the result (M10, small).** Start over sends no request; the PDF stays until the 2-hour sweep. Same as Word to PDF's gap 3.
8. **Status order for screen readers (M3, small).** The live status says "Converting" for the first 0.1 s after Convert, then "Uploading". Seen on 2 of 4 runs.

### Not checked in run 2

- The reference's processing screen, timing, output and result (human check).
- The worker's logs for outbound requests (lead).
- **The per-visitor limit**: no job was refused, although this machine was said to have used 6 since 02:38 UTC; see the Word to PDF note. The refusal message is unseen.
- A real Drive pick; `.htm`; a file near 10 MB; a page tall enough to pass the 5,080 mm cap; a file with its own `@page` under each option.

## Run 1 (2026-12-05)

Kept as written on 2026-12-05, with the headings moved one level down. Its side-by-side captures are now in `/mnt/project-files/comparisons/f14-html-to-pdf/run1/`.

**Run 1 verdict: FAIL.** Three micro-checks are lost and two could not be compared. M2 (ways in): the reference takes web addresses, a file and pasted code; ours takes a file only. M6 (options): the reference has ten options; ours has three. Both are intended by the spec, but a spec line is not a waiver and none is on record. M8 (output): Chinese, Japanese and Korean text comes out as empty boxes. M7 and the reference half of M8 are **not compared**: the reference answered my one task with a human check, so there is no reference output or timing. What we built works end to end at both widths, and Lighthouse and axe are clean.

- Run: 2026-12-05, 20:30–21:43 UTC, by parity-evaluator. Lean key checks (workflow step 5), not an every-AC run.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app/html-to-pdf. `/api/health` reported `d2804f3` at 20:30 and `ee8e30f` at 21:43: **staging was redeployed during the run.** Runs 1 and 2 and all no-conversion checks are on `d2804f3`; run 3 (21:41) may be on either build.
- Reference: its HTML to PDF tool. **1 task attempted, 0 completed.** At 20:34 UTC, with the file uploaded and the convert button pressed, the task call was answered with HTTP 430 and a "verify you are human" page. It was my third task call in two minutes (the other two were on its Word tool). I stopped the reference side there, as the rules say, and made no further request to it. What I hold: its landing page at 1280, its three source tabs, its options, and the file-chosen screen.
- File: `order-summary.html` (5,953 B, made for this run: a heading, a coloured band, a 6-row table with coloured header and striped rows, a page background colour, a 300×150 picture embedded as `data:`, a screen-only line hidden by `@media print`, a forced page break, then a picture linked from the internet and a box filled in by a script). Ours only: `scripts-test.html` (13 scripts), a PDF and an 11 MB file.
- Our jobs: 3 on this tool, 10 across both server tools, 5 in each of two hours, inside the 5-an-hour plan.
- Harness: Playwright (headless Chromium), 1280×632 and 390×664 (phone emulation, 2x), result also at 1366×657, 1536×730, 1920×969. Outputs checked with pikepdf and pypdfium2. I read no source.
- Evidence (not in git): `/mnt/project-files/evals-cache/f14-html-to-pdf/` (reference captures and network log at the top level; `ours/`, `lighthouse/`; scripts and fixtures are in `f14-word-to-pdf/`). Side by sides for the owner: `/mnt/project-files/comparisons/f14-html-to-pdf/`. Notes and hashes: `docs/evals/cache/f14-html-to-pdf/manifest.json`.

### Different by design

The spec says ours takes one file, fetches nothing and runs no script, so the worker cannot be used to reach other machines. I confirmed that this is what staging does and that the page says so:

- The picture linked from the internet is left out and its box is empty; the script's text is absent; the embedded picture, the background colours and the print rules are all applied (`08-output-page-1.png`, `08-output-page-2.png`).
- The limits line ("Pictures and styles must be inside the file"), the guide and three FAQ answers say it.
- Not checked: the worker's logs for outbound requests (AC-1854's second half). I do not read infra; the lead should confirm.

These differences still count in M2 and M6 below, because the pass rule only knows win, tie, lose and a written waiver.

### Micro-checks

Captures are file names in `/mnt/project-files/comparisons/f14-html-to-pdf/`.

| # | Check | Reference | Ours | Numbers | Result | Captures |
|---|---|---|---|---|---|---|
| M1 | Landing | Heading, subtitle, two promotion links, three tabs, a text box, a button, two lines of limits | Heading, one button, two short lines | Load event: reference 765 ms (one sample); ours 778, 795, 739 ms, usable at 0.95–1.01 s | tie | `01-landing`, `01-landing-390` |
| M2 | Upload start | **Web addresses** (up to 20 a task), **an HTML file** (click, drop, cloud menu) and **pasted HTML code** | An HTML file only: click, drop, paste, Google Drive. `.html` and `.htm` (the reference's file field lists `.html` only) | 3 sources vs 1 | **lose** (G-2; by design, no waiver) | `02-upload-start` |
| M3 | Progress | Not seen (task refused) | Upload percentage, place in line with an estimate, "Converting", each with Cancel | – | not compared | `07-processing` |
| M4 | Document display | File name, then the options | Blank sheet with an HTML badge, name and size; options in the top row. Result: the pages in a viewer with zoom | – | tie (neither shows the page before converting) | `04-document-display` |
| M5 | Interaction | Choose file → Convert → Download: 3 actions | Choose file → Convert to PDF → Download: 3 actions. Keyboard: 9 Tab stops to the picker; the three selects are native | 3 vs 3 | tie | `04-document-display` |
| M6 | Options | Page size: one long page (default), A4, A3, A2, Letter, Legal. Orientation: auto, portrait, landscape. Viewport width in px. Margin as a number in px, in, cm or mm. Start delay 0–5 s. Region, language, hide cookie notices. **Screen or print styles** (screen by default). Address and date on the page | Page size: A4 (default), Letter, A3, Legal. Orientation: portrait, landscape. Margin: small 10 mm, none, large 25 mm. Always print styles. Choices remembered; a file's own `@page` wins. All three applied correctly (A4 595×842 pt; Letter landscape 792×612 pt) and sent as chosen | 10 options vs 3 | **lose** (G-3; partly by design, no waiver) | `06-options`, `06-options-390` |
| M7 | Processing time | Not measured (task refused) | Convert → Download ready: 8.71 s (worker starting, in line 1.6 s), 4.83 s, 10.11 s (other file; "Converting" alone took 7.4 s) | Median 8.7 s of 3 | not compared; see G-4 | `07-processing` |
| M8 | Output fidelity | No output (task refused) | 2 pages, the chosen size, qpdf clean, tagged, title kept, fonts subsetted, 45,938 B. Text complete on both pages, table, band, background, embedded picture and page break right, screen-only line hidden. **`scripts-test.html`: Chinese, Japanese and Korean are drawn as empty boxes** (the characters stay in the text layer); Arabic, Hebrew, Hindi, Thai, Russian, Greek, Tamil, Bengali and symbols are right; emoji in one colour | 3 of 13 scripts unreadable | **lose** on its own terms (G-1): text the user wrote cannot be read in the PDF. Reference half not compared | `08-output-page-1`, `08-output-page-2`, `08-output-scripts` |
| M9 | Errors and limits | Not run | A PDF and an 11 MB file: refused before any upload, 0 non-GET requests, file named in the message | – | tie (reference side not run; ours matches its spec) | `09-errors-wrong-type` |
| M10 | Privacy and cost | Uploads the file on choosing it. States 3 tasks an hour; my third task call inside two minutes got a human check | Uploads only after Convert; says so, and says nothing is fetched and no script runs. 6 an hour and 20 a day, no payment asked, no prompt in 5 jobs in 90 s | – | win | `07-processing` |
| M11 | Look and motion | Form with labels; options push the button down the page | Three selects and the button in one row; result shows the document | – | win | `04-document-display`, `11-result` |
| M12 | First screen fit | With a file in at 1280×632 the options and the button do not fit one screen; the page scrolls itself to them. Other sizes and the result not captured | Picker, the three selects, Convert and Download in view at 1366×657, 1280×632, 1536×730, 1920×969. At 390×664 Convert is docked at y=602 and the selects sit behind an options button beside it. No sideways scroll | – | win | `04-document-display`, `06-options-390`, `12-result-390` |

### P0, Lighthouse, axe, SEO

- Staging AC (AC-1854): a real HTML file converts end to end at 1280 and 390, 3 of 3, and downloads as `<name>.pdf`; a file that links to a picture on the internet comes back without it. **Not checked:** the worker's logs. The other ACs are CI's.
- Lighthouse mobile performance: **97** median of 3 (95, 99, 97). LCP 1.3–1.4 s, CLS 0, TBT 100–250 ms. Accessibility 100, best practices 100.
- axe: 0 violations on landing and file-loaded (1280 and 390), the options sheet (390) and the result (1280).
- SEO: Lighthouse SEO 66 from one audit, `is-crawlable`: staging sends `x-robots-tag: noindex, nofollow` and `Disallow: /`, right for staging. The page has one `h1`, a 55-character title, a 148-character description that says files are deleted after 2 hours, a canonical and hreflang to the public host, `index, follow`, an OG image, a sitemap entry and one JSON-LD graph that parses (WebApplication, BreadcrumbList, HowTo, FAQPage with 7 answers). The FAQ answers match what I measured (file only, nothing fetched, no scripts, 6 an hour). No open crawl, canonical or structured-data finding. Re-check on the public URL.
- Core Web Vitals: lab only (no field data for staging). LCP 1.3–1.4 s, CLS 0, TTFB 0.12–0.14 s, 325 KB transferred.

### Gaps

Blocking means the tool cannot pass without a fix or a written owner waiver.

1. **G-1 (M8, blocks).** Chinese, Japanese and Korean text prints as empty boxes (`08-output-scripts.png`; also the one Japanese word in `08-output-page-1.png`). The worker has no font for them, and the page may not fetch one. Fix: add CJK fonts to the worker image (Noto Sans CJK, SIL OFL) so Chromium falls back to them, and add a worker test that prints one line of each and checks the glyphs are not the missing-glyph box. Same root cause as Word to PDF's G-1; one fix serves both. A colour emoji font would be a bonus.
2. **G-2 (M2, blocks unless waived).** No web address and no pasted code. The spec defers both (a fetcher that cannot reach private addresses needs its own spec). Pasted code needs no fetcher: a text box whose content is uploaded as the file would close a third of this gap inside today's safety model. For the rest, the owner records a waiver here or the address source gets its spec.
3. **G-3 (M6, blocks unless waived).** Options the reference has and we lack, in the order a user is likely to miss them: screen or print styles (we always print with print styles, so a page that hides content for print cannot be captured as it looks on screen), one long page, a custom margin value, a viewport width, A2. The delay, region, language and cookie-notice options only matter for live addresses and can ride with G-2. Fix the first three, or waive.
4. **G-4 (M7, cannot be judged yet).** 4.8–10.1 s for a 6 KB file. The 1 KB scripts file spent 7.4 s in "Converting" on a worker that had just finished another job. For comparison Word to PDF does a warm run in 3.8 s. Find where that time goes (Chromium start, font lookup for missing scripts, or a second instance starting). The 1.65 s status interval and the 0.36 s hold on "Done" add up to 2 s here too.
5. **G-5 (M3, wording).** In line at #1 the pill says "About 1 min" while the job API says 20 s and the wait was 1.6 s. Show seconds under a minute.
6. **G-6 (M2, wording).** The Google Drive menu says the file comes straight to the device; on this tool the next step uploads it.
7. **G-7 (re-run needed).** M3, M7 and the reference half of M8 and M12 need one completed reference task with `order-summary.html` (and its result and 390 captures). Book one slot with the lead in a quiet hour, with no other reference task before it. Everything else on the reference side is cached; a re-check of our side needs no further task.
