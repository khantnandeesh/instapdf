# Key checks: F6 Compress

**Verdict: PASS after run 2** (run 1 was FAIL on check 1, options). Both missing options now exist, are free and work, and the default is now 150 ppi, which beats the reference's default output on size and quality. No check is lost: 6 win, 2 tie. Run 2 did not contact the reference; it used the cached run-1 evidence. Open, non-blocking: notices cover parts of the result (G-4, G-7, G-8), the Done hold (G-3), and one decision on the media default (G-9). Run 2 is at the end of this file.

Run 1 verdict, kept for the record: FAIL. One check is lost: (1) options. The reference offers two free options we do not have (drop multimedia, optimise fonts). No owner waiver is on record. The other seven checks are won or tied, and the output is better than the reference's at the same file size. One finding needs a decision even though it does not block: our default (72 ppi) is softer than the reference's live default (144 ppi), see G-2.

- Run: 2026-11-28, 16:52–17:08 UTC, by parity-evaluator. Lean key checks (workflow step 5), not an every-AC run.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app/compress-pdf. `/api/health` reported `0914df2ad1899116393825ddad79bb1714bc59f9`.
- Reference: https://www.sejda.com/compress-pdf. **2 tasks used, at 17:00:24 and 17:01:13 UTC**, with 2 page loads (one per task) and nothing before 17:00. Only made-up files were sent.
- Independent: I read the spec, the discovery page (for the URL), `workflow.md` key checks and the F13 eval for format. No source code. `apps/web/tests/fixtures/photo.pdf` was used as an input file only.
- Harness: Playwright (headless Chromium), 1280×632 and 390×664; Lighthouse 12.8.2 (mobile, 3 runs); axe-core 4.14.1 injected. Outputs checked with pikepdf (structure, qpdf syntax check) and pypdfium2 (text, render); PSNR and SSIM computed against the original with numpy.
- Evidence (not in git): `/mnt/project-files/evals-cache/f6-compress/` (`files/`, `ref/`, `out/`, `shots/`, `lh/`, `scripts/`). Side by side, reference left: `/mnt/project-files/comparisons/f6-compress/`. Notes and hashes: `docs/evals/cache/f6-compress/manifest.json`.

## Test files (all made up)

| File | Size | What it is |
|---|---|---|
| `photos-300ppi.pdf` | 4,135,358 B | 4 pages, 8 synthetic photos at 300 ppi (JPEG), text, 4 links, 4 bookmarks, title/author/subject/keywords |
| `text-only.pdf` | 14,260 B | 12 pages of text, 12 links, 12 bookmarks, no pictures |
| `text-compact.pdf` | 6,392 B | The same, already packed tight: the file that cannot shrink |
| `photo.pdf` | 511,387 B | The repo fixture, 2 pages |

## Pass bar

| Gate | Bar | Result | OK |
|---|---|---|---|
| Key checks | none lost | 5 win, 2 tie, **1 lose (options)** | **no** |
| Real use on staging | works end to end | 4 files, both widths, 9 option sets, 3-file batch, password file | yes |
| Lighthouse performance, mobile | ≥ 90 | 96 / 98 / 98 | yes |
| axe critical | none | 0 violations of any level in 7 states | yes |

## Reference tasks

| # | Time (UTC) | File | File chosen → button | Upload finished | Click → result | Outcome |
|---|---|---|---|---|---|---|
| 1 | 17:00:24 | `photos-300ppi.pdf` | 1.82 s | 3.47 s | **between 1.6 s and 6.0 s** | 380,025 B ("91% less"), 4 pages, pictures at 936×648 (144 ppi), text identical, 4 links, 4 bookmarks, metadata kept, qpdf clean |
| 2 | 17:01:13 | `text-compact.pdf` | 0.31 s | 0.94 s | under 3 s | **"Sorry, task failed. Your PDF file is already very well compressed"**, with only a Back button. No file. |

The task 1 time is a range, not a value: my readiness probe fired early on a hidden link. The page still said "Your task is processing" 1.63 s after the click (capture `04-processing-1280.png`), and the downloaded file was on disk 5.97 s after it. Settings were the reference's defaults as shown on its page: Medium, **144 ppi**, no conversion, multimedia Discard, fonts Optimize. Its help text says the default is 72 ppi; the live page selects 144.

## Key checks

| # | Check | Reference | BerryPDF | Result | Captures |
|---|---|---|---|---|---|
| 1 | Options | Quality: Medium / Good / Best. Resolution: 72 / 100 / 144 / 200 / 300 / 720. Grayscale. **Multimedia: Discard / Keep. Fonts: Leave / Optimize ("Experimental", on by default).** All free, behind More options except quality | Quality: Low / Regular / Good / Best. Sharpness: 72 / 100 / 150 / 220 / 300 / Keep every pixel. Pictures in grey. Choices remembered after reload. No multimedia or font option | **lose** | `03-options-1280`, `03-options-390` |
| 2 | Output | Default: 380,025 B, PSNR 35.0 dB / SSIM 0.958 at 100% zoom (32.9 / 0.929 at 200%). Thin lines in photos break into dashes | Default: **132,654 B** (2.9× smaller), 32.1 dB / 0.946 (30.4 / 0.907 at 200%). **Same size class (150 ppi, Regular): 378,038 B, 37.2 dB / 0.973** (34.4 / 0.939): +2.2 dB at 2 kB less. Even 150 ppi Low (299,375 B) beats it: 36.1 dB / 0.970. Text identical, 4 links, 4 bookmarks, all metadata kept, qpdf clean on every output | win (see G-2) | `08-output-crop-2x`, `08-output-crop-1x` |
| 3 | Speed | Upload 3.47 s, then 1.6–6.0 s. File chosen → Download: **5.1 s at best** | File chosen → button 0.23 s. Click → Download, median of 3: **1.71 s** at 1280 (1.71, 1.67, 1.97), 1.76 s at 390. File chosen → Download: about **1.9 s**. At 150 ppi: 2.24 s. Text file: 0.48 s. Truthful % and Cancel | win | `04-processing-1280` |
| 4 | Steps | Choose file, Compress, Download: 3 | Choose file, Compress, Download: 3. Quality is on the bar at 390 | tie | `02-loaded-1280` |
| 5 | Privacy | Uploads the file (`POST /api/files/upload`), then `POST /api/tasks` | **0 non-GET requests** in all 40+ runs. CSP `connect-src 'self'`. Result says "Done on this device. Never uploaded." | win | `ref/*-netlog-*.json` |
| 6 | Limits and errors | File that cannot shrink: "task failed", no file. One file per task, 50 MB, 3 tasks an hour (its own stated limits; not run) | File that cannot shrink: returned **byte for byte** (same SHA-256) with "already as small as this tool can make it". 3 files → one ZIP listing each before → after ("6.2 KB, as it was"). 21 files: first 20 loaded, the 21st named. `.txt`: named and skipped. Password file: prompt, result warns the copy has no password | win | `06-cannot-shrink-1280`, `07-several-files-1280` |
| 7 | Phone, 390 | Fits, no sideways scroll. With More options open the Compress button is at y=700, below the 664 fold | No sideways scroll in any state. Compress and Download stay on a bottom bar (y=602). Options in a sheet. Page preview on the result | win | `01-landing-390`, `03-options-390`, `05-result-390` |
| 8 | Lighthouse / axe | not run | Performance 96 / 98 / 98, accessibility 100, best practices 100. axe: 0 violations | pass (tie) | `lh/` |

## Real use on staging

| File | Settings | Width | Out | Notes |
|---|---|---|---|---|
| `photos-300ppi.pdf` | default (Regular, 72 ppi) | 1280, 390 | 132,654 B, "96% smaller" | Same bytes at both widths and in all 6 runs |
| same | Low / Good / Best at 72 ppi | 1280 | 105,071 / 173,506 / 279,427 B | Sizes rise with quality |
| same | 100 / 150 / 300 ppi / Keep every pixel | 1280 | 206,933 / 378,038 / 1,846,079 / 1,846,079 B | Keep leaves 1950×1350 pixels; 300 equals Keep on a 300 ppi source |
| same | Pictures in grey | 1280 | 96,281 B | Pictures one-channel, text and link colour kept |
| same | Grey + 150 ppi via the More options sheet | 390 | 278 KB | 975×675, one-channel |
| `text-only.pdf` | default | 1280, 390 | 7,788 B, "45% smaller" | Renders pixel-identical; links, bookmarks kept |
| `photo.pdf` | default | 1280, 390 | 8,882 B, "98% smaller" | Text identical; 8×8 icon left alone |
| `text-compact.pdf`, our own 132 KB output | default | 1280, 390 | unchanged | Byte for byte, notice shown |
| 3 files | default | 1280 | ZIP, 148,310 B | Each file in the ZIP matches its single-file result |

## Lighthouse, axe, SEO

- Lighthouse mobile: performance 96, 98, 98 (LCP 1.5–2.2 s, TBT 140–170 ms, CLS 0, FCP 1.3–1.4 s). Accessibility 100, best practices 100.
- axe: 0 violations on landing, loaded, More options sheet (390) and result, at 1280 and 390.
- In-page lab values: LCP 0.68–0.92 s, CLS 0, TTFB 0.12–0.35 s. Lab only; no field data exists yet.
- SEO: Lighthouse SEO 66 from one failed audit, `is-crawlable`: staging sends `x-robots-tag: noindex, nofollow` and `robots.txt` disallows all, which is right for staging. The page has a unique title ("Compress PDF: Reduce PDF File Size Free | BerryPDF"), a description, one h1, canonical to `https://www.berrypdf.com/compress-pdf`, `index, follow`, JSON-LD (WebApplication, BreadcrumbList, HowTo, FAQPage), and is in the sitemap. Re-check on the public URL.

## Gaps

- **G-1 (check 1, blocks).** The reference gives two options free that we lack: drop embedded multimedia, and optimise fonts (both on by default there). The spec lists font packing as "not in this version". A PDF made heavy by embedded fonts or media will shrink there and not here. Add both, or get a written owner waiver. I could not measure the size of the effect: my files use only standard fonts and carry no media, and the task budget is spent.
- **G-2 (check 2, does not block, needs a decision).** Our default is 72 ppi; the reference's live default is 144 ppi (its help text still says 72, which is likely where our default came from). Pressing Compress with no changes gives 130 KB from us against 380 KB from it, but our pictures are visibly softer at 200% zoom or on a high-density screen (30.4 dB against 32.9; see `08-output-crop-2x.png`). At 150 ppi we beat it on both size and quality, so making 150 ppi the default would win default against default on quality at equal size. As it stands the check passes on the stated terms (size at default, quality at the same size class).
- **G-3 (check 3, does not block).** "Done" is held about 0.40 s before Download appears (Done at 1.27–1.58 s, Download at 1.67–1.97 s): the same fixed hold noted in F13. On the text file it is 0.40 of 0.48 s.
- **G-4 (check 6, wording and layout).** For a file that cannot shrink, the headline still reads "Your PDF is ready" and the size line has no saving; the only explanation is a floating notice that stays up and partly covers "Back to editing" at 1280 (notice at x 429–853, y 563–603; button at x 767–882, y 526–570). Put the "already as small" line in the result itself.
- **G-5 (check 3, coverage).** The reference's click-to-result time is only known as 1.6–6.0 s. Our click-only time (1.71 s) is therefore not proven faster on its own; the win rests on the upload we do not need (3.47 s). A cached re-check cannot improve this.
- **G-6 (coverage).** Not compared on the reference: its other quality and resolution settings, grayscale, its several-file and size limits (taken from its own page text), and its 390 flow beyond captures. Files with embedded fonts, multimedia, CMYK pictures or scans were not tried on either side.

## Run 2 (re-check of what failed)

- Run: 2026-11-28, 17:47–18:00 UTC, by parity-evaluator. Lean re-check: check 1 (lost in run 1), check 2 at the new default (G-2), the cheap run-1 gaps, and the panel layout.
- Candidate: the same staging URL. `/api/health` reported `0b11bd34b0554ecfb87ba76a95539b958005b7bc` (waited for it; it appeared about 17:52 UTC).
- Reference: **not contacted. No task, no page load.** Every reference value below is the cached run-1 evidence (`ref/photos-ref.pdf`, 380,025 B, and the run-1 notes and timings).
- Independent: I read this file and the spec. No source code.
- Harness: as run 1, Playwright at 1280×632 and 390×664, a fresh browser context for every run so the defaults are the real defaults. Lighthouse 12.8.2 mobile, 3 runs; axe-core 4.14.1.
- What changed, as told by the lead: default sharpness 150 ppi; new switches "Slimmer fonts" (on) and "Remove video and sound" (off).

### New test files (made up, built with pikepdf only; fonts are DejaVu, Bitstream Vera licence)

| File | Size | What it is |
|---|---|---|
| `font-whole.pdf` | 384,788 B | 1 page, three lines of text in DejaVu Sans embedded whole (759,720 B font program) as Type0 / Identity-H / CIDFontType2 with a ToUnicode map |
| `font-mixed.pdf` | 803,571 B | 2 pages, three whole fonts: Sans on the pages, Serif inside a form object and on page 2, Mono named only by a text field (AcroForm `DR`/`DA`) |
| `media.pdf` | 523,596 B | 2 pages: Screen annotation with a rendition holding a 400 kB embedded clip, Sound annotation (120 kB) with its pop-up, Movie annotation, the Renditions name list, a bookmark that plays the clip; plus a link, a plain note, a page bookmark and an attached `notes.txt` |

### Pass bar after run 2

| Gate | Bar | Result | OK |
|---|---|---|---|
| Key checks | none lost | 6 win, 2 tie, 0 lose | yes |
| Real use on staging | works end to end | 7 files, both widths, both new switches on and off, 3-file batch | yes |
| Lighthouse performance, mobile | ≥ 90 | 99 / 99 / 98 | yes |
| axe critical | none | 0 violations of any level in 7 states | yes |

### Checks re-run

| # | Check | Reference (cached, run 1) | BerryPDF, run 2 | Result | Captures |
|---|---|---|---|---|---|
| 1 | Options | Quality Medium / Good / Best. Resolution 72 / 100 / 144 / 200 / 300 / 720. Grayscale. Multimedia Discard / Keep. Fonts Leave / Optimize. All free | Quality Low / Regular / Good / Best. Sharpness 72 / 100 / 150 / 220 / 300 / Keep every pixel. Pictures in grey. **Slimmer fonts (on). Remove video and sound (off).** All free: no sign-in or paid wording anywhere in the flow. In the side panel at 1280, under More options at 390. Both work with mouse and keyboard and are remembered after reload. Every reference option now has a counterpart | **tie** (was lose) | `run2-panel-1280`, `run2-more-390` |
| 2 | Output, default against default | 380,025 B, 35.0 dB / 0.958 at 100% zoom (32.9 / 0.929 at 200%) | **378,038 B, 37.2 dB / 0.973** (34.4 / 0.939 at 200%): 1,987 B smaller and +2.2 dB / +0.015 SSIM (+1.4 dB / +0.010 at 200%). Pictures 975×675 against 936×648. Text identical, 4 links, 4 bookmarks, metadata kept, qpdf clean. Same bytes in all 6 runs and the same bytes as run 1's 150 ppi Regular output | **win**, now on the plain default; G-2 closed | `run2-ph-def-1280-t1` |
| 3 | Speed at the new default | Upload 3.47 s, then 1.6–6.0 s. File chosen → Download 5.1 s at best | Click → Download, median of 3: **2.71 s** at 1280 (2.71, 2.70, 2.76), 2.53 s at 390 (2.67, 2.43, 2.53). That is 1.0 s slower than run 1's 72 ppi default (1.71 s). With run 1's 0.23 s to the button, file chosen → Download is about 2.9 s | win, by a smaller margin (G-5 still applies) | |
| 8 | Lighthouse / axe | not run | Performance 99 / 99 / 98 (LCP 1.5–1.6 s, TBT 130–140 ms, CLS 0), accessibility 100, best practices 100. axe 0 violations on landing, loaded, More options (390) and result at both widths | pass (tie) | `lh/run2-lh-*.json` |

Checks 4, 5, 6 and 7 were not re-compared; nothing I saw changes them. Supporting facts from this run: 0 non-GET requests in all 22 runs (check 5); `text-compact.pdf` still comes back byte for byte at both widths (check 6); no sideways scroll in any state at 390 (check 7).

### Check 1 in detail: do the new options work?

Slimmer fonts:

| File | Switch | Out | Font program in the file | Text | Render against the original (pypdfium2, 96 and 300 dpi) | qpdf check |
|---|---|---|---|---|---|---|
| `font-whole.pdf` | on (default) | **10,380 B**, "97% smaller" | 11,255 B, 48 glyphs, renamed `WCUIHY+DejaVuSans`, with a 188 B glyph map | identical | **0 pixels differ** | clean |
| `font-whole.pdf` | off | 384,116 B, "1% smaller" | whole, same hash as the original (759,720 B) | identical | 0 pixels differ | clean |
| `font-mixed.pdf` | on (default) | **218,585 B**, "72% smaller" | Sans 7,531 B and Serif 8,059 B (the one used inside the form object is found and slimmed); **Mono, the text field's font, left whole** as the spec says | identical | 0 pixels differ on both pages | clean |
| `font-mixed.pdf` | off | 801,384 B, "1% smaller" | all three whole | identical | 0 pixels differ | clean |

Same bytes at 1280 and 390. The page content is untouched; the form field is kept.

Remove video and sound:

| File | Switch | Out | Media | Kept | Result says |
|---|---|---|---|---|---|
| `media.pdf` | on | **1,363 B**, "99% smaller" | Screen, Sound, Movie annotations gone; the Sound's pop-up gone; rendition, clip and sound streams gone; the Renditions list gone; the bookmark's play action gone | link (URI intact), plain note, both bookmarks (the "Play the clip" one stays and does nothing), attached `notes.txt` (960 B), title, text; render 0 pixels differ | **"3 videos and sounds were removed."** |
| `media.pdf` | off (default) | 522,097 B, "1% smaller" | all kept: 3 media annotations, pop-up, rendition, both streams, Renditions list, play action | all | nothing about media |
| `text-only.pdf` (no media) | on | 7,788 B, same bytes as with it off | n/a | all | no notice, which is right |
| `media.pdf` + `font-whole.pdf` + `text-compact.pdf` | on | ZIP 18,511 B; each file inside equals its single-file result | as above | as above | "3 videos and sounds were removed." (does not name the file) |

Same bytes at 1280 and 390; qpdf clean on all. The count is right: three media annotations.

### Panel layout (item 4)

- 1280×632: the whole side panel is above the fold. Last control ("Remove video and sound") ends at y=579 of 632. No element with its own scrollbar, no sideways scroll. Capture `run2-panel-1280.png`.
- 390×664: the More options sheet fits: three switches, Sharpness and Done (y 608–651) all on screen, nothing scrolls inside the sheet, no sideways scroll. Capture `run2-more-390.png`.

### Run-1 gaps: where each stands

| Gap | Status after run 2 |
|---|---|
| G-1 options | **Closed.** Both options exist, are free and work |
| G-2 default 72 ppi | **Closed.** Default is 150 ppi and beats the reference default on size and quality |
| G-3 Done hold | **Still stands.** Done to Download is 0.37–0.40 s in all 22 runs (for example 2.32 → 2.71 s on the photos, 0.12 → 0.52 s on the font file with the switch off) |
| G-4 cannot-shrink notice | **Still stands, slightly worse.** Headline still "Your PDF is ready", size line still has no saving. The notice (x 380–900, y 550–616) now covers the lower half of "Back to editing" (x 767–882, y 526–570); it stays up at least 40 s until closed with its × |
| G-5 reference click time is a range | Still stands; cannot be improved from the cache. At the new default our click-only time (2.71 s) sits inside the reference's 1.6–6.0 s range, so the speed win rests on the upload we do not need |
| G-6 coverage | Partly closed on our side (embedded fonts and media now tried). The reference was never run on a font-heavy or media file, so how much its two options save is unknown |

### New gaps (none blocks)

- **G-7 (check 6, layout).** With several files at 1280×632, two notices stack (y 512–616) and **hide "Back to editing" completely**: a hit test at the button's centre lands on the notice. The button comes back only after closing a notice or scrolling. See `run2-multi-1280.png`. Same root cause as G-4: put these lines in the result panel, or move the notice stack clear of the result's buttons.
- **G-8 (check 7, layout).** At 390 the "3 videos and sounds were removed." notice (y 526–574) sits on top of the file name and the size line, so the saving cannot be read until it is closed (`run2-md-on-390.png`). The "already as small" notice does the same (y 508–574).
- **G-9 (check 1, needs a decision, does not block).** The reference drops multimedia by default; ours keeps it by default. On a PDF made heavy by a clip, pressing Compress with no changes will shrink there and not here (our `media.pdf`: 522 kB by default, 1.4 kB with the switch on). Keeping content by default is the safer choice and I do not count it as a loss, but the owner should confirm it. A cheap middle way: when media is found and the switch is off, say so in the result ("This file holds 3 videos and sounds. Remove them to save about 510 KB").
- **G-10 (wording, minor).** The removed count is only in a floating notice. In a ZIP it does not say which file the media came from, and the per-file list shows only sizes. Put the count in the result line or the file row.
- **G-11 (speed, note).** The new default costs 1.0 s on the 4 MB photo file (2.71 s against 1.71 s). Still ahead end to end; worth a look if the pictures can be packed in parallel.
- **G-12 (wording, minor).** The two new switches have no helper text. "Slimmer fonts" does not say that text stays the same and selectable; one short line under each would help.

### Evidence added

`files/font-whole.pdf`, `files/font-mixed.pdf`, `files/media.pdf`; `out2/` (outputs and per-run JSON); `shots/run2-*.png`; `lh/run2-lh-{1,2,3}.json`; `scripts/{mkfiles2.py,analyze2.py,opts2.js,run2.js,extra2.js,axe2.js}`. Hashes are in `docs/evals/cache/f6-compress/manifest.json` under `run2`.
