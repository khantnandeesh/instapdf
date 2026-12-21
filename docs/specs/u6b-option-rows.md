# U6b: One layout for short option fields side by side

UI consistency audit, 20 Dec 2026, the part of pass 6 that changes widths, so it has its own pass and pictures. Behind More options several tools put two or three short fields on one row. Each had written the row itself.

The rule is in `docs/design/berrypdf.md` → "Shared components" (`OptionPair` and the classes `ip-opt-pair` and `ip-opt-trio`). This spec says what was found, what changed and how it is checked.

## 1. What was found

| Found | What it is |
|---|---|
| **Six files wrote "two fields side by side" by hand**, the same grid each time (Bates numbering twice, Page numbers, Watermark, Resize, the stamps' text style, Metadata under a class of its own), though `OptionPair` is that row. | One layout, seven copies. |
| **Four grids of three fields, each with its own shares** (1:1:1, 1.5:1:1, 1.3:0.7:1, 1.25:0.76:0.99), and a line beside a field 88 px wide. | Shares tuned by hand per row, in `stamp.css`. |
| **Two classes for the same line of help**: `ip-doc-note` (document tools) and `ip-stamp-hint` (stamps), the same size, line height and color. Only the first took the ink on the phone's pink bar. | One style, two names. |

## 2. What changed

- **One definition** in `components/tool-flow/tool-flow.css`: `ip-opt-pair` (two columns, 10 px apart; `--lead`: 3 to 2) and `ip-opt-trio` (three on one line, 8 px apart, ending on one line; `--lead`: 3 to 2 to 2; `--look`: a text's font, size and color, 5 to 3 to 4, so a size of two digits does not take room a color's name needs). `OptionPair` (`components/tool-flow/OptionFields.tsx`) draws the pair. There is no component for three: nothing that already imports that module has a row of three.
- **The stamp, Resize and Metadata tools use the class, not the component.** They had a class name in that place already, so the class costs no script, where importing the component's module would add its other parts to pages a few hundred bytes from their budgets; the class is the same one definition. (The cost of the import was not measured.)
- **A line of help is `ip-opt-note`** everywhere, with the ink on the bottom bar's pink.
- `stamp.css` is gone (nothing was left in it); the four stamp pages load one stylesheet fewer. `doc-tools.css` keeps what only the document tools have: the row of a field of the maker's own with its remove button (`ip-doc-own`), and the dock's row in Flatten, Rename and Bookmarks (`ip-doc-two`).

What a user sees, measured field by field at 1280 and 390 px before and after (`More options` of Bates numbering in four states, Page numbers, Header and footer, Watermark, Resize):

- Page numbers, Header and footer, Watermark, Resize: nothing moves.
- Bates numbering: font, size and color move by 1 px. With a line of your own, Line, Digits and First number are 3 to 2 to 2 (at 1280 px: 129, 86 and 86 px; they were 131, 70 and 101), and Your line and Files from are 3 to 2 (185 and 123 px; they were 222 and 88).
- No list's chosen words are cut that were shown whole before.

## 3. Acceptance criteria

- **AC-2045** No `.tsx` file under `src/tools` lays out a row of option fields by hand (`grid grid-cols-2 gap-…`, `grid grid-cols-3 gap-…`, or a `grid-cols-[…fr_…]` of its own): `own-option-row` in `src/lib/ui-rules/one-off-guard.test.ts`, with nothing in its baseline. It reads class names in `.tsx` files; a grid written in a tool's own stylesheet is not seen.
- **AC-2046** In More options of Bates numbering (as it opens, with a file number, with a line of your own), Header and footer, Page numbers and Watermark, at 1280 and 390 px: every group of short fields is a pair or a trio; fields on one line are 10 px apart in a pair and 8 px in a trio and end on one line; a trio is three on one line; no list's chosen words are cut; and no other grid of columns is in the dialog.

## 4. Tests

- `src/lib/ui-rules/one-off-guard.test.ts`: AC-2045.
- `e2e/ui/option-rows.spec.ts`: AC-2046.
