# Key checks: F17 Fill & sign

**Verdict: PASS on the six key checks.** Speed, steps, privacy and the phone layout are ours. Output is a tie: both files are correct, ours has the sharper signature, the reference leaves the form's own drawing alone and makes a smaller file. Options is a tie, and it is the one judgement call in this run: the reference has a camera tab and more handwriting styles, ours has initials, redo, signing into the form's signature box, a far larger font list and no limits (see G-1; if the owner reads the missing camera as a lost control, this check flips to FAIL until it is added or waived). Nothing blocks. Twelve minor gaps are listed.

- Run: 2026-11-29, 15:36–16:10 UTC, by parity-evaluator. Lean key checks (six checks set by the lead), not an every-AC run.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app/sign-pdf, `/api/health` reported `3fea17dba88ca16b76ed0829a00e900253b8bda6`. Beta, noindex.
- Reference: its fill and sign tool, free tier, no sign-in or payment. **1 task used, at 16:03:09 UTC** (booked slot 16:00–16:59). One page load at 16:00:17; the file uploaded at 16:00:37; the typed signature uploaded as a picture at 16:02:18; the result file fetched once at 16:04:41. 88 requests from the page in all (the load's own files, two uploads, the task, the result frame) plus the one fetch. The task was not refused and nothing was retried. The page load's own files arrive faster than one a second; every request I started myself was more than a second apart.
- File: `forms/form-basic.pdf` (1 page, A4, 15,769 B, 11 fields). On ours also `alpha.pdf` (3 plain pages). Used as input files only; I read no source.
- Task, the same on both: type "Ada Evaluator" into the Name field, tick Agree, add the text "Ada Evaluator 2026-11-29" above the form, add a typed signature "Ada Evaluator" to the right of the checkbox, download.
- Harness: Playwright (headless Chromium), 1280×720 and 390×844. Outputs checked with pikepdf (field values, appearance streams, content, fonts, images) and pypdfium2 (text, character boxes, renders at 2× and 3× against the source, with form drawing on). `qpdf --check` was not available; both sides' files open cleanly in pikepdf and PDFium.
- Evidence (not in git): `/mnt/project-files/evals-cache/f17-fill-sign/run1/` (`ref/`, `out/`, `shots/`, `scripts/`). Side by side, reference left: `/mnt/project-files/comparisons/f17-fill-sign/` (`01-landing-1280`, `02-loaded-1280`, `03-text-1280`, `04-sign-dialog-1280`, `05-signed-1280`, `06-result-1280`, `07-landing-390`, `08-editor-390`, `09-result-390`, `10-output-page1`, `11-output-crop`). Notes and hashes: `docs/evals/cache/f17-fill-sign/manifest.json`.

## Checks

| # | Check | Reference | Ours | Result |
|---|---|---|---|---|
| 1 | Options | Text (bold, italic, size, about 40 fonts, colour, move, duplicate, delete); fill the file's own fields; signature by typing (**12 styles**, 7 colours, all blues, greys and black), drawing, a picture, or **the camera**; keep the signature; undo; zoom; a page grid. Free limits apply (tasks per hour, file size, pages) | Select, Text, Sign and nothing else (ten tools on `/edit-pdf`). Text: a font list of well over 100 plus fonts from the device, size, bold, italic, underline, alignment, colour, duplicate, order. The file's own fields filled in place, a "next empty field" chip, a warning for a required field left empty. Signature by typing (8 styles, 5 colours: black, blue, red, green, purple), drawing or a picture; **signature or initials**; kept on the device; a click on the form's own signature box signs into it; undo **and redo**; rotate, duplicate, delete pages; Save as. One PDF up to 200 MB, no hourly limit. **No camera; 8 styles against 12** | **PASS** (tie) |
| 2 | Output correctness | Name = "Ada Evaluator", Agree = Yes, other values kept. Typed text is real text, 10 pt, where it was put. Signature is a 342×51 px picture drawn 149×22 pt (about 165 px per inch), centred 3 pt below the click. The form's own tick and field box are kept as drawn; no pixel changes anywhere else. 19,499 B (+3.7 KB) | Name = "Ada Evaluator", Agree = Yes, other values kept, every field still fillable. Typed text is real text, 12 pt, where it was put (within 1 pt). Signature is drawn as text in an embedded handwriting font, so it is sharp at any zoom, centred within 2 pt of the click (1280 and 390). No pixel changes outside the edits, **but the tick and the filled field's box are redrawn by us** (G-3). 24,488 B (+8.7 KB) (G-4). Same result at 390, on a plain file, and when signing into the form's signature box | **PASS** (tie) |
| 3 | Speed, click to Download | Task accepted, result page asked for after 0.83 s, its last file in by 1.50 s; then a second click and 0.61 s to fetch the file. One run only | **0.78 s** median of 4 (0.74, 0.79, 0.81, 0.77) from the click to the file arriving, in one click. 0.92 s at 390. Opening the 16 KB file takes 1.9–2.1 s to the first usable field (G-5) | **PASS** (win) |
| 4 | Steps to finish | 13: choose file, type, tick, Text, click the page, type, Sign, New signature, type the name, pick a style, click the page, Apply, Download | 11: choose file, type, tick, Text, click the page, type, Sign, type the name, Place, click the page, Download. For a second signature the saved one is offered (seen, not counted) | **PASS** (win) |
| 5 | Privacy | 5 POSTs: the file is uploaded on choosing it, the typed signature is uploaded as a picture, and a task is posted; the result comes back from the server | **0 non-GET requests, 0 requests to another origin, 0 websockets** in 4 runs at 1280 and 1 at 390 (HAR kept for one). CSP `default-src 'self'`, `connect-src 'self'`. "Your files stay on this device" and "Done on this device" match what was measured | **PASS** (win) |
| 6 | Phone layout at 390 | Landing fits. With the file open the page is drawn 1,155 px wide in a 390 px window, so most of the form is off the right edge and needs sideways scrolling; the tool bar and the apply button stay in view. Result fits. Taken by narrowing the 1280 session, not from a fresh phone load (see "Not checked") | No sideways scroll on landing, file open, signature dialog, signed page or result. The whole page fits the width; tools are docked at the bottom (48 px targets), Download at the top right. A tap on a field opens a large entry bar with the field's name and Next. Fields themselves are small at this width (the checkbox is 9 px), which leads to G-2 | **PASS** (win) |

Also seen on ours: the tool keys T, S and V work and twelve other letter keys do nothing (AC-660); the card after a download offers Compress, Edit PDF and Merge (AC-662); a text file is refused with a plain reason, a locked file asks for its password, a damaged file says so.

## Lighthouse, axe, SEO

- Lighthouse and axe are **not installed on this host** and I may not install tools, so neither was run. This is a gap in this eval, not a pass.
- In their place, lab numbers from the same browser at 390 with 4× CPU slowdown and a slow-4G-like link, 3 loads: LCP 1.42, 1.06, 1.16 s (median 1.16 s); CLS 0 in all three; time over 50 ms in long tasks 262–382 ms; first byte 0.21–0.43 s. Page weight on the wire 907 KB, of which script 412 KB (over the 300 KB starting guide in the performance skill, G-11). No field data exists.
- SEO, from the rendered page and headers: one `h1` ("Fill & sign"), title "Fill & sign PDF (beta) | BerryPDF", a description, `lang="en"`, canonical to the public host, `noindex, follow` in the page and `noindex, nofollow` in the header, not in the sitemap, no JSON-LD. All as the spec intends for a beta page. Re-check when it leaves beta.

## Gaps

None blocks. All are minor unless the owner rules otherwise on G-1.

1. **G-1 (check 1, minor; owner's call).** No camera route for a signature, and 8 typed styles against 12. Repro: Sign, then look at the tabs: Type, Draw, Upload; the reference has a fourth for the camera. The page's own policy header switches the camera off, so this is a choice, not an oversight. I counted it as offset by what ours adds. If it should match: a "Take a photo" entry on the Upload tab on phones would do, plus four more styles.
2. **G-2 (check 6, minor, but it changes a form value).** At 390 a tap just beside the checkbox changes a different field. Repro: 390×844 with touch, open `forms/form-basic.pdf`, tap at x=125, y=329 (10 px right of and 8 px below the centre of the Agree box). Agree stays empty and Size changes from "medium" to "small", with no message. The radio's touch area reaches about 15 px above it, the checkbox's does not reach 8 px below. Give neighbouring fields touch areas that do not overlap, nearest field wins, or zoom to the field first.
3. **G-3 (check 2, minor).** The tick and the filled field's box are redrawn. Repro: run the task, compare the Agree box and the Name box with the source at 3×: our tick is a different, smaller shape than the one the form carries, and 475 pixels of the Name box's border differ slightly where there is no text. The reference changes only the text. Keep the form's own "on" drawing and its own box, and add only the value.
4. **G-4 (check 2, minor).** The file grows by 8.7 KB against the reference's 3.7 KB (two font subsets; 12.7 KB at 390). Fine for sharpness, but the subsets could be smaller.
5. **G-5 (check 3, minor).** Opening a 16 KB, one-page form takes 1.9–2.1 s before the first field can be used (4 runs). The reference shows its page area 0.57 s after choosing the file, upload included. The two clocks are not the same event, so this is not scored, but 2 s for this file is slow.
6. **G-6 (check 1, minor).** In the signature dialog every style tile cuts a 13-letter name short ("Ada Evaluat…") at 1280 and 390, so the styles cannot be compared in full. The reference shows the whole name in every style.
7. **G-7 (spec).** In this mode each page still has "Insert blank page after" among its page buttons. The spec says there is no blank page in this mode (it names the File menu). Decide which is meant.
8. **G-8 (check 1, minor).** Signature colours: ours has no grey and one blue; the reference has four blues and two greys. Ours has red, green and purple, which the reference lacks. A dark grey and a darker blue would cover it.
9. **G-9 (wording).** After the download the chip reads "1 required empty" and the card "1 required field is empty", with no link to the field from the card. I did not test whether the chip jumps to it; the card should offer the jump.
10. **G-10 (default).** Typed text starts at 12 pt; the reference starts at 10 pt, closer to the print on most forms. Not wrong, worth a look with real forms.
11. **G-11 (weight).** 412 KB of script on the wire for the landing page before any file is chosen.
12. **G-12 (coverage).** See below.

## Run 2 (29 Nov, staging 0c33735, options and G-2 only, ours only, cached reference evidence)

**Options is now a win; G-2 and G-6 are fixed.** Built after run 1 (spec AC-1297 to AC-1299):

- Fourteen typed styles; a 22-letter name shows whole in every tile at 1280 and 390.
- Camera: reached by an in-site link, the live view opens, Take photo gives a cleaned picture and the camera stops on every way out. On a phone the button opens the camera through a capture input; a photo of ink on unevenly lit grey paper comes back as the ink alone, cut to the ink. `Permissions-Policy: camera=(self)` on every page checked. No non-GET request.
- G-2: run 1's tap now ticks Agree and leaves Size alone; 31 of 32 near-miss taps changed the nearest field or nothing.
- Fixed after run 2 (not re-checked): G-13.
- New, minor: **G-13** after Use camera, Type and back to Upload the camera starts again by itself. **G-14** ink colours sit below the fourteen tiles and need a scroll. **G-15** (note) a tap 12 px below the "large" radio selects it though the Colour list's corner is 0.8 px nearer. **G-16** (trivial) a 56-letter name is cut by 6 px in one tile at 390.

## Not checked

- Lighthouse and axe (not installed here).
- The reference from a fresh phone load: its 390 captures come from narrowing the desktop session, because only one page load was allowed. A real phone load may lay the page out differently, so check 6's reference column is a lower bound on evidence, and the win rests mainly on ours fitting with no sideways scroll.
- The reference's speed is one run, read from its request log, not from the screen.
- On both sides: drawing a signature, a picture signature, initials, lists, radio buttons, the comb field, multi-line text, a second page, turned pages, a scanned form, a large file, and saved signatures across visits. On the reference: its camera tab (seen, not used), its error and limit states.
- AC-660's "a click on printed words does not open them" and the paste and drop cases; AC-662's "the downloaded file opens in Edit PDF" (the button is there; I did not follow it).
- `qpdf --check`.
- A re-check of our side needs no new reference task: the cache holds the reference's output, captures and request log.
