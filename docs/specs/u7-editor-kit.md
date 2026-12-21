# U7: The editor's controls on the shared kit

UI consistency audit, 20 Dec 2026, pass 7. The 40 tools on the shared flow build their controls from `components/ui`. The editor (`tools/editor`) and its forms mode (`tools/forms`) made their own: icon buttons, a popover, messages, tooltips. The audit's finding: the editor's shell is its own for a reason (a page and its tools on screen at once, spec F25 §5), its controls are not.

The pass is done in slices, one pull request each, so that each can be looked at and reviewed on its own. This spec grows a section per slice.

| Slice | What | State |
|---|---|---|
| 7a | Icon buttons | this section |
| 7b | Messages (`.ed-toast`) on the shared notice | not started |
| 7c | One popover (`Pop` beside the shared `Popover`) | not started |
| 7d | The forms mode's buttons (`bf-*`) | not started |
| later | One tooltip (the editor has its own `Tip`, the browser's `title` and the kit's `.ip-tooltip`); the `Seg` radios on the shared choose-one control | not started |

## 1. Slice 7a: icon buttons

### 1.1 What was found

| Found | What it is |
|---|---|
| **Icon buttons written by hand** as `<button className="ed-ctl …">`, in 15 places in `Chrome.tsx`, `EditorShell.tsx` and `Properties.tsx`: Undo and Redo, the view pill's five and Hide annotations, the button of a page's header (drawn five times), the three in the Pages sheet, and in the properties panel the on/off button (Bold, Italic), the action button (Delete, Duplicate, Rotate 90°) and the color picker's eyedropper. | The kit's `IconButton` is that button. |
| **Four sizes and two shapes** for the same thing: 40 px round in the bar, 32 px round in the view pill, 36 px with 10 px corners in the properties panel and the Pages sheet, 28 px with 8 px corners on a page's header. | The kit has two: 40 px in a bar, 34 px in a group, both round. |
| **Two colors for "switched on"** inside the editor: berry pink on the editor's own buttons, pale blueberry in its forms mode (the kit's pressed pair, `--tool-active-bg` and `--tool-active-ink`). | One meaning, two looks. |
| **Hover was a grey square** on the editor's buttons and the milk-pink round halo everywhere else on the site. | Two looks. |

### 1.2 What changed

- **Those 15 are `IconButton`** (`components/ui/IconButton.tsx`, the quiet look): 40 px in the editor bar (Undo, Redo), `size="sm"` (34 px) in the view pill, on a page's header, in the properties panel and in the Pages sheet. Their names, keys and what they do are unchanged.
- **Switched on is the kit's pale blueberry pair** on every icon button of the editor that can be on (Bold, Italic, Hide annotations, Fit width in the Pages sheet) and on what `.ed-ctl` still draws (the `Seg` radios: a mark's kind, pen or marker, a line's width, a shape; and Signature and Initials). Two chips that can be on are not `.ed-ctl` and keep their berry pink until their slice: Page color in the whiteout's color popover (`.ed-chip--on`) and the font picks of a line being edited (`.ed-input__pick--on`). Switched on outranks hover, on the shared button and on `.ed-ctl`: under the pointer, and on a touch screen after a tap (where hover stays on the last thing tapped), an on button still reads as on. In forced colors a switched-on shared button has a `Highlight` border (the editor's own had an outline, which the swap would have lost). The selected tool keeps its berry pink: that is where you are, not something switched on.
- **`.ed-ctl` is what is left for a button another part makes**: a popover's trigger (`Pop`), a menu's trigger (`MenuButton`), a radio in a group (`Seg`), the label over the color field. Where such a button shows only an icon it also carries `.ed-ctl--icon`: 34 px, round, the milk halo with berry ink on hover, the same tokens as the shared button, so a row that mixes the two (Bold, Italic, the color, Delete, More) reads as one. Every other trigger keeps `.ed-ctl` as it was: one that shows words (a font's name, a line's or a border's width, an opacity, the privacy chip, the font message's Change) and Save as, the caret that is part of the Download button. The focus ring of `.ed-ctl` is also as it was (2.5 px, 1 px away), where the shared button's is 3 px, 3 px away. The sizes `.ed-ctl--top` and `.ed-ctl--sm` and the color `.ed-ctl--danger` are gone; Delete takes the danger ink from the token (`text-danger-strong`).
- **Tooltips are unchanged in this slice.** Each button keeps the browser tooltip it had (`title`, with its key where it had one), and Undo and Redo keep the editor's own tooltip with the key. The kit's tooltip is off on these (`tooltip={false}`), so no button shows two. One tooltip for the editor is a later slice.
- **New in the kit: `ip-icon-row`** (`app/globals.css`), for icon buttons side by side. An `IconButton` is 34 or 40 px with a 44 px hit area around it. Side by side with 2 to 4 px between them, each area lay over its neighbour: Delete took the last 3 px of the color button, and Previous page the first 2 px of the page field. In an `ip-icon-row` the row is a layer of its own (`isolation: isolate`) and the hit areas sit at its back (`z-index: -1`), so a button's, a field's or a list's own box is in front of a neighbour's area, and the areas only fill the gaps and the space around the row. Two cases are out of the rule's reach, because the button is then a layer of its own: a disabled button (faded) has no wider area in a row; a button being pressed (it shrinks to 0.92, and until it has grown back, 120 ms where motion is not reduced) keeps its area over its neighbours' edges. The class is not for the `inherit` look (faded at rest), and the button's own tooltip would be held inside the row's layer, so a row's buttons bring another. The editor's five rows carry the class: Undo and Redo, the view pill, a page's header, the properties toolbar (and its More popover), the Pages sheet's zoom row. Nothing checks that a row of icon buttons elsewhere carries it.
- **A disabled button looks as the kit's does**: half faded with the not-allowed cursor (Undo, Redo, Previous page, Next page, Delete page). The editor's own was fainter (0.35) with the plain cursor.

What a user sees (measured button by button at 1280 and 390 px before and after, one file open, one text selected):

- The bar: nothing moves. Undo and Redo are the same 40 px.
- The view pill: its six buttons are 34 px, were 32; the pill is 12 px wider, centred as before.
- The properties panel: its icon buttons are 34 px, were 36, and round on hover; a row is up to 8 px shorter.
- A page's header: its five buttons are 34 px, were 28; the group is 38 px high, was 32, and 30 px wider.
- Hover is the milk-pink round halo with berry ink; switched on is pale blueberry.

### 1.3 Acceptance criteria

- **AC-2047** With a file open and a text selected at 1280 px: Undo and Redo are the shared button (`.mp-iconbtn`), round, 40 px; Previous page, Next page, Zoom out, Zoom in, Fit width, Hide annotations, Bold, Italic, Delete and the five buttons of page 1's header are the shared button, round, 34 px.
- **AC-2048** In the same state: the color's and More's triggers (the editor's own `.ed-ctl--icon`) have Bold's width, height, round shape and ink; hovered, Bold and More both show `--milk` with `--brand-strong` ink; switched on, Bold shows `--tool-active-bg` with `--tool-active-ink` while the pointer is still on it, and Bold and Hide annotations both show that pair with the pointer away.
- **AC-2049** At 1280 px, no button being pressed: in the view pill the point 1 px inside each side edge of the page field and of the zoom list belongs to that control, not to the button beside it; and in the properties toolbar, with a text selected, the point 1 px inside the right edge of the color's trigger and of the size stepper's Larger belongs to that control.

The count of hand-written buttons per file can only go down: `raw-button` in `src/lib/ui-rules/one-off-guard.test.ts` (its baseline is 4 for `Chrome.tsx`, 4 for `EditorShell.tsx`, 10 for `Properties.tsx`; they were 13, 7 and 13). The guard counts `<button` per file; it does not tell an icon button from another, and it does not see a class.

### 1.4 Tests

- `e2e/ui/editor-icon-buttons.spec.ts`: AC-2047, AC-2048, AC-2049 (the desktop project; the test sets the width).
- `e2e/ui/forced-colors.spec.ts`: in forced colors Bold, switched on, has a 2 px `Highlight` border, and Italic, off, has none.
- `src/lib/ui-rules/one-off-guard.test.ts`: the lowered baseline.

### 1.5 Not in this slice

- The buttons that stay hand-written in these three files are the shell's own or belong to a later slice: the tool buttons, More tools and the sheet's tool rows, the page chip (`Chrome.tsx`); the two rows of the file sheet and the message's action and Dismiss (`EditorShell.tsx`, slice 7b); the color chip, the swatches (three places), the size stepper's two ends (already the kit's `ip-stepper` classes), the width list's row, the More popover's row, the `Seg` radio and Signature/Initials (`Properties.tsx`, 10 in all).
- With something selected, the properties panel floats over the right of page 1's top band and covers that page's header buttons. That was so before this slice and is not changed by it.
