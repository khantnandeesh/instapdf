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

- **One tool page.** `components/site/ToolPage.tsx` draws the page of a tool on the shared flow; 43 route files name their tool and their component and nothing else. A variant page records its parent's visit, read from the variants table (`visitSlug` in `tools/variants.ts`), so the route does not say it. The editor's two pages use `ToolFrame` alone (the landmark, the cloud marks, the stage): they show no page text, and what a page imports is in its first load. The four pages for tests use it too. The frame's width and padding are one string (`components/site/frame.ts`), read by the frame and by the skeleton shown while a tool's code is on the way.
- **Shared parts are in shared folders.**

  | Was | Is |
  |---|---|
  | `tools/to-image/PickPagesFlow.tsx` | `components/page-select/PickPagesFlow.tsx` |
  | `tools/merge/` `workspace.tsx`, `editing.tsx`, `page-editing.tsx`, `history.ts`, `full-history.ts`, `HistoryButtons.tsx`, `copy.ts` (`mergeCopy`) | `components/workspace/` (`workspaceCopy`) |
  | `tools/merge/copy-edit.ts` | `components/page-edit/copy.ts` |
  | `tools/editor/limits.ts` | `lib/editor/limits.ts` |
  | `tools/convert/html-options.ts`, `html-row-options.ts` | `lib/jobs/` |

- **The page setup's words are the page setup's**: `components/tool-flow/page-setup-copy.ts` (`pageSetupCopy`), read by Images to PDF and HTML to PDF.
- The three dead stylesheet imports are gone. No class from that sheet was used in those tools, so no style changes; those three pages load one stylesheet fewer.
- The design doc's "Working mode" says what the tools do, and "Shared components" has the new rows.

Not in this pass: six stamp and document tools lay out their option rows with their own grid classes (`doc-tools.css`, `stamp.css`) where `OptionFields` and `OptionPair` exist. Moving them changes widths by a few px, so it is a pass of its own with pictures (U6b, `docs/specs/u6b-option-rows.md`).

## 3. Acceptance criteria

- **AC-2040** Only a route's `page.tsx` may import a tool's folder from outside `src/tools` (AC-2041 holds every other file to that). Such a page, at any depth under `src/app`, hands its tool to `ToolPage` and has no landmark, stage, visit or page text of its own. The routes the guard lists (`FRAME_ONLY`) take `ToolFrame` alone, and must: `edit-pdf`, `sign-pdf` and the pages for tests under `app/test-fixtures`; any other route on `ToolFrame` fails, and so does one of these on `ToolPage`, or any route with both tags. A route's page is a file named exactly `page.tsx`. The guard reads the file as text: it looks for the tag `<ToolPage` or `<ToolFrame` and for `<main`, `mp-toolstage`, `<RecordVisit` and `<ToolSeo`. A page on `ToolPage` records its tool's visit, and a variant page its parent's (`src/tools/variants.test.ts`, `e2e/f2/recent.spec.ts`). The editor's two pages record no visit, as before U6: F2 §3f says a usable tool's page records one, so that is a gap this pass leaves as it found it (a follow-up in the backlog row), not a rule.
- **AC-2041** A tool's folder imports no other tool's folder, and code in `src/components` and `src/lib` imports no tool's folder: by `from`, a bare `import`, `import()` (also with a comment before its path), `require()` or `new URL()`, by the folder's own name (its index) or a file in it, and by the fixed start of a path that is put together. The same holds for every other `.ts` and `.tsx` file in `src` (what stands beside a route, `src/types`, the files at the root of `src/tools`), so a tool is not reached round the rule; only a route's `page.tsx` is left to AC-2040. The guard's exceptions, all of them: every file may read the files at the root of `src/tools` (the tool list); the editor and Fill and sign are one tool in two folders (`ONE_TOOL`); `tools/test-fixture` is the pages for tests and shows other tools' parts on purpose (`NOT_A_TOOL`); a test file outside a tool's folder (in shared code or at the root of `src/tools`) may build a tool's data. Not read: `.js` and `.mjs` files (there are none in `src`), a stylesheet's own `@import`, a put-together path whose fixed start ends before the folder's name (`@/tools/${name}/x`), more than one comment before a path, and `require.context`.
- **AC-2042** Every `SegmentedControl` outside `components/ui` names its look as a plain string, `look="tabs"`; a look that is worked out fails, whatever it comes to. Tiles are allowed by file, in the two the guard lists (`TILES`): `tools/merge/MergeOptions.tsx`, whose dialog lists a choice with a line of help each, and the settings page for tests. The guard reads the tag by its name: one imported under another name, or a look overridden by a spread, is not seen.
- **AC-2043** No visible change: on the build before and the build after, the HTML of 42 of the 45 tool routes is the same (scripts, asset names and the build id aside). Compress, Grayscale and OCR differ by one thing: each loads one stylesheet fewer, the dead import; every rule in that sheet is under a class only the document tools use, so no style changes. 90 pictures of 18 tools at 1280 and 390 px (landing, with a file, More options open; Compress, Grayscale and OCR among them) are the same.

## 4. Tests

- `src/lib/ui-rules/tool-borders.test.ts`: AC-2040 to AC-2042, each with a line-by-line self-test of what the guard must see and what it must leave alone. It reads imports with the CI script's own pattern (`IMPORT_RE` in `scripts/ci/affected.mjs`). `src/tools/variants.test.ts`: the visit a variant records.
- AC-2043 was checked once, by hand, for this PR (numbers in the PR). It is not a test that stays: the next change to a tool page is meant to change its HTML.
- The specs that already cover what moved stay as they are and pass: the recent tools (`e2e/f2/recent.spec.ts`), page titles and text (`e2e/seo/seo.spec.ts`), the arranging tools (`e2e/f3`, `e2e/f5`), the stamps (`e2e/f9`), Images to PDF and PDF to JPG (`e2e/f12`), HTML to PDF (`e2e/f14`), the editor's landing (`e2e/f16`).
