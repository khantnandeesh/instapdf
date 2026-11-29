# Key checks: F10 Metadata, Bookmarks, Rename, Clear annotations, Flatten

## Run 4 (29 Nov 2026, small re-check of G-18 and G-15)

**Verdict: PASS.** The one blocker from run 3 is fixed: a long bookmark name no longer squeezes the list (G-18), so Bookmarks ties M11 and no tool loses a micro-check. The second press on "Add an area" no longer removes the new area (G-15). Only these two points were run; everything else is carried forward from runs 1 to 3 and was measured on earlier builds.

| Tool (route) | Run 1 | Run 2 | Run 3 | Run 4 | Lost check | Blocking gaps |
|---|---|---|---|---|---|---|
| Metadata (`/edit-pdf-metadata`) | PASS | FAIL | PASS | PASS (carried from run 3) | none | none |
| Bookmarks (`/pdf-bookmarks`) | FAIL | FAIL | FAIL | **PASS** | none (M11 now a tie) | none |
| Rename by content (`/rename-pdf`) | FAIL | PASS | PASS | **PASS** | none | none |
| Clear annotations (`/remove-pdf-annotations`) | FAIL | PASS | PASS | PASS (carried from run 3) | none | none |
| Flatten (`/flatten-pdf`) | PASS | not re-checked | carried | PASS (carried from run 1) | none | none |

- Run: 2026-11-29, 06:55–07:15 UTC, by parity-evaluator. Lean re-check: two points, on ours only.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app. `/api/health` reported `8722fc0cddb89ef016e33673e4abe7d355c73c53` at the start and at the end (07:13 UTC).
- Reference: **no task and no page load.**
- Independent: I read my own runs 1 to 3 only. No application source, no builder notes.
- Harness: Playwright (headless Chromium) at 1280×720, 1024×720 and 390×664 (touch, scale 2). 0 non-GET requests, 0 console errors. Not run this time: axe, Lighthouse, output checks, and the three tools marked "carried".
- Evidence (not in git): `/mnt/project-files/evals-cache/f10-doc-tools/run4/` (`shots/`, `logs/`, `scripts/`).

### Status of the two gaps

| Gap | Tool | Status | What I saw |
|---|---|---|---|
| G-18 long name squeezes the list | Bookmarks | **closed** | `harbour8.pdf` and `harbour.pdf`, at 1280×720 and 1024×720, first name set to 20, 40, 45, 50, 70 and 90 characters (filled at once, and typed key by key): the name box stays **296 px** at every length (run 3: 274 at 50, 152 at 70, 41 at 90); rows 2 and 3 stay 296 and 284 px. The caption under the page picture stays one line of 380 px and ends in "…" from 50 characters on. Nothing else moves: at 1280 the page picture stays at x=723–1009, y=145–548, "Read the page" at x=813–919, "Add bookmark" and "Done" at y=627–665, the list at x=220–656, the dialog at 200–1080; the same holds at 1024, shifted 128 px left. Moving the focus from the long name to a short one and back changes nothing. "Read the page" still opens the page (461×652 px) and Escape returns to that button. No sideways scroll. Captures: `shots/bm-name45-…`, `bm-name70-…`, `bm-name90-…` for both files and widths; `logs/bm.out`, `logs/bm2.out` |
| G-15 second press on "Add an area" | Rename | **closed** | `harbour.pdf`, 1280×720 (mouse) and 390×664 (touch), run twice each, with 0.7 s and 0.1 s between presses. First press on the text button (centre 998,602 at 1280; 288,553 at 390) gives two areas. The remove icon now sits beside the area tabs (x=377–411 at 1280; 197–231 at 390), and the spot just pressed is empty. Presses 2, 3 and 4 at the same spot leave **two areas** each time. Third area added with the "+" icon: tabs 1, 2, 3, the remove icon and "+" are all on one line (y=585–619 at 1280; y=536–570 at 390, tabs x=87–238, remove 250–284, "+" 312–346); the dialog does not move and there is no sideways scroll. With three areas "+" is switched off and two more presses on it do nothing. Removing on purpose still works (back to two). Captures: `shots/rn-press1-…`, `rn-press2-…`, `rn-three-…`; `logs/rn.out`, `logs/rn2.out` |

### Minor gaps still open (none blocks)

1. **G-15, what is left (Rename).** "Add an area" is still a 116 px text button until the first press and then a 34 px icon at the right end, so a second press at the same spot adds nothing; the next area needs a move to the "+".
2. **G-19 (shared dialog).** A dialog that is not yet full height grows around its middle, so the heading and the button just pressed move; the focus glow is cut at the edge of the scrolling area; Bookmarks at 390×664 stops at 568 px. Not re-checked.
3. **G-20 (Bookmarks page viewer).** No "Use this page", no zoom, no text search or page box; focus falls to the page when an arrow switches off; the small picture does nothing when clicked; bookmark from clicked text and drag reorder not built. Not re-checked.
4. **G-17, what is left (Metadata, 390×664).** "Change a detail first" is read out only; the own-field name box is 101 px. Not re-checked.
5. **G-4 at 390×664 (Rename).** The page is 214×304 px with no larger view (seen again in this run's capture).
6. **G-14, what is left (Rename).** Only the area in hand is drawn; new boxes start about 103 px tall. Not re-checked.
7. **G-7, G-10, G-11, G-12.** As in run 1. Not re-checked.

A full run on build `8722fc0` (axe, Lighthouse, outputs, all five tools) has not been done; the carried results come from builds before it.

## Run 3 (29 Nov 2026, re-check of the run 2 gaps)

**Verdict: FAIL, on one new layout fault.** The two run 2 blockers are fixed: the shared dialog now keeps its heading and buttons while the content scrolls (G-13), and a bookmark's page can be read and walked through inside the tool (G-2), so Bookmarks no longer loses M5. Metadata passes again. Bookmarks still fails, on a new and small fault in the screen that was changed: at 1280×720 a long bookmark name squeezes the list (G-18). Whether G-18 blocks is a judgement on M11; the owner can waive it in writing.

| Tool (route) | Run 1 | Run 2 | Run 3 | Lost check | Blocking gaps |
|---|---|---|---|---|---|
| Metadata (`/edit-pdf-metadata`) | PASS | FAIL | **PASS** | none (M11 back to a tie) | none |
| Bookmarks (`/pdf-bookmarks`) | FAIL | FAIL | **FAIL** | M11 (M5 now a tie) | G-18 |
| Rename by content (`/rename-pdf`) | FAIL | PASS | **PASS** | none | none; G-4 at 390×664, G-14, G-15 stay open as minor |
| Clear annotations (`/remove-pdf-annotations`) | FAIL | PASS | **PASS** | none | none |
| Flatten (`/flatten-pdf`) | PASS | not re-checked | PASS (carried from run 1) | | |

- Run: 2026-11-29, 05:50–06:10 UTC, by parity-evaluator. Lean re-check (workflow step 5): only what failed in run 2, on ours.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app. `/api/health` reported `27f6d14dc0a5220ecaf39af0a64f0715a280318a` at the start and at the end (06:07 UTC).
- Reference: **no task and no page load.** Judged against the cached run 1 evidence.
- Independent: I read the spec and my own runs 1 and 2. No application source, no builder notes.
- Harness: Playwright (headless Chromium) at 1280×720 and 390×664 (touch, scale 2); axe-core 4.14.1 on 14 states (the changed dialogs, the page viewer, both widths): **0 findings**. Outputs checked with pikepdf: 6 files, all syntax-clean. 0 non-GET requests, 0 console errors.
- Evidence (not in git): `/mnt/project-files/evals-cache/f10-doc-tools/run3/` (`shots/`, `out/`, `logs/`, `scripts/`, and one new test file `longdoc.pdf`: 60 pages, 11 pt text, 8 pt footnotes, five section headings, no bookmarks).

### Status of the gaps

| Gap | Tool | Status | What I saw |
|---|---|---|---|
| G-13 shared dialog | Metadata, Bookmarks | **closed** | Metadata, 390×664, `harbour.pdf`, six fields added: the dialog stays at y=16–648, the heading at y=36, "Done" at y=590–628 after every step; the form scrolls in its own area (y=140–582) and nothing is drawn over the intro. Metadata, 1280×720, `harbour-own4.pdf`: on opening the dialog is y=16–704, "Done" at y=646–684, the form scrolls (542 of 616 px shown). Same with eight fields added to `harbour.pdf`, and with `harbour-own4.pdf` at 390×664. "Done" pressed in every state and the dialog closed. Bookmarks, 390×664, `harbour8.pdf` (9 bookmarks, then 12): heading y=68, list scrolls at y=321–520, "Add bookmark" and "Done" at y=558–596; no overlap. No double scrollbar, no sideways scroll. Left over: G-19 |
| G-2 the page while editing | Bookmarks | **closed as a blocker; M5 is a tie** | "Read the page" opens the page of the bookmark in hand over the whole screen in 60–80 ms: 461×652 px at 1280×720, 374×528 px at 390×664 (11 pt text reads at both; the 8 pt footnote is about 6 px at 1280). Arrows on screen and on the keyboard step through the pages, 33–90 ms a page; 15 presses in a row land on the right page in 0.1 s; the ends switch the arrow off; the page is announced; Escape goes back to the "Read the page" button with every row as it was. A wrong page number switches the button off and says "Page numbers go from 1 to 60". Below 1024 px the small picture is gone and one line reads "Page 3: where Berth table opens". **The job, on `longdoc.pdf` at both widths:** Add bookmark, type the name, Read the page (it opens on the page of the bookmark before, so the search goes on from there), step to the heading, read the number, Escape, type the number; three sections found on pages 7, 18 and 33 with 32 key presses, saved, outline right, same bytes at both widths. No other viewer was needed. Against the cached reference: it shows tree and page at once (740 px), has a text search and fills in the page in view when a bookmark is made; ours reads the page on its own screen and the number is carried back by hand, but works by keyboard and on a phone, where the reference needs a right-click. I score M5 a tie. **Bookmark from clicked text and drag reorder, still not built, are a minor gap and do not lose a check on their own:** the cache holds them only as described in the reference's guide, never seen live, and moving is in each row's menu. Left over: G-20 |
| G-17 | Metadata | **focus closed; the rest open, minor (not changed)** | After "Add a field" the focus is in the new name box at both widths and typing goes there. Still: at 390×664 "Change a detail first" is a 1×1 px read-out only, and the own-field name box is 101 px ("Departmer") |
| G-4 at 390×664 | Rename | **open, minor** | The page is 215×304 px (run 2: 165×234; run 1: 244×345) in a dialog with 302 px of usable width; no larger view, no scrolling view; 11 pt text is about 4 px tall |
| G-14 | Rename | **partly closed, minor** | 1280×720: the page view now scrolls to a new area (third box at y=156–260 in the view y=132–522). Still: only the area in hand is drawn; the second and third boxes start 103 px tall and catch five lines |
| G-15 | Rename | **partly closed, minor** | Closed: at 390×664 the third area stays on one line (y=536–570), the dialog and the page do not move; no tooltip is left over the page counter at 1280×720. Open, and worse than I wrote in run 2: "Add an area" is a 116 px text button (x=940–1056 at 1280; 230–346 at 390) until the first press, then a 34 px icon at the right end, and the "Remove area 2" icon (x=980–1014; 270–304) lands under the pointer. **A second press at the same place removes the area just added**, at both widths (measured: two areas after the first press, one after the second) |
| G-16 | Clear annotations | **closed** | `second.pdf` as offered, both widths: the read-out and the note both say "No annotations of the chosen kinds were found on these pages, so there is nothing to remove."; no "Removing 25%" anywhere; no console error; a second run behaves the same |
| G-7, G-10, G-11, G-12 | | not re-checked | minor |

### New gaps

18. **G-18 (Bookmarks, M11, blocking; 1280×720, any width from 1024 px).** The line under the page picture ("Page 1: where … opens") does not shorten: with a name over about 45 characters it grows and pushes the list narrower. Steps: `/pdf-bookmarks` → `harbour.pdf` → Edit bookmarks → type a longer name in the first row. Name box width: 296 px up to 40 characters, 274 at 50, **152 at 70, 41 at 90**; the picture slides left by up to 127 px and "Read the page" with it. The box shrinks while one types in it, the other names are cut ("Berth", "Cargo" at 90), and the layout jumps each time the focus goes from a long name to a short one. A file that already has a long bookmark name opens like this. At 390×664 the same line shortens with "…" and nothing moves. Wanted: the line shortens or wraps inside its own column; the list column keeps its width. Captures: `shots/bm-6-name70-1280.png`, `shots/job-6-longname-1280.png`, `logs/ln.out`.
19. **G-19 (shared dialog, minor; both widths).** What is left of G-13.
    - A dialog that is not yet full height grows around its middle, so the heading and the button just pressed move. Bookmarks at 390×664 from an empty list: "Add bookmark" at y=430, 458, 483, 508 after each press (a second tap at the same place misses the 38 px button). Bookmarks at 1280×720: the first bookmark moves the button from y=436 to y=627. Metadata at 1280×720: the heading goes y=80, 53, 36 over the first two added fields. Wanted: the top edge (or the button row) stays put.
    - The focus glow of a new field is cut flat at the lower edge of the scrolling area when the field ends exactly there (Metadata, 1280×720, third added field, y=638; 390×664, first added field, y=582). After adding, "Add a field" is out of sight below the new row, and at 1280×720 with three own fields it rests half cut (y=612–650 in an area ending at 638).
    - Bookmarks at 390×664: the dialog stops at 568 px (y=48–616) where Metadata uses 632, so four rows show where five would fit.
20. **G-20 (Bookmarks page viewer, minor; both widths).** What is left of G-2, in the order I would do it:
    - The viewer does not hand its page back: after stepping to the page wanted, the number must be remembered and typed in the row. A "Use this page" button in the viewer would make the job one step shorter than the reference's.
    - No zoom: click, double click and Ctrl+wheel do nothing; at 1280×720 the page uses 461 of 1,280 px.
    - No text search and no page box in the viewer (the reference has both); in a long file the only jump is to type a number in the row first.
    - When an arrow switches off at the first or last page the focus falls to the page body (the arrow keys go on working; Tab goes to Close).
    - At 1280×720 the small picture beside the list still does nothing when clicked.
    - Bookmark from clicked text, drag reorder: not built.

### What the builders need to do to pass

1. G-18: keep the list column's width whatever the caption's length. That is the only blocker.
2. Worth doing in the same round: the second press on "Add an area" (G-15), "Use this page" in the viewer (G-20), the dialog's top edge staying put (G-19).

A re-check needs no reference task.

## Run 2 (29 Nov 2026, re-check of the run 1 gaps)

**Verdict: FAIL.** Clear annotations and Rename now pass. Bookmarks still loses M5: the page beside the list is a thumbnail, not a page one can read. Metadata's own change (G-6) is good, but the dialog it now opens in breaks when the form is taller than the screen (G-13), which a file with a few fields of its own triggers on opening. Flatten was not re-checked (passed in run 1, not in scope).

| Tool (route) | Run 1 | Run 2 | Lost check | Blocking gaps |
|---|---|---|---|---|
| Clear annotations (`/remove-pdf-annotations`) | FAIL | **PASS** | none (M6 now a win) | none |
| Rename by content (`/rename-pdf`) | FAIL | **PASS** | none (M4 tie at 1280×720, M6 win) | none; G-4 stays open as minor at 390×664 |
| Bookmarks (`/pdf-bookmarks`) | FAIL | **FAIL** | M5 (M6 now a tie) | G-2 (rest), G-13 |
| Metadata (`/edit-pdf-metadata`) | PASS | **FAIL** | M11 | G-13 |
| Flatten (`/flatten-pdf`) | PASS | not re-checked | | |

- Run: 2026-11-29, 04:05–04:30 UTC, by parity-evaluator. Lean re-check (workflow step 5): only the run 1 gaps and their lost micro-checks, on ours.
- Candidate: staging https://web-staging-qzq5fa2g7q-uc.a.run.app. `/api/health` reported `fd3d88f5306272ae20f54b30b7e2a81e22eae6ca` at the start and at the end (04:30 UTC).
- Reference: **no task and no page load.** Judged against the cached run 1 evidence (`run1/ref/`, manifest notes).
- Independent: I read the updated spec and my own run 1. No application source, no builder notes.
- Harness: Playwright (headless Chromium) at 1280×720 and 390×664 (touch, scale 2); axe-core 4.14.1 on 12 states (loaded and dialog or options, four tools, both widths): **0 findings**. Outputs checked with pikepdf. No Lighthouse this run. 0 non-GET requests in every run with an output.
- Evidence (not in git): `/mnt/project-files/evals-cache/f10-doc-tools/run2/` (`shots/`, `out/`, `scripts/`, two extra test files `harbour8.pdf` with 9 bookmarks and `harbour-own4.pdf` with 4 fields of its own).

### Status of the run 1 gaps

| Gap | Tool | Status | What I saw |
|---|---|---|---|
| G-1 several areas, other pages | Rename | **closed** | "Add an area" up to three, tabs Area 1 to 3, each area goes with the page shown (arrows, 1 / 4). Pattern follows as `{text} {text2}`. 3 files, title plus fourth body line, both widths: zip of 3, files byte-identical to the inputs, names `Harbour Log Quay Seven P1 line 4- vessel 103 moored at quay 4, cargo 10 tonnes.pdf` and so on: the same two texts the reference joined in its task, without its doubled dot. The reference takes any number of areas, ours three; with 20 files against 5 and the name shown first I score M6 a win |
| G-4 readable page | Rename | **closed at 1280×720; open, minor, at 390×664** | 1280×720: the page is 812 px wide in an 880 px dialog and scrolls in its own view; 11 pt text is about 15 px tall (reference: 1,180 px). "Whole page" shrinks it to 205×290 and "Larger page" brings it back. 390×664: the page is now **165×234 px** (run 1: 244×345) in a dialog with 302 px of usable width, and there is no larger view; a one-line box is under 5 px tall. Kept minor as in run 1 (the cached reference phone view is a resized desktop page), but it got smaller, not larger |
| G-8 first box size | Rename | **closed** | The first box is 9% of the page height and catches only the title: `Text here: Harbour Log Quay Seven` on opening, both widths |
| G-3 kinds one by one | Clear annotations | **closed** | 15 chips with All and None; links off as offered. Strikethroughs alone: the strikeout went, highlight and underline stayed. Drawings alone: the ink went, the square stayed. Strikethroughs plus Stamps at 390×664: both went, nothing else. All outputs syntax-clean. No chip moves when switched (positions equal before and after None). With None the button reads "Clear annotations", is off, and "Choose something to remove" sits beside it. Left over: squares, circles and polygons are one chip ("Shapes"), lines and polylines another, where the reference has a box each; ours has six kinds the reference lacks (stamps, which it leaves in the file, among them). M6: win |
| G-5 nothing to remove | Clear annotations | **closed** | `second.pdf` as offered, both widths: a blue note "No annotations of the chosen kinds were found on these pages, so there is nothing to remove." with a dismiss button; no red row, no "Try again", no download, the button is ready again. Left over, see G-16 |
| G-2 the page while editing | Bookmarks | **open (partly fixed)** | Fixed: a page picture with the caption "Page 3: where Berth table opens" follows the row in hand and the page number as it is typed, both widths; a wrong number shows an empty sheet, "This bookmark opens no page yet" and "Page numbers go from 1 to 4". With more than five bookmarks "Find a bookmark" filters by name. Add, name, page, save still work: 10 bookmarks written, outline as edited, both widths, same bytes. Not fixed: the picture is **285×403 px at 1280×720 and 94×133 px at 390×664** against the reference's 740 px page: only the heading can be read at 1280 and nothing at 390; clicking it does nothing; no stepping through pages except by typing numbers; no search of the page text; no bookmark from clicked text; no drag reorder. The job is "find where a section starts and bookmark it", and that still needs another viewer. **M5 stays lost.** M6 is now a tie |
| G-6 form behind More options | Metadata | **closed** (but see G-13) | "Edit details" is a labelled button at both widths (100×38, in the bar at 390×664). The form opens in an 880 px dialog at 1280×720 with no cut value. With one file the button is off with "Change a detail first"; it turns on after a change and off again when the change is undone. Remove all runs at once; two files run at once. Edit output: title changed, new field written, creation date kept, change date set; remove all: no details, no identifier; all syntax-clean, both widths |
| G-9 contrast, heading order | Bookmarks, Clear annotations | **closed** | axe: no finding on `/pdf-bookmarks` with a file in at 390×664, none in the options of `/remove-pdf-annotations` at 1280×720 |
| G-7, G-10, G-11, G-12 | | not re-checked | minor in run 1, not in this re-check |

### New gaps

13. **G-13 (shared dialog; Metadata and Bookmarks, M11, blocking).** When the content is taller than the dialog, the heading block gives way instead of the body scrolling under it: the first row is drawn over the intro text, and "Add a field" and "Done" slide out below the dialog's lower edge. Steps and numbers:
    - `/edit-pdf-metadata`, 390×664, `harbour.pdf` (one field of its own) → Edit details → Add a field: the "Title" label sits on the second line of the intro (49 px overlap). One more field: "Done" is at y=642–680 on a 664 px screen.
    - `/edit-pdf-metadata`, 1280×720, `harbour-own4.pdf` (four fields of its own) → Edit details: on opening, "Title" touches the intro and "Done" is at y=696–734 with the dialog ending at 704, so only its top edge shows. After adding fields to `harbour.pdf` and scrolling, the heading and the close button are cut at the top. The same on opening at 390×664. The spec allows 20 such fields.
    - `/pdf-bookmarks`, 390×664, any file with more than five bookmarks (`harbour8.pdf`) → Edit bookmarks: the page sheet covers two lines of the intro (45 px overlap).
    Wanted: heading and intro keep their height, the body scrolls, the button row stays in view. One fix in the shared dialog should clear all three. Captures: `shots/md-8-manyfields-*.png`, `shots/md-9-own4-*.png`, `shots/md-3-edited-390.png`, `shots/bm-8-added-390.png`.
14. **G-14 (Rename, minor; 1280×720).** A third area is placed at y=545 while the page view ends at y=522: the box is out of sight and the line says "No text in the box" until the user scrolls the page. The view should bring a new box into sight. Also: only the area in hand is drawn, so two areas on one page cannot be seen together (the reference shows all, numbered); the second and third boxes start five lines tall (the G-8 point, for areas 2 and 3).
15. **G-15 (Rename, minor; both widths).** In the area dialog "Add an area" is a 116 px text button until the first press, then a 34 px icon at another place; at 390×664 a third area wraps the remove and add icons to a new line, the dialog grows and the page jumps up 20 px. At 1280×720 the tooltip of the button just pressed ("Remove area 2", "Add an area") stays over the "1 / 4" page counter.
16. **G-16 (Clear annotations, minor; both widths).** After a run with nothing to remove, the screen-reader status still says "Removing 25%" and the console logs `[remove-pdf-annotations] processing failed: user-facing error`. The status should be cleared or say the same as the note.
17. **G-17 (Metadata, minor).** At 390×664 the reason "Change a detail first" is only read out, not shown: the user sees a grey "Save metadata" and no why. In the dialog at 390×664 the own-field name is still cut ("Departmer", 101 px box) and so is the producer value. After "Add a field" the focus stays on that button instead of the new name box (Bookmarks moves it to the new row).

### What the builders need to do to pass

1. G-13: fix the shared dialog (heading fixed, body scrolls, buttons in view). Clears Metadata and one of the two Bookmarks blockers.
2. G-2: give the bookmark dialog a page one can read and walk through: at 1280×720 the dialog has 880 px, the list needs about 470; at 390×664 a tap on the sheet could open the page large. Making a bookmark from text on that page would turn M5 from tie to win; without at least a readable page it stays lost.
3. G-4 at 390×664: let the page use the dialog's width, or give the phone the same scrolling view as the desktop.

A re-check of these needs no reference task.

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
