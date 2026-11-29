# F17 Fill & sign (`/sign-pdf`)

Status: built (beta), 28 Nov 2026. One-page spec (lean process). ACs AC-660 to AC-662, AC-1297 to AC-1299.

## What it is

Fill in a PDF form and sign it, in the browser. Nothing is uploaded.

It is the editor (F16), not a second tool: the same shell, pages, undo, recovery, download and
signature dialog, opened in a mode that offers only what filling and signing needs.

- Tools: Select, Text, Sign. Every other editor tool is left out of the bar, the phone dock and the shortcuts.
- The file's own form fields (text, lists, checkboxes, radio buttons, signature boxes) are filled in place, as in the editor.
- Text adds words anywhere, for forms that are only a picture of a form.
- Sign: type (handwriting styles, five colours), draw, or add a picture; signature or initials; kept on this device for next time if the reader wants.
- The title is "Fill & sign" with the Beta badge. No "Start with a blank page".
- One PDF, up to 200 MB. No hourly limit.
- Like Edit PDF it is listed with its Beta badge and stays noindex until the editor leaves beta.

Code: `tools/editor/context.ts` (`EDITOR_MODES`, `useEditorMode`), `app/sign-pdf/page.tsx`.

## Where we differ from the reference

The reference uploads the file, limits free use by the hour, and its "request others to fill out" was withdrawn. Ours stays on the device with no limit. Not in this version: sending a form to someone else to fill (it needs storage and accounts).

## Acceptance

- **AC-660** `/sign-pdf` shows "Fill & sign"; once a file is open the tools are Select, Text and Sign only at 1280 and 390; a shortcut for another tool does nothing; `/edit-pdf` keeps all ten tools.
- In this mode a click on printed words does not open them for editing (the text engine is not loaded), a pasted or dropped picture is not placed, and the File menu has no blank page.
- **AC-662** After a download the card offers Edit PDF in place of Fill & sign, and the downloaded file opens there.
- **AC-661** Filling a field, signing by typing and downloading gives a file with the field's value and the signature; no request other than GET leaves the page.

### After key checks run 1 (29 Nov)

Run 1 passed with options scored a tie. To win it:

- **AC-1297** On a touch screen, a tap that lands on the page up to 12 px outside a tick box or radio button goes to the nearest one, to nothing when two are as near, and never to another field (G-2); only with the Select tool, so with Text or Sign armed the tap is the page's. The enlarged, overlapping hit areas are gone.
- **AC-1298** Upload has "Use camera". A phone opens its own camera (a file input with `capture`); a computer shows its camera in the dialog with "Take photo". The photo is cleaned on the device (each pixel is compared with the paper around it, so grey or shadowed paper goes; the result is cut down to the ink) and no request leaves the page. The camera stops when the photo is taken, on Back and when the dialog closes; a blocked camera says so. `Permissions-Policy` says `camera=(self)` on every page: the policy is fixed when a document loads and most visitors reach the editor by a link inside the site, so allowing it on the two editor pages alone left the camera blocked for them (code review, reproduced). Only this origin may ask, the browser still asks the visitor, and the CSP is unchanged; the Security page says so. A camera photo is cleaned at 2048 px a side at most.
- **AC-1299** Fourteen typed styles (six added: Mrs Saint Delafield, Herr Von Muellerhoff, Pinyon Script, Marck Script, La Belle Aurore, Cedarville Cursive, all SIL OFL 1.1, licence text shipped beside each). A long name shows in full in every style: over 14 letters the styles take one column, and the name is made smaller only as far as needed (G-6).

Tests: `e2e/f16/sign-pdf.spec.ts`, `src/lib/forms/near-tap.test.ts`, `src/lib/editor/ink.test.ts`. Screens: `designs/f17-sign/` in project files.

## Open

- Key checks against the reference: pending.
- A form field keeps the size the document gives it, so on a phone a short field is a small touch target (seen by axe on a 22 pt field at 390). Belongs to the forms slice: zoom to the field on focus, or a larger hit area.
