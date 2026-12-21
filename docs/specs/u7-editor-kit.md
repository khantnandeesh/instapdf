# U7: The editor's controls on the shared kit

UI consistency audit, 20 Dec 2026, pass 7. The 40 tools on the shared flow build their controls from `components/ui`. The editor (`tools/editor`) and its forms mode (`tools/forms`) made their own: icon buttons, a popover, messages, tooltips. The audit's finding: the editor's shell is its own for a reason (a page and its tools on screen at once, spec F25 §5), its controls are not.

The pass is done in slices, one pull request each, so that each can be looked at and reviewed on its own. This spec grows a section per slice.

| Slice | What | State |
|---|---|---|
| 7a | Icon buttons | §1, done (#161) |
| 7b | Messages (`.ed-toast`) on the shared notice | §2 |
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
- **Switched on is the kit's pale blueberry pair** on every icon button of the editor that can be on (Bold, Italic, Hide annotations, Fit width in the Pages sheet) and on what `.ed-ctl` still draws (the `Seg` radios: a mark's kind, pen or marker, the pen's width, a shape; and Signature and Initials). Two chips that can be on are not `.ed-ctl` and keep their berry pink until their slice: Page color in the whiteout's color popover (`.ed-chip--on`) and the font picks of a line being edited (`.ed-input__pick--on`). Switched on outranks hover and a press, on the shared button and on `.ed-ctl`: under the pointer, while the pointer or a key holds it down (added in slice 7b), and on a touch screen after a tap (where hover stays on the last thing tapped), an on button still reads as on. In forced colors a switched-on shared button has a `Highlight` border (the editor's own had an outline, which the swap would have lost). The selected tool keeps its berry pink: that is where you are, not something switched on.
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

## 2. Slice 7b: messages

### 2.1 What was found

| Found | What it is |
|---|---|
| **The editor drew its own message**: a frosted white pill (`.ed-toast.ed-glass`) with the words in ink, its action as bare berry words and a small grey cross, both hand-written `<button>`s. 32 calls raise one (`ctl.toast`: "Page 3 deleted" with Undo, a line that could not be saved, an image that could not be read, "Restored 4 changes"). | The kit's `Notice` (`look="alert"`) is that message: tinted, an icon and bold words, the action as the outline button, the round close. A second file that would not open is already said by it, over the same open document, one row higher. |
| **Its tone was a color of the words only** (brick for an error, green for a success, on the same white pill). | The shared alert has its own tint and its own icon per tone, so color is never the only sign. |
| **Its time ran while it was being read or reached for.** 4 s, 7 s for an error, 8 s with an action, whatever the pointer or the focus was doing. | The shared stack's notices wait while the pointer is on them or focus is inside (WCAG 2.2.1). |
| **Every message was said politely.** One `role="status"` box around all of them. | A shared notice says itself: `status`, or `alert` for an error. |

### 2.2 What changed

- **A message is the shared `Notice`** (`components/ui/Notice.tsx`, `look="alert"`), in the editor's own place: the `.ed-toasts` column at the bottom centre of the canvas, over the view pill. Its action is the shared outline `Button`, its close the shared `IconButton` (named Dismiss, as before). The words, the 32 calls, one message at a time (a newer one takes the older one's place) and the three lengths of time are unchanged. The test id `editor-notice` stays on the message's box.
- **The message's place stays the editor's, not the shared stack's**, for two reasons. While a line is being edited, the fonts offered for a letter the line's font lacks move into the message (`data-line-hint-slot="toast"`, `LineEditBox.tsx`), so that a phone shows one surface and not two; the slot is now a child of the notice's words. And a press on the message must leave the caret in the line: the box keeps its `mousedown` guard. The shared stack (`NoticeStack`, mounted by `EditorTool.tsx`) keeps saying what is not about the open document: a second file that would not open, a cloud file that came too late.
- **It runs on the shared notice's clock.** The stack's timer is now a hook, `useNoticeClock` (exported from `tool-flow/NoticeStack.tsx`, used by the stack's own notices and by the editor's message): the time stands still while the pointer is on the message or focus is inside it, and goes on from where it stopped. The hook gives a ref for the notice's box and listens on the box itself (`pointerenter`, `pointerleave`, `focusin`, `focusout`), not through React's events, so a part that another component draws into the message counts as the message: the line's font picks are a portal from `LineEditBox`, and React's events would not have seen them. The rule is the stack's old one, the last thing to happen decides (the pointer leaving lets the clock run even with focus still inside); for the stack's own notices, which hold no portal, nothing changes.
- **A message closes only itself.** Its time running out, its Dismiss and its action close the message they belong to and no other (`setToast((x) => (x === t ? null : x))`). Without that, a message that arrived just as an older one's time ran out, before React had drawn it, was closed with the older one and never shown; and a message raised by an action's own work was closed by the action. A message's key is a count, not the time, so two in one millisecond are still two.
- **On a phone (below 640 px) the words keep the row and the action goes under them.** The kit's alert is one row (icon, words, action, close), and a long action ("Replace with new text", 167 px) left the words a column 93 px wide at 390 px and 23 px at 320. The layout that answers this was already in the product once: a cloud notice's own action goes under its words on a phone (`cloud.css`, `.ip-notice-inline`, F23). It is now one opt-in class of the kit, **`ip-notice-under`** (`app/globals.css`): below 640 px the notice is a three-column grid (icon, words, close) with the action in a second row under the words. `Notice` sets it beside `ip-notice-inline` for a cloud action, and the editor's message asks for it (`className="ip-notice-under"`); `cloud.css` keeps its own row gap (its action has no row margins, the kit's button has -4 px), its grid from 640 px and its action's own two properties (centred in its row, never wrapped). A cloud notice measures the same as before on a phone and at 1280 px (alert, words, action and close, to the hundredth of a pixel). A notice that does not ask keeps the kit's one row: the stack's plain actions are Undo, Start over, a tool's name (Repair PDF) and "Remove the copy" or "Remove the copies" (files added twice), and whether those go under their words on a phone is not this slice's to decide. The editor's old pill put the action under the words below 1024 px; from 640 to 1023 px the message is now one row, as from 1024, in the same 520 px.
- **A message says itself, once.** The notice's own role is the only live region around it: `status` for information and success, `alert` for an error (an error used to be said politely). The `role="status"` box that wrapped the messages is gone, so no message sits in two live regions.
- **The shared stack's notice sits 12 px higher over an open document than before**: the shared alert is 56 px high and the old distance allowed 44 for the pill's row (the pill measured 46 with its border), so `--ip-notice-bottom` is 134 px (was 122), and 12 px more in each of the narrow layouts. A one-row message of each kind still never touch.
- **Carried from 7a's review: switched on outranks a press.** A switched-on button held down by a key with the pointer elsewhere took the press tint; the kit's rule and `.ed-ctl`'s now name `:active` beside `:hover` (§1.2). §1.2 also said "a line's width" for the `Seg` that is the pen's width.
- **The font notice keeps the old pill** (`.ed-toast--font`, `FontMenu.tsx`): it has two actions and one of them opens a popover, which `Notice`'s one action cannot hold. It moves with the popover (slice 7c). The rules it needs moved from `.ed-toast` onto `.ed-toast--font`.

What a user sees: "Page 1 deleted" is the pale blueberry alert with the info icon and an outline Undo, 56 px high where the white pill was 46; an error is the pale red alert with the error icon. From 640 px a message is at most 520 px wide, as before, and its words wrap beside the action (the long error with "Replace with new text" is three rows, 86 px). On a phone the same error is 128 px high at 390 px and 148 px at 320, the action under the words.

### 2.3 Acceptance criteria

- **AC-2050** With a file open at 1280 px, deleting page 1 shows "Page 1 deleted" as one shared alert (`.mp-alert`, the info tint) inside `editor-notice`, with no frosted pill; its buttons are the shared button named Undo and the shared icon button named Dismiss; from the alert up to the document exactly one element is a live region, and it is a `status`. Undo brings the page back and closes the message; Dismiss closes it and leaves the page deleted.
- **AC-2051** With a line being edited whose change would run into the text beside it, the message is one shared danger alert whose only live region is an `alert`, with the shared button "Replace with new text" and Dismiss, and the slot for the line's font picks inside the alert. A click on the message's words, and on Dismiss, leaves the focus in the line's box.
- **AC-2052** At 1280 px, with a second file that would not open (the shared stack's notice) and "Page 1 deleted" both showing: the message is centred in its column to 1 px, its bottom edge is at or above the view pill's top, and the stack's notice ends at least 8 px above the message's top.
- **AC-2053** "Page 1 deleted" is still shown after 30 s with the pointer on it, and is gone within 9 s of the pointer leaving; the same with focus on its Undo and the pointer away. At 800 px, a line's error with "Use your own font" drawn into it is still shown after 30 s with the pointer on that pick, and after 30 s more with the pointer away and focus on the pick. (The page's clock is driven by the test.)
- **AC-2054** On a phone, at 390 and at 320 px wide (664 high), the line's error with "Replace with new text": the words' box is at most 110 px narrower than the message; the action's top is at or below the words' bottom and its left edge is the words' to 1 px; the whole message is on screen; Dismiss is beside the words' first rows, right of them and on screen.
- **AC-2055** With "Page 1 deleted" showing and an image read held back: the page is kept busy from 7 s to 9 s after the message came and the read fails in between, so that the older message's timer and the newer message are both waiting when the page is free. "That image couldn't be read." is then shown. (The order in which a browser takes the two is its own; with the fix either order shows the message, and before it the reviewer's run lost it twice in two.)
- **AC-2056** On Organize at 1280 px, "Removed 3 pages." (the shared stack's notice, 10 s, with Undo) is still shown after 30 s with the pointer on it; with focus then put on its Undo and the pointer moved away, it is gone within 11 s (the last thing to happen decides). (The page's clock is driven by the test.)

The count of hand-written buttons in `EditorShell.tsx` is 2 (was 4): the two rows of the file sheet.

### 2.4 Tests

- `e2e/ui/editor-messages.spec.ts`: AC-2050 to AC-2053, AC-2055 and AC-2056 (the desktop project; the tests of the editor set the width), AC-2054 (the mobile project, twice: 390 and 320 px).
- `e2e/f23/lazy.spec.ts` ("M-b", unchanged, cloud build): a cloud notice's action is on the words' row on the desktop project and under them, at their left edge, on the mobile project. It now passes through `ip-notice-under`.
- `e2e/ui/editor-icon-buttons.spec.ts` (AC-2048, one more step): Hide annotations, switched on, with Space held down on it and the pointer away, shows `--tool-active-bg` with `--tool-active-ink`.
- `e2e/f16/editor-landing-errors.spec.ts`: the stack's notice over an open document ends at least 56 px above the bottom of the editor's column (was 44).
- The specs that read a message by `editor-notice` pass unchanged: `e2e/f16/editor-beta`, `editor-e1`, `editor-shaping`, `editor-verify-errors`, `e2e/f24/font-library`, `line-edit-font` (AC-313 among them: on a phone the message takes the line's font action in).
- `src/lib/ui-rules/one-off-guard.test.ts`: the lowered baseline.

### 2.5 Not in this slice

- **An error still leaves by itself after 7 s** (8 s with an action), where the shared stack keeps an error until it is dismissed. Many of the editor's errors are about the line being edited and end with the line (Escape, another change); whether the rest should stay is not decided here.
- **A message of more than one row and the stack's notice can overlap.** The stack's place is a fixed distance above the editor's column, one row's worth (56 px and the 8 px gap). A message taller than that (the long error: 86 px at 1280 px, 128 px at 390; any message with an action on a phone) reaches into it when both show. That was so with the pill as well.
- **A plain action in the shared stack's notice stays on the words' row on a phone** (it does not ask for `ip-notice-under`). The longest of the four, "Remove the copies", takes a good part of a phone's row from its notice's words; how much was not measured here, and the class is there for it to ask.
- **A line closing still clears a line's message whichever it is** (`Frame`, as on main): it clears the message showing if that one is about a line.
- **That a message that closes only itself keeps one raised by its own action** is by reading the code: no test raises a message from inside an action.
- The font notice (slice 7c, above).
- Nothing was tried with a screen reader: that an error is now said at once, and each message once, follows from the roles and is not measured. Two things may differ by reader: a `status` put on the page with its words already in it is not read by every one (the kit's stack works the same way; the box that was there before the words came is gone); and a line's font picks and its "Missing: …" words are drawn into an error's `alert` and change as the person types, which may have the alert read again.

