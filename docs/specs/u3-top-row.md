# U3: One top row

UI consistency audit, 20 Dec 2026, findings 3, 4, 6, 7 and 8. The frame of every tool is the same (picker, top row, main button, pill, result); what differed was inside the top row. The same kind of control looked two ways, More options was built twice, the Pages and Files switch came in two orders, the same three page choices came in two orders with no name, and Rotate said its status through a side door only it used. This pass makes each of them one.

## 1. What is one now

| Was | Now |
|---|---|
| **A choice of one looked two ways in the row.** Rotate, Extract, Delete and Split drew chips with a tick badge (and icons); Resize, Crop, N-up, Watermark, PDF to JPG and the rest drew the track. | The track (`SegmentedControl look="tabs"`) is the row's one look for a choice of one. Chips (`look="tiles"`) stay for a choice inside a form, where there is room for a picture (Merge's Contents page behind More options). The row holds no icons in a choice. |
| **More options was built twice.** 21 tools used `page-select/MoreOptions`; Merge, Combine, JPG to PDF and HTML to PDF used an older one inside `ControlDock` with another button ("Options" with a tag in the bar), another title ("Merge options"), an outline Done, a repeat of the main button in the sheet, numbered steps and, in Merge only, Reset options. | One build: `MoreOptions` and its lazy `MoreOptionsDialog`, in every tool that has options behind a button. The older one is deleted from `ControlDock`, `ToolFlow` and the registry (`optionsDensity` is gone). |
| **Reset options in one tool.** | In every More options, in the shared footer (section 3). |
| **The view switch read Files, Pages in Merge and Pages, Files elsewhere.** | Pages, Files in every tool. The tool still opens in its own view (Merge on Files). |
| **JPG to PDF asked for page size, margin, orientation; HTML to PDF for page size, orientation, margin; both as three bare lists.** | `PageSetup` (`components/tool-flow/OptionFields.tsx`): page size, orientation, margin, in that order, in the row and behind More options, with "Page" in front of the row's three (section 4). |
| **Rotate's status** was the shared "12 pages · 1 file" with " · No changes yet" pushed in through a prop only Rotate used; at 1024 it took two lines. | Rotate says its status like every tool that knows what the run will do: "No changes yet", then "5 pages turned". One line. The `readyNote` prop is gone. |

## 2. The one More options

- **The button.** "More options" with the sliders icon, where it fits: in the row from 1280 px. Below that in the row, and in the bar, a 44 px icon with the tooltip "More options". A count on its corner says how many options are off their defaults; the name says it in words ("More options, 2 changed"). The count is drawn by CSS, so the button's width never changes.
- **What it opens.** From 1024 px a popover under the button; from 640 to 1023 px a dialog; below 640 px a bottom sheet. The dialog and the sheet are titled "More options". The footer is the same in all three: Reset options at the start, a filled Done at the end. Changes apply at once; Done, Escape and a click outside only close it.
- **The main button is not repeated** in the sheet (the older sheet repeated it). One press on Done, then the main button, as in the other 21 tools.
- **Groups** inside use the shared heading (`page-select/OptionGroup`), not numbered steps.
- **The bar.** More options, then Undo and Redo, then the main button: the row's order. From 390 px they share one line; narrower, the main button has the line under them (as before, so the progress pill never wraps: AC-632).
- **A lazy body** (HTML to PDF's panel): a press before it arrives is kept, the button shows the shared busy look, and the dialog opens when it is here (`pending`; was `OptionsPending`).
- **Options also in the row.** A tool whose options all sit behind More options may show the ones used most in the row from 1280 px (`rowOptions`): Merge's Contents page, the page setup of JPG to PDF and HTML to PDF.

## 3. Reset options

In every More options, because options are remembered on the device and the count says "2 changed" long after the visit that changed them.

- It puts back what More options holds and counts, and nothing else: the row's own choices stay (Compress's quality, Page numbers' position, the pages typed in Extract).
- It is off while nothing is changed.
- Pressed: every option is at its default, "Options reset" is said to screen readers (each time it is pressed), focus goes to Done (Reset turns itself off), and the count on the button goes.
- Where "Pages" is in More options (spec U2), Reset also takes the choice back to All.
- **Header and footer's lines.** The header's middle line is the row's own field at every width, and Reset options leaves it, like Compress's quality (More options shows it in its place among the six, the same field). The other five lines are in More options only, so they are counted and reset with the look (font, size, colour, bold, margin, first number): a footer remembered from another visit shows on the button, and Reset takes it away. (The count used to be the number of filled lines, the row's among them.)
- **An option is More options' when, at some width, More options is the only place for it.** It is then counted and reset at every width. What the row repeats from the dialog is one value with it (Merge's Contents page, the page setup of JPG to PDF and HTML to PDF): counted, shown and reset in both. A field that is in the row at every width is the row's own, also where the dialog shows it again (Header and footer's middle line). On a phone Split by bookmarks' "Title contains" and Split by text's "Starts with" move from the bar into the sheet: there they are counted and reset; from 640 px they are in the row only, and are the row's own.
- Split's part names: a name typed for a part is put back by Reset, and the field then starts from the name as it is.
- A run that starts closes More options, and a press kept while its part was loading (HTML to PDF) is dropped: nothing opens over the progress or the result.

`MoreOptions` takes `onReset` as a required prop, so a tool cannot add More options without it.

## 4. The page setup

`PageSetup` holds the three fields in one order. In the row from 1280 px they are compact lists with "Page" in front (the group is named "Page" for screen readers); behind More options each has its name over it: Page size, Orientation, Margin.

- JPG to PDF, a page of your own size: the two sides take the orientation's place (the size says the shape). A page that fits its image has no orientation to choose: the field reads Auto and is off. Nothing in the row moves for either (AC-717 still holds).
- Beside the page setup, More options stays the 44 px icon it is below 1280 until 1440 px, in both tools: the three lists keep their width (164 px; 160 in JPG to PDF, whose row is fuller), so every name in them shows whole, HTML to PDF's "Custom" beside its length too (AC-1901).

## 5. Acceptance criteria (P0)

- **AC-2019** The Pages and Files switch lists Pages, then Files in every tool that has it (Merge, Combine, JPG to PDF, Organize, Alternate and mix).
- **AC-2020** A choice of one in the row is the track in every tool: no chip, tick badge or icon. Extract's and Delete's choices and list stay on one line at 1024 and 1280, the list at least 110 px wide. At 1024, 1280, 1366 and 1440 the track pushes nothing out of the options' box in any of the six tools, in any of its choices, and every control of the row can be pressed (nothing is drawn over another): to make room, the tabs of a track in a row (the scopes, Rotate's, Split's modes) are tighter below 1440 and tighter again below 1280, Rotate's Reset is its icon from 1024 to 1279, and Split's "Pages per file" label shows from 1440. The track cannot shrink and text runs a few px wider on another machine, so the four rows that moved to the track keep at least 12 px spare at 1024 and 1280 (tested by taking 12 px from the row). At 320 px Rotate's controls sit 8 px apart, so Reset stays on the screen.
- **AC-2021** Rotate's status is one line: "No changes yet" until a page is turned, then "1 page turned" / "12 pages turned", counting pages whose turn is not a full circle, in the files that are in the flow (a removed file's pages are not counted); Reset rotation brings back "No changes yet".
- **AC-2022** Merge, Combine, JPG to PDF and HTML to PDF open their options from the shared More options: the button is named "More options" at every width, the popover, dialog or sheet is named "More options", its footer holds Reset options and Done and no second main button, Done returns focus to the button, and the open dialog has no serious axe finding.
- **AC-2023** The count on the button is the number of changed options and the name says it ("More options, 2 changed"); the button's own words stay "More options".
- **AC-2024** In the bar the order is More options, Undo and Redo, the main button; one line from 390 px, the main button under them below that; nothing scrolls sideways at 320.
- **AC-2025** JPG to PDF and HTML to PDF ask for Page size, Orientation, Margin in that order, in the row (with "Page" in front) and behind More options (each under its name). In JPG to PDF, Fit to image turns the orientation off, reading Auto, without moving the margin, and the choice made before comes back with a size that has one.
- **AC-2026** Reset options, in each of the 28 tool pages that have More options: off while nothing is changed; after a change it is on and the button counts the change; pressed, everything in the dialog is as it opened, "Options reset" is said, focus is on Done, Reset is off and the count is gone. The row's own choices are not touched (Compress's quality, Page numbers' position, the header's middle line in Header and footer, whose other five lines are counted and emptied). Pressed a second time after another change, "Options reset" is said again. On a phone, Split by bookmarks' title filter is counted and reset. A part renamed in Split, reset, then opened again shows the name as it is and saves nothing on blur. A press on More options kept while HTML to PDF's part loads opens nothing once the run has started. Merge's Contents page, chosen in the row at 1280 px, is counted, shown in the dialog and reset in both.
- **AC-2027** In the rows of JPG to PDF and HTML to PDF, More options is a 44 px icon with its tooltip at 1280, 1366 and 1439, and shows its words at 1440; it never starts before the fields end, and the three lists are one width: the row's 164 px, or 160 in JPG to PDF below 1440, whose row also holds Undo and Redo. There every choice still reads whole (AC-717), and so do the two sides of a page of the maker's own.
- AC-42 (Merge remembers its options, F3), AC-717 (JPG to PDF's row holds still, F12), AC-1900 to AC-1902 (HTML to PDF's panel, F14) and AC-652 (kept test ids, F25) hold on the shared build; AC-652's list names `more-options` and `more-options-dialog` where it named `options-button` and `options-sheet`.

## 6. Differences that are intended

- **Rotate keeps Reset, not Undo and Redo.** The audit called this unexplained; it is not. F1 decided it (I-8: "Reset (AC-35) and per-page rotate cover the Rotate case"), and a turn is undone by turning back. Organize, Merge, Combine and JPG to PDF move, add and remove pages, which only Undo brings back.
- **Chips inside a form.** Merge's Contents page keeps its three pictured tiles behind More options; in the row from 1280 px the same choice is the track.
- **The row repeats.** At 1280 px and up the page setup (JPG to PDF, HTML to PDF) and Merge's Contents page are in the row and again behind More options, which holds every option at every width. Merge's Contents page used to leave the popover at that width (F25 section 3.4); it stays now, so the button's count and Reset options always match what the dialog shows.
- **Split below 1280** shows its mode as a list, as before (five tabs do not fit there).

## 7. What this replaces in older specs

- F1 `f1-shared-flow.md`: the "Ready, nothing pending" status (was: the count with "No changes yet" added).
- F3 `f3-merge.md`: the view switch order (was Files · Pages); `MergeOptionsSheet`, the numbered steps, "Options" / "Merge options" and the sheet's repeat of the main button; Reset options moves to the shared footer.
- F12 `f12-image-text-tools.md`: Image to PDF's row order (was size, margin, orientation); the orientation is off, not hidden, for Fit to image.
- F14 `f14-html-to-pdf.md`: "Options" is More options at every width; from 640 to 1023 px the panel is in a dialog, not a sheet.
- F25 `f25-tool-layout-standard.md` section 3.4: Merge's Contents page is in More options at every width (it was left out of the popover from 1280 px, where the row shows it).
- F25 `f25-tool-layout-standard.md` section 8: `options-button`, `options-sheet` and `options-sheet-body` are gone; `more-options`, `more-options-dialog` and `options-popover` name the one build.

## 8. Mockup

The built screens, in `docs/specs/assets/u3/`: `merge-more-1280.png`, `jpg-row-1280.png`, `html-more-1280.png`, `merge-more-390.png`, `rows-1280.png` (Rotate, Extract, Delete, Split).

## 9. Page size

No budget was raised. The older build left the shared flow, which every tool page loads; the four moved tools now carry the shared button instead. JPG to PDF fits its budget after two moves that follow the house rule (share first): the button's two words live in the button and not in the page-select copy (a tool without a page field no longer loads that copy), and the count's look is one CSS rule (`.ip-more-count`) in place of a class list in every tool's script.

## 10. After the fact: the tooltip rule and big files (21 Dec 2026)

AC-2027's tooltip was shown by a rule that hung on the row's `:has([data-page-setup])` and ended in `.ip-tooltip`. A browser tests such a rule against every element its last part names, on each style pass, and every page tile has two tooltips. In Organize with 250 pages that made each scroll step's style work a third longer (1.6 s to 2.2 s over the test's twelve steps with the processor slowed 3x; measured before and after U3, and with the rule taken out), enough to put `e2e/ui/thumb-sharpness.spec.ts`'s 200 ms limit in doubt on CI. Found in U6's review.

- The rule now ends in the More options tooltip's own class (`.ip-more-tip`). Nothing a user sees changes; the style work is back where it was before U3.
- **AC-2044** With 250 pages loaded in Organize, no rule that hangs on an ancestor's `:has()` ends in something more than 20 elements are (the last compound, without its pseudo-classes). `e2e/ui/thumb-sharpness.spec.ts`, by count, with no clock.
- The 200 ms test itself is tagged `@serial`: it is a wall-clock limit, and now runs in the one-worker rows like the others.
