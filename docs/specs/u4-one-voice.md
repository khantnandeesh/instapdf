# U4: One voice

UI consistency audit, 20 Dec 2026, findings 5 and 10. Every tool had the same frame and, since U3, the same top row, but the words followed no one rule. The main button was a verb and a thing in most tools and a bare verb in three; one tool used three verbs for one job; options were spelled the British way under titles spelled the American way; the same field had two names; and the result offered "Back to editing" in tools that have nothing to edit.

The rule is in `docs/design/berrypdf.md` → "Voice". This spec says what changed to meet it and how it is checked.

## 1. What is one now

| Was | Now |
|---|---|
| **Bare verbs on the main button**: "Compress", "Rename", "Straighten". | A verb and what it works on, like every other tool: "Compress PDF", "Rename PDF", "Straighten pages". |
| **Clear annotations used three verbs**: title "Clear annotations", button "Clean 62 pages", progress "Removing…". | Clear, three times: "Clear annotations", "Clear from 62 pages", "Clearing…". The hint over the pages says "Click pages to clear only those. With none picked, annotations are cleared from every page." |
| **PDF to text** pressed "Extract text" and then said "Reading…". | "Extracting…". (OCR presses "Read text" and says "Reading…": unchanged.) |
| **Two spellings.** Titles and the tool list were American ("Grayscale PDF", "Organize PDF"); options, messages and the page text under the tools were British ("Colour", "Pictures in grey", "Top centre", "Cancelled", "recogniser", "millimetres", "anticlockwise"): about 160 strings. | One: American, in everything a user reads. The tools' names are what people search for and cannot change, so the rest follows them. |
| **"Starts at"** in Bates, **"First number"** in Page numbers and Header and footer. | "First number" in all three, and in Bates's page text. |
| **"Extras"** (Compress, Grayscale) and **"Options"** (OCR) as a heading inside More options. | No heading: the dialog is already named More options. A group keeps a heading only when it says what the group is about ("Look", "Where", "People may", "Pages"). |
| **"Back to editing"** on every result, also in Repair, Unlock, PDF to text, PDF to PowerPoint and Word to PDF, which have nothing to choose. | Those five say "Back to file", or "Back to files" when the run took more than one. It is the same way back. Tools with options, page work or a workspace keep "Back to editing". |

Not changed, and why:

- **Titles.** A title is the tool's search name (`docs/seo/`), so "Deskew PDF" and "N-up PDF" stay though their buttons use the plain word ("Straighten pages", "Arrange pages").
- **"Save PDF"** in Organize, "Save metadata", "Save bookmarks": the press saves an edited copy (spec F5, P-11 #10). The rule asks for a verb and a thing, not for the title's verb.
- **A button that adds** ("Add watermark", "Add page numbers", "Add header and footer", "Add Bates numbers"): counted, it says what happens to the pages ("Watermark 5 pages", "Number 5 pages", "Add to 5 pages"), and the progress follows that.
- **Names in code** (`colour` in remembered options, `ColourSwatch`, test ids, the job state `cancelled` on the wire) and the search terms "greyscale" (the registry alias and the page text's `also` list) are not text a user reads; stored options keep their keys, so nothing a visitor chose is lost.
- **The words of licences** in `public/third-party-notices.txt` are quoted as their authors wrote them; our own names and notes there are in the one spelling.
- **Turns of phrase** ("straight away", "the right way round", "postcode") are wording, not spelling, and are not part of this pass.

## 2. How the result knows there is nothing to edit

`ToolFlow` gives the result card `plain`, the number of files in the run, when the tool gave it no options (`renderOptions` returned nothing), no More options, no row options, no workspace and no page actions; otherwise 0. No tool sets it by hand and the registry has no new field. The card then reads `slotCopy.backToFiles(plain > 1)`.

## 3. Acceptance criteria

- **AC-2028** Every main button in the tool list is a verb and what it works on (two words or more), in sentence case: after the first word only names keep a capital (PDF, JPG, Word, Excel, PowerPoint, Bates). Compress, Rename by content and Deskew show "Compress PDF", "Rename PDF" and "Straighten pages", whole, with no sideways scroll.
- **AC-2029** A button that counts uses the plain button's verb ("Flip PDF", "Flip 5 pages"), unless the plain button adds something. The progress word is the "-ing" of the verb on the button that was pressed, in every tool: the counted button where the tool has one. PDF to Excel's other button ("Convert to CSV") keeps the tool's verb.
- **AC-2030** Clear annotations: the title, the plain button, the counted button and the progress are "Clear annotations", "Clear annotations", "Clear from N pages", "Clearing"; the tool itself never says Clean.
- **AC-2031** Nothing a user reads is in British spelling. `src/lib/ui-rules/one-spelling.test.ts` reads every string and every piece of JSX text in `src`, and in `scripts/licenses.mjs` (whose names and notes are the licenses page), one word or many, and fails on a British form, also inside a longer word ("millimetres"). What is a name is left: import paths, class names, ids, keys, compared values, a selector handed to a selector call (`querySelector`, `closest`), and one token that is a path or a key. A sentence is never a name, whatever it holds or starts with (a `{n}`, a bracket, a "#", a file type), and neither is text drawn in JSX or a label in one hyphened word ("Auto-centre"). A short list of code values ("greyscale", "cancelled") is left where they stand as data, and names quoted as their owners write them ("Ubuntu Font Licence").
- **AC-2032** The number a stamp starts from is named "First number" in Page numbers, Header and footer and Bates.
- **AC-2033** The result of Repair, Unlock, PDF to text, PDF to PowerPoint and Word to PDF offers "Back to file" after a run on one file and "Back to files" after a run on several, and never "Back to editing"; pressed, the files are there again and the main button waits. Rotate, Compress and Merge keep "Back to editing".
- **AC-2034** In More options of Compress, Grayscale and OCR no heading reads "Extras" or "Options".

## 4. Tests

- `src/tools/voice.test.ts`: AC-2028 to AC-2030 on the tool list and on each tool's counted button.
- `src/lib/ui-rules/one-spelling.test.ts`: AC-2031, with a check that the guard sees text and leaves names alone.
- `e2e/ui/voice.spec.ts`: AC-2028, AC-2030 and AC-2032 to AC-2034 as the page shows them, and a look at AC-2031 in Watermark and Compress.
- Older specs follow the new words: `f3/files`, `f6/compress`, `f9/stamp`, `f10/doc-tools`, `f14/html-to-pdf`, `f14/word-to-pdf`, `f15/ocr`, `f16/editor-e1-more`, `ui/cancel`, `ui/progress-pill`. The helpers that walk every tool take either way back (`BACK` in `e2e/support/flow.ts`).

## 5. Carried from U3's review

- Split's parts field keeps its 180 px at exactly 1439 px (`max-[1440px]`; the rule stopped one pixel short).
- AC-2020's layout test also walks Split's choices where they are a list (below 1280).
- U3's rule for what Reset options touches is worded as ownership (spec U3 section 3).
- Left open, in the backlog row: Split's "Every N" error bubble lies partly over More options from 1280 to 1440; Reset options has no undo.
