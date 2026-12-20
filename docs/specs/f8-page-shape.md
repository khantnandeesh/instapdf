# F8: Crop, Resize, Flip, N-up

Routes: `/crop-pdf`, `/resize-pdf`, `/flip-pdf`, `/n-up-pdf`. All run in the browser; nothing is uploaded
(rule 4). Reference pages: `docs/discovery/pages/{crop-pdf,resize-pdf,flip-pdf,n-up-pdf}.md`.

Built from the shared components: the pick-pages flow (`PickPagesFlow`: Flip, Resize), `ToolFlow` (Crop,
N-up), `SegmentedControl`, `Select`, `TextInput`, `MoreOptions`, and the shared area picker
(`page-edit/AreaSelect` inside `page-edit/AreaDialog`, also used by Split by text). New shared pieces: two
page marks on the tile (`flip`: the picture mirrored; `keep`: the part that stays, the rest dimmed) and
`lib/pdf/page-geometry.ts` (reader's view to page coordinates for every rotation; one matrix moves a
page's content and its links, notes and fields).

No page is redrawn by any of the four: text stays text, pictures keep their resolution.

## 1. Where we beat the reference

| | Reference | BerryPDF |
|---|---|---|
| Privacy | Files are uploaded | Done on the device |
| Flip | One choice for the whole file; result seen after the run | The pages on screen are mirrored live; click pages to flip only those |
| Resize | Paper size, typed size or margins, by typed pages; sizes shown per page | Same papers and a typed size, plus click pages to change only those; millimetres or inches; landscape pages keep landscape paper; every page shows its size now and after |
| Crop | Auto, auto maximum, or draw | Trim margins in one click with every page showing what stays before the run; one box for all pages or a box for each page; typed cuts per side in mm; Fit to content (of every page when one box is used); result size shown in mm |
| N-up | 2 to 32 per sheet | 2, 4, 8, 16, 32; the status says how many sheets come out; rotated pages are placed as the reader saw them |
| Limits | Daily task, page and size limits | None |

Not yet: a box for each page when several files are open (the dialog shows the first file; one box is used for all).

## 2. Flip (`lib/pdf/flip.ts`)

Row: Left to right / Top to bottom. The content is drawn through a mirror matrix across the middle of
what the reader sees (a page turned a quarter mirrors along its other axis); links and fields move with it.

## 3. Resize (`lib/pdf/resize.ts`)

Row: Page size / Margins, then a paper list (A3, A4, A5, Letter, Legal, Tabloid) or a margin for every
side with mm / in. More options (Margins): each side on its own; an empty side takes the common value.
Page size scales the content to fit and centres it; margins only grow the page box.

## 4. Crop (`lib/pdf/crop.ts`, `lib/pdf/trim.ts`)

Row: Trim margins / Choose area. Trim margins measures each page from a small picture of it (anything
not paper white counts, 1.2% of room kept) behind the pages on screen; the status counts while it
measures. Same crop on every page (More options, on to begin with) uses one box that holds every page's
content. Choose area opens the box dialog. The crop sets the page's boxes; what lies outside is hidden,
not erased, and the guide says so.

## 5. N-up (`lib/pdf/nup.ts`)

Row: Pages per sheet 2 / 4 / 8 / 16. More options: Keep the paper size (pages shrink); Fill down, then
across; Start from the right. Upright pages go side by side, wide pages stack. By default the sheet
grows so pages keep full size. Each page is placed as a form of itself. Links are not carried over.

## 6. Acceptance criteria

- AC-1000 Flip left to right mirrors each picked page across its middle; AC-1001 top to bottom likewise.
- AC-1002 On a turned page the direction is the reader's. AC-1003 Unpicked pages stay; links move with the content.
- AC-1004 The tiles show the mirror before the run.
- AC-1010 Margins grow the page by the typed amounts; content keeps its size. AC-1011 Sides are the reader's on a turned page.
- AC-1012 A paper size scales the content to fit, centred; a wide page gets the paper on its side. AC-1013 A turned page that reads upright gets upright paper.
- AC-1014 Unpicked pages stay. AC-1015 A margin that is not a usable number keeps the button waiting.
- AC-1020 Choose area: every page keeps the box. AC-1021 The box is the reader's on a turned page. AC-1022 A box that is the whole page changes nothing.
- AC-1023 Trim margins finds the content of each page. AC-1024 The tiles show what stays; Same crop gives every page of a file the same crop: one size when the pages are one size, one size per page size otherwise.
- AC-1025 Fit to content sets the box to the shown page's content; the dialog shows the result size. AC-1026 Nothing to trim: the button waits and says so.
- AC-1030 N pages per sheet in reading order; a short last sheet is fine. AC-1031 Keep the paper size shrinks pages onto the first page's paper.
- AC-1032 Column order and right-to-left place pages accordingly. AC-1033 Turned pages are placed as shown. AC-1034 Text stays text.
- AC-1035 The status shows pages and sheets.
- AC-1036 All four pages pass the every-tool guards (first-screen fit, one scroller, budgets, axe).

Tests: `src/lib/pdf/page-shape.test.ts`, `e2e/f8/page-shape.spec.ts`.

## Result screen

The result shows the first eight "Keep going" tools and a "More tools" chip for the rest, so the card and its actions fit the first screen however many tools there are (guard: `e2e/ui/result-scroll.spec.ts`).

## Review cases (27 Nov)

- AC-1040: pages that share one content list are changed one by one (Flip, Resize).
- AC-1041: N-up places a file that has an empty page, and stores a font or picture the pages share once.
- AC-1042: what the old page box hid stays hidden after Resize (margins and paper size).
- AC-1043: N-up keeps web links, moved with their page. Links to other pages and form fields are not carried to the sheets; the tool page says so in its FAQ.
- AC-1044: a paper size that is not a usable size leaves the page as it was.

Known limits, to do with F9: after Resize to a paper size, bookmarks and in-file links still open the right page but not the exact spot; after Flip, a stamp or a filled field moves to the mirrored place but its own drawing is not mirrored.

## More options (28 Nov, after key checks run 1)

- AC-1045: N-up offers 32 per sheet (eight across, four down for upright pages).
- AC-1046: N-up keeps the file's title, author, maker and dates; the same file gives the same bytes on every run.
- AC-1047: Resize has a Custom mode: a typed width and height (mm or in, 10 mm to 200 in) used as typed. Papers: A1 to A6, Letter, Legal, Tabloid / Ledger (one sheet; a page gets it the way it lies), Executive.
- AC-1048: Crop's box dialog has four fields, the cut from each side in mm; a typed value moves that edge only.
- AC-1049: each Resize tile shows the page's size now, and "now → after" when the run will change it (a paper's name, else its sides).
- AC-1050: Crop, one file with several pages: "A box per page" gives the page on show its own box; pages without one keep the shared box. Turning it off gives every page the box of the page on show.
- AC-1051: with one box for all pages, the fit button reads "Fit to all pages" and fits the content of every page of every file, so no page loses content.
- AC-1052 The area dialog's frame is exactly as wide as the page picture at every screen height, so a box drawn by hand is the box on the page (eval run 2: at 632 px tall the frame stayed wider and a full-page box kept 42% of the width).
- AC-1053 Resize, Custom: a typed size ("297.5") reads whole in its field at every width from 1024 to 1440, on tablets and on phones; below 1024 the fields take a row of their own, and the unit choice is never covered (from 1024 to 1439 the row is the tight one, because it also holds More options, spec U2).
- A negative margin says "A margin cannot be negative". Crop tiles are named "will be cropped" or "stays whole".
- Review (28 Nov): a typed cut that leaves nothing is refused and the line under the page says so; boxes per page and a running fit end when the files change; the fit button keeps the focus while it measures; the dialog's page never shrinks under 140 px.
