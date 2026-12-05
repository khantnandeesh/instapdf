# F14: HTML to PDF (the second server tool)

Reference page: `docs/discovery/pages/html-to-pdf.md`. Route: `/html-to-pdf`. Everything a server tool needs is already there from Word to PDF (`docs/specs/f14-word-to-pdf.md`: the job API, the queue, the worker, deletion, the Q3 gate, the one-document-per-policy rules). This tool adds one converter to the worker, one entry to the registry and a page built from the same parts. A browser could print its own HTML, but not to the same PDF on every device, and not without the visitor's print dialog; headless Chromium on the server gives one result everywhere.

Screens: the shared tool layout (F25), files view, three selects (the same controls and words as Image to PDF's page options). Nothing new to draw.

## 1. What the tool does

- Takes one file per task: `.html` or `.htm`, up to **10 MB**. Add the file, choose the page, press **Convert to PDF**.
- Options, remembered between visits: **Page size** A4 (default), Letter, A3, Legal; **Orientation** Portrait (default), Landscape; **Margin** Small 10 mm (default), No margin, Large 25 mm. A file that sets its own page size or margin in CSS (`@page`) wins for what it sets; the choices here fill in the rest.
- The file is uploaded, printed to PDF by Chromium and comes back as `<name>.pdf`. Backgrounds and colours are printed. Print CSS applies (`@media print`, `break-before`, `break-inside`).
- Encodings: UTF-8 with or without a declaration, UTF-16 with a byte-order mark, and older encodings the file names in `<meta charset>`.
- **What the page may load: nothing.** Only the uploaded file is read. Pictures, fonts and style sheets the file links to (on the internet, or in a folder next to it) are left out; ones embedded as `data:` URIs are drawn. **JavaScript does not run.** The page says both, in the limits line and the guide.
- **Privacy, said plainly on the page:** this tool uploads the file. The upload is deleted as soon as it is converted, the PDF within 2 hours, or at once on Cancel.
- It has options, so it keeps its **Convert to PDF** button: nothing is sent until it is pressed (Word to PDF, with no options, starts on the file: `f14-word-to-pdf.md` §1, AC-1827). The quicker status calls, the estimate in seconds, the status after a failure with Replace file where the same file would fail again, and the cloud menu's honest words (AC-1828…1830 there) are the shared server tool's and hold here too.
- Limits: the Q3 gate's (6 an hour and 20 a day per visitor across server tools, and the site-wide daily cap).
- Errors, in our words: not a page ("This file couldn't be read as a web page. Check that it opens in your browser, then try again."), over 60 s ("This page took too long to convert. Try a smaller file."), our fault (the shared words).

Where we differ from the reference: its page takes web addresses and pasted code, runs scripts and fetches what the page links to, with a free tier of 3 tasks an hour. Ours takes a file only, in this version, and never fetches or runs anything: that keeps the worker from being used to reach other machines, and it is a real limit, said on the page. Ours never asks for payment, shows a live place in line, prints backgrounds by default and says when the upload is deleted.

Not in this version: a web address or pasted code as the source (needs a fetcher that cannot reach private addresses, a spec of its own), scripts, linked resources, several files in one task, "one long page", a custom size, a viewport width.

## 2. How it runs

The job is Word to PDF's, with two additions.

- **Options travel with the job.** `POST /api/jobs` takes `options`; the job API keeps only the tool's own option names with a value the tool lists (`src/tools/convert/html-options.ts`, the one list the page's controls also use) and refuses any other value for them with `400 invalid`, before the gate is asked. They are stored on the job document as `options` (a map of text), and the worker hands them to the converter. The converter checks them again against its own list and uses its default for anything else: no text from a visitor reaches the CSS it writes.
- **A converter may have its own words** for a failure code (`messages`), so this tool does not tell anyone to open their file in Word.

**The converter** (`services/worker/app/converters/html.py`):

1. Refuses a file that is empty, starts like a PDF, a ZIP, a picture or an Office file, or has zero bytes in its first 4 kB. UTF-16 is turned into UTF-8.
2. Puts one `<style>` first in the document (after a byte-order mark, comments and the doctype, so the page keeps its layout mode): backgrounds are printed, on the chosen page size and margin. First means nothing in the file can swallow it, and the file's own CSS, coming later, wins where it sets the same thing. A file over 10 MB is not read (the web app refuses it first): a page that long would not print within the time limit.
3. Serves that one file from a loopback port, at an address with a random part, with `Content-Security-Policy: sandbox; default-src 'none'; img-src data:; media-src data:; font-src data:; style-src 'unsafe-inline' data:; form-action 'none'; base-uri 'none'`. `sandbox` switches scripts off and stops a refresh leaving the page; the rest allows no load at all except embedded data. A page served over http cannot load `file:` addresses either.
4. Runs Chromium's headless shell with `--print-to-pdf` through the shared process runner (own process group, 60 s limit, killed on Cancel), with a clean environment, a fresh profile per job, every address but that port sent to a closed proxy, no name resolving and no UDP outside the proxy. With that second layer alone no connection is made at all. With the policy alone no request is sent; a browser may still open a bare connection for `rel=preconnect`, which no policy governs and which carries nothing, and the proxy layer stops that too.

**Safety, known limits.** Chromium runs with `--no-sandbox`: the container gives it no user namespaces to build its own sandbox from. What stands in for it: the page runs no script and loads nothing, the worker runs unprivileged with one job per instance, and the worker's account reaches only its own bucket and jobs database. A flaw in Chromium's HTML, CSS, font or image code could still be reached by a crafted file; the weekly image rebuild and the release rule from Word to PDF apply to Chromium the same way. The image carries `chromium-headless-shell` from Debian (BSD-3-Clause with permissive and LGPL parts; no GPL program is added).

**Cost.** One conversion is a few seconds of 1 vCPU and 2 GiB, under ₹0.02. It counts as one job against the same gate as Word to PDF.

## Acceptance criteria

- AC-1840 (pytest, worker): an HTML file becomes a PDF with its text and its page breaks, on A4 by default; each option gives its page; an unknown option value is the default; a file's own `@page` wins for what it sets (a size, or only a margin), in any letter case, and the word in text or inside `@media screen` changes nothing; a file that ends inside an unclosed element still gets the chosen page; backgrounds are printed; UTF-8 without a declaration, a declared older encoding and UTF-16 all read right.
- AC-1841 (pytest, worker): an empty file, a PDF, a ZIP and binary bytes are refused in this tool's words before Chromium starts.
- AC-1842 (pytest, worker): a script in the file does not run (and does without the policy: the control); no connection is made to a listening port on the worker, by any of about 25 kinds of load under four spellings of the address, with both layers and with the proxy alone; with the policy alone no request is sent (and many are without both: the control); with the policy lost, a WebRTC lookup sends no UDP; a file on the worker is not drawn; an embedded picture is.
- AC-1843 (pytest, worker): the time limit and a stop request kill Chromium and leave no process.
- AC-1844 (pytest, worker): through the whole job, the result is `<name>.pdf`, the options are used and the upload is deleted.
- AC-1845 (CI): the worker image builds with Chromium and converts an HTML page inside the container, with no network, to an A4 page.
- AC-1846 (unit, web): the job API keeps a tool's listed options, drops names the tool does not have, refuses an unlisted value before the gate, and stores none for a tool without options.
- AC-1850…1853 (e2e, job API mocked): pick a `.html`, the file tile shows HTML, Convert runs upload → queue → work → done and the result downloads `<name>.pdf`; the job is created with the three options as chosen, and a changed option is sent and remembered; a wrong type and a file over 10 MB are refused before upload; the limits line says pictures and styles must be inside the file; the privacy line says the file is uploaded and deleted; no serious axe finding; phone and desktop fit (F25 guards).
- AC-1808 holds for this page as for Word to PDF (it is a server tool: plain links, its own document, no hand-over). Covered by the shared code and the unit tests; the e2e walk is Word to PDF's.
- AC-1854 (staging, key checks): a real HTML file converts end to end on staging; a file that links to a picture on the internet comes back without it and the worker's logs show no outbound request.
