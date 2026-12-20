# U2: One way to choose pages

UI consistency audit, 20 Dec 2026, finding 2 ("Choosing pages works five ways"). Sixteen tools work on "these pages". Before this, Rotate had All / Odd / Even, Extract had Odd / Even / Custom with a typed list, Delete had the typed list alone, Deskew had an "Only these pages" field, and the other twelve took clicks on the pages and nothing else: no list, no odd or even, nothing on screen that said Ctrl+A or Shift+click exist. On a 200-page file those twelve were hard to use. The reference product takes a typed page range in these tools; we now take the range, odd and even, and the clicks, in one control.

## 1. The control

`PageScope` (`components/page-select/PageScope.tsx`), on the selection every page tool already shares (`usePageSelection`): a choice of **All, Odd, Even, Custom** in that order, and the typed list beside it ("1-3, 5, 8-last"; `odd`, `even` and `last` are understood). The list and the pages follow each other: a click on a page shows in the list, a typed list picks the pages. The four scopes, their wording and their glyphs are defined once (`components/page-select/scopes.tsx`).

## 2. Where it sits

| Rule | Tools | Place |
|---|---|---|
| **The pages are the job.** Nothing picked cannot run, so there is no All. | Extract, Delete | In the top row: Odd, Even, Custom and the list. Delete gains Odd and Even. |
| **The pages narrow the job.** Nothing picked means every page. | Flip, Resize, Watermark, Page numbers, Header and footer, Bates, Clear annotations, PDF to JPG / PNG / TIFF, Extract images, Split in half, Deskew | First in More options, under "Pages", with All first. The button's count bubble shows while a choice is set, and the status line says "12 of 60 pages". |
| **The scope of a button.** | Rotate | "Apply to": All, Odd, Even from the same definitions. No typed list: each page has its own turn buttons. |

Why More options and not the top row for the second group: at 1280 px no top row of these tools has room for a fifth control (Watermark's has under 100 px free), a phone's dock has none, and the page-size budgets of four of them have under 100 bytes left. In More options the control costs nothing in the first load and sits where the reference keeps its page range. Flip, Extract images and Deskew get a More options button they did not have. Deskew's "Only these pages" field moves there.

## 3. Acceptance criteria (P0)

- **AC-2008** Each of the thirteen tools of the second group has "Pages" as the first thing in More options: All, Odd, Even, Custom in that order, All chosen, the list empty with "All pages" in it, and the choice, the list and Done whole on the first screen at 1280x632 and 390x664.
- **AC-2009** Odd or Even narrows the run: the pages are marked, the main button and the status line count them, and the More options button shows a count bubble. All takes it back.
- **AC-2010** A typed list is Custom and picks its pages. Custom with nothing picked puts focus in the list; left empty it goes back to All. A page the file does not have is said in the field and the pages stay as they were. The run takes only the listed pages.
- **AC-2011** Pages picked by clicking show in the list as Custom, and Clear takes the choice back to All.
- **AC-2012** Extract and Delete show the same three choices and list in the top row, under the tool's own name for it ("Pages to keep", "Pages to delete"); Even marks pages 2, 4, 6 and writes them in the list.
- **AC-2013** Rotate's "Apply to" shows All, Odd, Even in that order.
- **AC-2014** The open Pages choice has no serious axe finding.
- **AC-2015** A choice that cannot run as it stands is never run as every page: a list with a mistake in it, or a choice that picks no page (Even in a one-page file), keeps the main button waiting, the status line says why, and the More options button shows its count bubble. The pages are not marked as if the run would change them, and the screen-reader message never says "All pages": the list's own alert says the mistake, and a choice that picks no page is said as that. Only spaces in the list is no choice, and leaving the field empties it. In Deskew a page set by hand still counts wherever it is (spec F15): with one set, a choice that picks no page does not stop the run; a list with a mistake in it always does.
- **AC-2016** A file added later reads the choice as it was asked for, against its own pages: Odd, Even, `last` and open ranges such as `2-` mean that file's pages, not the numbers they came to in the files before it. The list then shows the words. Pages picked by hand afterwards are numbers again. A file that arrives while the list is being typed does not rewrite what is typed.
- **AC-2017** Keyboard: the arrow keys go round the four choices both ways and focus is always on the chosen one; Custom chosen by keyboard keeps focus on the choice (Tab reaches the list), while a click on Custom goes on to the list. More options opened again starts on the chosen choice, never on one that is not chosen.
- **AC-2018** Under "Pages" the list's hint and error are a line under the list at every width, and cover no choice.
- AC-1523 (Deskew, F15) holds with the list in More options.

## 4. Differences that are intended

- Rotate has no typed list (rule 3 above).
- Extract and Delete have no All: extracting every page is the same file, and deleting every page is not allowed.
- The top-row form uses the chip look and the More options form the track look; which look the top row uses everywhere is pass 3 of the audit (finding 3).
- Resize's top row now holds More options in every mode, so its tight form (closer tabs, a 204 px slot for the paper or the typed size) runs from 1024 up to 1440 px instead of 1280, and "Page size" reads "Size" below 1280. AC-1053 (spec F8) checks the row at 800, 1024, 1280, 1366, 1439 and 1440.

## 5. Mockup

The built screens at 1280 and 390, in `docs/specs/assets/u2/`: `watermark-more-1280.png`, `flip-more-390.png`, `delete-1280.png`, `delete-390.png`.

## 6. Page size

No budget was raised for the twelve pick-pages tools, Rotate, Extract or Deskew. Delete (Odd, Even and Custom are new on its page) and Extract images (its first More options button) are each 1 kB larger and their budgets say so (Delete on the plain build, where the cloud build still had room; Extract images both numbers on the plain build and the second number on the cloud build). Deskew's budget comes down 1 kB on both builds, because its page field left the first load. What the tools read off the selection (the count, the list's error, what stops a run) is worked out in one function in the lazy selection model, which also took that code out of every page tool's first load.
