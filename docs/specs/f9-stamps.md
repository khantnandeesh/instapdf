# F9: Page numbers, Header and footer, Watermark, Bates numbering

Reference pages: `docs/discovery/pages/page-numbers-pdf.md`, `header-footer-pdf.md`, `watermark-pdf.md`, `bates-numbering-pdf.md`.

All four run in the browser; nothing is uploaded. They are settings tools (F25 §4) on the shared pick-pages flow: click pages to change only those, none picked means all.

## How it is built (shared first)

- `lib/pdf/stamp.ts` (pure, light): where each stamp goes on a page, as objects of the editor's model. Tokens `{n}`, `{total}`, `{roman}`, `{ROMAN}`, `{file}`, `{date}`.
- `lib/pdf/stamp-run.ts` + job `stamp`: reads the page shapes and hands the objects to the editor's build (`lib/editor/build-runtime.ts`, now shared by the editor's download worker and these tools). Same fonts, same scripts: Hindi, Arabic and other joined or right-to-left text is shaped by the editor's engine.
- `components/page-edit/StampLayer`: the same objects drawn over each page tile, so the preview has the output's geometry.
- `tools/stamp/shared.tsx`: style controls, option groups, preview and run for the three tools.
- Added text can carry an opacity (`TextObj.opacity`). Shaped lines are drawn solid by the engine, so a see-through one gets the colour it would show on white paper.

## Where we beat the reference

| Check | Reference | Ours |
|---|---|---|
| Upload | Files are uploaded | Nothing leaves the device |
| Preview | Sample on one page | Every page shows its own number, line or watermark before the run |
| Header and footer | One line per run | Six places in one run, with file name and date tokens |
| Pages | Typed range | Click pages; numbering counts the picked pages from the first number |
| Limits | 50 pages / 3 tasks an hour free | None |
| Scripts | Three Latin fonts | Open fonts with fallback; Hindi and Arabic shaped |

## After key checks run 1 (29 Nov)

`docs/evals/f9-stamps.md` found the three tools ahead on output, speed, steps, privacy and the phone layout, and behind on options, with two runs that failed outright. What changed:

- **Sizes.** Lines take 6 to 28 pt; a watermark's text starts at 12 pt.
- **Room for the line.** "From the edge" gains "Added strip" on Page numbers and Header and footer (it was Bates-only): the page grows at each edge that holds a line, and nothing on it is covered or shrunk. Shared: `tools/stamp/shared.tsx` `EDGE_OPTIONS`, `roomFor`.
- **First number** on Header and footer: `{n}` and `{total}` count on from it. Shared field `FirstNumberField`, marked when it cannot be read.
- **Any colour** on Page numbers, Header and footer and Watermark (Bates keeps its six named colours, its three style fields share one row): the square beside the colour list opens the device's picker (`components/ui/ColourSwatch`); the list then says "Your own".
- **Watermark.** Any whole angle from -180 to 180 (the list keeps the four named ones, the Degrees field takes the rest), any strength from 5 to 100%, and a single mark at the centre, a side or a corner (`MARK_SPOTS`), or repeated.
- **Hindi and Arabic.** A turned line (every watermark that is not level) and a line that starts left to right and ends in a right-to-left word failed the engine's read-back, so the run ended in an error. Both are fixed in the engine (`crates/berry-engine/src/addtext.rs`): a turned line's matrix is written to nine decimals (at four, a long line at a typed angle ended a point from where it was laid out), and a mixed-direction line whose words read back in another order passes when every word typed reads whole and the new glyphs carry exactly the characters typed (each is already checked to sit where it was laid out).
- **A mark at a side or corner** is placed by the most its line can take (an em a character; the build draws a wider line smaller) and starts at the box's end on the named side, so wide letters stay on the page and a level mark sits at the 36 pt margin itself (code review).

Not in this version: dragging a watermark to a free position, several marks in one run, changing the word "Page" in the number formats.

## Bates numbering (`/bates-numbering`)

One running number on every page of every file, counted on from file to file in the order shown; click pages to number only those. Built on the same engine: the job gets where the count starts, the digits and the first file's number (`BatesRun`), and each file starts after the pages of the files before it. Tokens `{bates}` (padded number) and `{doc}` (file number) join the others; they are filled only in this tool.

Options, two groups so the panel fits the first screen at 1280×632: Where (position, distance from the edge, or "Added strip": the page grows at that edge by the line's height and margin, through Resize's margins, so nothing on a full-bleed page is covered or shrunk) and Number (line: number, with page, exhibit, exhibit and page, or your own with tokens; digits 1 to 8; text before; starts at; files from, shown where the line counts files; font and size). The text before and the start numbers are not remembered between visits: they belong to one job.

| Check | Reference | Ours |
|---|---|---|
| Upload | Files are uploaded | Nothing leaves the device |
| Files | One per task free | 20 at a time, counted on across them |
| Preview | One sample line | Every page shows its own number before the run |
| Pages | All pages | All, or only the pages clicked |
| Room for the line | Margins on every side | A strip at the line's edge only |
| Limits | 50 pages, 3 tasks an hour free | None |

The line takes a font, a size from 6 to 60 pt and a colour, on one row. With "Your own" the first row holds Line, Digits and Starts at, and Files from shows beside the line only when it uses `{doc}`, so the panel still ends above the fold at 1280×632.

Result name: an optional "File name starts with" field puts a prefix before each result's name (`ACME-alpha.pdf`); characters a file name cannot hold are dropped; the `{file}` token still gives the original name. Empty by default, never remembered (AC-1178, AC-1179; key check G-2).

Not in this version: a different line per file.

## Acceptance checks

Engine (`stamp.test.ts`): AC-1100 tokens; AC-1101 roman numerals; AC-1102 numbering counts stamped pages from the first number; AC-1103 watermark text never outgrows its room; AC-1110 a line sits in the margin, aligned by its place; AC-1111 on a turned page the line reads upright along the edge the reader sees; AC-1112 an empty line draws nothing; AC-1113 watermark centred, turned, see-through, or tiled; AC-1114 a picture keeps its shape and stays on the page; AC-1120 numbers land in the footer of picked pages; AC-1121 opacity is written, the page's own text stays; AC-1122 nothing to stamp gives the file back unchanged; AC-1123 a password-opened file is saved without it. Review cases: AC-1115 quarter turn the other way with a visible box off the origin; AC-1116 lines on one edge share its width (alone: all of it; left and right: half each; with a centre line: a third each) and never overlap; AC-1124 a line wider than its box is drawn smaller, measured with its real font, so wide letters stay on the page (the preview does the same); AC-1125 a tiled see-through watermark adds one shared graphics state; a password-opened file leaves no `/Encrypt` pointer behind (fixed for every tool that opens locked files).

Browser (`e2e/f9/stamp.spec.ts`, desktop and phone): AC-1130/1131 numbers on every page, previewed first; AC-1132 format, first number, picked pages; AC-1133 a bad first number keeps the button waiting; AC-1134 position moves the number; AC-1140/1141 header and footer lines with tokens, button waits for text; AC-1142 Hindi and Arabic lines read back as typed; AC-1150/1151 watermark text, picked pages, opacity; AC-1152 repeated across the page; AC-1153 picture watermark; AC-1154 several files come back as a ZIP.

Key checks run 1: AC-1180 (`stamp.test.ts`) a single watermark sits at the side or corner asked for, whole on the page; AC-1181 page numbers take 6 to 28 pt, any colour and a strip of their own; AC-1182 a header counts from the first number, takes a strip at each edge it uses, and may end in an Arabic word; AC-1183 a Hindi or Arabic watermark at any angle, strength and place, and a bad angle keeps the button waiting. Engine: `turned_lines_and_lines_ending_right_to_left_are_added` (`crates/berry-engine/tests/add_text.rs`).

Bates (`stamp.test.ts`, `e2e/f9/stamp.spec.ts`): AC-1160 padding; AC-1161 the line from style and text before, tokens filled only where the run gives them; AC-1162 a file counts on from where its run starts and carries its file number; AC-1163 an added strip grows the stamped pages at that edge; AC-1170/1171 numbers count on from file to file, previewed first, each file comes back numbered; AC-1172 line, digits, text before, start and file number; AC-1173 your own line with tokens, a bad start keeps the button waiting; AC-1174 the added strip in the browser; AC-1164 the strip on a locked file and a turned page; AC-1175 pages picked in the second file only; AC-1176 an empty file number does not hold up a line that does not use it. AC-1177 the number takes a colour and sizes from 6 to 60 pt, and a line of your own still ends above the fold.

Layout: the options panel fits the first screen at 1280×632 and up (`e2e/ui/viewport-fit.spec.ts`); below 1024 px the bar holds the key control and the rest is in More options.

## After key checks run 2 (29 Nov)

Run 2 passed Page numbers and Header and footer; Watermark still lost options (G-20).

- **AC-1300** Position has "Your own spot": the mark's middle goes at a share of the page from the left and from the top (0 to 100, typed), or is dragged or moved with the arrow keys on a small page that shows the marks as the file will have them (shared `SpotPad`).
- **AC-1301** Up to three marks in one run, each text or a picture with its own place, angle, strength and style. The plus beside the text adds one; 1, 2, 3 switch between them; More options removes the one in hand. The status names another mark that is not ready.
- **AC-1302** Text size is any whole size from 6 to 300 pt; a picture's width is any whole share of the page from 5 to 100 %. Strength and the shares take digits only (G-19).

Tests: `e2e/f9/stamp.spec.ts`, `src/lib/pdf/stamp.test.ts`. Screens: `designs/f9-watermark-marks/` in project files.

## Known limits

- A file opened with a password is read twice (once to open it, once by the build); very large locked files use more memory than plain ones.
- Characters no font here can write (emoji) print as "?"; tabs, line breaks and zero-width spaces are cleaned first.
- Watermarks are drawn over the page content, not under it.
- A see-through watermark in a shaped script is drawn in a lighter solid colour.

Screenshots: `/mnt/project-files/designs/f9/`.
