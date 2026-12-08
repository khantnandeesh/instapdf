# Key checks: F14 HTML to PDF

**Verdict (run 5, 2026-12-08): PASS.** Run 4's two blocking points are both closed on staging `3d19c4f`. **M6:** the owner has waived "load the page from another country" in writing (below), so M6 is a tie. **AC-1896, AC-1903:** an address or HTML pasted on the page goes into the field once, 22 of 22 tries after a dialog had been opened in the visit and 6 of 6 on a fresh page, at 1280 and at 390, in both dialogs (run 4: twice in 8 of 8). Paste, Convert to PDF, Download converts once in three presses, on a fresh page and after a dialog had been opened. Run 5 was a narrow re-check: everything else is carried from run 4, measured on the build before (`22ba730`), and Lighthouse and axe were not run again on this build.

**Owner's waivers, in his words.**

1. **(bhargav, 2026-12-06, in the project chat, asked for one reference conversion timed by hand or a waiver): "skip do yuor best now we will beat sejtain time but not at an scale so that my be an issue".** The reference half of M3, M7 and M8, which its human check kept from being compared, is waived. His note on throughput under load stands as an open point for both server tools.
2. **(bhargav, 2026-12-08 17:19 UTC, in the project chat, in answer to the question "Waive the 'load the page from another country' option for HTML to PDF?"): "Yeah I mean we can do skip or jot gove the ootion the server where it is what it loads get converted not to give the user that mixh free dom if he wants then he needs to give us the html from his country that is supported".** Reading (the lead's, not his words): region is waived; pages load from where our server is, and a visitor who needs their own country's version uploads the HTML file. The "region" option in M6 (spec §4.1) is waived. I was given the text by the lead and did not read the chat myself.

Run 4 (2026-12-08), run 3 (2026-12-07), run 2 (2026-12-06) and run 1 (2026-12-05) were FAIL; all four are kept below.

## Run 5 (2026-12-08)

- Run: 17:21–17:28 UTC, by parity-evaluator. A narrow re-check of run 4's two blocking points and nothing else.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app/html-to-pdf, `/api/health` version `3d19c4f` at the start and at the end.
- Reference: **no task, no page load, no request.**
- Our jobs: **3 started, 2 converted** (two address jobs at 17:26). The third, pasted HTML at 17:27, was refused with "Your network has used today's free server jobs. They come back tomorrow." Run 4's 58 jobs earlier today and these two reach the address's ceiling of 60 a day, so the refusal is the limit working, caused by my own runs. I did not try again.
- Harness: Playwright (headless Chromium), 1280×632 and 390×664 (phone emulation, 2x, taps), the clipboard written and Control+V pressed, as in run 4. The two PDFs were read from the downloads with pikepdf and pypdfium2. I read no source and no builder notes.
- Evidence (not in git): `/mnt/project-files/evals-cache/f14-html-to-pdf/run5/` (`scripts/`, `out/` with `paste-rows.json` and a capture of every try, `pdf/`). Captures for the owner: `/mnt/project-files/comparisons/f14-html-to-pdf/` (`05-interaction-paste-once-after-dialog`, `-390`, `05-interaction-paste-html-once-after-dialog`, `-390`, `05-interaction-three-presses`, `-390`, `06-options-country-line`, `09-errors-day-limit-pasted-html`). Notes and hashes: `docs/evals/cache/f14-html-to-pdf/manifest.json`.

### Point 1: region (M6)

The owner's answer is recorded word for word under the waivers at the top. Judged with it, **M6 is a tie**: 8 of the reference's 10 options matched, the start delay stood in for, region waived. The page still says where pages load from, in the options panel and in the guide: "Pages load from our server in the United States." (`06-options-country-line`). It does not yet say what the owner's answer offers the visitor instead, that a page saved in their own country can be given as an HTML file (gap 1 below; small, not blocking).

### Point 2: a paste on the page (AC-1896, AC-1903)

Each try is a new browser context: load, wait 1.5 s, the steps, write the clipboard, Control+V with focus in no field, read the open dialog's field 1.5 s later. "Once" means the field holds exactly the pasted text and the right dialog is open.

| Steps before the paste | Pasted | 1280 | 390 |
|---|---|---|---|
| Fresh page | address | once, 2 of 2 | once, 2 of 2 |
| Fresh page | HTML | once, 1 of 1 | once, 1 of 1 |
| Web address, Escape (run 4's steps) | address | once, 2 of 2 | once, 2 of 2 |
| Paste an address, Escape | another address | once | once |
| Paste HTML on the page, Escape | address | once | once |
| Paste HTML button, Escape, click or tap the page | address | once | once, 2 of 2 |
| Web address, Escape | HTML | once | once, 2 of 2 (one with a tap on the heading first) |
| Paste HTML button, Escape | HTML | once | once |
| An address added and removed | address | once | once |
| Web address, Escape, wait 20 s | address | once | once |
| Web address, Escape, Paste HTML button, Escape | HTML | once | once |

- **After a dialog had been opened: once in 22 of 22** (1280: 10 of 10; 390: 12 of 12; into Web address 15, into Paste HTML 7). Run 4: twice in 8 of 8.
- **Fresh page: once in 6 of 6** (3 at each width; 4 addresses, 2 HTML).
- One try more at 390 is void and not counted: my tap on "the page" landed on the All tools button and opened the menu. I ran that case again twice with a tap on the heading; both are in the table.
- Nothing was doubled in the first paste of a visit either (the first of the two pastes in rows 4 and 5).
- Side checks, since the fix sits on the paste: a paste inside the open field stays the field's own and is in once (Web address and Paste HTML, both widths, 4 of 4); plain text opens nothing, on a fresh page and after a dialog (4 of 4). The only call that left the page in the 34 tries where I logged the network was the wake.

**Three presses, converting once.**

| Try | Presses | Field before Convert | Sent | Result |
|---|---|---|---|---|
| Fresh page, 1280, by keyboard | paste, Enter, Enter | `https://example.com/` | one `POST /api/jobs` with that address, one start | ready in 5.6 s, focus on Download, `example.com.pdf`, 94,456 B, 1 page A4, opens clean, the text of example.com |
| After Web address and Escape, 390, by taps | paste, Convert to PDF, Download | `https://www.iana.org/help/example-domains` | one `POST /api/jobs` with that address, one start | ready in 5.9 s, focus on Download, `iana.org-example-domains.pdf`, 121,491 B, 1 page A4, opens clean, the text of the IANA page |
| After Paste HTML and Escape, 1280, pasted HTML | paste, Convert to PDF | 47 characters, once; the footer is Add HTML and Convert to PDF | one `POST /api/jobs` naming `pasted.html`, 47 bytes (the text once) | **refused by the day's ceiling** (see above); no conversion seen |

Before Convert only the wake went out in each.

### The rows that change

| AC | Run 4 | Run 5 | Pass? |
|---|---|---|---|
| AC-1896 paste on the page | no: the text was in twice after any dialog had been opened | an address opens Web address and HTML opens Paste HTML with the text in once, fresh (6 of 6) and after a dialog (22 of 22), at 1280 and 390; other text opens nothing; a paste in a field is the field's own; nothing is sent; Paste HTML's footer is Add HTML and Convert to PDF and Convert asks for `pasted.html` at its true size. That this build then converts pasted code was not seen (the day's ceiling) | **yes**, as far as it shows |
| AC-1903 staging | no: the paste clause failed, region was a loss pending waiver | four presses by the button carried from run 4; three by pasting seen twice here, each converting once; region recorded as **waived**; M5 and M6 both ties; the other clauses carried from run 4 | **yes** |

With these two, **16 of 18 pass as far as staging shows, none fails**, and 2 are not mine to see from outside (AC-1889 is the worker's pytest, AC-1902 is CI's). Every criterion I could check passes.

| # | Check | Run 4 | Run 5 | Result |
|---|---|---|---|---|
| M5 | Interaction | tie, with the doubled paste as a gap | 4 presses by the button against the reference's 4 (carried), 3 by pasting on a fresh page and after a dialog, the text in once | **tie** |
| M6 | Options | lose, pending the owner's waiver | 8 of 10 matched, 1 stood in for, region **waived by the owner in writing** | **tie (waived)** |

M1 to M4 and M7 to M12 were not measured again and stand as in run 4's table: no check is a loss; M3, M7 and M8 keep the reference half waived by the owner (6 Dec).

### Carried from run 4, not measured again

All of it on `22ba730`, the build before this one: Lighthouse mobile performance 96 (median of 3), accessibility 100, best practices 100; axe 0 violations; the SEO and Core Web Vitals notes; the options that measure as chosen; the twenty cookie pages; the bursts of five; errors and limits; fit at the five sizes. I started a Lighthouse and axe pass on `3d19c4f` to guard against a regression and the session's permission check stopped the command, so there is **no Lighthouse or axe number for this build**. The lead asked for these to be carried, and I have no sign of a change, but CI's numbers for `3d19c4f` are the ones to look at.

### What blocks PASS

Nothing.

### Still open, in order of weight

1. **Say what to do for another country (new, small, wording).** The owner's answer is that a visitor who needs their own country's version gives us the HTML. The page says where pages load from and stops there. One sentence in the guide or the FAQ would do it: save the page in your browser and convert the file. Note for whoever writes it: a file is read as sent, with nothing fetched and no script run, so a saved page keeps only what is inside the one file; the sentence should not promise more.
2. **Pasted code on this build was not seen to convert.** The request is right (one `pasted.html`, the true size); the job was refused by the day's ceiling that my own jobs had used. One pasted-code conversion tomorrow, or by a person from another network, closes it. Runs 2 and 3 saw pasted code convert on earlier builds.
3. **The day-limit screen offers "Try again".** With "Your network has used today's free server jobs. They come back tomorrow." the top row shows "That didn't work." and a filled "Try again" button, which can only fail again today (`09-errors-day-limit-pasted-html`). Start over in the notice is the right exit. Seen on this tool, the wording is the shared job flow's.
4. **Run 4's gaps 3 to 11 stand unchanged** (below): Skip can stop a page converting (ilpost.it); Skip catches 8 of 20 real notices; a light page takes about 2 s longer than two builds ago and some large sites end "too slow"; the first press of "Web address" takes 0.9–1.4 s; the spoken place in line goes stale; the cut Language value and the other small ones; cold start; one address a task and 6 an hour against the reference's 60.
5. **A person's hands.** Every paste here is a key press through automation in headless Chromium. One paste by a person in an ordinary browser (and one on a phone, from the paste menu) is still worth doing; I have no reason to expect a different result.
6. **Evaluating uses the network's day.** 60 jobs a day for one address is reached by one full run. A second evaluation on the same day cannot convert; plan re-checks for the next day or keep full runs under the ceiling.

### Not checked in run 5

- Everything outside the two points (carried, above), and Lighthouse and axe on `3d19c4f`.
- The reference (no request made).
- A pasted-code or file conversion on this build, and whether the PDF of pasted code holds the text once (the request's size says the upload would).
- The result PDFs in the staging bucket: I read the downloaded files instead, so no cloud sign-in was used.
- Every server-side claim and the public URL, as in run 4.

## Run 4 (2026-12-08)

**Verdict (run 4, 2026-12-08): FAIL.** Two things block, and both are small. **M6:** "Load the page from another country" is not built. The owner has been asked to waive it and has not answered, so it is a loss pending that waiver; every other option the reference has is now here or stood in for, and each one I measured does what it says. **AC-1903:** pasting an address on the page puts the text in twice whenever a dialog has already been opened in that visit, the doubled text is accepted as an address, and the tile shows the right name, so the visitor converts a page they did not ask for. On a fresh page the paste path works in three presses. Run 3's other two losses are closed: five address jobs started together finished 10 of 10, twice (M7), and an address converts in four presses, the same as the reference (M5). *(Verdict at the time; the region waiver was given on 8 Dec at 17:19 UTC, after this run, and the paste is closed in run 5.)*

- Run: 00:48–02:24 UTC, by parity-evaluator. Key checks on spec §4 (AC-1886 to AC-1903), above all the staging criterion AC-1903, with M1 to M12 again on our side.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app/html-to-pdf, `/api/health` version `22ba730` at the start and at the end.
- Reference: **no task and no page load.** Its options are read from the cached capture of 5 Dec (`ref-options-1280.png`) and the discovery page; its landing page from the two loads of 7 Dec. Timing and output stay waived.
- Our jobs: **58, all address jobs**, from 16 differently set up headless browsers: 6 at 00:51–00:53, 10 at 01:09–01:11 (the two bursts), 12 at 01:11–01:17, 6 at 01:52–01:55, 24 at 02:10–02:23. At most 30 in any hour (01:23–02:23). **No job was refused for a limit.**
- Harness: Playwright (headless Chromium), 1280×632 and 390×664 (phone emulation, 2x), fit also at 1366×657, 1536×730, 1920×969. Result PDFs read from the staging bucket and checked with pikepdf and pypdfium2. Lighthouse 13.7.0, axe-core 4.14.1. I read no source and no builder notes.
- Evidence (not in git): `/mnt/project-files/evals-cache/f14-html-to-pdf/run4/` (`pdf/` the 43 outputs, `out/` captures, logs with job ids removed and `run4-numbers.json`, `pre/` the choice of cookie pages, `lighthouse/`, `scripts/`). Side by sides: `/mnt/project-files/comparisons/f14-html-to-pdf/` (run 3's moved to `run3/`). Notes and hashes: `docs/evals/cache/f14-html-to-pdf/manifest.json`.

### AC-1903, clause by clause

| Clause | What I measured | Pass? |
|---|---|---|
| Four presses by the button | Web address, paste, Convert to PDF, Download: 4 presses, 6.0 s from Convert to ready. Nothing but the wake goes out before Convert. Focus sits on the `h1` while it converts and on Download when ready; Enter downloaded `example.com.pdf` | yes |
| Three presses by pasting | **Fresh page:** paste, Enter, Enter: 3 presses, `httpbingo.org-headers.pdf`. **After any dialog has been opened in the visit** (opened and closed, an address added and removed, Paste HTML used): the pasted text is in the field twice, 8 of 8 tries (0 of 5 on a fresh page) (`https://example.com/ahttps://example.com/a`). Add address accepts it, and the tile is named `iana.org-example-domains` as if it were right | **no** (gap 2) |
| A page that answers by `Accept-Language` | mozilla.org with German came back as `https://www.mozilla.org/de/`, in German ("Willkommen bei Mozilla"). A page that prints the request showed `en-US,en` by default and `pt-BR,pt,en` with Portuguese (Brazil) | yes |
| Twenty pages with a cookie notice | Next table. **Without the notice: 8 of 20 with Skip, 1 of 20 with Show.** Listed services 8 of 10 (the other two did not convert); the site's own notice 0 of 10 | recorded |
| Empty with Skip, full with Show | None printed empty. **One did not convert with Skip and did with Show: ilpost.it** (iubenda): "This page took too long to load and convert" after 33.4 s and again after 33.0 s; with Show, 5 pages in 27.9 s | recorded (gap 3) |
| Address and date with the visitor's day | A browser set to Los Angeles at 00:52 UTC on 8 Dec sent `day: 2026-12-07`, and all 10 pages end `https://www.mozilla.org/de/ 2026-12-07` (the address after the redirect, left; the date, right; 15 pt from the foot). A browser in Tokyo printed `2026-12-08` | yes |
| A2 | 1191.1×1684.1 pt, which is 420.2×594.1 mm | yes |
| A 0.5 in margin | Sent as `marginUnit: in`, `marginIn: 0.5`. The ink starts 36 pt from each of the four edges | yes |
| A 390 px width | The text is 1.846 times the size of the same page at full size; 190 mm over 390 px gives 1.841. Lines wrap as on a phone | yes |
| Auto orientation | A4, small margin: portrait at 390 px (595×842 pt), landscape at 1280 px (842×595 pt), as §4.1 says | yes |
| M5 and M6 again, region recorded | M5 a tie at four presses. M6: region is **a loss pending the owner's waiver**, not waived | recorded |

**The twenty pages.** Chosen by loading 72 candidates once each in a local browser and keeping pages where a notice showed; a listed service means its host is on the list in §4.1. Each was converted twice, back to back, with Screen styles and Laptop 1280 on A4, once with Show and once with Skip. Judged from page 1 of each PDF and the text of all pages (`08-output-cookie-notices-1` to `-5`).

| Page | Notice from | Show | Skip |
|---|---|---|---|
| rockwool.com/group/ | Cookiebot | notice, page dimmed | **clean** |
| atlassian.com | OneTrust | no notice (none is drawn for our server) | no notice |
| hugoboss.com/uk/home | Usercentrics | notice, page dimmed | **clean** |
| visitdenmark.com | Cookie Information | notice, dimmed, 1 page | **clean**, 4 pages |
| ico.org.uk | Civic | notice over the left third | **clean** |
| 20minutes.fr | Didomi | notice, page dimmed | **clean** |
| ilpost.it | iubenda | notice, page dimmed, 5 pages | **did not convert** (too slow, twice) |
| theguardian.com/international | Sourcepoint | did not convert (too slow, 33.3 s) | did not convert (too slow, 33.3 s) |
| arla.com | OneTrust | notice, page dimmed | **clean** |
| termly.io | Termly | notice | **clean** |
| gov.uk | the site | notice | notice |
| commission.europa.eu/index_en | the site | notice | notice |
| nhs.uk | the site | notice | notice |
| ecb.europa.eu | the site | notice | notice |
| service-public.fr | the site | notice | notice |
| gov.scot | the site | notice | notice |
| nationalarchives.gov.uk | the site | notice | notice |
| bundesregierung.de/breg-en | the site | notice | notice |
| rijksmuseum.nl/en | the site | notice | notice |
| nature.com | the site | notice | notice |

- Skip did what §4.1 says and no more: every listed service's notice that was drawn with Show was gone with Skip wherever the page converted (7 of 7), and the dimming with it; no page of the ten self-served ones changed by a byte of text.
- For a visitor that is 8 pages in 20. Every government and institution page I tried keeps its notice. This is the number §4.1 asked for to decide on the next step; the page's FAQ says the limit honestly.
- Nothing printed empty or dimmed with Skip. visitdenmark.com printed more with Skip (4 pages) than with Show (1 page, cut off under the notice).

### Micro-checks

Captures are file names in `/mnt/project-files/comparisons/f14-html-to-pdf/`.

| # | Check | Reference | Ours (run 4) | Numbers | Result | Captures |
|---|---|---|---|---|---|---|
| M1 | Landing | As run 3: heading, subtitle, two promotion links, three tabs, the address box and the button | Heading, the picker, "Paste HTML" and "Web address", two short lines; unchanged | Load event: ours 832, 286, 267 ms at 1280 and 852, 283, 301 ms at 390; reference 1,397 and 769 ms (7 Dec) | tie | `01-landing`, `01-landing-390` |
| M2 | Upload start | Web addresses (20 a task), an HTML file, pasted code; the address box is on the page | The same three sources, one address a task, and a paste on the page opens the right dialog. Nothing is sent when an address is added. **The first press of "Web address" shows the dialog after 0.9–1.4 s** (run 3: 0.67–0.89 s), still 0.9 s when the page has been open for 20 s; later presses 0.1 s | 3 sources against 3 | tie (the first press is gap 6) | `02-upload-start-address`, `02-upload-start-address-390` |
| M3 | Progress | Not seen; **waived** | "Converting…" with Cancel from the press to the result. "Uploading" was not shown in any of 47 single jobs, looked at every 0.1 s. In line, the estimate now grows: a job that had waited 10 s under "about 10 seconds" was told "about 30 seconds" and started 3 s later. The spoken status kept saying "5th in line" while the pill counted down to 2nd | – | reference half waived; right on its own terms (the spoken place is gap 7) | `07-processing-address`, `07-processing-burst-last` |
| M4 | Document display | The typed addresses in the box | A sheet with a "Web" badge, `example.com-pricing`, "Web address", no size; the full address as its tooltip and accessible name; "Change address" opens the dialog on it. The result shows the pages in a viewer | – | tie (run 3's gaps 7 and 8 are closed) | `04-document-display-address`, `04-document-display-address-390` |
| M5 | Interaction | Click the box, paste, Convert, Download: 4 | By the button: Web address, paste, Convert to PDF, Download: **4**. By pasting on a fresh page: **3**. Options first: Add address puts focus on Convert to PDF (the top row at 1280, the dock at 390). The file chooser opened at no point. Dialog Tab order: field, Add address, Convert to PDF, close. Escape closes, returns focus and keeps the text. **A paste on the page after any dialog has been opened puts the text in twice** | 4 against 4; 3 on a fresh page | tie (run 3's loss is closed; the doubled paste is gap 2 and fails AC-1903) | `05-interaction-four-presses`, `05-interaction-paste-on-page`, `05-interaction-paste-doubled` |
| M6 | Options | Ten: page size (one long page, A4, A3, A2, Letter), orientation with auto, viewport width, margin in px, in, cm or mm, initial delay 0–5 s, **geo location (United States or Europe)**, language (54), hide cookie notices, print or screen styles, address and date | Nine fields for an address, six for a file: page size (A4, Letter, A3, A2, Legal), orientation with Auto, margin (three presets, or a length in mm or in), styles, pages (one long page), screen width (four presets or 320–3840 px), language (62), skip common cookie notices, address and date. All sent as chosen, remembered after a reload, and each one measured does what it says (table above). No delay field: the page is printed when it has gone quiet. **No region:** one line says "Pages load from our server in the United States." | 8 of the reference's 10 matched, 1 stood in for (delay), 1 absent (region). Languages 62 against 54 | **lose, pending the owner's waiver of region** (asked, not answered). With the waiver written this is a tie: gap 1 | `06-options`, `06-options-390`, `08-output-options`, `08-output-cookie-notices-1` |
| M7 | Processing time | Not measured; **waived** | **Five address jobs at once, twice: 10 of 10 done, none failed.** After 16 idle minutes: 8.1, 13.6, 19.6, 25.0, 25.3 s. Eighty seconds later: 4.6, 8.1, 9.2, 14.0, 15.1 s. One job at a time, light pages (example.com, iana.org, a headers page, mozilla.org 10 pages): 5.9–7.5 s, median 6.4 s (run 3: 4.0–5.4 s, median 4.5 s). The 37 cookie-page jobs that converted: 4.2–47.8 s, median 12.0 s; atlassian.com took 47.8 and 44.4 s; theguardian.com and ilpost.it with Skip ended "too slow" at 33 s | Longest of a burst 25.3 s cold, 15.1 s warm (builder: 38 and 22 s) | reference half waived; **passes on its own terms** (run 3's loss is closed; the slower single job and the pages that time out are gap 5) | `07-processing-address`, `07-processing-burst-last` |
| M8 | Output fidelity | No output; **waived** | All 43 PDFs open clean (pikepdf, 0 problems), tagged, in the size chosen. A2, the inch margin, 390 px, Auto, the language and the footer line measure as chosen. Web fonts, pictures and script-drawn pages are there | – | reference half waived; passes on its own terms | `08-output-options`, `08-output-cookie-notices-1` to `-5` |
| M9 | Errors and limits | Not run | Dialog: empty, not an address, and "Only public web pages…" for the metadata address, each in the hint's place with the field marked, at 1280, 1366 and 390 with Convert to PDF in view. After Convert at 390: a name that does not exist gives the "couldn't load" words in 2.9 s with Change address in the dock, which opens the dialog on the failed address; the notice is gone the moment a good address is added. "Too slow" seen for the first time (4 jobs), with Try again. A `.url` file is refused in the wrong-type words with no call; the chooser lists `.html,.htm`. A margin of 51 or 2.55 mm and a width of 319 px hold Convert back with "Margin from 0 to 50 mm" and "Screen width from 320 to 3840 px"; no height changes | – | tie (reference side not run) | `09-errors-dialog-refused`, `09-errors-dialog-refused-390`, `09-errors-margin-not-valid-390`, `09-errors-url-file-refused` |
| M10 | Privacy and cost | As run 3 | Before Convert only the wake goes out. Convert sends the address and the options and no file. The site saw `Accept-Language: en-US,en` unless another language was chosen, and nothing else of the visitor. The dialog, the FAQ (visible and JSON-LD) and /privacy now carry one sentence word for word; "a day or two" is in no sentence about an address. 58 jobs, 30 in the busiest hour, none refused | The reference allows 60 addresses an hour against our 6 | tie (run 3's gap 4 is closed; addresses an hour is gap 11) | `02-upload-start-address` |
| M11 | Look and motion | Tabs and a form with labels | One card, a small dialog whose filled button converts, the options in one popover of two columns (a sheet on the phone), the result shows the document. The Language field cuts its value to "English (Uni" at both widths | – | win | `06-options`, `06-options-390`, `11-result-address` |
| M12 | First screen fit | Landing: the button in view at the four desktop sizes; at 390×664 cut by the fold | Picker and both source buttons in view at all five sizes. The dialog in every state with Convert to PDF in view (y 425–463 of 632; 441–479 of 664). The whole options panel on screen with nothing to scroll: bottom at y 433 of 632 and of 657, and 651 of 664 on the phone. Download in view on all 25 result screens measured, no sideways scroll | – | win (on the phone landing; the rest a tie) | `12-panel-390`, `12-panel-1366`, `12-result-address-390`, `11-result-address` |

### Section 4 criteria, as seen on staging

The unit, pytest and CI parts of these are CI's and the lead's; this is what the deployed page showed. Priority is P0 for each (the spec gives no other).

| AC | Reference | Ours | Pass? |
|---|---|---|---|
| AC-1886 option names and values | – | every job carried `size`, `orientation`, `margin`, `styles`, `pages`, `width`, `lang`, `notices`, `stamp`; `day` only with Address and date on; `marginUnit` and `marginIn` only with Custom | yes, as far as it shows |
| AC-1887 the length field | whole or decimal, four units | 2.5 stays 2.5, 2,5 stays 2,5, a minus changes nothing, 2.55 and 51 are marked not valid, 25 mm becomes 0.98 in and 1 in becomes 25.4 mm, and the field shows 2.5 after a reload | yes |
| AC-1888 paper, margin, width, Auto | – | measured on real pages (table above) | yes |
| AC-1889 a width on a file | – | not run on staging (no file job this run) | not checked |
| AC-1890 language | 54 languages | header as §4.1 for en-US and pt-BR; a German page for `de`. What a script reads was not checked | yes |
| AC-1891, AC-1892 skipping notices | hides notices (not compared) | 7 of 7 listed-service notices gone with Skip where the page converted, 10 of 10 self-served notices stay; one page stops converting with Skip (gap 3) | yes, with gap 3 |
| AC-1893 address and date | has it | the address after a redirect and the visitor's day on every page; off by default and absent then | yes |
| AC-1894 four presses | 4 | 4, nothing sent before Convert but the wake, focus on the `h1` then on Download, Enter downloads. A second Enter while converting was not tried | yes |
| AC-1895 Add address | – | focus on Convert to PDF at 1280 and 390, no file chooser, Escape keeps the text, a margin that is not valid holds Convert back with its words | yes |
| AC-1896 paste on the page | – | an address opens Web address, text starting with `<` opens Paste HTML, other text opens nothing, a paste in a field is the field's own, nothing is sent. **After any dialog has been opened, the text is in twice** (both dialogs) | **no** (gap 2) |
| AC-1897 the tile | – | name without `.url`, "Web address", "Web", no size, the full address as its name, Change address, `.html,.htm`, a `.url` file refused with no call | yes |
| AC-1898 words through a job | – | never "Uploading" in 47 jobs; a failure notice goes when another address is added. Our-fault words were not met (no job failed that way) | yes, as far as it shows |
| AC-1899 one privacy sentence | – | word for word in the dialog, the FAQ answer, its JSON-LD and /privacy; the guide and FAQ name each new option, what Skip cannot catch and the country | yes |
| AC-1900 the panel | 10 options | nine fields in §4.6's order and the country line for an address, six for a file; sent as chosen, remembered after a reload; 62 languages, English (United States) first; `day` is the browser's date | yes |
| AC-1901 fit, axe, keyboard | – | panel and dialog on screen at 390×664, 1280×632 and 1366×657, no height change with Custom or an error, no sideways scroll, axe 0, Tab order as §4.6 with a visible ring | yes |
| AC-1902 budgets | – | CI's. From outside: 24 static files on load, the rest at idle or at the first press | not checked |
| AC-1903 staging | – | the table at the top: the paste clause fails, region is a loss pending waiver | **no** |

14 of 18 pass as far as staging shows, 2 fail (one cause: the doubled paste; AC-1903 also carries the region loss), 2 were not checked by me.

### Lighthouse, axe, SEO, Core Web Vitals

- Lighthouse mobile performance: **96** median of 3 (96, 96, 93). LCP 1.4–1.5 s, CLS 0, TBT 210–310 ms. Accessibility 100, best practices 100.
- axe: 0 violations on landing at all five sizes, and at 1280, 1366 and 390 on the address dialog, the dialog with an error, the address tile, the options panel and the panel with a value that is not valid.
- SEO: Lighthouse SEO 66, `is-crawlable` only, right for staging (`x-robots-tag: noindex, nofollow`, `Disallow: /`). One `h1`, a 60-character title, a 143-character description, canonical and hreflang to the public host, `index, follow`, a sitemap entry, headings in order with the guide starting below the first screen (y 758 of 632). One JSON-LD graph that parses: WebApplication, BreadcrumbList, HowTo, FAQPage with 8 answers, each the same text as the visible one. The guide and FAQ match what I measured: A2, the widths, the 62 languages, what Skip does and cannot catch, the United States, the visitor's own day, 6 an hour and 20 a day. No open crawl, canonical or structured-data finding. The public host and its OG image answered 503, so the public-URL checks are still to do.
- Core Web Vitals: lab only. LCP 0.53–0.59 s on desktop and 0.84 s with the processor slowed four times, CLS 0, TTFB 0.13–0.14 s. Interactions 64–160 ms on desktop; slowed four times the first press took 272 ms and Add address 400 ms, over the 200 ms mark for a slow phone (run 3: 512 and 368 ms).

### What blocks PASS

1. **Region (M6).** The owner's written waiver of "load the page from another country", recorded in this file, or the option built. Nothing else in M6 loses: with the waiver it is a tie. The lead has asked; no answer is on record.
2. **A paste on the page puts the text in twice (AC-1896, AC-1903).** Steps: open the page, press Web address, press Escape, click nowhere, paste `https://example.com/a`. The field holds `https://example.com/ahttps://example.com/a`. The same after an address was added and removed, after Paste HTML was used, and for pasted HTML (`<p>x</p><p>x</p>`), at 1280 and at 390; 8 of 8 tries, 0 of 5 on a fresh page. It looks as if the page's own listener fills the field and the browser's paste then lands in the field as well, once the dialog's part is already loaded and opens at once. The doubled text passes the address check and the tile's name looks right, so the visitor is not warned. What to change: when the page takes a paste, stop the browser's own paste; add an end-to-end test that pastes on the page with the dialog's part already loaded. Worth one look by a person in an ordinary browser, since I can only press keys through automation.

### Other gaps, in order of weight

3. **Skip can stop a page converting (ilpost.it).** With Skip on, "This page took too long to load and convert. Try again in a moment." after 33 s, twice; with Show it converts in 27.9 s. I cannot tell from outside whether the refused consent host holds the page's load or the page is simply near the 30 s limit; the renderer's log line (`skipped`, the duration) will say. Either way the words send the visitor round again with the same result. For an address job with Skip on, the "too slow" notice should offer the other setting, as the FAQ already does for an empty page.
4. **Skip catches under half of real notices.** 8 of 20, and 0 of 10 where the site serves its own. That is the spec's stated limit and the page says it, but a visitor converting a government or news page will still get the notice. The owner should decide on the next step §4.1 names (a filter on paths, or a permissively licensed rule set); I would not call the option equal to the reference's "hide cookie notices" until it is measured against it.
5. **Slower, and some large sites do not convert.** A light page is 5.9–7.5 s (median 6.4 s) against 4.0–5.4 s (median 4.5 s) on the previous build, about 2 s more for the same example.com. atlassian.com took 44–48 s. theguardian.com ended "too slow" at 33 s in both settings though it opens in a browser in a few seconds. Find where a single job's extra 2 s went, and what holds `load` on those pages.
6. **The first press of "Web address" takes 0.9–1.4 s** (0.67–0.89 s in run 3), and still 0.9 s after the page has sat for 20 s with the files fetched. The reference's box is on the page. The second press takes 0.1 s, so the wait is in the first opening.
7. **The spoken place in line goes stale.** The status for screen readers said "5th in line" while the pill showed 4th, 3rd and 2nd; it changed only at 1st.
8. **Small, new.** The Language field shows "English (Uni" (cut) at 1280 and at 390. After Remove the status still says "example.com ready" and focus drops to the page body (the second is carried from run 3). The wake was answered 429 with an empty body twice in one session, with no effect I could see.
9. **Small, carried.** The dialog's buttons are 38 px tall at 390. No delete-now on the result. Margin units are mm and in (the reference also has px and cm). No start delay: I found no page where the settling rule fell short, and did not go looking for one.
10. **Cold start.** After 16 idle minutes the five jobs of a burst took 8–25 s; the estimate was honest about it.
11. **One address a task.** The reference states 20 a task and 3 tasks an hour, 60 pages an hour against our 6. The spec defers it.

Closed since run 3: jobs that overlap (gap 1), the missing options but region (gap 2), the fifth press (gap 3), the two privacy lines (gap 4), "Uploading" on an address job and the stale failure notice (gap 5), Change address before converting (gap 7), the tile that read as a file and `.url` in the chooser (gap 8), the margin field that rewrote what was typed (gap 10), pasting an address on the page (gap 10; see gap 2 above).

### Not checked in run 4

- The reference's processing, timing and output (waived), and whether its "hide cookie notices" catches the ten self-served notices.
- A file or pasted-code job on this build (AC-1889, and M7 and M8 for a file): the day's 60 jobs went to addresses.
- Private targets after Convert (`localtest.me`, the metadata name): run 3 saw them refused; only the dialog's refusal and a name that does not exist were repeated.
- The our-fault words, the "too large" words, the limit words on this build (none was met), a second Enter while converting, what a script reads as `navigator.language`.
- The paste on the page in an ordinary browser with a person's hands (gap 2).
- Every server-side claim (logs, the renderer's account, deletion of the address from the job's record), the public URL (503).

## Run 3 (2026-12-07)

Kept as written on 2026-12-07, with its verdict moved here from the top. Its side-by-side captures are now in `/mnt/project-files/comparisons/f14-html-to-pdf/run3/`.

**Run 3 verdict: FAIL.** The web address source is built and works: a public page converts in 4.0–11.1 s, private addresses are refused in the dialog and after Convert, the failure words and Change address are right, the dialog works by keyboard and at 390 px, Lighthouse is 92 and axe is clean. Run 2's loss (M2, no web address) is closed. Three micro-checks are lost and none is waived. **M7 on its own terms:** address jobs started together are not safe. Of five started at the same moment, two ended "The conversion failed on our side" (in both of two tries, 4 of 10 jobs); of two started together, one waited 16 s and one 84 s under "1st in line, about 10 seconds". **M6:** with addresses live, the reference's address options count (viewport width, hide cookie notices, language, region, address and date on the page); ours has none of them, 5 fields against 10. **M5 (narrow):** a web address takes five actions on ours and four on the reference. The reference half of M3, M7 and M8 is waived (below) and was not compared.

- Run: 19:24–20:07 UTC, by parity-evaluator. Lean key checks: the web address source in full, files and pasted code briefly.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app/html-to-pdf, `/api/health` version `8f2e7e3` at the start and at the end.
- Reference: **no task.** Two page loads of its landing page (1280 and 390, 20:06 UTC), because the cache held nothing at 390 and did not say whether its address box takes focus on load (M1, M5, M12). Everything else is the cached evidence of 5 and 6 Dec. Its human check was not approached.
- Our jobs: **39 on this tool** (27 at 19:25–19:46 UTC, 12 at 20:01–20:05 UTC), from six differently set up headless browsers. 33 address jobs, 6 file or pasted-code jobs. Refusals for the limit were met twice and are recorded under M10.
- Addresses used: example.com, a Wikipedia article (24 pages), GitHub's settings page (signed out), the TodoMVC React example (drawn by script), an MDN page (web fonts), iana.org, the EU's home page (cookie notice, lazy pictures), gov.uk, httpbin.org/anything (shows the request it received), a name that does not exist, `localtest.me` and `169.254.169.254.nip.io` (public names that point at private addresses).
- Harness: Playwright (headless Chromium), 1280×632 and 390×664 (phone emulation, 2x), fit also at 1366×657, 1536×730, 1920×969. Outputs checked with pikepdf and pypdfium2; gov.uk also against the same page printed by a local Chromium. Lighthouse 13.7.0, axe-core. I read no source and no builder notes.
- Evidence (not in git): `/mnt/project-files/evals-cache/f14-html-to-pdf/run3/` (outputs in `pdf-*/`, captures, logs with job ids removed, `burst*.json`, `lighthouse/`, `scripts/`); today's reference captures are `ref3-*` one level up. Side by sides: `/mnt/project-files/comparisons/f14-html-to-pdf/` (run 2's moved to `run2/`). Notes and hashes: `docs/evals/cache/f14-html-to-pdf/manifest.json`.

### Micro-checks

Captures are file names in `/mnt/project-files/comparisons/f14-html-to-pdf/`.

| # | Check | Reference | Ours (run 3) | Numbers | Result | Captures |
|---|---|---|---|---|---|---|
| M1 | Landing | Heading, subtitle, two promotion links, three tabs, the address box and the button on the page. Focus is not in the box on load | Heading, the picker, "Paste HTML" and "Web address", two short lines | Load event: reference 1,397 ms (1280) and 769 ms (390) today; ours 1,305, 814, 804 ms. Words before the first action: 54 against 16 | tie | `01-landing`, `01-landing-390` |
| M2 | Upload start | Web addresses (up to 20 a task), an HTML file, pasted code | An HTML file (click, drop, paste a file, Google Drive), pasted code, and **a web address** (one a task). Nothing is sent when the address is added. The first press of "Web address" shows a busy mark on the button and the dialog 0.67–0.89 s later (the tool's code is fetched then); later presses 0.02–0.04 s. A typed address without `https://` is accepted | 3 sources against 3 | tie (run 2's loss is closed; 20 addresses a task is gap 6) | `02-upload-start-address`, `02-upload-start-address-390`, `02-first-press-busy-390` |
| M3 | Progress | Not seen (human check); **waived** | "Converting…" with Cancel; in line: place and an estimate. For one job the estimate was honest ("About 10 sec", waited 1.2 s). Under load it was not: see M7. An address job shows "Uploading… 0%" for about 0.2 s (7 of 17 logged runs) though nothing is uploaded | – | reference half waived; on its own terms right for one job, wrong under load (counted once, in M7) | `07-processing-address` |
| M4 | Document display | The typed addresses in the box | A blank sheet with a URL badge, the name `example.com.url` and "20 B"; the result shows the pages in a viewer | – | tie (neither shows the page before converting; the tile's file words are gap 8) | `04-document-display-address`, `04-document-display-address-390` |
| M5 | Interaction | Address: click the box → paste → Convert → Download, 4 actions (the last not seen) | Address: Web address → paste → Add address (or Enter) → Convert to PDF → Download, **5 actions**. After Add address the focus is on "Replace file", not on Convert, so Enter a second time opens the file picker. File: 3 against 3. Pasted code: 5 against 4, as in run 2. Keyboard only: 12 Tab stops to "Web address", focus goes into the field, Tab stays inside the dialog, Esc closes and returns focus, Cancel keeps the text, Enter on Download downloads | 5 against 4 on an address | **lose** (narrow: one press more on the reference's first source; gap 3) | `02-upload-start-address`, `04-document-display-address` |
| M6 | Options | As run 2: page size (one long page by default, A4, A3, A2, Letter, Legal), orientation with auto, viewport width, margin with units, start delay, region, language, hide cookie notices (on by default), screen or print styles, address and date on the page | The five fields of run 2, all sent with an address job and applied (Letter landscape 792×612 pt; Screen with One long page gave one page 595.9×396 pt and 595.9×1,543 pt). Nothing new for addresses. Our request carries no language at all, the page is always loaded from the United States at one width, and with Screen styles the EU page's cookie notice is drawn at the foot of the page | 5 fields against 10 | **lose** (run 2 called the rest "small or belongs to web addresses"; addresses are now live and four of the missing options bear on them; gap 2) | `06-options`, `08-output-address-screen-long` |
| M7 | Processing time | Not measured (human check); **waived** | One job at a time, Convert → Download ready: example.com 5.42, 4.53, 4.24 s (4.01 s by keyboard); 24-page article 6.56 s; 12 pages with web fonts 7.49 s; script-drawn 5.29 s; a 2.7 MB long page 11.06 s; file 5.25 s; pasted code 3.99 s. **Started together:** 5 address jobs twice: 4.4, 9.5, 33.1 s and 2 failed; 5.2, 7.3, 9.1 s and 2 failed, all four with "The conversion failed on our side and your file was deleted". 2 address jobs twice: 22.5 and 84.4 s (after 15 idle minutes); 4.1 and 15.9 s. 3 file jobs together: 5.8, 7.6, 10.0 s, none failed | Median 4.53 s for one address job. 4 of 10 failed in bursts of five | reference half waived; **lose on its own terms** (failures and an untrue estimate as soon as visitors overlap; gap 1) | `07-processing-address`, `07-processing-burst-failure` |
| M8 | Output fidelity | No output (human check); **waived** | All 14 PDFs open clean (pikepdf), tagged, title kept, the chosen size. Text, pictures, web fonts and script-drawn content are there; lazy pictures far down the EU page are drawn. gov.uk: 6 pages and the same text as a local Chromium print (ratio 1.0). The signed-out GitHub page comes back as its sign-in page, as the page says. File and pasted code as run 2 (2 pages, 50,036 B; 13 of 13 scripts) | – | reference half waived; passes on its own terms | `08-output-address-article`, `08-output-address-web-fonts`, `08-output-address-screen-long` |
| M9 | Errors and limits | Not run | In the dialog: empty, not an address, and "Only public web pages…" for 22 private or odd spellings (loopback, 10/8, 172.16/12, 192.168/16, 100.64/10, the metadata address and name, decimal, hex, octal, short, full-width digits, closing dot, IPv6, a password, port 8080, `.local`, our own host, 2,050 characters). After Convert: a name that does not exist gives the "couldn't load" words in 2.4 s; `localtest.me` and `169.254.169.254.nip.io` give "Only public web pages…" in 2.6–2.9 s; each with Change address, which opens the dialog with the failed address in it. Cancel: "Cancelled. The address was deleted." (a file: "Your upload was deleted."), shown 0.4–0.7 s after the press. A `.url` shortcut, picked or dropped, a PDF and an 11 MB file are refused with no upload | – | tie (reference side not run; ours matches its spec) | `09-errors-dialog-refused`, `09-errors-dialog-refused-390`, `09-errors-could-not-load`, `09-errors-private-name-after-convert`, `09-errors-cancel-notice`, `09-errors-cancel-notice-390` |
| M10 | Privacy and cost | Uploads a file on choosing it. States 20 links a task and 3 tasks an hour; a human check on the first task call | Before Convert only the wake goes out, with `{"target":"render"}` or nothing in it. Convert sends the address and the options, no file, and gets no upload address back. The site we fetch from saw our user agent ending `BerryPDF/1 (+…/html-to-pdf)`, no cookie, no referrer, no language, no forwarded address, and a Google address as the caller. 6 an hour and 20 a day for each browser, said in minutes when reached; a ceiling for the network reached at my 28th job of the hour. No payment asked, no page limit (24 pages converted) | By its own statement the reference allows 60 addresses an hour against our 6 | tie (privacy ours; addresses an hour theirs: gap 6; one line of our own privacy words contradicts another: gap 4) | `10-limit-hour` |
| M11 | Look and motion | Tabs and a form with labels | One card with three ways in, a small dialog, the options in one row, the result shows the document | – | win | `02-upload-start-address`, `11-result-address` |
| M12 | First screen fit | Landing: the button is in view at the four desktop sizes; at 390×664 it sits at y 627–666, cut by the fold. Other states not seen | Picker, both source buttons, the dialog with its buttons, Convert and Download in view at 1366×657, 1280×632, 1536×730, 1920×969 and 390×664 (Convert docked at y 602–650). No sideways scroll | – | win (on the phone landing; the rest a tie) | `01-landing-390`, `12-first-screen-1366`, `12-result-address-390` |

### Staging criteria, Lighthouse, axe, SEO

| AC | Priority | Reference | Ours | Pass? |
|---|---|---|---|---|
| AC-1854 a real HTML file converts end to end | P0 | not compared (waived) | file and pasted code at 390, 5 of 5 with the burst; linked picture absent | yes (worker logs not checked: lead) |
| AC-1879…1882 as seen on staging: dialog, tile, nothing sent before Convert, job with `address` and no upload, result name, each refusal's words, Change address, privacy line, hint, limits line, axe, phone and desktop fit | P0 | – | all as the spec says | yes |
| AC-1885 a plain article, a script-drawn page and a page with web fonts convert; a sign-in page comes back as its sign-in page | P0 | – | 4 of 4 | yes |
| AC-1885 private targets refused from a real container | P0 | – | two public names that point at loopback and at the metadata address: refused. A redirect from a public page to a private address could not be set up from outside (the public redirectors refuse it) | partly; the probe page and the renderer's log are the lead's |
| AC-1885 cold and warm times | P0 | – | warm 4.0–5.4 s; with no pause before Convert 5.3 s; the first two jobs after 15 idle minutes 22.5 and 84.4 s | recorded |
| AC-1885 bursts with the pool of 2 | P0 | – | five together, twice: 0 "too slow", 0 "couldn't load", **4 of 10 ended as our fault**; waits up to 33 s | recorded; the result is gap 1 |
| AC-1885 ten jobs one after another | P0 | – | 22 single jobs in 15 minutes: none answered 429 or 500 by the front end, none slower than 11.1 s | recorded |
| AC-1884, and in AC-1885 the sandbox, the bearer token, the watchdog, the logs | P0 | – | not visible from outside | not checked (lead) |

- Lighthouse mobile performance: **92** median of 3 (82, 92, 92; a fourth run 95, a fifth failed to record). LCP 1.4 s, CLS 0, TBT 250–710 ms. Accessibility 100, best practices 100. Run 2 measured 99 with TBT 110–150 ms; Word to PDF measured 93 today on the same machine, so most of the drop is the harness (Lighthouse 13.7.0, installed today). It passes the bar of 90 with little room.
- axe: 0 violations on landing, the address dialog, the dialog with an error, the address tile, processing, the failure notice and the result at 1280, and on landing, the dialog, the tile and the options sheet at 390.
- SEO: Lighthouse SEO 66, `is-crawlable` only, right for staging (`x-robots-tag: noindex, nofollow`, `Disallow: /`). One `h1`, a 60-character title and a 143-character description that now say "a web page or an HTML file", canonical and hreflang to the public host, `index, follow`, OG image 200, a sitemap entry, headings in order, the guide starts below the first screen (y 758 of 632). One JSON-LD graph that parses: WebApplication, BreadcrumbList, HowTo with 4 steps, FAQPage with 8 answers that are the same text as the visible ones. The guide and the answers match what I measured (scripts run on an address and not in a file, one address at a time, 60 MB, a sign-in page comes back as itself, the user agent token, 6 an hour and 20 a day) with one exception, gap 4. No open crawl, canonical or structured-data finding. The public host answered 503 again, so the public-URL checks are still to do.
- Core Web Vitals: lab only. LCP 0.55–1.0 s in Playwright and 1.4 s in Lighthouse, CLS 0, TTFB 0.07–0.37 s, 319 KB transferred, 166 KB of script. Interactions: 72–168 ms on desktop; with the processor slowed four times the first press of "Web address" took 512 ms and "Add address" 368 ms, which is over the 200 ms mark for a slow phone (gap 9).

### What blocks PASS

1. **Address jobs that overlap fail or wait far past the estimate (M7, blocks).** Five address jobs for example.com started in the same second, in two tries: each time two of the five ended after 5–10 s with "The conversion failed on our side and your file was deleted. Please try again." and "Try again"; one of the others waited 31 s as "1st in line, about 10 seconds". Two started together after 15 idle minutes took 22.5 s and 84.4 s, the second showing "1st in line, about 10 seconds" for 80 s. Three file jobs together all finished in 10 s, so this is the address path (one job for each renderer container). What to change: a job that meets a renderer that is busy or going away must wait or be sent again inside the queue, never be shown as failed; the estimate for an address job must count a container start, and say more than 10 seconds when the wait is longer; and the failure words for an address must not say "your file". Then repeat this test: 5 together, twice, 10 of 10 done.
2. **Options for a web address (M6, blocks unless waived).** In the order a visitor will miss them: a viewport width (also run 2's gap 5: a phone layout cannot be captured), hiding cookie notices (the reference's default; ours draws the notice with Screen styles), a language for the request (ours sends none, so every site answers in its default), a region, the address and date on the page, A2, margin units, auto orientation. The settling rule stands in for a start delay and needs nothing. The width, the language and the address-and-date line are settings of the print and the request, with no script in the page; hiding notices and a second region are larger and need the owner's word either way.
3. **One press too many for an address (M5, blocks unless waived).** Make "Convert to PDF" the dialog's main button (and what Enter does), with "Add address" beside it for those who want the options first; the same for Paste HTML (run 2's gap 4). At the least put the focus on Convert to PDF after Add address: today it lands on "Replace file".

### Other gaps, in order of weight

4. **Two of our own privacy lines disagree (M10).** The tool page's answer "What happens to a web address I enter?" says a record keeps the PDF's name, which holds the site's name, "for a day or two". `/privacy` says the record keeps that name "only while the PDF exists", that is 2 hours. One of them is untrue; the lead should say which from the job's record, and the other be changed.
5. **Words that are wrong for an address (M3, M11).** "Uploading… 0%" flashes at the start of an address job. Our-fault failures say "your file was deleted". The screen-reader status says "example.com.url ready" for a tile, and "shortcut.url ready" for a `.url` file the page then refuses. After a failed address is changed to a good one, the old failure notice stays beside the new tile until Convert.
6. **One address a task (M2, M10).** The reference states 20 a task and 3 tasks an hour, so 60 pages an hour against our 6; the mission asks for a free limit more generous than the reference's. The spec defers it (§3.7).
7. **Changing an address before converting (M5).** With an address tile loaded the only button is "Replace file", which opens the file picker. To change the address the visitor must remove the tile and press "Web address" again. Offer "Change address" there, as after a failure. Removing the tile drops the focus to the page body.
8. **The address tile reads as a file (M4, M11).** `example.com.url`, "20 B", "1 file", a blank sheet. Show the address (or the host and path) and leave out the size. The picker's own filter also lists `.url` (`accept=".html,.htm,.url"`), which invites a shortcut file that is always refused.
9. **First press (M2).** The first press of "Web address" or "Paste HTML" fetches about 27 files before the dialog shows (0.67–0.89 s here on a fast line, with a busy mark on the button). The files were still not fetched 3 s after load; after 15 idle seconds most were. Fetch them at idle or on pointer-down so the dialog opens at once.
10. **Small, carried from run 2 and still open:** the margin field turns 2.5 into 25 and -1 into 1 with no message (gap 6); no delete-now on the result, Start over sends no request (gap 7); cold start (gap 3: 22.5 s and 84.4 s for the first two jobs after 15 idle minutes). Closed since run 2: an empty Paste HTML box now says "Paste or type some HTML first."; the status order for screen readers was right on every run. Pasting an address as text on the empty page does nothing; it could open the dialog with it. The dialog's buttons are 38 px tall at 390, under the 44 px of the other phone controls.
11. **Lighthouse room.** 92 with TBT up to 710 ms on one run. Not a failure; worth one look at what runs on load.

### Not checked in run 3

- The reference's processing screen, timing, output and result (human check; waived).
- A redirect from a public page to a private address on staging, and every server-side claim: that the address leaves the job's record when the PDF is ready, that no log line holds it, the renderer's account and log, the sandbox, the bearer token, the watchdog, the worker's logs for a file job.
- The "too slow" and "too large" failure words (no public page I could fairly use for either), and a failure notice at 390 (the dialog's errors and the cancel notice were seen there).
- The first press on a slow network: the throttle of my harness did not take effect through this machine's proxy.
- Why the network's hourly ceiling arrived at what I count as my 28th job when it is said to be 30.
- A real Drive pick; a file near 10 MB; the public URL (503).

## Run 2 (2026-12-06)

Kept as written on 2026-12-06. Its side-by-side captures are now in `/mnt/project-files/comparisons/f14-html-to-pdf/run2/`.

**Run 2 verdict: FAIL.** One micro-check is lost and three are still not compared. M2 (ways in): the reference takes web addresses; ours takes a file or pasted code. No owner waiver is on record, so by the pass rule it is a loss. M3, M7 and the reference half of M8 are **not compared**: the reference answered my one task with its human check again, this time on the first task call in six hours, so automation cannot get its output. Two run 1 losses are closed: Chinese, Japanese and Korean text is drawn (M8), and the three options I named (Screen styles, One long page, a custom margin) are built and work (M6, now a tie). Ours converts in 4.2–4.9 s, Lighthouse is 99 and axe is clean.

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
