# U5: The phone's bottom bar

UI consistency audit, 20 Dec 2026, findings 9 and 11, measured again on 21 Dec at 390 px on the build with U1 to U4 in it. Below 1024 px every tool has the same bottom bar, but three things in it looked like they followed no rule, and three sizes differed from the shared ones.

The rule is in `docs/design/berrypdf.md` → "The bottom bar". This spec says what the second look found, what changed and how it is checked.

## 1. What the second look found

| The audit said | What it is |
|---|---|
| **Download is 212 to 308 px wide depending on the tool.** | A rule that was not written down. On a phone the main button takes the room the bar's icons leave (More options, Add files, Undo│Redo, each 44 px with an 8 px gap below 640 px), and Download has the main button's box (eval G-3). It fills the row below 800 px where the picker is in the bar and below 640 px in the five arranging tools; wider, it is as wide as its words at the right edge. The width did change inside one tool, though: see the next row. |
| **Add files is in the bottom bar in some states and the top toolbar in others.** | A real jump. With one file the picker was a "+" in the bar; when a second file came in it left the bar for the row over the pages, and the main button grew by 52 px. So the button a thumb had just pressed was gone from under it, in every tool that takes several files and has no tools of its own in that row. |
| **PDF to JPG turns a list into buttons on a phone, Split turns buttons into a list.** | One rule seen from two sides, not written down: a choice is a track where it has a row to itself or the row is wide enough, and a list where it shares a row that is not; each tool sets the width at which it changes. PDF to JPG's resolution has a row to itself in the bar below 800 px and shares a row from there; Split's choice shares its row with its field and is a track from 1280 px. |
| **The pill's Cancel is an icon on JPG to PDF and a word elsewhere.** | A rule (AC-632): the × only in the narrowest pill, beside More options and Undo│Redo, from 390 to 639 px (Merge, Combine and JPG to PDF). Written down now. |
| **Editor picker 52 px against 56.** | A 20 px icon where every other landing has a 24 px one. |
| **Protect's field 48 px against 44.** | The password field was the one field of its own height, in the bar and in the password dialog. |

## 2. What changed

- **Add files has one home in a tool, with one file or many.** Below 1024 px a tool with no tools of its own in the row over the pages keeps its picker in the bar, as the 44 px "+" left of the main button; it never moves to the row. The row then holds the Pages│Files switch when there is more than one file (and the size slider from 640 px), and is still gone with one file on a phone (F25: the pages start under the title). Where the main button takes the room the icons leave (below 800 px in these tools), it and Download now keep one width in a tool from the first file to the result. (From 800 to 1023 px the button is as wide as its words, as before, so a longer count still moves its left edge by a few px.) The five arranging tools (Merge, Combine and reorder, Organize, Alternate and mix, JPG to PDF) keep theirs in the row over the pages; that is their one home.
- **A stepper's error in the top row is a line under the stepper**, like a field's. Beside the stepper it lay over More options in Split from 1280 to 1440 px (carried from U3's review).
- **The password field is 44 px high**, like every text field and list, in Protect's bar and row, in the password dialog and where an owner password is asked.
- **The editor's picker is 56 px high**, with the 24 px icon of every landing.
- Nothing else in the bar changed: the two written rules (how a choice shrinks, the pill's ×) describe what the tools already do.

From 1024 px the bar is the top row and the picker's place does not change; what changes there is the stepper's error, the password field's height and the editor's landing picker.

## 3. Acceptance criteria

- **AC-2035** At 390 px, in a tool with no tools in the row over the pages (checked: Compress, Repair, OCR, Grayscale; Compress also at 768 px), the picker is in the bottom bar with one file and with two, nowhere else, and the main button's box is the same with one file and with two.
- **AC-2036** At 390 px the result's Download has the box the main button had (checked in the same tools after a second file).
- **AC-2037** At 390 px the arranging tools keep their Add in the row over the pages with one file and with two (checked: Merge, Alternate and mix).
- **AC-2038** The password field is as high as a text field (44 px): Protect's at 390 and 1280 px, and the password dialog's. The picker on Edit PDF's and Fill and sign's landing is as high as Merge's (56 px).
- **AC-2039** In Split, "Every N" with a number that cannot be used shows its error under the stepper at 1280, 1366 and 1440 px: the error and More options do not overlap, and More options is what a press on it reaches.

## 4. Tests

- `e2e/ui/phone-bar.spec.ts`: AC-2035 to AC-2039.
- The rule for how a choice shrinks has no new test: U3's layout tests (`e2e/ui/top-row.spec.ts`, AC-2020) already walk every choice of every row and fail when one is drawn over its neighbor.

## 5. Carried from U4's review

- U4's AC-2031 now says a selector of several tokens is a name only where it is handed to a selector call.
- A comment in `e2e/support/jobs.ts` named the old link.
