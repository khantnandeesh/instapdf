# U7: The editor's controls on the shared kit

UI consistency audit, 20 Dec 2026, pass 7. The 40 tools on the shared flow build their controls from `components/ui`. The editor (`tools/editor`) and its forms mode (`tools/forms`) made their own: icon buttons, a popover, messages, tooltips. The audit's finding: the editor's shell is its own for a reason (a page and its tools on screen at once, spec F25 §5), its controls are not.

The pass is done in slices, one pull request each, so that each can be looked at and reviewed on its own. This spec grows a section per slice.

| Slice | What | State |
|---|---|---|
| 7a | Icon buttons | §1, done (#161) |
| 7b | Messages (`.ed-toast`) on the shared notice | §2, done (#162) |
| 7c | The popover (`Pop`) into the kit as `PopoverButton`; the font notice on the shared notice | §3 |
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
- **`.ed-ctl` is what is left for a button another part makes**: a popover's trigger (`Pop`, since slice 7c the kit's `PopoverButton`), a menu's trigger (`MenuButton`), a radio in a group (`Seg`), the label over the color field. Where such a button shows only an icon it also carries `.ed-ctl--icon`: 34 px, round, the milk halo with berry ink on hover, the same tokens as the shared button, so a row that mixes the two (Bold, Italic, the color, Delete, More) reads as one. Every other trigger keeps `.ed-ctl` as it was: one that shows words (a font's name, a line's or a border's width, an opacity, the privacy chip, the font message's Change) and Save as, the caret that is part of the Download button. The focus ring of `.ed-ctl` is also as it was (2.5 px, 1 px away), where the shared button's is 3 px, 3 px away. The sizes `.ed-ctl--top` and `.ed-ctl--sm` and the color `.ed-ctl--danger` are gone; Delete takes the danger ink from the token (`text-danger-strong`).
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

## 3. Slice 7c: the popover

### 3.1 What was found

| Found | What it is |
|---|---|
| **The editor had its own anchored popover**, `Pop` (`tools/editor/Pop.tsx`): a button and the small panel it opens, in eight places (a color, the font list, a line's width, an opacity, More in the properties toolbar, Save as beside Download, the privacy chip, the font notice's Change). | The kit had a menu button (`MenuButton`: a list of actions) and the More options panel (`Popover`: one user, drawn inside the page under the top row). It had no "button with a few controls behind it", so the editor's was the only one, outside the kit. |
| **Its panel was its own surface** (`.ed-pop`): the menu's corners, white and shadow under the editor's names for the same tokens, with a 1 px line where a menu's is 1.5 px. **Its motion was its own too**: in over 120 ms rising 4 px, where a menu takes 200 ms and drops 4 px from its trigger. | A menu and a popover are the same kind of thing to a user: a panel a button opens over the page. |
| **Where a panel goes was worked out three times**: in `MenuButton`, in the cloud build's `MenuButton` and in `Pop`, the same eight lines (below the trigger, above it when there is no room, 8 px inside the screen) with a different gap and a different edge. | One piece of logic. |
| **The font notice was a pill of its own** ("Liberation Serif isn't complete in this file. Using Tinos." with Change and Use your own font): frosted white, its actions bare berry words, a small grey cross, all hand-written buttons. Slice 7b left it because its Change opens a popover. | The shared `Notice`, as the editor's other messages since 7b. |

### 3.2 What changed

- **`Pop` is the kit's `PopoverButton`** (`components/ui/PopoverButton.tsx`). The file moved and the editor's eight places use it; what it does is unchanged: a native `popover="auto"` panel in the top layer with `role="dialog"`, closed by Escape (focus back on the trigger), by a press outside or by the trigger; centred under its trigger and placed again when its content grows; its content kept, inert, while it fades out. The trigger's look is the caller's (`className`): the editor's seven keep `.ed-ctl` (they are drawn in the editor's rows, §1.2), and the font notice's Change is the kit's small outline button. The editor's stylesheet has no popover rule left (`.ed-pop` is gone).
- **A menu and a popover are one surface and one motion.** One rule in `app/globals.css` names both `.mp-menu` and `.mp-pop`: white, a 1.5 px sand line, 14 px corners, the menu shadow; open in 200 ms from 4 px above with a slight growth, closed in 120 ms (motion S8). A menu grows from its trigger's corner, a popover from its middle, since that is where each hangs. For the editor's popovers that is a 1.5 px line (was 1 px; Chrome draws a line in whole device pixels, so on a screen of one device pixel per px both are 1) and the menu's entrance (was 120 ms, rising). Their sizes, places and contents are the same to the pixel (measured: the color popover 232 × 174 at the same point at 1280 and on a phone, the font list 300 px wide).
- **Where a panel goes is one function**, `placeBy` (`components/ui/anchor.ts`): below the trigger, or above it when the panel does not fit below and there is more room above; never closer than 8 px to a screen edge; start edges together, centred, or end edges together. Both `MenuButton`s and `PopoverButton` call it (a menu 4 px from its trigger, a popover 6 px, as before). A menu lands where it did. The one case that differs is a trigger whose top is within 4 px of the screen's bottom edge with the menu opening above it, where the old code skipped the bottom clamp that could not matter.
- **The More options panel stays what it is** (`Popover`, `components/ui/Popover.tsx`). It is not a second copy of this: the tool opens and closes it (the button, its count and the lazy body are `MoreOptions`), it hangs from the top row inside the page, right-aligned and capped to the screen under the row, with a body that scrolls and a footer (Reset options, Done), and below 1024 px the same content is a dialog or a sheet. The design doc's table now says which of the three a new part takes: a list of actions is a `MenuButton`, a few controls behind a button a `PopoverButton`, a tool's options behind More options are `MoreOptions`.
- **The font notice is the shared `Notice`** (`look="alert"`, the info tint, its own `status` role) in the editor's column, where the pill was (`.ed-toast.ed-toast--font`, test id `font-notice` unchanged). Its words are the same. After them come its actions, as the kit's small outline buttons: Change (a `PopoverButton` that opens the font list) and, from 1024 px, Use your own font; then the notice's round Dismiss. Words and actions are one wrapping row (`.ed-toast__row`): the actions stay on the words' row while it has room and go under the words when it has not. Below 1024 px there is one action, Change, and Use your own font is the last row of the font list, as before.
- **The one-off guard's message names `PopoverButton`** among what to use for a dialog or a menu, and its baseline is lower: `FontMenu.tsx` has 1 hand-written button (was 3), `Pop.tsx` is gone from it (1 button, 1 dialog role, now in the kit where the rule allows them).
- **Carried from 7b's review.** `ip-notice-under` is for the alert look only, and its comment and the design doc now say so (the callout's own `display` comes later in the same layer; no callout asks for the class). The check that switched on outranks a press now also holds a key down on a button the editor draws itself (the checked Pen radio, AC-2048), where it had only the shared button.

What a user sees. A popover in the editor opens like a menu: it fades in from just above over 200 ms, and on a sharp screen its edge line is the menu's. The font notice is the pale blueberry alert with the info icon, bold words, two outlined buttons and the round close:

| Width | Before | After |
|---|---|---|
| 1280, 1024 | a white pill, 616 × 46 | 671 × 56, one row |
| 1023 to 640 | 408 × 46 | 456 × 56, one row |
| 412 (the test phone) | 388 × 53, Change beside two short lines | 388 × 88, Change under one line of words |
| 390, 360, 320 | 53 high | 108 high: two lines of words, Change under them |

It is taller on a phone. That is the same trade the editor's other messages made in 7b (a message with an action is 88 px or more on a phone, the action under the words): the kit's alert has an icon, 12 px of padding and an outlined button, and the pill had none of the three. The notice stays until it is dismissed or the next change, so on a phone it covers 35 to 55 px more of the page than the pill did, above the dock.

### 3.3 Acceptance criteria

- **AC-2057** With a file open at 1280 px, the file's menu in the bar, open and at rest, and each of two open popovers at rest (a shape's Fill, Save as) have the same line (width, style and color), corner radius, background, shadow, `position: fixed` and the same transition times and easing. Each popover is a `dialog`. No element has the class `ed-pop`.
- **AC-2058** A shape's Fill popover, open and at rest: its top is 6 px under its trigger's bottom (to 1 px); its left edge is where centring it on the trigger puts it, moved to stay 8 px inside the screen (to 1 px); Escape closes it, the trigger has the focus and says it is not expanded; opened again, a press on the page closes it. The font notice's Change, which has no room below it: the font list opens above it, its bottom edge at or above the trigger's top and within 2 px of 6 px over it, its top at least 8 px inside the screen.
- **AC-2059** After a line of the file's text is given letters its font lacks, at 1280 px: the font notice holds exactly one `.mp-alert`, a `status`, and no second live region; Change and Use your own font are the kit's small outline buttons and Dismiss the kit's icon button; the alert is 56 px high, with Change right of the words, Use your own font right of Change, the two at one height; Change opens the font list and Escape gives it the focus back; Dismiss takes the notice away. On a phone at 390 and at 320 px: Change's top is at or below the words' bottom and its left edge is the words' (to 1 px); the alert, the words, Change and Dismiss are all inside the screen's width and Change inside the alert; there is no Use your own font button in the notice; the font list opens at least 8 px inside the screen on the left, the right and the top.
- **AC-2060** `placeBy` with a 1000 × 600 screen: below the trigger by the gap; start, centre and end alignment; above when it does not fit below and there is more room above; below, pulled up to end 8 px over the bottom edge, when there is no more room above than below; never closer than 8 px to the left, right or top edge, a panel taller than the screen keeping its top in view.

### 3.4 Tests

- `e2e/ui/editor-popover.spec.ts`: AC-2057, AC-2058 (two tests) and AC-2059 on the desktop project (the tests set 1280 px); AC-2059 on the mobile project at 390 and 320 px.
- `src/components/ui/anchor.test.ts`: AC-2060.
- `e2e/ui/editor-icon-buttons.spec.ts` (AC-2048, one more step): the checked Pen radio, with Space held down on it and the pointer away, shows the switched-on pair.
- `e2e/f24/font-library.spec.ts`, the phone test of the font notice: its limit on the notice's height is 90 px (was 60) and its title says "with Change under them" (was "in one compact row"); it reads the words' own box where it read the pill's first `span`. Everything else it checks is unchanged: both fonts named in full and not cut, inside the screen, clear of the dock, Use your own font inside Change. This is the one place where a check was changed to fit the new look, and the reason is the table above.
- Unchanged and passing: `e2e/f24/font-library` and `line-edit-font` (the notice's words, Change, Use your own font), `e2e/f16/editor-e1-more` (a color's popover, read by `[data-popover]`), `editor-beta`, `e2e/ui/motion` (the menus' entrance and exit, read by `.mp-menu[popover]`), `e2e/ui/editor-messages`.
- `src/lib/ui-rules/one-off-guard.test.ts`: the lowered baseline.

### 3.5 Not in this slice

- **More options on the top layer.** `Popover` is drawn inside the page, so the row has to lift itself over the selection bar while it is open (`.ip-toolrow:has(.ip-popover)`). A native popover would not need that. It is a change to every tool's More options and its focus rules (F25 §3.3), not to the editor, and is not started.
- **The cloud build's `MenuButton`** (`components/cloud/CloudMenu.tsx`, F23) is still a second menu button beside the kit's, with submenus and a sheet of its own. Only where it puts its panel is shared now.
- **The font notice and the stack's notice can overlap on a phone**, like any message of more than one row (§2.5): the stack's place allows one 56 px row.
- **A message may be said twice.** The editor's announcer says "Page 1 deleted. Ctrl+Z to undo." and the font notice's sentence, and the notice that shows the same words has a `status` role of its own. That was so for the messages before this slice (their box was a `status`), and is new for the font notice, which was not a live region. Nothing was tried with a screen reader.
- **A popover is placed by where its trigger is at that moment.** A kit button is still rising from its press when its popover is placed, so the gap over or under it can be under a pixel off 6 px.
- Still open from 7a and 7b: no test for Signature and Initials switched on and hovered; the properties toolbar's Right arrow does not wrap on More; the focus ring of `.ed-ctl` (2.5 px) and of the shared button (3 px); 34 px written in three places; `useNoticeClock` attaches its listeners once; `editor.css` repeats the stack's one `animation-name` rule; an editor error leaves by itself after 7 s.
