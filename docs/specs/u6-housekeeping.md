# U6: Housekeeping, where shared code lives

UI consistency audit, 20 Dec 2026, pass 6. Nothing a user sees changes in this pass: every tool page gives the same HTML and looks the same before and after. What changes is where the shared parts are, so that the next tool is built from them and not from a copy.

The rule is in `docs/design/berrypdf.md` → "Shared components". This spec says what the audit found, what moved and how it is checked.

## 1. What the audit found

| Found | What it is |
|---|---|
| **45 route files each drew the tool page by hand.** | The same 12 lines in every `src/app/<slug>/page.tsx`: the main landmark with its width and padding, the visit for the recent tools, the cloud marks, the stage, the page text. One place to forget something in, 45 times. |
| **Shared parts lived in the folder of the tool that needed them first.** | The arranging workspace (page list, moves, undo and redo, Add menus) was in `tools/merge` and used by five tools. `PickPagesFlow` was in `tools/to-image` and used by ten. The words of the page editing dialogs were in `tools/merge` and read by `components/page-edit`. The editor's limits were in `tools/editor` and read by `components/cloud`. The HTML to PDF options were in `tools/convert` and read by `lib/server-tools`. A builder could not tell what was shared by where it was. |
| **The words of the page setup group were Images to PDF's.** | HTML to PDF read paper, orientation and margin words out of another tool's copy file. |
| **Three tools imported a stylesheet they use no class of.** | Compress, Grayscale and OCR imported `doc-tools.css`. |
| **Nothing stopped the old chips from coming back.** | U3 made the track the one look for a choice of one, with tiles where a dialog lists them. A new `SegmentedControl` with no `look` would have been the old chips again. |
| **The design doc described a side panel no tool has.** | "Working mode" still said options sit in a 360 px panel; the owner removed it on 28 Nov 2026 (F25). |

## 2. What changed

- **One tool page.** `components/site/ToolPage.tsx` draws the page of a tool on the shared flow; a route file names its tool and its component and nothing else. A variant page says which tool's visit it records (`visit="pdf-to-jpg"`). The editor's two pages use `ToolFrame` alone (the landmark, the cloud marks, the stage): they show no page text, and what a page imports is in its first load.
- **Shared parts are in shared folders.**

  | Was | Is |
  |---|---|
  | `tools/to-image/PickPagesFlow.tsx` | `components/page-select/PickPagesFlow.tsx` |
  | `tools/merge/` `workspace.tsx`, `editing.tsx`, `page-editing.tsx`, `history.ts`, `full-history.ts`, `HistoryButtons.tsx`, `copy.ts` (`mergeCopy`) | `components/workspace/` (`workspaceCopy`) |
  | `tools/merge/copy-edit.ts` | `components/page-edit/copy.ts` |
  | `tools/editor/limits.ts` | `lib/editor/limits.ts` |
  | `tools/convert/html-options.ts`, `html-row-options.ts` | `lib/jobs/` |

- **The page setup's words are the page setup's**: `components/tool-flow/page-setup-copy.ts` (`pageSetupCopy`), read by Images to PDF and HTML to PDF.
- The three dead stylesheet imports are gone. No class from that sheet was used in those tools, so no style changes.
- The design doc's "Working mode" says what the tools do, and "Shared components" has the new rows.

Not in this pass: six stamp and document tools lay out their option rows with their own grid classes (`doc-tools.css`, `stamp.css`) where `OptionFields` and `OptionPair` exist. Moving them changes widths by a few px, so it is a pass of its own with pictures (U6b in the backlog row).

## 3. Acceptance criteria

- **AC-2040** A route file that shows a tool hands it to `ToolPage` (or `ToolFrame`) and draws no landmark, stage, visit or page text of its own. The pages for tests under `app/test-fixtures` are not tool pages.
- **AC-2041** A tool's folder imports no other tool's folder, and code in `src/components` and `src/lib` imports no tool's folder. Both may read the tool list at the root of `src/tools`. The editor and Fill and sign are one tool in two folders. A test in shared code may build a tool's data.
- **AC-2042** Every `SegmentedControl` outside `components/ui` names its look, and it is the track; tiles only in Merge's options dialog.
- **AC-2043** No visible change: on the build before and the build after, the HTML of all 45 tool routes is the same (scripts, asset names and the build id aside), and so are 90 pictures of 18 tools at 1280 and 390 px (landing, with a file, More options open).

## 4. Tests

- `src/lib/ui-rules/tool-borders.test.ts`: AC-2040 to AC-2042, each with a line-by-line self-test of what the guard must see and what it must leave alone.
- AC-2043 was checked once, by hand, for this PR (numbers in the PR). It is not a test that stays: the next change to a tool page is meant to change its HTML.
- The specs that already cover what moved stay as they are and pass: the recent tools (`e2e/f2/recent.spec.ts`), page titles and text (`e2e/seo/seo.spec.ts`), the arranging tools (`e2e/f3`, `e2e/f5`), the stamps (`e2e/f9`), Images to PDF and PDF to JPG (`e2e/f12`), HTML to PDF (`e2e/f14`), the editor's landing (`e2e/f16`).
