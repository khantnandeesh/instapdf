# Key checks: F14 HTML to PDF

**Verdict: FAIL.** Three micro-checks are lost and two could not be compared. M2 (ways in): the reference takes web addresses, a file and pasted code; ours takes a file only. M6 (options): the reference has ten options; ours has three. Both are intended by the spec, but a spec line is not a waiver and none is on record. M8 (output): Chinese, Japanese and Korean text comes out as empty boxes. M7 and the reference half of M8 are **not compared**: the reference answered my one task with a human check, so there is no reference output or timing. What we built works end to end at both widths, and Lighthouse and axe are clean.

- Run: 2026-12-05, 20:30–21:43 UTC, by parity-evaluator. Lean key checks (workflow step 5), not an every-AC run.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app/html-to-pdf. `/api/health` reported `d2804f3` at 20:30 and `ee8e30f` at 21:43: **staging was redeployed during the run.** Runs 1 and 2 and all no-conversion checks are on `d2804f3`; run 3 (21:41) may be on either build.
- Reference: its HTML to PDF tool. **1 task attempted, 0 completed.** At 20:34 UTC, with the file uploaded and the convert button pressed, the task call was answered with HTTP 430 and a "verify you are human" page. It was my third task call in two minutes (the other two were on its Word tool). I stopped the reference side there, as the rules say, and made no further request to it. What I hold: its landing page at 1280, its three source tabs, its options, and the file-chosen screen.
- File: `order-summary.html` (5,953 B, made for this run: a heading, a coloured band, a 6-row table with coloured header and striped rows, a page background colour, a 300×150 picture embedded as `data:`, a screen-only line hidden by `@media print`, a forced page break, then a picture linked from the internet and a box filled in by a script). Ours only: `scripts-test.html` (13 scripts), a PDF and an 11 MB file.
- Our jobs: 3 on this tool, 10 across both server tools, 5 in each of two hours, inside the 5-an-hour plan.
- Harness: Playwright (headless Chromium), 1280×632 and 390×664 (phone emulation, 2x), result also at 1366×657, 1536×730, 1920×969. Outputs checked with pikepdf and pypdfium2. I read no source.
- Evidence (not in git): `/mnt/project-files/evals-cache/f14-html-to-pdf/` (reference captures and network log at the top level; `ours/`, `lighthouse/`; scripts and fixtures are in `f14-word-to-pdf/`). Side by sides for the owner: `/mnt/project-files/comparisons/f14-html-to-pdf/`. Notes and hashes: `docs/evals/cache/f14-html-to-pdf/manifest.json`.

## Different by design

The spec says ours takes one file, fetches nothing and runs no script, so the worker cannot be used to reach other machines. I confirmed that this is what staging does and that the page says so:

- The picture linked from the internet is left out and its box is empty; the script's text is absent; the embedded picture, the background colours and the print rules are all applied (`08-output-page-1.png`, `08-output-page-2.png`).
- The limits line ("Pictures and styles must be inside the file"), the guide and three FAQ answers say it.
- Not checked: the worker's logs for outbound requests (AC-1854's second half). I do not read infra; the lead should confirm.

These differences still count in M2 and M6 below, because the pass rule only knows win, tie, lose and a written waiver.

## Micro-checks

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

## P0, Lighthouse, axe, SEO

- Staging AC (AC-1854): a real HTML file converts end to end at 1280 and 390, 3 of 3, and downloads as `<name>.pdf`; a file that links to a picture on the internet comes back without it. **Not checked:** the worker's logs. The other ACs are CI's.
- Lighthouse mobile performance: **97** median of 3 (95, 99, 97). LCP 1.3–1.4 s, CLS 0, TBT 100–250 ms. Accessibility 100, best practices 100.
- axe: 0 violations on landing and file-loaded (1280 and 390), the options sheet (390) and the result (1280).
- SEO: Lighthouse SEO 66 from one audit, `is-crawlable`: staging sends `x-robots-tag: noindex, nofollow` and `Disallow: /`, right for staging. The page has one `h1`, a 55-character title, a 148-character description that says files are deleted after 2 hours, a canonical and hreflang to the public host, `index, follow`, an OG image, a sitemap entry and one JSON-LD graph that parses (WebApplication, BreadcrumbList, HowTo, FAQPage with 7 answers). The FAQ answers match what I measured (file only, nothing fetched, no scripts, 6 an hour). No open crawl, canonical or structured-data finding. Re-check on the public URL.
- Core Web Vitals: lab only (no field data for staging). LCP 1.3–1.4 s, CLS 0, TTFB 0.12–0.14 s, 325 KB transferred.

## Gaps

Blocking means the tool cannot pass without a fix or a written owner waiver.

1. **G-1 (M8, blocks).** Chinese, Japanese and Korean text prints as empty boxes (`08-output-scripts.png`; also the one Japanese word in `08-output-page-1.png`). The worker has no font for them, and the page may not fetch one. Fix: add CJK fonts to the worker image (Noto Sans CJK, SIL OFL) so Chromium falls back to them, and add a worker test that prints one line of each and checks the glyphs are not the missing-glyph box. Same root cause as Word to PDF's G-1; one fix serves both. A colour emoji font would be a bonus.
2. **G-2 (M2, blocks unless waived).** No web address and no pasted code. The spec defers both (a fetcher that cannot reach private addresses needs its own spec). Pasted code needs no fetcher: a text box whose content is uploaded as the file would close a third of this gap inside today's safety model. For the rest, the owner records a waiver here or the address source gets its spec.
3. **G-3 (M6, blocks unless waived).** Options the reference has and we lack, in the order a user is likely to miss them: screen or print styles (we always print with print styles, so a page that hides content for print cannot be captured as it looks on screen), one long page, a custom margin value, a viewport width, A2. The delay, region, language and cookie-notice options only matter for live addresses and can ride with G-2. Fix the first three, or waive.
4. **G-4 (M7, cannot be judged yet).** 4.8–10.1 s for a 6 KB file. The 1 KB scripts file spent 7.4 s in "Converting" on a worker that had just finished another job. For comparison Word to PDF does a warm run in 3.8 s. Find where that time goes (Chromium start, font lookup for missing scripts, or a second instance starting). The 1.65 s status interval and the 0.36 s hold on "Done" add up to 2 s here too.
5. **G-5 (M3, wording).** In line at #1 the pill says "About 1 min" while the job API says 20 s and the wait was 1.6 s. Show seconds under a minute.
6. **G-6 (M2, wording).** The Google Drive menu says the file comes straight to the device; on this tool the next step uploads it.
7. **G-7 (re-run needed).** M3, M7 and the reference half of M8 and M12 need one completed reference task with `order-summary.html` (and its result and 390 captures). Book one slot with the lead in a quiet hour, with no other reference task before it. Everything else on the reference side is cached; a re-check of our side needs no further task.
