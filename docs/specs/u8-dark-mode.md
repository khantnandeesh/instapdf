# U8: Dark theme, the default

Owner, 22 Dec 2026: "work on the dark mode of the berry PDF, which will be the default mode. Check each and every page. I don't want any error or any of the mishappenings." And on the top bar: "does not looks premium."

BerryPDF was light only (`docs/design/berrypdf.md` said "Dark mode: not shipped"). This spec adds the dark theme, makes it what everyone gets, and keeps light one press away. The rule and the token values are in `docs/design/berrypdf.md` → "Dark mode"; this page says what was decided and how it is checked.

## 1. Decisions

| Decision | Why |
|---|---|
| **Dark for everyone, whatever the OS says.** `prefers-color-scheme` is not read anywhere. | The owner asked for dark as the default mode, not as a follower of the system setting. One look for a first visit means one look to check. |
| **Two states: dark and light.** One switch at the right end of the top bar. No "system" state. | A third state needs a menu, and it would bring the OS back in. |
| **The choice is kept on the device** in `localStorage` under `berrypdf:theme`: the word `light`, or nothing for dark. | Nothing is stored for a visitor who never touches the switch. `/cookies` and `/privacy` list the key. |
| **No flash and no bundle code.** The server sends `<html data-theme="dark">`. An inline script at the top of `<head>` (`lib/theme/theme.ts`, hashed into the CSP like the other pre-paint scripts) sets `data-theme="light"` before the first paint when the choice is stored, and handles the switch's click itself. | First-load JS had about 50 B of room on the tightest route. The switch is server HTML and works before the page's own code loads. |
| **A theme is token values.** Dark is one block, `:root[data-theme="dark"]`, in `styles/tokens.css`. No component has a dark rule of its own. | DRY (charter rule 8). A colour typed into a stylesheet is right in one theme at most, so UI colours typed outside `tokens.css` moved to tokens, and a guard keeps them out. |
| **Paper stays paper.** A PDF page, a thumbnail, the signature pad and anything that previews the file is white with the file's real colours in both themes. What is drawn on a page (selection frames, handles, field marks, the text caret) uses the paper tokens, which have one value. | A dark page would misrepresent the file. |
| **Light is unchanged.** Every new token has today's literal as its light value. | The owner did not ask for a new light theme. |
| **The switch is one button named "Light theme"** with `aria-pressed` (false in dark, true in light) and a sun icon. With scripts off it is not shown. | The shared `IconButton` already has a pressed look and a name that does not change is what a toggle button should have (a name that flips with the state is announced twice). |
| **`theme-color` and the web app manifest are the dark ground** (`#161113`); the script moves `theme-color` to the light ground when light is on. | The browser's bar and an installed app's splash match the page. The manifest's `theme_color` was the brand red. |

Not in this pass: the share cards (`opengraph-image`) stay light, as pictures of the brand; fewer berries on the tool pages and icons in the top bar's shortcuts are their own threads.

## 2. The look

"Berry night": a warm plum-black ground (`#161113`) with the grid kept very faint, panels one step lighter (`#211a1d`), strawberry red still the one filled action with white words, berry text and links lightened to pass on dark (`#ff8fa3`, `#93a5ff`), category hues lightened so the icon discs read. Shadows are black, never pink. The top bar is dark glass: 78% of the cream-dark tone over a 16px blur, with a light hairline (9% white-pink) where the light bar has its sand line.

Measured contrast for every pair is in `docs/design/berrypdf.md` → "Measured contrast (dark)", printed by `node scripts/contrast.mjs` from the shipped tokens.

## 3. Acceptance criteria

- **AC-2092** A first visit is dark with the OS set to light, to dark or to no preference: the server HTML carries `data-theme="dark"`, the ground is `#161113`, the ink `#f1e6e8`, `color-scheme` is `dark` and `theme-color` is the dark ground. Nothing is stored. (`e2e/ui/theme.spec.ts`)
- **AC-2093** The switch turns light on at once and back: the attribute, the painted colours, `aria-pressed`, `theme-color` and the stored value all follow, before the page's own code has loaded. (`theme.spec.ts`)
- **AC-2094** The choice holds across a reload, a link inside the app and a new page, and the theme is already set when `<body>` first exists, so no frame is drawn in the other theme. A stored value that is not `light` is ignored. With storage blocked the page is dark and the switch still works for the visit. (`theme.spec.ts`; `lib/ui-rules/theme-tokens.test.ts` checks the script never reads the OS)
- **AC-2095** The switch is a real button with the accessible name "Light theme" and `aria-pressed`; 40px with a 44px hit area; Enter and Space work and it shows the house focus ring. With scripts off it is not shown and the page is dark. (`theme.spec.ts`)
- **AC-2096** Light is as it was: the ground, the ink, the tokens the dark block re-values, a card, the berry button and the top bar's glass and hairline have their values from before this change. (`theme.spec.ts`; the light walk compared with `main`)
- **AC-2097** Paper stays paper: in dark a page thumbnail and its pixels are white. A form field on a page takes the light `color-scheme`, and the pick ring is paper-white on a page and the surface's colour in the row under it. A control that sits on a page (the corner Enlarge, a file tile's remove) has the paper mark as its keyboard ring (5.15:1 on paper; the theme's ring is 2.32:1 there), and one beside the page keeps the theme's. Words on a sheet of paper (a text file's preview and its closing line "The preview ends here") are paper's ink and paper's muted ink, 4.5:1 or more on white. (`theme.spec.ts`)
- **AC-2098** The top bar fits with the switch at its right end, and the page has no sideways scroll, at 1024, 768, 390 and 320 px. Where the shortcuts show (768 and 1024 px) the row still holds everything with 12 px taken from it: text is a few px wider on another machine, and CI once put the switch 1 px past the gutter at 768 px. (`theme.spec.ts`)
- **AC-2099** The manifest's `background_color` and `theme_color` are the dark ground. (`theme.spec.ts`)
- **AC-2100** In dark the top bar is translucent dark glass with a blur and a light hairline. (`theme.spec.ts`)
- **AC-2101** Dark is token values only: the dark block re-values names the light theme defines; a colour token the app uses has a dark value or is on the list of colours that are the same in both themes on purpose (`theme-tokens.test.ts`). No new raw colour enters a stylesheet outside `tokens.css`, and no `-white` / `-black` / arbitrary-colour utility enters a component (`one-off-guard.test.ts`, rules `raw-colour-css` and `raw-colour-class`, counted per file against the baseline).
- **AC-2102** Every pair in `scripts/contrast.mjs` meets WCAG 2.1 AA in dark (text 4.5:1, non-text UI and focus rings 3:1) and the light pairs still do (`theme-tokens.test.ts`). The table in the design doc is that script's output.
- **AC-2103** axe finds no serious or critical violation in both themes: home, the menu, no-results, coming-soon, 404 and Rotate (`e2e/f2/axe.spec.ts`), Rotate's states (`e2e/f1/access.spec.ts`, AC-50) and Merge's states (`e2e/f3/edge.spec.ts`, AC-74). Each theme runs with the OS set the other way.
- **AC-2104** Forced colours and reduced motion behave as before (`e2e/ui/forced-colors.spec.ts`, `e2e/ui/motion.spec.ts`), and a test written against light colours runs in light by storing the choice (`e2e/support/theme.ts` → `useLightTheme`); none is weakened or skipped.
- **AC-2105** First-load JS stays inside every route's budget with no budget moved (`scripts/first-load-budget.mjs`; the tightest route keeps about 50 B of room, as before). The critical-bytes budgets (`scripts/critical-bytes.mjs`) move by the smallest whole kB that holds the theme's tokens (1.4 kB of blocking CSS), the script and the switch (0.8 to 1.2 kB of HTML): home 84 → 85, Merge 88 → 90, Rotate 88 → 89, Compress 89 → 91, OCR 89 → 90, Edit 83 → 85 (Merge and Compress took a second kB when main's kit fields, #169, met the theme on the same day: Merge was 144 B over 89). The reason is in that file. The home page-weight check (`e2e/f2/home.spec.ts` AC-55) moves the same way and for the same reason: document 40 → 41 KB, stylesheet 22 → 23 KB.
- **AC-2106** Another open page follows the choice without a reload (its colours, its switch and `theme-color`), in both directions, and a page the browser shows again from its history reads the stored choice when it is shown. Only a change of the theme's own key is read, so where storage can be read but not written another tab's unrelated write does not undo the visit's choice. With storage blocked the visit's own choice stands. (`theme.spec.ts`)
- **AC-2107** A print-out is ink on white: the dark values apply to screens only (`@media screen`), so print takes the light values, links too. (`theme.spec.ts`)

## 4. How it was checked

Every route was walked at 1280 and 390 px in dark (each tool: empty, loaded, options, ready, processing, result; errors, dialogs, the editor's tools and panels, the menu, the info pages, 404, coming-soon, offline, the footer), and the contact sheets are in `/mnt/project-files/audits/dark-mode/sheets/`. The same walk in light was compared with `main`.
