# Key checks: F11 Protect PDF, Unlock PDF

**Current verdict: PASS on the eight key checks (check 1 is now a tie); see "Run 2" at the end of this file.** The verdict below is run 1's, kept for the record.

**Verdict: FAIL.** One check is lost: Protect options. The reference lets each of seven permissions be set on its own (so a form can stay fillable while editing is blocked) and offers three encryption strengths; ours has three switches and AES-256 only. Output, speed, steps, privacy, wrong-password handling and the phone layout pass. No owner waiver is on record (the spec presents three switches as a design choice, which is not a waiver).

- Run: 2026-11-28, 15:15–15:33 UTC, by parity-evaluator. Lean key checks (the eight set by the lead), not an every-AC run.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app (`/protect-pdf`, `/unlock-pdf`), `/api/health` reported `742ade4`.
- Reference: its protect and unlock tools, free tier. **2 tasks used**, at 15:16:53 (protect) and 15:17:53 UTC (unlock), slot 15:00–15:59. Also one page load and one file upload per tool, and two password checks on the unlock page (not tasks). No sign-in or payment.
- Files: `alpha.pdf` (3 pages, open) for Protect; `user-pw.pdf` (AES-256, open password and owner password) for Unlock. Made-up passwords only. I read no source.
- Tasks: (1) Protect `alpha.pdf` with an open password and a separate owner password, printing allowed, copying and editing not, at 1280. (2) Unlock `user-pw.pdf` at 390.
- Harness: Playwright (headless Chromium), 1280×632 and 390×664. Outputs checked with pikepdf (qpdf) and pypdfium2 (PDFium): opening with no, right and wrong password, handler revision, key length, permission flags, page count, sizes, text, and a render of every page against the source.
- Evidence (not in git): `/mnt/project-files/evals-cache/f11-protect-unlock/` (`ref/`, `out/`, `shots/`, `scripts/`). Side by side, reference left: `/mnt/project-files/comparisons/f11-protect-unlock/` (`01-protect-options-1280`, `02-protect-result-1280`, `03-protect-options-390`, `04-unlock-password-390`, `05-unlock-result-390`, `06-unlock-result-1280`). Notes and hashes: `docs/evals/cache/f11-protect-unlock/manifest.json`.

## Checks

| # | Check | Reference | Ours | Result |
|---|---|---|---|---|
| 1 | Options (Protect) | Open password; owner password; **encryption: RC4 128, AES 128 or AES 256 (AES 256 is preselected)**; **seven separate permissions**: modify, copy, print, high-resolution print, fill forms, comment, insert/rotate/delete pages. All free. One file a task | Open password; owner password (optional, a random one is set when left empty); AES-256 only; three switches: Print, Copy text and images, Edit, fill in and comment. Many files in one run. **Cannot allow form filling or commenting while blocking editing, cannot allow page changes on their own, cannot limit printing to low resolution, no AES-128 or RC4 for old readers** | **FAIL** (lose) |
| 2 | Protected output | Refused with no password and with a wrong one in qpdf and PDFium; opens with the open password (user rights) and the owner password (owner rights). AES-256, revision 6, V5. Flags as set: print and high-res print allowed, the rest refused, screen-reader access allowed. 3 pages, text and render equal to the source. 2,403 B (source 1,944 B) | Same in both readers: refused with none and wrong, opens with either password with the right role. **AES-256, revision 6, V5, 256-bit key.** Flags match the switches (print allowed; copy, edit, forms, comments, page changes refused; screen-reader access allowed). 3 pages, text equal, render identical, no readable text in the bytes, name kept, title kept. 2,773 B. Restrictions only: opens with no password, printing refused, and neither an empty nor the open password is the owner password. Three files come back as a ZIP, each encrypted. A file that already had a password is re-encrypted and its old passwords no longer open it. Accented passwords are normalised (typed decomposed, opens composed) | **PASS** |
| 3 | Unlocked output | Not encrypted, opens with no password, 3 pages, text and render equal to the source. 1,676 B. Title and dates intact | Not encrypted in qpdf and PDFium, no encryption dictionary left in the bytes, 3 pages, text equal, render identical. 2,016 B. Also correct on: restrictions only (no prompt), RC4-128, AES-128, AES-256 made by qpdf (title, author, subject, keywords kept), the reference's protected file and our own. **On `user-pw.pdf` the title, producer and dates come out as garbage** (G-2): that fixture stores them unencrypted, qpdf and PDFium read the same garbage from the source, but the reference recovers them | **PASS** (content); G-2 open |
| 4 | Speed, click to Download | Protect 2.33 s; Unlock 1.48 s; each after an upload (started 0.4–0.6 s after choosing) | Protect **0.75 s** median of 3 first visits (0.72, 0.75, 0.79); at 390 0.77 s; three files with a 60-page one 1.39 s. Unlock **0.81 s** median of 3 (0.68, 0.81, 1.03); at 390 0.68 s. Button ready 0.23 s after choosing | **PASS** (win) |
| 5 | Steps to finish | Protect: choose, type password, set permissions, run, download. Unlock: choose, type password, Continue, run, download. **Unlock refused the file's open password and asked for the owner password** | Protect: the same steps, with the button waiting and saying "Enter a password" until there is something to do. Unlock: choose, type password, Unlock, run, download; the open password is enough. Several files in one run, one ZIP | **PASS** (tie on one file, win on several and on the password asked for) |
| 6 | Privacy | The file is uploaded on choosing it. The open and owner passwords travel in the task request; the unlock password is posted to a check endpoint | **0 non-GET requests, 0 requests to another origin, 0 websockets** over 20 logged runs on both tools (HAR kept for one each). No request URL, header or body held a password. Nothing in localStorage or sessionStorage; after a reload no password field or value remains. CSP `default-src 'self'; connect-src 'self'`. Wording ("Your files stay on this device", "The password stays on this device", "Done on this device. Never uploaded.") matches | **PASS** (win) |
| 7 | Wrong password; nothing to remove | Wrong password: a small red label over the field, retry works. Unprotected file: not run (no task left to spend) | Wrong password: "That password didn't work. Check it and try again." under the field, retry works, the file can be skipped. Unprotected file: "This PDF has no password or restrictions, so there is nothing to remove." with Start over; no file is handed back. It is shown as a failure, "That didn't work." with a Try again button that can only repeat it (G-3). Owner password equal to the open one, and a password over 127 bytes, keep the button waiting with the reason beside it | **PASS**; G-3 open |
| 8 | Phone layout at 390 | No sideways scroll. Protect is a 1,165 px form, the run button at y=1075, reached by scrolling. Password dialog and result fit | No sideways scroll on landing, loaded, options sheet, password dialog or result. Password field and run button docked in view (button y=602 of 664); switches and owner password under More options; Download at y=601 | **PASS** (win) |

Spec notes that no longer hold: the reference's default is AES-256, not AES-128, and the choice is not paid. The owner-password label reads "Password to change these" (the spec says "Password for changes (optional)", which is the placeholder).

## Lighthouse, axe, SEO

- Lighthouse mobile performance: Protect **95** median of 3 (76, 95, 99), Unlock **97** (98, 97, 92). LCP 1.4–2.4 s, CLS 0. The 76 (TBT 986 ms) was taken while this host was also building images, so I do not count it against the page; re-run if in doubt. Accessibility 100, best practices 100. Lab numbers; no field data exists.
- axe: 0 violations on landing, loaded, options sheet, wrong-password dialog and result, both tools, at 1280 and 390.
- SEO: Lighthouse SEO 66 from one audit, `is-crawlable`: staging sends `x-robots-tag: noindex, nofollow`, right for staging. Each page has one `h1`, a unique title and description, a canonical to the public host, `index, follow`, and four JSON-LD types (WebApplication, BreadcrumbList, HowTo, FAQPage). Re-check on the public URL.
- First screen fit: run button and Download in view at 1366×657, 1280×632, 1536×730, 1920×969 and 390×664; the owner-password field ends at y=523 at every desktop size; showing it moves no switch.

## Gaps

1. **G-1 (check 1, blocks).** Permissions are too coarse and there is one strength. Split "Edit, fill in and comment" so that filling forms and commenting can stay allowed while editing is blocked, and add page changes (insert, rotate, delete) as its own choice; these can sit under More options so the three switches stay. Low-resolution-only printing and an AES-128 choice for old readers are the smaller parts (RC4 is not worth adding). Or get a written waiver from the owner.
2. **G-2 (check 3).** Unlock (and re-protect) of `user-pw.pdf` writes a garbage title, producer and empty dates. The fixture keeps its document info unencrypted inside an encrypted file; the reference copes and returns "InstaPDF test fixture". Files like this exist (older pdf-lib builds wrote them), so detect document-info strings that are not valid ciphertext and keep them as they are. Regenerate the fixture as well and keep the broken one as a named case.
3. **G-3 (check 7).** "Nothing to remove" is shown as an error: the header says "That didn't work.", the button says "Try again" and the console logs a processing failure. Show it as information when the file is read (before the run button is offered), and drop Try again. With several files the unprotected ones are returned in the ZIP with no note.
4. **G-4 (clarity).** At 1280 the owner-password field has no visible label once it holds text (two unlabelled dotted fields in one panel). Keep a short visible label.
5. **G-5 (file size).** Our protected `alpha.pdf` is 2,773 B against the reference's 2,403 B; our unlocked `user-pw.pdf` 2,016 B against 1,676 B. Small; object streams would close it.
6. **G-6 (spec).** The comparison table in the spec is out of date on the reference's default strength (see above). "Restrictions need an owner password typed" on the reference was not tested.
7. **G-7 (coverage).** Not run: the reference with an unprotected file, with restrictions and no owner password, and with RC4 or AES-128; a PDF/A input on ours (AC-814, no fixture); `qpdf --check` (not on this host; every output opens cleanly in qpdf through pikepdf and in PDFium). A re-check of our side needs no new reference tasks.

## Run 2 (Protect options re-check)

**Check 1, options: PASS (tie). Overall verdict: PASS on the eight key checks.** Every one of the reference's seven permissions can now be set, and each was read back from a downloaded file in two readers. AES-128 is offered beside AES-256. It is a tie, not a win: Changes is a single choice of five, so a few mixes the reference's seven boxes allow cannot be made here (G-8), and RC4 is left out on purpose.

- Run: 2026-11-28, by parity-evaluator. Scope set by the lead: check 1 only. Checks 2 to 8, Lighthouse, axe and SEO were **not** re-run on this version and stand as measured in run 1 on `742ade4`. What this run saw in passing agrees with them (see the last line of the tasks table).
- Candidate: staging, `/api/health` reported `0914df2ad1899116393825ddad79bb1714bc59f9` (confirmed).
- Reference: **0 requests, 0 tasks.** Its side comes only from the run 1 cache (captured 2026-11-28, inside 30 days): the option list and the task 1 output.
- Harness: Playwright (headless Chromium), 1280×632 and 390×664; `alpha.pdf` and `form.pdf` as input files only; no source read. Outputs read with pikepdf (qpdf: handler version and revision, key length, cipher, the permission word, which password opens as user or owner, syntax check) and pypdfium2 (PDFium: revision, permissions as that reader grants them, text, a render of every page against the source).
- Evidence (not in git): `/mnt/project-files/evals-cache/f11-protect-unlock/run2/` (`out/`, captures, `run.log`, `analysis.log`, `aes128pw.log`, `scripts/`). Side by side, reference left: `/mnt/project-files/comparisons/f11-protect-unlock/07-protect-options-run2-1280.png`, `08-protect-options-run2-390.png`.

### What the panel offers now

| Option | Reference (cache) | Ours at `0914df2` | Result |
|---|---|---|---|
| Printing | Two boxes: printing, high-resolution printing | One list: any quality, draft quality only, none | Tie (all three real states) |
| Changes | Four boxes: modify, fill forms, comment, insert/rotate/delete pages | One list: anything, comment and fill in forms, fill in forms, add and remove pages, none | Tie on the common cases; some mixes missing (G-8) |
| Copying | One box | One switch | Tie |
| Encryption | RC4-128, AES-128, AES-256 (AES-256 preselected) | AES-256 (preselected), AES-128 | Tie. RC4 is broken and left out on purpose; AES-128 covers old readers |
| Owner password | A field, always shown | A field, shown once something is restricted; a random one is set when left empty | Tie |
| Files in one run | One | Many, one ZIP | Win (run 1) |

### Tasks run on staging

"User may" is what a person who opens the file without the owner password is allowed, as read by qpdf; PDFium gave the same list for every file.

| # | Width | Settings | In the downloaded file |
|---|---|---|---|
| a | 1280 | open + owner password; **draft-quality printing only** | V5 R6 AES-256, P=-2052. User may: low-resolution print, copy, edit, comment, forms, page changes. **High-resolution print refused.** Refused with no or a wrong password |
| b | 1280 | no open password, owner password; **fill in forms only** | V5 R6 AES-256, P=-1068. Opens with no password. User may: print (both), copy, **fill forms**. Edit, comment and page changes refused. The owner password opens it with full rights |
| c | 390 | open + owner password; **comment and fill in forms; copy off** | V5 R6 AES-256, P=-1052. User may: print (both), **comment, fill forms**. Copy, edit and page changes refused |
| d | 390 | open password, owner left empty; **add and remove pages only** | V5 R6 AES-256, P=-300. User may: print (both), copy, **page changes**. Edit, comment and forms refused. The open password is not the owner password |
| e | 1280 | open password; **AES-128** | **V4 R4, 128-bit, AESV2**, P=-4 (everything allowed). Refused with no or a wrong password, opens with the right one |
| f | 1280 | no open password; AES-128; no printing, no changes, copy off | V4 R4 AES-128, P=-3392. Opens with no password; user may do nothing but screen-reader access |
| g | 390 | open + owner password; AES-128; draft printing; forms only | V4 R4 AES-128, P=-3116. User may: low-resolution print, copy, fill forms |
| h | 1280 | open password; all defaults | V5 R6 AES-256, P=-4 (everything allowed) |
| i | 1280 | `form.pdf`; open + owner password; no printing; pages only | V5 R6 AES-256, P=-2352. User may: copy, page changes |

In all nine: page count and text equal to the source, every page renders identically (largest pixel difference 0), no source text readable in the bytes, clean syntax check in qpdf, screen-reader access always allowed, 0 non-GET requests, 0 requests to another origin, no password in any request, no console errors, no sideways scroll. Click to Download 0.83 to 0.86 s (1.38 s on the first run of each browser start), as in run 1.

Between them the nine files show each of the seven permissions both allowed and refused.

AES-128 with a password it cannot hold keeps the button waiting with the reason beside it: 33 characters, "That password is too long"; non-Latin letters, "AES-128 cannot hold this password. Choose AES-256".

Layout: at 1280×632 the last field (owner password) ends at y=597 and the panel card at y=624, both above the fold, in every state including all lists changed and the owner field shown. No list's text is cut ("Comment and fill in forms only" and "Add and remove pages only" fit). At 390 the sheet's last row ends at y=580, Done at y=608 to 651, nothing scrolls inside the sheet; the run button stays at y=601 to 649.

### Why a tie and not a win or a lose

Run 1 lost because form filling or commenting could not be kept while editing was blocked, page changes could not be allowed alone, printing could not be limited to draft, and there was one strength. All four are fixed and proven in files. What is left is narrow: the reference's seven boxes can be ticked in any mix, ours gives 30 of them. The ones a person might want and cannot make are "fill in forms and change pages, nothing else" and "comment and change pages, nothing else". I do not count RC4 against us: it is broken and the spec says why it is absent. Against that, ours protects many files in one run and words the choices so that no impossible mix (high-resolution printing without printing) can be picked. On balance equal.

### Gap list after run 2

- **G-1: closed.** Tie.
- **G-4: still open, minor.** At 1280 the owner-password field shows no label once it holds text (two dotted fields in one panel, see capture 07). At 1280 the three lists have no visible labels either; their option texts carry the meaning, so I do not count that.
- **G-8 (new, minor).** Changes cannot mix page changes with form filling or with commenting. Two more list entries, or a "page changes" switch beside the list, would match the reference fully and turn this check into a win.
- **G-9 (new, wording).** "Add and remove pages only" also allows rotating pages (the reference says "insert, rotate, or delete"). "Change pages only" would be truer.
- G-2, G-3, G-5, G-6, G-7: not re-checked in this run.
