# F17 Fill & sign (`/sign-pdf`)

Status: built (beta), 28 Nov 2026. One-page spec (lean process). ACs AC-660 to AC-662.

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

Tests: `e2e/f16/sign-pdf.spec.ts`. Screens: `designs/f17-sign/` in project files.

## Open

- Key checks against the reference: pending.
- A form field keeps the size the document gives it, so on a phone a short field is a small touch target (seen by axe on a 22 pt field at 390). Belongs to the forms slice: zoom to the field on focus, or a larger hit area.
