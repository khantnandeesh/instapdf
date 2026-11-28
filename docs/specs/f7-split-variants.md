# F7: Split by bookmarks, by size, in half and by text

Routes: `/split-pdf-by-bookmarks`, `/split-pdf-by-size`, `/split-pdf-in-half`. All run in the browser;
nothing is uploaded (rule 4). Reference pages:
`docs/discovery/pages/{split-pdf-by-outline,split-pdf-by-size,split-pdf-down-the-middle,split-pdf-by-text}.md`.

Built from the shared components: Split's own workspace (`SplitTool` with a `variant`), the shared
pick-pages flow (`PickPagesFlow`), `ToolFlow`, `Select`, `NumberStepper`, `SegmentedControl`,
`MoreOptions`, and a new shared `ui/TextInput`. The one-off guard's baseline did not grow.

## 1. Where we beat the reference

| | Reference | BerryPDF |
|---|---|---|
| Privacy | Files are uploaded | Done on the device |
| By bookmarks | A level field and a text filter; the result is seen after the run | The pages show every split live; any split can be moved by hand; files are named after their bookmark; pages before the first bookmark are kept |
| By size | Parts by size | The fewest parts that fit; a page too big on its own is named in the result; a file already under the limit stays one file with its name |
| In half | Cut every page, exclude by typing pages | Click the pages to cut (none picked = all); halves share the page's content, so the file does not double; right-to-left and booklet order |
| Limits | Daily task, page and size limits | None |

## 2. Split by bookmarks

Split's workspace in Custom mode. Row: Bookmark level (`Level 1 · 3 bookmarks`, one option per level the
files have) and Title contains (optional; in More options on a phone). Engine `lib/pdf/split-outline.ts`:
pdf.js reads the outline; a part starts at each page a bookmark of that level opens. The marks between
pages stay live. A part that starts at a bookmark is named after it (`titleAsName`); a typed name wins.

## 3. Split by size

Row: Largest file size (stepper) and MB / KB. Engine `lib/pdf/split-size.ts`, in the worker: greedy over
consecutive pages, each part's end found by doubling then halving steps with real saved sizes (2% and
2 KB of headroom for what the written files add). Then written like any other split.

## 4. Split in half

The pick-pages flow. Row: Auto / Left / right / Top / bottom. More options: Right page first; Booklet
scan (reorder pages). Engine `lib/pdf/split-half.ts`: each cut page appears twice with half its crop box
(the page's own rotation decides which half is "left" or "top"); nothing is redrawn. Unpicked pages
stay whole, in place.

## 5. Acceptance criteria

- AC-900 By bookmarks: a new file starts at each bookmark of the chosen level; the cut lines show it before the run.
- AC-901 Each file is named after the bookmark that starts it.
- AC-902 A deeper level splits at that level's bookmarks; pages before the first one form a file.
- AC-903 The title filter keeps only bookmarks whose title contains the text (any case).
- AC-904 A mark can be added or removed by hand after the bookmarks placed them.
- AC-905 A file with no bookmarks says so and the button waits.
- AC-910 By size: every part is at most the limit; AC-911 pages stay in order and none is lost; parts are filled greedily.
- AC-912 A file already under the limit stays one file, keeps its name, and the result says so.
- AC-913 A limit that is not a whole number of at least 20 KB keeps the button waiting.
- AC-914 A page larger than the limit alone becomes its own file and is named in the result.
- AC-920 In half: each cut sheet becomes its first half then its second. AC-921 Right page first swaps them.
- AC-922 Unpicked pages stay whole and in place. AC-923 Booklet scans come out in reading order.
- AC-924 The halves share content: the output does not double in size. AC-925 Top / bottom cuts across.
- AC-926 All three pages pass the every-tool guards (first-screen fit, one scroller, budgets).
- AC-927 Split in half keeps bookmarks (each opens the first half of its old page), form fields and tags. AC-928 A link or note goes to the half that shows it. AC-929 A crop box larger than the page is cut where the page is.
- AC-930 Split by size checks the written files: a part over the limit is re-split; a part that cannot fit is named in a note.
- AC-940 By text: the person drags a box on a page (the shared `AreaSelect`); the line under the page says what text the box catches, on any page. The box follows the page as shown (rotation included).
- AC-941 A new file starts on each page whose text in the box differs from the last text seen; files are named after it.
- AC-942 A page with no text in the box stays with the file before it. AC-943 The box can be drawn, moved and resized by pointer and by keyboard (arrows move, Shift with arrows resizes); marks can still be moved by hand.
- AC-944 No box yet, no text in the box, or text that never changes: the button waits and says why.

By text reuses Split's workspace (`SplitTool variant="text"`): pdf.js reads where each piece of text sits (`lib/pdf/split-text.ts`), the dialog draws the page with the flow's own renderer (`FlowApi.renderPage`). Against the reference: same idea (pick an area, split when its text changes); ours shows the caught text and the cut lines live before the run, names files after the text, and uploads nothing. Not yet: a "text starts with" filter.

Tests: `src/lib/pdf/{split-outline,split-size,split-half,split-text}.test.ts`, `e2e/f7/split-variants.spec.ts`.
Screenshots: `designs/f7/`.

## More options (28 Nov, after key checks run 1, `docs/evals/f7-split-variants.md`)

- AC-950 By bookmarks, More options: "Overlap one page between files" ends each file with the page the next one starts on (a chapter's last lines often sit there). The last file of a source stays as it is. Every file is numbered ("01 Intro", "02 Method"; a part with no bookmark is "01 name-1-5", with the shared page in its range when Overlap is on) so they sort in the document's order.
- AC-951 In half: with no page picked, pages that are not spreads stay whole: upright pages in a file that has wide ones (wide pages, for a top / bottom cut, in a file that has upright ones). A file with no spread of that shape is cut whole as before. On by default ("Leave single pages whole"); picked pages are always cut. The status and the live message count the pages cut. Tiles are named "will be cut in half" or "stays whole", and the button counts the pages cut.
- AC-952 In half: every page to be cut shows the cut line; "Cut line" in More options moves it from 20% to 80% (from the left, or from the top), 50% at first and not remembered.
- AC-953 By text: "Text starts with" (optional; in the row from 640 px, in More options on a phone): only text in the box that starts with it, in any case, begins a file. Nothing starts with it: the button waits and says so.
- By size: a whole number under 20 KB says "At least 20 KB". Decimals are not taken (type 1536 KB for 1.5 MB).
- Not built: dragging the cut line on the page itself (the slider and the live line on every tile do the same job).
