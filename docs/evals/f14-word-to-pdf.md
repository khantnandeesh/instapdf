# Key checks: F14 Word to PDF

**Verdict (run 2, 2026-12-06): PASS, with one condition and one thing for the owner to rule on.** No micro-check is lost. Both run 1 losses are closed: Chinese, Japanese and Korean text is drawn (M8), and the conversion starts when the file is chosen, so the job takes two actions, the same as the reference (M5). Lighthouse is 99 and axe is clean. The condition: the lead confirms from the bucket listing that a job's files are gone after Cancel and within 2 hours (the half of AC-1826 I cannot see). For the owner: the first conversion after an idle hour took 16.7 s against the reference's 6.5 s. By the median rule this is not a loss (three runs in a row: 4.6 s median), but it is what a visitor on a quiet day gets, and nothing was built for it.

**Lead's note on the condition (2026-12-06, 04:02 UTC): met.** The staging bucket listing held 14 objects, all results (`jobs/<id>/out`), for the 16 jobs run since 02:38 UTC: no upload was left behind, and the cancelled job and the failed one had no object at all. No result from 5 December was there, although the bucket's own lifecycle rule only deletes after a day, so the 15-minute sweep is what removed them, inside its 2 hours. On the limit that never refused: the allowance is per browser on an address (6 an hour) with 30 an hour for the address, and the lead's six jobs and the judge's five came from two differently set up browsers, so both were inside their own allowance and the address was at 11 of 30. That is the design, not a miss; the refusal message is still unseen by the judge.

**Lead's measurement after the warm-up shipped (2026-12-06, 06:01 UTC, staging `0a0111b`).** One cold conversion after an idle hour, `cjk.docx`: 21.4 s from choosing the file, then 5.9 s warm. The worker's log: container start to server up 5.1 s, warm-up 9.7 s (clients 6.6 s, HTML 9.4 s, Word 9.7 s, all `ok`), the job itself 1.8 s (it was 6.3 s cold in run 2). The early wake did not reach the worker: its permission is not applied yet (owner's go pending), so the ping was answered 403. So today a cold start is about 5 s **slower** than in run 2, because the job now waits for the whole warm-up; the gain only arrives when the wake gives the container its head start. G-3 stays open until AC-1866 is measured with the permission applied.

**Lead's measurement with the wake's permission applied (2026-12-06, 08:09 UTC, staging `3bc7833`).** File chosen 5 s after opening the chooser, worker idle two hours: 16.5 s, then 5.4 s warm. The wake reached the worker and started a container, but its call was still held open when the job arrived, so Cloud Run started a **second** container for the job (ready 5.4 s after the first) and the job ran there. AC-1866's "one container" fails; the fix is to give the wake's call up once it has left.

**Lead's measurement after the wake's call was shortened (2026-12-06, 18:17 UTC, staging `bb84c6e`).** Same test, worker idle ten hours: 16.5 s again, 5.4 s warm, and again two containers. Giving the call up after 0.8 s changes nothing on Cloud Run's side: its log shows the `/health` request held 9.7 s and answered 200, so the starting container's one request slot stays taken and a job that arrives inside the start (here 6 s in) gets a second container. The wake only helps when the file is chosen after the first container is ready (about 10 s after the chooser opens). AC-1866 stays failed. The fix that remains is to let a container hold the wake and one job together (two requests, one job at a time inside the worker), which changes an existing Cloud Run setting and needs the owner's go.

Run 1 (2026-12-05) was FAIL; it is kept below.

## Run 2 (2026-12-06)

- Run: 02:41–03:56 UTC, by parity-evaluator. Lean key checks on our side only, against the cached reference evidence from run 1.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app/word-to-pdf, `/api/health` version `17146d5` at the start and at the end (no redeploy during the run).
- Reference: **0 tasks** on its Word tool. Everything on its side is run 1's cache (one sample, 2026-12-05).
- Files: the run 1 fixtures (`field-report.docx`, `scripts-test.docx`, `locked-report.docx`, a `.txt` and a 101 MB file).
- Our jobs: **6 on this tool** (4 conversions, 1 password failure, 1 cancel), 10 across both server tools: 5 at 02:50–02:52 UTC and 5 at 03:53–03:55 UTC. None was refused for the limit (see "Not checked").
- Harness: as run 1 (Playwright headless Chromium, 1280×632 and 390×664 with phone emulation, result also at 1366×657, 1536×730, 1920×969; pikepdf and pypdfium2 for the outputs). I read no source and no builder notes.
- Evidence (not in git): `/mnt/project-files/evals-cache/f14-word-to-pdf/run2/` (our outputs, captures, logs with job ids removed, `lighthouse/`, `scripts/`). Side by sides: `/mnt/project-files/comparisons/f14-word-to-pdf/` (run 1's moved to `run1/` there). Notes and hashes: `docs/evals/cache/f14-word-to-pdf/manifest.json`.

### Micro-checks

Captures are file names in `/mnt/project-files/comparisons/f14-word-to-pdf/`.

| # | Check | Reference (run 1 cache) | Ours (run 2) | Numbers | Result | Captures |
|---|---|---|---|---|---|---|
| M1 | Landing | Heading, a subtitle, one button, two lines of limits | Heading, one button, two short lines | Load event: reference 1,320 and 995 ms; ours 1,276, 800, 765 ms. Words before the button: 12 vs 3 | tie | `01-landing`, `01-landing-390` |
| M2 | Upload start | Click, drop, three cloud sources, web address. Converts on choosing | Click, drop, paste, Google Drive. Converts on choosing. The cloud menu now says "Uploaded securely, deleted after 2 hours." | – | tie (as run 1: one working cloud source ties; a real Drive pick, drop and paste were not re-run here, each would spend a conversion) | `02-upload-start` |
| M3 | Progress | Thin bar, then a spinner. No percentage, no place in line | Upload percentage, place in line with an estimate in seconds, "Converting", each with Cancel | In line: "About 20 sec" shown, the wait was 7.4 s (cold). Upload 0% → 100% in 0.8–1.1 s | win | `03-progress`, `03-progress-390`, `07-processing` |
| M4 | Document display | File name only; no page preview on its result in run 1 | Tile with a DOCX badge, name and size while it runs. Result: both pages in a viewer with zoom and full screen | Preview 321×416 px at 1280×632, 246×319 at 390 | tie | `11-result` |
| M5 | Interaction | Choose file → Download: 2 actions | Choose file → Download: **2 actions**. One job request per file chosen, sent with no press. After Cancel, a failure or the result, nothing starts by itself (0 further requests in 4–10 s) | 2 vs 2 | tie (run 1 G-2 closed) | `03-progress` |
| M6 | Options and limits | No options. 50 MB or 200 pages, 3 tasks an hour, 2 formats | No options. 100 MB, no page limit, 6 an hour and 20 a day, 4 formats, no payment asked | – | win | `01-landing` |
| M7 | Processing time | File chosen → Download ready **6.49 s**, one run | File chosen → Download ready, three runs in a row: 8.66 s (first Word job on a running worker), **4.63 s**, 4.46 s (the other fixture). After an hour idle, at 390: **16.65 s** (7.4 s in line, 6.3 s converting) | Median of the three in a row 4.63 s vs 6.49 s. Cold 16.65 s vs 6.49 s | win on the median, same method as run 1. The cold start is still open (gap 1) | `07-processing`, `03-progress-390` |
| M8 | Output fidelity | 2 pages, Letter, qpdf clean, all text. Bullets drawn as a wrong symbol. Not tagged, no bookmarks. 1,150,996 B | 2 pages, Letter, 0° turn, qpdf clean. Page 1 text identical word for word; page 2 has every word, the Japanese one included. Bullets right. Tagged, bookmarks. **93,723 B**. `scripts-test.docx`: all 13 lines complete, Chinese 11 of 11 characters, Japanese 17 of 17, Korean 10 of 10 | Render difference 6.8 and 3.9 of 255 (same line and page breaks; spacing 1–2 pt tighter a paragraph, as run 1). 12 times smaller | win (run 1 G-1 closed) | `08-output-page-1`, `08-output-page-2`, `08-output-scripts` |
| M9 | Errors and limits | Not run | Wrong type and 101 MB: refused before any upload, 0 non-GET requests, file named, at 1280 and 390. Password: named plainly after 3.5 s, the status line is emptied, the main button is **Replace file**. Cancel while converting: DELETE answered 204 in 0.26 s, "Cancelled. Your upload was deleted.", the job answers 404, the file stays with Convert to PDF | – | tie (reference side not run; ours matches its spec) | `09-errors-*`, `09-cancel` |
| M10 | Privacy and cost | Uploads on choosing. Says deleted after 2 hours. Has a delete-now button on its result. A third task in two minutes got a human check | Uploads on choosing now, and says so on the card, in the cloud menu and in the guide. Upload goes straight to the bucket path the policy names; `connect-src` is `'self'` plus that one path. 5 jobs in 2 minutes with no prompt. No delete-now on the result (gap 3) | – | win (double the free limits, no payment, no prompt) | `01-landing`, `11-result` |
| M11 | Look and motion | Plain; result card with share buttons and follow-on links | Minimal; one message at a time; result shows the document | – | win | `11-result`, `12-result-390` |
| M12 | First screen fit | Button in view on landing; Download in view on the result at 1280 and 390. Other sizes not measured | Picker in view on landing, Download in view on the result at 1366×657, 1280×632, 1536×730, 1920×969 (y=80) and 390×664 (docked, y=601). No sideways scroll | Result preview 66% of the height at 1280×632, 78% at 1920×969 | tie | `11-result`, `12-result-390`, `12-result-1920` |

### P0, Lighthouse, axe, SEO

- Staging AC (AC-1826): a real `.docx` converts end to end at 1280 and 390, 4 of 4, and downloads as `<name>.pdf`. After Cancel the job and its result answer 404 at once and 10 s later. **Not checked:** the bucket itself; the lead confirms from the bucket listing. The other ACs are CI's.
- Lighthouse mobile performance: **99** median of 3 (99, 99, 99; one earlier probe run 93). LCP 1.3–1.4 s, CLS 0, TBT 100–120 ms. Accessibility 100, best practices 100.
- axe: 0 violations on landing and the cloud menu (1280 and 390) and on the result (1280 and 390).
- SEO: Lighthouse SEO 66, `is-crawlable` only: staging sends `x-robots-tag: noindex, nofollow` and `Disallow: /`, right for staging. One `h1`, a 50-character title, a 144-character description that says files are deleted after 2 hours, canonical and hreflang to the public host, `index, follow`, OG image 200 on staging, a sitemap entry, one JSON-LD graph that parses (WebApplication, BreadcrumbList, HowTo with 3 steps, FAQPage with 8 answers), headings in order, guide below the first screen (y=692). The guide's line about Noto fonts covering Chinese and Japanese is now true, and its how-to says there is nothing to press, which matches. No open crawl, canonical or structured-data finding. The public host answered 503 today, so the public-URL checks are still to do.
- Core Web Vitals: lab only (no field data for staging). LCP 1.3–1.4 s, CLS 0, TTFB 0.06–0.44 s, 304 KB transferred, 161 KB of it scripts.

### Run 1 gaps: closed or open

| Run 1 gap | State |
|---|---|
| G-1 CJK text dropped | **Closed.** Every Chinese, Japanese and Korean character is drawn and in the text layer; the font is subsetted (10 KB, against the reference's 1.08 MB whole font) |
| G-2 one more click | **Closed.** Starts on the file; 2 actions |
| G-3 cold start | **Open**, not built. 16.65 s after an hour idle; 8.66 s for the first Word job on a running worker |
| G-4 slow status and hold | **Closed as specified.** Status is asked about every 0.5 s while converting (1.65 s before) and Done is held 0.35–0.40 s. End to end the warm run is 4.5–4.6 s; see gap 2 for what is left |
| G-5 "About 1 min" | **Closed.** Seconds are shown ("About 20 sec") |
| G-6 status after a failure | **Closed** as far as seen: status emptied, Replace file is the main button. Its press was not verified (see "Not checked") |
| G-7 cloud menu wording | **Closed.** |
| G-8 line spacing | Open, small, unchanged |
| G-9 coverage | Open, unchanged |

### Gaps after run 2

None blocks by the pass rule. In order of weight:

1. **Cold start (M7; owner to rule).** 16.65 s after an hour idle against the reference's 6.49 s: 7.4 s waiting for a worker and 6.3 s converting. The first Word job on a worker that had just done an HTML job took 8.66 s (5.9 s converting, against 1.5 s on the next run). Across both runs, 3 of my 6 same-file runs were slower than the reference. Ideas inside scale-to-zero: wake the worker when the page loads or the file picker opens, start LibreOffice once at container start so the first document does not pay for it, enable startup CPU boost. Re-measure with one run after 30 minutes idle.
2. **0.9 s before the first request (M7, small).** After the file is chosen the job request leaves at +0.87 s (on HTML to PDF it leaves 0.27 s after Convert). Then the job, upload and start calls run one after the other: 1.1 s. Starting the job request at once would bring warm runs under 4 s.
3. **No delete-now on the result (M10, small).** Start over sends no request, so the PDF stays on the server until the 2-hour sweep. The reference offers a delete button on its result. Sending the job's DELETE on Start over (or a "Delete now" link beside "Deleted from our server in 2 hours") would make the privacy story stronger than the reference's.
4. **Status order for screen readers (M3, small).** For the first 0.3 s after the file is chosen the live status says "Converting", then "Uploading", then "Converting" again. It should say "Uploading" first.
5. **Estimate runs long (M3, small).** "About 20 sec" for a 7.4 s wait. Honest in direction; an estimate from recent real waits would be closer.
6. **CJK face (M8, small).** Chinese, Japanese and Korean all fall back to one sans face (the Hong Kong variant) even inside serif text; the reference used a Japanese serif. Prefer the serif CJK face in serif text and the language's own variant where the document names the language.
7. **Line spacing (M8, small, run 1 G-8).** 1–2 pt tighter a paragraph than the reference; no break moved in this file. Check a long document.

### Not checked in run 2

- The bucket after Cancel and after 2 hours (lead).
- **The per-visitor limit.** I was told this machine had used 6 conversions since 02:38 UTC and could be refused until about 03:41. It was not: my 5 jobs at 02:50–02:52 all ran. Either the earlier 6 were counted against another address (this machine reaches staging through a proxy) or the hourly limit did not hold. The lead should check the counter for 02:38–02:52 UTC; I did not try to provoke a refusal, so the refusal message is unseen.
- That pressing Replace file after a failure opens the file chooser (my script looked for the wrong control; CI's AC-1829 covers it). A re-run would cost one conversion.
- Drop, paste and a real Drive pick with a valid file (each starts a conversion), `.doc`, `.odt`, `.rtf`, a large file, the reference's error states and its result at 1366, 1536 and 1920.

## Run 1 (2026-12-05)

Kept as written on 2026-12-05, with the headings moved one level down. Its side-by-side captures are now in `/mnt/project-files/comparisons/f14-word-to-pdf/run1/`.

**Run 1 verdict: FAIL.** Two micro-checks are lost. M8 (output): Chinese, Japanese and Korean text in a document is silently left out of our PDF, where the reference draws it. M5 (interaction): ours takes one more click than the reference for the same job. No owner waiver is on record. Everything else ties or wins: we are faster once the worker is warm, the file is 12 times smaller, limits are double, and Lighthouse and axe are clean.

- Run: 2026-12-05, 20:30–21:43 UTC, by parity-evaluator. Lean key checks (workflow step 5), not an every-AC run.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app/word-to-pdf. `/api/health` reported `d2804f3` at 20:30 and `ee8e30f` at 21:43: **staging was redeployed during the run.** Runs 1–3 and all no-conversion checks are on `d2804f3`; the scripts, cancel and error runs (21:41–21:42) may be on either build.
- Reference: its Word to PDF tool. **2 tasks used** (20:32 and 20:33 UTC). The first was my mistake: on that page choosing a file starts the task at once, and my look-only step chose a file. Its output was not kept. The second was the planned run and is the evidence below. Plus 3 page loads.
- File on both sides: `field-report.docx` (38,987 B, made for this run with python-docx: 2 pages, headings, a 6-row table, a 600×300 picture, bullet and numbered lists, one line with accents, Japanese, Greek and ₹, a Times New Roman line and an Arial line). Ours only: `scripts-test.docx` (13 scripts, one line each), `fake-word.docx` (plain text), `locked-report.docx` (password set), a 101 MB file and a `.txt`.
- Our jobs: 7 on this tool (4 conversions, 1 cancel, 2 files meant to fail), 10 across both server tools, 5 in each of two hours (20:39–20:40 and 21:41–21:42 UTC), inside the 5-an-hour plan.
- Harness: Playwright (headless Chromium), 1280×632 and 390×664 (phone emulation, 2x), result also at 1366×657, 1536×730, 1920×969. Outputs checked with pikepdf (structure, fonts, qpdf syntax check) and pypdfium2 (text, 100 dpi renders). I read no source.
- Evidence (not in git): `/mnt/project-files/evals-cache/f14-word-to-pdf/` (reference output, captures and network log at the top level; `ours/`, `lighthouse/`, `scripts/`, `fixtures/`). Side by sides for the owner: `/mnt/project-files/comparisons/f14-word-to-pdf/`. Notes and hashes: `docs/evals/cache/f14-word-to-pdf/manifest.json`.

### Micro-checks

Captures are file names in `/mnt/project-files/comparisons/f14-word-to-pdf/`.

| # | Check | Reference | Ours | Numbers | Result | Captures |
|---|---|---|---|---|---|---|
| M1 | Landing | Heading, a subtitle, one button, two lines of limits | Heading, one button, two short lines | Load event: reference 1,320 and 995 ms (one sample per width); ours 1,220, 902, 880 ms, usable at 1.09–1.43 s. Words before the button: 12 vs 3 | tie | `01-landing`, `01-landing-390` |
| M2 | Upload start | Click, drop, Dropbox, Google Drive, OneDrive, web address. `.docx` and `.doc` | Click, drop, paste (Ctrl+V), Google Drive. DOCX, DOC, ODT, RTF. File tile and button ready 0.21–0.26 s after choosing | – | tie (F3 ruling: one working cloud source ties; the Drive pick was not re-verified here, and we have no web-address source) | `02-upload-start` |
| M3 | Progress | Thin bar, then a spinner with "processing". No percentage, no place in line | Upload percentage, then the place in line with an estimate, then "Converting", each with Cancel | Ours: 0% → 100% in 0.6–1.4 s. See G-5 on the estimate | win | `03-progress`, `07-processing` |
| M4 | Document display | File name only before converting. Result card: name, no page preview drawn in this run | Blank sheet with a DOCX badge, name and size before converting. Result: both pages in a viewer with zoom and full screen, "2 pages, 88.7 KB" | Preview 321×416 px at 1280×632, 246×319 at 390 | tie (neither shows the document before converting) | `04-document-display`, `11-result` |
| M5 | Interaction | Choose file → converts by itself → Download: **2 actions** | Choose file → Convert to PDF → Download: **3 actions**. Keyboard: 9 Tab stops to the picker, Enter and Space open it; Remove and Replace on the tile | 2 vs 3 | **lose** (G-2) | `04-document-display` |
| M6 | Options and limits | No options. 50 MB or 200 pages, 3 tasks an hour, 2 formats | No options. 100 MB, no page limit, 6 an hour and 20 a day, 4 formats, no payment asked | – | win | `01-landing` |
| M7 | Processing time | File chosen → Download ready **6.49 s** (task start → ready 4.79 s). One run | Convert → Download ready: **3.81 s** median of 3 on the same file (21.53 cold, 3.82, 3.81). A second cold start, other file: 14.44 s. Add 0.26 s from choosing the file | Warm 4.1 s vs 6.5 s end to end; cold 14–22 s vs 6.5 s | win on the median; the cold start is G-3 | `07-processing` |
| M8 | Output fidelity | 2 pages, Letter, 0° turn, qpdf clean. All text there, the Japanese word included. Bullets drawn as a wrong symbol. Not tagged, no bookmarks. **1,150,996 B** (a 1.08 MB CJK font carried whole) | 2 pages, Letter, 0° turn, qpdf clean. Page 1 text identical word for word. Page 2: **the Japanese word (東京) is gone**, not drawn and not in the text, with a gap where it was. Bullets right. Tagged, with bookmarks from the headings. Picture stream byte-identical to the reference's. **90,873 B** | Render difference 6.8 and 3.8 of 255 (line spacing differs by 1–2 pt a paragraph; same line and page breaks). `scripts-test.docx`: Chinese 1 of 11 characters kept, Japanese 2 of 17, Korean 0 of 10; Arabic, Hebrew, Hindi, Thai, Russian, Greek, Tamil, Bengali, symbols and emoji all complete | **lose** (G-1) | `08-output-page-1`, `08-output-page-2`, `08-output-page-2-crop`, `08-output-scripts` |
| M9 | Errors and limits | Not run (no task left) | Wrong type and 101 MB: refused before any upload, 0 non-GET requests, file named in the message. Text named `.docx`: "couldn't be read as a document" after 3.1 s. Password: named plainly after 3.3 s. Cancel in line: DELETE answered 204 in 0.3 s, "Cancelled. Your upload was deleted.", job then 404 | – | tie (reference side not run; ours matches its spec) | `09-errors-*`, `09-cancel` |
| M10 | Privacy and cost | Uploads on choosing the file. Says deleted after 2 hours. My third task inside the hour was answered with HTTP 430 and a human check | Uploads only after Convert, straight to the bucket; says so on the page and the result ("Deleted from our server in 2 hours"). 5 jobs in 90 s ran with no prompt. `connect-src` is `'self'` plus the one upload path; `/merge-pdf` keeps `'self'` only | – | win | `01-landing`, `11-result` |
| M11 | Look and motion | Plain; result card with share buttons and 8 follow-on links | Minimal; one message at a time; result shows the document | – | win | `11-result`, `12-result-390` |
| M12 | First screen fit | Button in view on landing (1280, 390). Download in view on the result at 1280 (y=245) and 390 (y=194). Other sizes not measured cleanly | Picker, Convert and Download in view at 1366×657, 1280×632, 1536×730, 1920×969 and 390×664 (Convert and Download at y=80, at 390 docked at y=602). No sideways scroll anywhere | Result preview takes 66% of the height at 1280×632, 78% at 1920×969 | tie | `11-result`, `12-result-390`, `12-result-1920` |

### P0, Lighthouse, axe, SEO

- Staging AC (AC-1826): a real `.docx` converts end to end at 1280 and 390, 4 of 4 conversions, and downloads as `<name>.pdf`. After Cancel the job answers 404 at once. **Not checked:** that the bucket is empty (I do not read infra; the lead should confirm from the bucket listing). The other ACs are CI's.
- Lighthouse mobile performance: **98** median of 3 (96, 98, 99). LCP 1.3 s, CLS 0, TBT 90–220 ms. Accessibility 100, best practices 100.
- axe: 0 violations on landing and file-loaded (1280 and 390) and on the result (1280).
- SEO: Lighthouse SEO 66 from one audit, `is-crawlable`: staging sends `x-robots-tag: noindex, nofollow` and `Disallow: /`, right for staging. The page has one `h1`, a 50-character title, a 144-character description that says files are deleted after 2 hours, a canonical and hreflang to the public host, `index, follow`, an OG image (200), a sitemap entry and one JSON-LD graph that parses (WebApplication, BreadcrumbList, HowTo, FAQPage with 8 answers). One open finding: the feature text says Noto fonts cover Chinese and Japanese, which is untrue today (G-1). Re-check on the public URL.
- Core Web Vitals: lab only (no field data for staging). LCP 1.3 s, CLS 0, TTFB 0.11–0.39 s, 322 KB transferred.

### Gaps

Blocking means the tool cannot pass without a fix or a written owner waiver.

1. **G-1 (M8, blocks).** Chinese, Japanese and Korean text is dropped without a word. Steps: convert a document holding 東京, 你好 or 안녕하세요; the PDF has a gap there and the text layer does not hold the characters (`08-output-page-2-crop.png`, `08-output-scripts.png`). The reference draws them. The page also promises them ("Noto fonts cover ... Chinese and Japanese"). Fix: add CJK fonts to the worker (Noto Sans/Serif CJK, SIL OFL) and make them the fallback for those scripts; add a worker test that converts one line each of Chinese, Japanese and Korean and reads the characters back. Until then, take the claim off the page. Watch the file size: the reference's output is 1.15 MB because it carries its CJK font whole; ours should stay subsetted.
2. **G-2 (M5, blocks unless waived).** One more click than the reference: this tool has no options, yet the user must press Convert after choosing. Fix: start the conversion as soon as one valid file is chosen (Cancel stays), or record an owner waiver that asking before an upload is intended.
3. **G-3 (M7, does not block: the median wins).** The first conversion after idle took 21.5 s and 14.4 s against the reference's 6.5 s. About 5 s is waiting in line for a worker and 7–14 s is the first conversion. Ideas inside scale-to-zero: wake the worker when the file is chosen (before Convert), warm LibreOffice at container start, enable startup CPU boost.
4. **G-4 (M7, small).** Status is asked every 1.65 s and "Done" is held 0.36 s before Download appears: up to 2 s of a 3.8 s run. A shorter first interval (0.5 s) and no hold would bring warm runs near 2.5 s.
5. **G-5 (M3, wording).** In line at #1 the pill says "About 1 min" while the job API says 20 s and the wait was 5 s. The mission asks for an honest estimate: show seconds under a minute.
6. **G-6 (M9, small).** After a failed conversion the status region still reads "1st in line" or "Converting" beside "That didn't work." For a password-protected or unreadable file the main button is "Try again", which uploads the same file to fail the same way and spends one of the visitor's 6 an hour; make "Replace file" the main action for those two errors.
7. **G-7 (M2, wording).** The Google Drive menu says the file comes straight to the device; on this tool the next step uploads it. Use the server tools' wording there.
8. **G-8 (M8, small).** Line spacing is 1–2 pt tighter a paragraph than the reference's for the same fonts. No break moved in this file; check a long document for page drift.
9. **G-9 (coverage).** Not compared: `.doc`, `.odt` and `.rtf` on the reference, its error states, a large file, its result screen at 1366, 1536 and 1920 (my captures there were scrolled), a real Drive pick, the bucket after 2 hours. A re-check of our side after fixes needs no new reference task: the reference output and captures are cached.
