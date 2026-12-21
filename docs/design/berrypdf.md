# BerryPDF design system

The single source of truth for the product's visual design: the owner's **BerryPDF** design system (adopted 2026-11-23, replacing Mint Paper; the product itself was renamed from InstaPDF to BerryPDF the same day), how our `--ip-*` tokens map onto it, the category berries, measured contrast, and every place we deviate from BerryPDF and why. Feature specs (`docs/specs/*.md`, `## UI`) describe layout, components and behavior and point here for every visual value.

- Implementation: `apps/web/src/styles/tokens.css` (BerryPDF tokens under their own names, our `--ip-*` role tokens mapped onto them, Tailwind v4 `@theme`), `apps/web/src/app/globals.css` (the BerryPDF components and motifs, `mp-` classes, the berry loader; every keyframe is in `apps/web/src/styles/motion.css`, motion.md §2) and `apps/web/src/components/berry/Berry.tsx` (the berry sprite, berry mark, berry loader, floating berries and stickers). Components never use raw hex values.
- BerryPDF's own files are the spec: `README.md`, **`tokens.json` (the source of truth for values)**, `motion.md`, `pages.md`, `components/bundle.css` and each `components/<Comp>/README.md` + `preview.html`. Its `tokens.css` and `api/tokens.md` are stale (they still hold Mint Paper values) and are ignored. We copy values exactly and resolve `tokens.json`'s `{gooseberry}`-style aliases. We do not load `bundle.css` (it imports Google Fonts and its previews use inline styles).
- Rule: **follow BerryPDF as fully as possible**, except where the [owner overrides](#owner-overrides-2026-11-23) say otherwise; where it conflicts with WCAG 2.1 AA (the e2e axe gate fails on any serious violation) or with the strict CSP, we take the smallest change, prefer an alternative BerryPDF itself offers, and list it under [Deviations](#deviations-from-berrypdf).

## Owner overrides (2026-11-23)

The owner reviewed the first BerryPDF screens and set four rules that win over BerryPDF where they conflict:

1. **No vine.** The vine divider (home hero → catalogue, before the footer, coming-soon/404 → "Ready now") and the vine progress strip are removed, with their CSS and keyframes. Sections separate by spacing only. Processing shows the one shared progress bar (owner, 5 Dec 2026: a slim berry line, with a soft sweep when there is no fraction; the seeded jam bar and its gliding segment are gone), which lives in the action pill (F25 §6); the berry loader leaves processing.
2. **Minimal text.** Show only what a task needs; everything else becomes a tooltip or screen-reader text. Tool cards and menu rows: icon + name + at most one small mark ("Soon" or "Beta"); the summary and "Runs in your browser" stay in the accessible name (sr-only) and the summary is the `title` tooltip. Hero: title, one short line, the main action, one short privacy note (no see-all link, no seed list). Catalogue: no subtitle counts, no group or chip counts, no "N shown" (the live region still announces it); the menu count shows only while searching. Tool pages: the `h1` only (no subtitle); the drop card has three short lines (drop hint, short limits with the full limits as tooltip/sr-only, privacy). Coming-soon: title, "Coming soon" tag, one button, "Ready now". Footer: one compact row (wordmark, ©, links; Company/Legal headings sr-only) with the A–Z list folded under a "Tools A–Z" toggle. Legal page text is unchanged.
3. **Quiet motion, CSS only.** Tool tiles rise in staggered (360ms, 30ms apart, capped at 300ms); hero pieces fade up one after another (400ms); tool titles and the coming-soon/404 content fade up; the drop card pops in with the small overshoot (380ms); the result follows T12 (no overshoot, F25 §7) and its tick follows; the drop card's outline then breathes in pale berry (3.2s loop); rendered page thumbnails ease in (300ms). Cards lift on hover with the overshoot and press to 0.98 on click. Every entrance is ≤ 400ms; all of it is off under `prefers-reduced-motion: reduce` (the global rule drops every animation and transition). *Updated 2026-11-24:* the owner asked for GSAP-driven interactions; first paint stays CSS, interactions go through a lazy GSAP engine, and the timings above are retuned. See [Motion](#motion) and `docs/design/motion.md`.

4. **The first screen holds the whole task.** On a tool page nothing the user needs is cut off on arrival: the title, the drop area, the options and the primary action fit the viewport on common laptops and phones, and the primary action never leaves the screen. See [Fit the first screen](#fit-the-first-screen) (owner, 2026-11-23, after Rotate PDF's button was half below the fold at 1366x768).

Also from the PR #11 review: Fredoka is one variable-weight file (`@fontsource-variable/fredoka` 5.3.0, OFL-1.1, latin `wght` 300–700, ~30 KB) instead of four static weights (~64 KB), so the page preloads one font file.

## The idea

A warm white page ruled like pink grid paper, one strawberry-red action, small leaf-cornered cards coloured by category, and a berry that splits while you wait. Only the primary button is filled with `brand`; colour means category, never state; everything is soft and pillowy (big radii, 1.5px strawberry-cream borders, pink-tinted shadows); things lift a little on hover and press down when clicked.

## Tokens

Every `tokens.json` token exists under its BerryPDF name with its exact value:

- **Colour** (`:root`): `--brand` #d92b4b, `--brand-bright` #f0506e, `--brand-strong` #b01e3c, `--brand-tint` #fdeef1, `--brand-tint-border` #f6cfd6, `--brand-deep` #b01e3c, `--brand-soft` #fdeef1, `--ink` #3a2a2e, `--ink-black` #2a1c20, `--muted` #7a6468, `--subtle` #b39aa0, `--surface` #fff, `--surface-soft` #fff8f3, `--surface-footer` #f8f9fa, `--band` #fff1f3, `--sand` #fbe4e1, `--border` #f3d9dc, `--border-card` #f6dfe2, `--link` #4a63d9, `--danger` #9f1d14, `--choice-bg` #fbeaee, `--tool-active-bg` #e2e7ff, `--tool-active-ink` #24338f, `--tool-glow` #c5cdf7, `--canvas` #f4eef0, `--panel-border` #fbe4e1, `--page-tray` #fdeef1, `--switch-off` #e6d3d6, `--hint` #7a6468, `--code-yellow` #fff1c9, `--code-blue` #e2e7ff, `--code-orange` #ffe3c9, `--syntax-keyword` #3147b8, `--syntax-string` #3d7a1a, `--leaf` #287a3c, `--berry-flesh` #ffd9df, `--berry-seed` #ffe9a8, `--cream` #fff8f3, `--milk` #ffeef0, `--blossom` #fff, `--blossom-heart` #ffd84d, `--jam` #d92b4b, and the berries `--gooseberry` #7fae2a, `--blueberry` #4a63d9, `--huckleberry` #2f7fa8, `--blackberry` #4b2a63, `--cloudberry` #f08c2e, `--elderberry` #6b3fd1, `--mulberry` #a03a8c.
- **Categories** (aliases resolved): `--cat-merge` gooseberry, `--cat-split` leaf, `--cat-edit` blueberry, `--cat-compress` huckleberry, `--cat-scans` blackberry, `--cat-convert-from` cloudberry, `--cat-convert-to` elderberry, `--cat-other` mulberry.
- **Bundle values without a token** (`--mp-*`): grid ground #fffdfb and line `rgba(217,43,75,.07)` every 24px, pink hover #fbdde3, card hover border #f5b9c3, the source field/checkbox edges #ecd5d9/#e2b9c1 (see deviations), outline ring #e6d3d6 + lip #efe0e2, choice lip #f3e3e6, editing-tool ink #3147b8 and hover #f1f3ff, prose #5b484c, alert tints (success #e9f6ec/#1d5f2d/#bfe3c7, danger #fdecea/#8a1a12/#f3c1bb, info #eceffd/#2c3fa8/#c9d1f7), jam border #f1c9cf, modal backdrop `rgba(58,20,30,.34)`.
- **Spacing** `--space-1..9`: 4, 8, 12, 16, 20, 30, 40, 60, 120. **Durations and easings** are the motion system's `--motion-*` and `--ease-out` / `--ease-in` / `--ease-move` / `--ease-pop` only ([motion.md](motion.md#3-tokens) §3; the old `--dur-*` set folded into them on 28 Nov 2026). **Z**: `--z-header` 899, `--z-header-link` 900, `--z-progress` 1000.
- **`@theme static`** (Tailwind emits them under the same names): radius `sm` 8, `md` 12, `lg` 14, `card` 16, `leaf` 28, `pill` 999, `panel` 20, `tray` 14, `round` 24; shadows `card`, `button`, `menu`, `plan` (= `lift`), `pressed`, `panel`, `glow`, `window` (exact `tokens.json` strings); easing `standard`, `enter`, `progress-a`, `progress-b`, `loader`, plus the bundle's overshoot `pop` `cubic-bezier(.34,1.4,.64,1)`.
- **Type styles** → `text-<style>` utilities: `hero` 44/48 700, `page-title` 36/40 600, `section-title` 30/34 600, `card-heading` 24/28 600, `subtitle` 24/30 500, `body` 17/25.5, `tile-title` 18/28 600, `tile-desc` 14/16, `eyebrow` 15/24 600, `button` 17/17 600, `button-lg` 20/20 600, `nav` 17/24.3, `tool-button` 14/20, `choice-label` 15/20, `pill` 10/12, `help` 12/17, `prose-h2` 22/26 700, `prose-body` 16/28, `step-title` 20/28, `blog-title` 35.2/40 700, `blog-body` 20/30, `code` 13/19, `code-chip` 12/16. The generic `text-xs…4xl` are re-pointed at this scale (12, 14, 17, 18, 20, 22, 24, 30).

### `--ip-*` role mapping (names kept so feature code keeps working)

| `--ip-*` | BerryPDF | Value | Use |
|---|---|---|---|
| `bg` | grid ground | #fffdfb (+ pink grid lines) | the page |
| `surface-raised`, `surface-overlay`, `chrome` | `surface` | #fff | cards, panels, menus, dialogs, header |
| `surface` | `cream` | #fff8f3 | footer ground, working area |
| `well` | `page-tray` | #fdeef1 | page trays |
| `surface-sunken`, `hover` | `band` | #fff1f3 | tags, hover rows |
| `pressed` | pink hover | #fbdde3 | pressed soft fills |
| `border` | `sand` | #fbe4e1 | hairlines |
| `field-line`, `border-strong` | darkened checkbox pink | #a2848a | field, checkbox, switch-off and range edges (deviation 2) |
| `fg` / `fg-muted` / `fg-disabled` | `ink` / `muted` / `muted` | #3a2a2e / #7a6468 | text |
| `accent`, `primary`, `primary-hover`, `primary-active` | `brand` | #d92b4b | the one filled action, jam |
| `on-primary` | white | #fff | label on berry (4.78:1) |
| `primary-ink`, `on-primary-soft` | `brand-strong` | #b01e3c | berry text, icons |
| `primary-soft`, `primary-faint` | `brand-soft` / `brand-tint` | #fdeef1 | soft and ghost fills |
| `primary-ring` | field focus ring | `rgba(217,43,75,.16)` | 4px pink ring |
| `focus` | `link` | #4a63d9 | 3px focus outline |
| `danger`, `danger-strong` | `danger` | #9f1d14 | errors |
| `success` / `success-soft` | `leaf` / alert green | #287a3c / #e9f6ec | done ticks |
| `warning` | alert info ink | #2c3fa8 | warnings use the information alert |
| `scrim` | modal backdrop | `rgba(58,20,30,.34)` | dialog backdrop (+ 8px blur) |
| `shadow-sm` / `-md` / `-lg` | `shadow-card` / `-panel` / `-menu` | | |
| `cat-<category>` / `-text` | `cat-*` | see below | catalogue colours |

## Categories → berries

| Our category | BerryPDF token | Disc and icon | Eyebrow text (≥ 4.5:1 on a grid line, #fceeef) |
|---|---|---|---|
| Organize pages | `cat-merge` gooseberry | #7fae2a | #53721c (4.91) |
| Edit & sign | `cat-edit` blueberry | #4a63d9 | unchanged (4.56) |
| Optimize | `cat-compress` huckleberry | #2f7fa8 | #297094 (4.85) |
| Security | `cat-split` leaf | #287a3c | unchanged (4.73) |
| Convert from PDF | `cat-convert-from` cloudberry | #f08c2e | #98591d (4.92) |
| Convert to PDF | `cat-convert-to` elderberry | #6b3fd1 | unchanged (5.72) |
| Scans | `cat-scans` blackberry | #4b2a63 | unchanged (10.28) |
| Automate | `cat-other` mulberry | #a03a8c | unchanged (5.35) |
| Most popular row | `cat-edit` | | unchanged |

BerryPDF pairs Security with `cat-compress`; our Optimize group already takes it and sits next to Security, and `cat-split` (leaf) is otherwise free (our Organize group holds merge and split), so Security takes leaf to keep eight distinct colours. "Recently used" is not a category: its eyebrow is ink. Planned tools keep the category eyebrow but their disc is neutral (muted), so ready tools read as live (F2 H-1).

## Type

**Fredoka**, latin subset, one variable-weight file (300–700; we use 400, 500, 600 and 700), self-hosted with `next/font/local` from `@fontsource-variable/fredoka` **5.3.0** (exact-pinned; SIL OFL 1.1 verified in the installed `package.json` and `LICENSE`; the package ships CSS and font files only, so the license scan classifies it as a font; notice in `apps/web/THIRD-PARTY-NOTICES.md`, `/licenses` and `/third-party-notices.txt`). The one file is preloaded from our origin, with a metric-adjusted Arial fallback. **One family everywhere**: `--font-sans`, `--font-display`, `--font-ui` and `--font-mono` all resolve to Fredoka. (The EditorToolbar spec and `tokens.json`'s tool-button usage text mention a system font; `tokens.json` sets that style's family to `sans` = Fredoka and the README says "no second font", so Fredoka wins.) Atkinson Hyperlegible is removed. Case: Title Case card titles (CSS `capitalize`), UPPERCASE eyebrows and footer headings (CSS only; DOM text keeps our copy), sentence case elsewhere.

## Icons

**Phosphor, Duotone** (MIT), from `@phosphor-icons/core` **2.1.1** (exact-pinned devDependency; MIT verified in the installed package). `scripts/gen-tool-icons.mjs` copies only the path data into `src/tools/tool-icons.tsx` (45 tool icons, one per tool; the generator fails on a duplicate) and `src/components/ui/icons.tsx` (39 interface icons), each carrying the MIT notice; they render as server-side inline SVG in `currentColor` with the main shape at 20%. In tool cards the icon sits in a 40px disc tinted with the category colour at 16%. Lucide is removed.

## Motifs (Berry kit)

- **Sprite** (`BerrySprite`, once per page in the root layout): the berry skin, cut face, star, blossom and leaf symbols with their gradients and clip paths, referenced with `<use href="#mp-...">`.
- **Logo**: the berry mark (34px) + "BerryPDF" in Fredoka 600; hover tips the berry 14° and grows it to 1.1 (0.3s ease-in-out).
- **Background**: grid paper only (24px squares, 7% berry red, on #fffdfb), carried by `html`/`body` behind every page, working screens included. No waves, gradients, glows, patterns or coloured bands behind sections (BerryPDF's updated Backgrounds; the earlier waves/glow/gingham/skin classes are gone). White surfaces (cards, header, modal, inputs, panels) stay solid white so the grid never runs behind component text.
- **Dividers**: *(owner override: no vine; sections separate by spacing only. Historical note follows.)* one style per page, the vine: before the footer on every page, between the home hero and catalogue, and between the coming-soon/404 empty state and "Ready to use now" (40px clear on the content side). Sections otherwise change by spacing. The jam drip (under a red header or banner) and the scallop (pink meets cream) exist as classes but have no place yet. Panels split rows with sand hairlines.
- **BerryBits**: seed-bullet lists (hero reassurance, legal "In short" and lists, owner-password permissions), the jam label ("Coming soon"), die-cut stickers (hero: berry and leaf in the margins at ≥ 1280px; Rotate empty state: one blossom; never more than 3 per screen, never over text). The berry **rating** is not used: we have no real rating to show, and BerryPDF requires the number beside it.
- **Floating berries and blossoms** (`Floaties`, sets `hero` and `empty`, positions from the previews as nth-child CSS): behind the hero, the Rotate empty state, coming-soon and 404. Small, pale, depth-layered, out of step; on phones the mid layer (and the hero's back layer) is hidden so nothing sits on words.
- **Feedback**: the shared progress bar in the action pill (determinate, or a soft sweep), the floating-berry empty state. The berry loader stays a brand asset with no current use on tool pages (F25). (The vine strip is gone: owner override.)

## Components (BerryPDF → where)

- **Home skeleton**: BerryPDF's Home template is header → hero → catalogue grouped by eyebrow → rating → two feature cards → a seed-list of features → footer. We build header → hero → catalogue → footer, separated by spacing (owner override). Not built, deliberately: the rating (we have no real rating, and BerryPDF requires the number beside it) and the feature cards and features list (new marketing copy, which needs the copy owner and a spec change; F2 copy is unchanged by this re-theme).
- **Header**: *(owner override 2026-11-24, second pass: a full-width bar, not an inset pill.)* an edge-to-edge frosted bar (82% surface, 16px blur, 1px sand hairline at the bottom; solid surface while the menu is open and under `prefers-reduced-transparency`), 72px from 768px and 64px below (`--ip-header-h`), content up to 1280px wide; sticky (F2 AC-32/AC-38); logo (36px mark), the "All tools" pill chip (cream, sand ring), up to 5 shortcuts (16px, 8×12, radius 10, milk hover and current page with berry text). Edges are real borders (not shadows) so forced colours keep them. The glass is drawn on `header::before`, never on the header, so the header never becomes the containing block of the fixed panel. CSS lives in `components/site/site-header.css`.
- **Hero** (owner override: minimal): centred on grid paper, 120px above the title (60px below 768px), 28–44px headline in ink-black, one short berry line (`brand-strong`), one berry button, one small muted privacy note with a shield; floaties and two stickers. Pieces fade up one after another.
- **Catalogue**: on the grid paper after the hero (spacing only); section title (no subtitle), search (Input), "Only ready tools" (Switch), jump chips (nav chip), Recent chips, the Popular row and eight groups under UPPERCASE eyebrows; 3 columns of 300px from 1024px.
- **ToolCard** (owner override: minimal): white, 1.5px sand border, 16px corners with the 28px leaf corner bottom right, `shadow-card`; 40px disc (category at 16%) with a 22px duotone icon top left, the Fredoka 600 17px Title Case name at the bottom, one small mark top right ("Soon" tag or "Beta" pill); 2 columns on phones, 3 from 640px, 4 from 1024px. Summary and "Runs in your browser" are sr-only (summary also the `title`). Hover/focus: lifts 3px with the small overshoot, `shadow-lift`, border #f5b9c3, disc fills, icon turns white and tips 8° (0.2s); press scales to 0.98.
- **Menu**: from 768px the All tools menu is a full-width panel hanging from the bottom of the bar (white, rounded bottom corners, soft berry shadow), content centred at up to 1280px: search with "Recently used" beside it on one row from 1024px (its own row below that), then the groups in balanced columns (3 / 4 / 5 at md / lg / xl; a long group continues in the next column, rows never split, a heading never ends a column) so the whole menu fits one screen from 1280×632 up (the panel keeps a 24px strip of backdrop below it). The page behind is dimmed (ink at 22%) and blurred 6px; a click on it, Escape or × closes the panel and returns focus to the button; Tab out of the panel closes it. Panel slides in 8px and fades over .3s, backdrop fades; both off under reduced motion. Rows 6×10, 15px, "Soon" as a quiet word (no pill); other menus keep rows 8×12, radius 9, icon in category colour, band hover with berry text. Below 768px it stays the full-screen dialog (F2 H-7).
- **Button**: the berry button (13×22, radius 14, Fredoka 600 17px, solid 4px `brand-strong` lip + pink glow + top light line; hover lifts 1px, press drops 3px in 40ms), `lg` (20px, 16×28, radius 16), `ghost` (tint on a pale lip), `soft`, `line`, `outline`, `tool` (blueberry EditorToolbar), `plain`; `IconButton` = a bare 34px icon in a 44px hit area: no disc at rest, the round tint shows on hover and press (press 0.92) (owner rule, 2026-11-26: clean icons, no boxed backgrounds; a control drawn over a page keeps its white circle for contrast). Focus: 3px blueberry, 3px away. Disabled 50%.
- **Alert**: floating notices, tinted, icon + bold words, round close, drop-in (from 30px up, 5px past, settle, 0.9s ease-out); success green, danger brick, info/warning blueberry. On tool pages they sit in one place in every state: bottom centre, 16px above the bottom edge, the phone dock or the selection bar, rising in from just below, so they never cover pages, the title or the main button (UI polish 2026-11-27, PR #78). The editor's landing uses the same stack in the same place for a file it turns away (20 Dec 2026): the stack's stylesheet travels with the component (`tool-flow/notice-stack.css`), a screen that is not a `ToolFlow` asks for the place with `data-notices="low"`, and a file that would not open offers Repair PDF, handed over by the one `handOverAction` (`lib/pdf/handoff.ts`). The open editor's own messages (a page deleted, a line that could not be saved) are the same `Notice` in the editor's own column over the view pill, one at a time, on the stack's clock (`useNoticeClock`: the time stands still under the pointer or with focus inside; it listens on the notice's box itself, so a part drawn into it by a portal counts); its place is its own because a line's font picks move into the message and a press on it must leave the caret in the line (spec U7 §2). A notice whose action may be long asks for `ip-notice-under` (`app/globals.css`): below 640px its action goes under its words, which keep the row. `Notice` sets it for a cloud notice's own action, and the editor's messages ask for it; a notice that does not ask keeps the one row (icon, words, action, close). The class is for the alert look only. The editor's font notice (a font that stands in for one the file lacks) is the same alert with two actions, which `Notice`'s one action cannot hold: they are the kit's small outline buttons after the words, on the words' row while it has room and under them when it has not (spec U7 §3). **Callout**: inline info/warning, band + sand outline, radius 14, leaf icon.
- **Modal**: 380px (880px wide variant), 24px corners with the 40px leaf corner, plain white (owner, 2026-11-24: the wave and the icon badge are gone), a small left-aligned Fredoka 600 18px title with an optional × beside it, muted 15px body, content-width buttons at the end of the row (quiet first, filled last = DOM and Tab order), blurred berry backdrop, rise + overshoot 0.3s. The page preview is the full-screen dialog restyled as a viewer (`.mp-viewer`). Rules: [Modals](#modals).
- **Input / FormControls / Switch**: fields 1.5px edge, radius 12, 16px; focus = berry edge + 4px pink ring (0.15s); error = brick edge + bold brick message. Checkbox 22px radius 7, berry when checked. Switch 50×28, 22px thumb, bounce 0.3s, berry when on.
- **Tabs**: the Pages/Files view switch inside a tool (2 modes): pink track, white selected pill with berry text.
- **Prose**: legal and placeholder pages: 680px column, Fredoka headings, muted date line, #5b484c 16/28 body, 24px gap, bold berry links (underlined, deviation 5), "In short" Callout, yellow code chips, owner placeholders bracketed in bold ink on sand.
- **Footer**: compact, on cream (owner override): one row with the berry mark + name and ©, then ink links (All tools, About, Help, Privacy, Terms, Cookies, Licenses, Security) that turn berry on hover; Company/Legal headings are sr-only; the A–Z list is folded under a muted "Tools A–Z" toggle.
- **Working mode (Rotate), layout C (F25)**: empty, the `h1` alone, centred, over the picker card (the floating-berry EmptyState on grid paper, one blossom sticker, a white leaf-cornered card with the large upload button and three short muted lines: drop hint, limits, privacy); no options panel, no dock. Once a file is in, the `h1` moves on the same frame to the left of a 64px top row, sticky under the header on the page's grid paper (no stuck-only box): the tool's compact options after a 1px sand divider, More options (a popover), Undo│Redo, then the action slot right-aligned (340 × 48 from 1280px, 300 × 48 from 1024px) holding the status line and the berry primary. Under the row the cream stage (`--ip-stage-h`) holds the stage tools row (view tabs, size slider, "Add files") and the pages as [page tiles](#page-tiles). Settings tools (Compress, Protect…) use the same row: their compact options in it and the rest behind More options. (The first F25 design gave them a 360px panel beside the stage; the owner removed it on 2026-11-28 and no tool has one.) Below 1024px the h1 heads the page and the strawberry-cream dock is fixed to the bottom (options row, More options sheet, primary). Processing: the progress pill in the slot ("Rotating… 42%", Cancel, the progress wash with its 3px line along the bottom edge); the options and pages dim to 0.45 and go inert. Result: the stage becomes it, a big preview (at least 85% of the stage's height) beside an info column; Download takes the primary's box in the slot.

## Page tiles

*Owner, 2026-11-26: "too much pink padding... it compromises the page visibility".* Every page-thumbnail tile (Rotate's pages and files views, Merge's files and pages views, the "Pages from a file" picker, and any shared page list) follows one rule. BerryPDF's PagePreview tray (16px pink padding, the page in a square) is retired for thumbnails; `.mp-tray` is retired from the result as well (F25 §7: the result preview is a big page with a hairline edge). Listed under [Deviations](#deviations-from-berrypdf).

**Rule PT-1. The page is the tile.**

1. **No boxed background.** The tile (`.ip-tile`, the `listitem`) has no fill, only a `--ip-tile-pad` (4px) edge on each side; the edge may never exceed 8px. That edge is where the selection outline lives.
2. **The page fills ≥ 90% of the tile's width** (`--ip-tile-fill`) at every width from 320px up, for A4/Letter portrait and anything wider. The page box (`.ip-tile__box`) is page-shaped, `--ip-tile-aspect` 1:√2 (A-series portrait), `--ip-thumb-size` wide from 640px and the full column below; the page is contained in it at its own aspect (`pageBoxStyle`). A page turned 90° stays in the same box by a transform-only scale (`pageTransform`), so turning never changes layout or animates a layout property (motion.md §4).
3. **Label under the page, outside the box**: Fredoka 600 13/20 muted (5.19:1 on the cream work area) 6px below the page; file cards show the name (15px semibold ink) and meta (12px muted) under it. No label ever sits on a fill.
4. **State is an outline, never a block.** Selected / in scope: 2.5px `brand` outline on the tile edge, radius 12 (4.54:1 on cream, non-text ≥ 3:1) plus the leaf tick; hover (pointer devices only): 1.5px `--mp-card-hover-border` outline (decorative; the state it previews is not conveyed by it). Focus: the 3px `focus` ring at 1px offset round the page box (4.9:1 on cream), inside the selection outline so both show. Forced colors: `Highlight` outline.
   - **4a. Page-tool states** (F4, `src/components/tool-flow/page-decor.css`, layered on the shared `PageTile`; never a fill, padding or size change). Split parts: a 1.5px part-tone outline in the tile edge, extra to a small part-tone dot at the start of the label line (never on the page) and the cut line; the 2.5px selection outline wins; tones ≥ 3:1 on cream, `--ip-part-tone-1` (blueberry, 4.90:1) and `--ip-part-tone-2` (amber `#c46a12`, 3.69:1) alternating by part; the label under the page adds "· Part n" in the label colour; dropped in forced colours. A Split page in no part gets a dashed outline and a dimmed page. Extract's picked page is the selection outline plus the leaf tick. Delete's marked page is an overlay on the page itself (dimmed, grey) under a solid trash badge, with the label "n · To delete" in danger red (never a strike: a line through one digit reads as "+"). These badges are state marks, not controls.
5. **Grid**: `.ip-tile-grid`, two columns with 12px gaps below 640px; from 640px `auto-fill` columns of `--ip-thumb-size + 2 × --ip-tile-pad` with `--ip-tile-gap` (16px) gaps.
6. **Below 1024px no control sits on the page.** Controls go in a compact row under the page; insert points sit in the gaps between tiles, level with the label line, never on a page.
   - Merge pages: the label line holds the selection mark (44px target) and the label; the row below holds Rotate right, Remove and Rotate left as far as they fit (44px each), then "⋯", whose menu gains whatever didn't fit.
   - Merge files: the row between the move arrows holds Rotate right, Remove, Rotate left and Enlarge as far as they fit, folding the rest into "⋯". Rotate's files view puts ✕ beside the file name.
   - Rotate: rotate left/right and Enlarge in a row under the number; Enlarge drops out first when there isn't room, because a tap on the page opens the same preview.
   - Extract and Delete (toggle tiles): Enlarge goes in the row under the number (from 1024px it sits in the page's bottom-right corner on hover/focus). Split's tile opens the preview itself and has no row; its scissors marks sit in the gaps between tiles (the gap follows `--ip-tile-gap`), like insert points.
   - Organize: as Merge pages. Alternate's file cards: from 640px the page, then the letter, name and meta under it (rule 3), then a row with move earlier, move later and remove, with the card's settings beside it. Below 640px (spec P-3) the card is compact: a 72px page with the letter, name, meta and those three controls beside it, and the settings under both. This is the one place a name sits beside the page instead of under it.
   - Every target is 44px. From 1024px, hover/focus controls may float over the bottom of the page (desktop only). Decorative marks (the file letter, the rotation badge, the in-scope tick) are not controls.
   - The tools row above the grid fits a 320px screen: below 360px Merge's "Add" is icon-only (aria-label "Add") and the view tabs narrow to 12px side padding.
   - **The Add tile** (`components/page-edit/AddTile.tsx`, the one for every page and file grid) takes the page box (`.ip-tile__box`), so its top and bottom line up with the pages beside it; Alternate's wider file cards stretch it to the row instead.
7. **No text selection or iOS callout on a tile** (`user-select: none`, `-webkit-touch-callout: none` on `.ip-tile`), so a long press never raises selection handles over the page.
8. **Enforced**: `e2e/ui/thumb-tiles.spec.ts` checks Rotate, Merge files and Merge pages at 1280x800, 390x844 and 320x568 (page ≥ 90% of tile width, ≤ 8px edge, transparent tile; at 390 and 320 no control's box touches any page; at every size Merge's tools row stays inside its panel with no overlaps and no sideways scroll); `page-box.test.ts` covers the fit and turn math.

Measured 2026-11-26 (A4 portrait, default size): Sejda shows the bare page, 165px wide with a 40px gap, 6 per row at 1280 and 1 per row at 390 (page 165 of 390px). Ours before: 200px tile around a 113px page (57%), 5 per row; 390: 160px tile, 96px page (60%). Ours after: 168px tile, 160px page (95%), 6 per row at 1280; 390: 2 per row, 152px page in a 160px tile (95%); 320: 117px page in a 125px tile (93.5%). Screenshots: `/mnt/project-files/designs/thumb-tiles/`.

## Fit the first screen

Every tool page is a working surface, not a document. The user arrives to do one task, so the first screen must show the whole task and its finishing button. This holds for every tool and every state (empty, loaded, processing, error, result).

### Why (research, 2026-11-23)

- **The fold still matters.** NN/g: people still spend most of their viewing time above the fold (57% in 2018) and scroll only when what they see promises more. A primary button half under the fold reads as "not ready" or is missed.
- **Screens are not viewports.** A 1366x768 laptop shows about 1366x657 of page in a browser window (tabs, address bar, bookmarks, the OS bar), 1920x1080 about 1920x969. Designing for the screen resolution is what cut Rotate's button off. StatCounter still puts 1366x768 at about 10% of desktops, so the short laptop is a primary target.
- **Competitors pin the action.** Captures at 1366x657 (owner's Sejda recording and our own runs, 2026-11-23): on arrival all three show only the title and the upload button in the top half. Once a file is in, Sejda pins "Apply changes" in a full-width bar fixed to the bottom of the window and keeps its one-row toolbar right above the pages; iLovePDF uses a full-height right panel with the action pinned to its bottom; Smallpdf puts "Finish" in a fixed top toolbar. Sejda's result screen has Download at the top of the first screen. None of them make you scroll to the finishing button.
- **Fitts and the thumb.** The primary action sits at a stable, large, predictable place: the bottom of the options panel on desktop, the bottom bar on phones (thumb zone). It never moves between states (empty, ready, processing all use the same slot).

### Rules (UX designer and frontend engineer)

1. **Primary action always in view.** On load, after a file loads, while the page scrolls, and while processing. In the empty state the primary is the picker. From 1024px, once a file is in, the primary is in the top row's action slot, sticky under the header, so it never leaves the screen; a settings tool's panel grows with its steps and the page scrolls while the row keeps the primary in view. Below 1024px: the fixed bottom dock holds the primary action (F25).
2. **Budget the height, don't hope.** The first screen is `100dvh`: header (`--ip-header-h`: 64px below 768px, 72px from 768px) + head (`--ip-intro-h`, 76px, empty) or the top row (64px, loaded) + the work area: `--ip-work-h` = `clamp(320px, 100dvh − header − head − 20px, 640px)` for the picker card, or the stage `--ip-stage-h` = `max(320px, 100dvh − header − 64px − 16px)` once loaded (8px above and below it). Everything that must be seen first lives in those rows. Never size a first-screen element from the screen resolution or with a fixed pixel height taller than `--ip-work-h`. Below about 480px of viewport height at ≥ 1024px the 320px floor wins; the primary still sticks to the bottom of the screen. Browsers without `dvh` use `100vh`.
3. **Pure CSS, no measuring for fit.** Heights come from tokens and `dvh`, so the server HTML already fits (no jump on hydration, no CLS). JavaScript measuring is allowed only for the fixed bottom dock's clearance (`--ip-dock-actual`), below 1024px. The first screen (empty state) never depends on it.
4. **One line of head.** The tool page head is the `h1` only (owner override 2), one line from 1024px. Nothing else (no subtitle, no banner, no notice) may sit between the header and the workspace on arrival; notices float (NoticeStack) instead of pushing the workspace down.
5. **Dense options.** From 1024px the options run in the top row, and the rest go behind More options (a popover under its button). Every tool uses this one layout: no tool has a side options panel (owner, 28 Nov 2026). Aim to fit every option of a tool without scrolling at 1366x657: if they don't, reconsider the options (group, collapse "More options") before accepting the scroll.
6. **Once a file is in, the options fold into the top row (≥ 1024px).** The `h1`, the compact options, More options, Undo│Redo and the action slot share one 64px row sticky under the header (`ControlDock layout="row"`, `data-ip-dock="row"`); the stage under it takes the full content width and the rest of the screen (`--ip-stage-h`): its tools row stays at the top and the pages scroll inside it with a slim, squarish BerryPDF scroll bar, shown only when the pages overflow. The page itself does not need to scroll. Options style themselves with the `dock-side:` / `dock-bar:` variants (globals.css), never `lg:` for layout: `dock-bar:` covers the row and the bottom dock, `dock-side:` a settings tool's side panel. The bottom bar (`layout="bar"`) exists only below 1024px, where the page scrolls as usual (an inner scroller on a phone fights the thumb).
7. **The picker card fits the first screen.** In the empty state the picker card is centred, both ways, in `--ip-work-h`; there is no options panel beside it.
8. **Result screen and dialogs fit too.** Download, the result preview and "keep going" are on the first screen at 1366x657. The bigger page view fills the viewport less a slim row of chrome (see [Modals](#modals)), so its arrows and × are always on screen; any dialog fits the screen the same way.
9. **Phones (unchanged).** Upload button, limits and privacy line fit the first screen; the dock holds the options row and the primary action; nothing important is covered by it (the e2e check hits the element at its centre).
10. **New layouts inherit this.** A tool with its own workspace (Merge) keeps the shared head, the top row and the stage. The editor is E1 (F25 §5): it sits in the page under the sticky header, with a 56px editor bar (h1, file menu, the tools centred, Undo│Redo, Download in its action slot), the page strip on the left and a properties panel floating over the canvas's right side while something is selected (its controls, under its name) or a tool with options is active. It never moves a page, and it moves to the canvas's left when it would cover the selection.
11. **A rule under an ancestor's `:has()` ends in a class of its own.** `.row:has(.x) .thing` is tested against every `.thing` on the page on each style pass, so `.thing` must be something only a few elements are (the More options tooltip's `.ip-more-tip`, not `.ip-tooltip`, which every page tile has twice). With 250 pages the wide form cost a third more style work per scroll step (spec U3 §10; `e2e/ui/thumb-sharpness.spec.ts` counts it, AC-2044).

### Viewport checklist (every UI change; screenshots in the spec's `## UI` and the PR)

| Viewport | Why |
|---|---|
| 1280x632, 1366x657, 1536x730, 1440x789, 1920x969 | real browser viewports of the common laptop and desktop screens |
| 1280x720, 1366x768, 1536x864, 1440x900, 1920x1080 | full-screen / kiosk, and what most tools are tested at |
| 1024x768 | tablet landscape: first width with the top row |
| 768x1024 | tablet portrait: bottom dock |
| 360x640, 390x664, 412x839 | small Android, iPhone with Safari bars, Pixel 7 with Chrome bars |

For each: primary action fully visible and not covered, on load, after loading a 60-page file, after scrolling that file, in the bigger page view and on the result screen; once loaded, the options are in the top row (≥ 1024) or the dock (< 1024) and the stage spans the content width and at least half the height; no horizontal scroll and no inner scroller outside the [allowed regions](#scrolling); tool head on one line from 1024px. `apps/web/e2e/ui/viewport-fit.spec.ts` enforces this for every usable tool in CI (it reads the registry, so new tools are covered automatically).

## Polish rules (owner, 2026-11-27)

Every one is a shared piece or a global rule, so a fix lands everywhere; `e2e/ui/polish-guards.spec.ts` and `e2e/f2/menu.spec.ts` guard them.

1. **Focus rings are for the keyboard only.** `InputModalityScript` sets `html[data-input="pointer"|"keyboard"]`; under `pointer` no ring shows on buttons, switches or split buttons (text fields keep their focus border). One ring per control: never an inner ring inside an outer one.
2. **State changes move nothing else.** A count or "changed" mark is an overlay (the More options count bubble), never a chip that widens its button. Reserve space for any text that can appear (errors go in a reserved row or a bubble).
3. **Concentric corners.** Page visual `--ip-page-radius` (4px); its tile is that radius plus the tile padding. Badges sit inside the tile.
4. **One place per action.** Cloud sources live only in the upload caret's menu (no second icon row). Undo/Redo shows only once there is something to undo.
5. **Notices:** text, then the action, then the close, on one row; removals name the page in words ("page 3 of report.pdf"), never an internal label.
6. **Grids centre their rows:** equal space left and right at every zoom and width.
7. **Rows share one centre line:** search, chips, text actions and the close in a toolbar row align on one axis. Quiet actions (Clear) are text buttons (`variant="plain"`), not filled pills.
8. **All tools menu:** one group per column, never split (`lib/catalogue/menu-pack.ts`; a group too tall for the panel spans two columns under one heading), each on a card tinted with its category hue, headings 18px over 15px rows, names on one line.
9. **Number steppers:** one joined control, `.ip-stepper` (`NumberStepper` for whole numbers; the editor's and forms' size fields use the same classes): field border and radius, square −/+ buttons the control's height, value centred in tabular figures and sized to its digits, disabled ends at min/max, arrows step.

## Voice (spec U4, 2026-12-21)

One rule for the words every tool shares. `src/tools/voice.test.ts` checks rules 2 to 4 on the tool list and `src/lib/ui-rules/one-spelling.test.ts` checks rule 6; a new tool that breaks one fails the build.

1. **Title:** the tool's search name ("Rotate PDF", "PDF to Word"). It is the page's `h1` and comes from `docs/seo/`; it is not reworded to match a button.
2. **Main button:** a verb and what it works on, in sentence case: "Rotate PDF", "Merge PDFs", "Convert to Word", "Straighten pages". Never a bare verb. Where the title is a term of art the button uses the plain word (OCR: "Read text"; N-up: "Arrange pages"; Deskew: "Straighten pages").
3. **Counted button:** where the run takes the pages picked, the button counts them with the same verb: "Flip 5 pages", "Delete 1 page", "Split into 3 files". A button that adds something ("Add watermark") says, counted, what happens to the pages: "Watermark 5 pages", "Number 5 pages", "Add to 5 pages".
4. **Progress word:** the "-ing" of the verb on the button that was pressed: "Flipping… 42%". One verb from button to pill.
5. **One name per thing.** The number a stamp starts from is "First number" everywhere. A heading inside More options says what its group is about ("Look", "Where", "Pages"), never "Options" or "Extras". The result's way back is "Back to editing", or "Back to file" ("Back to files" after a run on several) where the tool has nothing to choose.
6. **Spelling:** American, in everything a user reads (color, gray, center, millimeter, canceled, recognize, license, counterclockwise), because the tools' own names are ("Organize PDF", "Grayscale PDF"). Names in code are free; the search alias "greyscale" stays so that spelling still finds the tool.

## The bottom bar (spec U5, 2026-12-21)

Below 1024 px a tool's controls are one bar at the bottom of the screen (`ControlDock`, `data-ip-dock="bar"`). What is in it, in every tool:

1. **Order, from the left:** the tool's compact options (on a row of their own below 800 px, beside the rest from 800 px); then More options (44 px icon) where the tool has one, Add files (44 px "+"), Undo│Redo in Merge, Combine and reorder, Organize and JPG to PDF, and the main button.
2. **On a phone the main button takes the room the icons leave.** Its right edge, its 48 px height and its place never move; the progress pill and Download have its box, so the button is one width in a tool from the first file to the result. It fills the row below 800 px where the picker is in the bar, and below 640 px in the five arranging tools; wider than that it is as wide as its words (200 px at least) at the right edge, so from 800 to 1023 px a longer count ("Split into 15 files") still moves its left edge by a few px.
3. **Add files has one home in a tool,** with one file or many: the bar, in every tool with no tools of its own in the row over the pages; that row, in the five arranging tools (the Add menu of Merge, Combine and reorder, Organize and JPG to PDF, which also adds pages and blanks; Alternate and mix's plain Add files beside Sort). It never moves between the two when a file is added.
4. **A choice shrinks one way:** a track (`SegmentedControl look="tabs"`) where it has a row to itself or the row is wide enough, a list (`Select`) where it shares a row that is not. The tool sets the width at which it changes, and both forms hold the same choices: PDF to JPG's resolution is a track below 800 px, where the bar gives it a row, and a list from 800 px; Split's way to split is a list below 1280 px and a track from there.
5. **Cancel in the pill is the word.** In this bar it is the × only in the narrowest pill, beside More options and Undo│Redo from 390 to 639 px (`.ip-slot--beside`). The editor's own narrow bar does the same while Download runs.
6. **Sizes:** a field or list is 44 px high, the password field too; the picker on a landing is 56 px with a 24 px icon, the editor's too.

## Shared components (owner, 2026-11-27)

One component per repeated element. A tool composes these and never styles its own copy. Shared code lives in `src/components` or `src/lib`, never in the folder of the tool that needed it first: a tool's folder imports no other tool's folder, and nothing else in `src` imports one but a route's `page.tsx` (`src/lib/ui-rules/tool-borders.test.ts` fails the build; the editor and Fill and sign are one tool in two folders, `tools/test-fixture` is the pages for tests and may show any tool's parts, and a test outside a tool's folder may build a tool's data). The same holds for logic (`CLAUDE.md` rule 8); `ui-standards` checks both on every UI change (`docs/process/workflow.md` → "Standards pass").

| Element | Use | Where |
|---|---|---|
| A tool's page: the main landmark, the visit for the recent tools, the cloud marks, the stage, the page text. A route file names its tool and its component and nothing else (spec U6); a variant page's visit is its parent's, from the variants table. The frame alone (`ToolFrame`: the landmark, the cloud marks, the stage) is for the editor's two pages, because what a page imports is in its first load and they show no page text, and for the pages for tests; the guard lists these routes, fails any other on it and fails these on `ToolPage`. The frame's width and padding are one string, shared with `ToolSkeleton` | `ToolPage`, `ToolFrame`, `TOOL_FRAME` | `components/site/ToolPage.tsx`, `components/site/ToolFrame.tsx`, `components/site/frame.ts` |
| The flow of a tool that works on the pages picked, or on all of them (Flip, Resize, the four stamps, Clear annotations, PDF to JPG, Extract images, Split in half) | `PickPagesFlow` | `components/page-select/PickPagesFlow.tsx` |
| The arranging workspace (Merge, Combine and reorder, Organize, Alternate and mix, JPG to PDF): the page list, moves, undo and redo, the Add menus, its words | `usePageWorkspace`, `EditWorkspace`, `AddMenus`, `fullHistory`, `workspaceCopy` | `components/workspace/` |
| The words of the page setup group (paper, orientation, margin) | `pageSetupCopy` | `components/tool-flow/page-setup-copy.ts` |
| Filled, ghost, soft, line, outline, plain buttons. Sizes: `lg`, the default, `sm` (38 px) and the dense `xs` (30 px, 32 px for `tool`; 40 px for a finger) for a panel floating on the page, where 38 px would stand over the panel's fields (the forms mode's field panel and review pill, spec U7 §4). A soft button that has opened something (`aria-expanded`) holds its hover tint while that is open; More options, bare at rest, keeps its own open look | `Button` | `components/ui/Button.tsx` |
| Icon-only buttons: the quiet look (ghost) is 40 px in a bar and `size="sm"` (34 px) in a group; soft is 34 px, `onDark` (on a scrim) 40 px, `inherit` (on a tinted notice) 26 px; all round with a 44 px hit area. Switched on is the pale blueberry pair, also under the pointer, with a `Highlight` border in forced colors. The editor's too (spec U7); the editor's own `.ed-ctl--icon` is only for a button another part draws (a popover's or a menu's trigger, a radio, the color field's label) and takes the same size, shape, hover and switched-on colors | `IconButton` | `components/ui/IconButton.tsx` |
| Icon buttons side by side (a toolbar, a pill) where their 44 px hit areas would lie over each other: with `ip-icon-row` on the row, a neighbour's own box, a field or a list in the row is in front of a button's hit area, except while that button is being pressed and until it has grown back. Not for the `inherit` look (faded at rest); the row's buttons bring their own tooltip. Used by the editor's five rows; no guard asks for it | `ip-icon-row` | `app/globals.css` |
| Text-link actions ("Back to pages", "Show 3 more", a link in a sentence) | `LinkButton` | `components/ui/LinkButton.tsx` |
| A choice of one: the track (`look="tabs"`) in the top row and the bar, in every tool (spec U3); chips with a picture (`look="tiles"`) only inside a form, in the files `tool-borders.test.ts` lists (`TILES`); view switches | `SegmentedControl` | `components/ui/SegmentedControl.tsx` |
| Which pages (spec U2): All, Odd, Even, Custom and the typed list, following the pages clicked. In the top row where the pages are the job (Extract, Delete); first in More options (`content.pages`) where they narrow it, which `PickPagesFlow` adds by itself. The four scopes are defined once. What a tool reads off the selection (the count, `narrowed`, the list's error, `problem`: why it cannot run) comes from one function, `facts` in the lazy `selection.ts`; under "Pages" the list's message is a line under it (`data-fb-under="wrap"`) | `PageScope`, `SCOPES`, on `usePageSelection` | `components/page-select/PageScope.tsx`, `scopes.tsx` |
| The tooltip of a control that shows only an icon | `.ip-tooltip` (the look is the class's; the control shows it with `group-hover/…:block`) | `app/globals.css` |
| The tooltips of a dense surface whose panels scroll or stack (the editor): a control names its tooltip with `data-tip` (and `data-tip-keys`, `data-tip-hint`), and the surface mounts one `TipLayer`, which shows it in the top layer in the same look and after the same wait (`.ip-tip`), for the mouse and for keyboard focus. No `title` on a control there. The tooltip is decoration: what it says beyond the control's name is also given to assistive tech (`aria-keyshortcuts`, `aria-describedby`; `PopoverButton`'s `tip` does both) (spec U7 §5) | `TipLayer` | `components/ui/TipLayer.tsx` |
| A list row that picks its item (the result's files) | `RowButton` | `components/ui/RowButton.tsx` |
| One of several on/off choices, as a pill (kinds of annotation), or one on/off setting beside others like it (HTML to PDF's panel; `title` is its tooltip and description) | `ToggleChip` | `components/ui/ToggleChip.tsx` |
| One page of a loaded file as a picture (page dialogs, the bookmark's page) | `PagePicture` | `components/page-edit/PagePicture.tsx` |
| Whether a media query matches | `useMedia` | `components/ui/useMedia.ts` |
| The result's file preview (PDF pages, text, pictures; zoom, full screen) | `FileViewer` | `components/result-viewer/FileViewer.tsx` |
| Menus and popovers. A list of actions behind a button is a `MenuButton`; a few controls behind a button (a color, a list to search, a field or two) a `PopoverButton`. Both are native popovers in the top layer with one surface and one motion (`.mp-menu`, `.mp-pop`), placed by one function, `placeBy` (spec U7 §3); a popover's panel is `aria-live="off"`, so one opened from inside a notice is not read as part of it. A tool's options behind More options are `MoreOptions` (below), whose panel from 1024px is `Popover`: drawn in the page under the top row, with a footer | `MenuButton`, `PopoverButton`, `Popover` | `components/ui/Menu.tsx`, `PopoverButton.tsx`, `anchor.ts`, `Popover.tsx` |
| Dialogs | `Dialog` | `components/ui/Dialog.tsx` |
| One line of text (a name, a number; `type="url"` with `inputMode="url"` for a web address, `ref` for a dialog's first focus) | `TextInput` | `components/ui/TextInput.tsx` |
| Multi-line text box (pasted code) | `TextArea` | `components/ui/TextArea.tsx` |
| Another way into a tool beside the picker: typed or pasted text (code, a web address) joins the flow as a file. The buttons are all a page loads at first. Text pasted on the page, outside any field, opens the dialog of the source that takes it (`PasteWords.takes`) | `PasteSources` (through `ToolFlow`'s `pickerExtra`), given each button's words and the tool's one `load` | `components/tool-flow/PasteSource.tsx` |
| The dialog behind those buttons, with two ways on in its footer and no Cancel: the quiet button adds the file (`confirm`), the filled one adds it and starts the tool's run (`convert`; Enter in the line, Ctrl or Cmd with Enter in the box). A text box or one line (`line`, a `TextInput` of `type="url"`), the hint, a reason in the hint's place, an optional line on where the text goes, and `make`, which turns the text into the file or the reason. Loaded at the first press, in one lazy part with every source's words (`PasteWords`) | `PasteDialog` (never imported by a page's first load: the tool's sources file re-exports it) | `components/tool-flow/PasteDialog.tsx` |
| A file one of those sources made that is replaced through its own dialog, never the file chooser: the toolbar's replace button ("Change address", ToolFlow `replaceButton`) and the main button after a failed run that only other text can mend | `replaceButtonFor(sources)` and `changeFor(sources)`, asked for by `serverProcess`'s `change`; `ServerConvertTool` takes the part as `sources` | `components/tool-flow/PasteDialog.tsx`, `lib/jobs/server-process.ts` |
| What the error's main button does and says (Try again, Replace file, Start over, or what the failure names) | `retryOf` (in the loaded chrome, not in first load) | `components/tool-flow/retry.ts` |
| Is this text a public web address we fetch, its words when it is not, and the result's name made from it (the dialog and the job API use the same one) | `checkPublicAddress`, `ADDRESS_WORDS`, `addressResultName` | `lib/net/public-address.ts` |
| A web address as a file in the flow (`text/uri-list`, `<name>.url`), and the address such a file stands for (only a file made here does; a picked or dropped `.url` never); the shared server tool sends it as `address` and uploads nothing, and turns a picked or dropped `.url` away as a wrong type once it is in (`filesComing`, in the job client's lazy part) | `addressFile`, `addressOf`; `filesComing` | `lib/jobs/address-file.ts`, `lib/jobs/server-process.ts` |
| A length typed beside a choice in a tool's options (millimetres, inches, pixels): the field, its slot and its range line, under the field or at the end of the label's line (`inline`) | `MmField`, `MmSlot`, `MmRange`; the typed-text rule is `typedLength` / `lengthOf` | `components/tool-flow/MmFields.tsx`, `lib/units/length-text.ts` |
| A tool's stacked option fields, two or three short ones side by side (`lead`: the first gets the wider share; spec U6b: one gap and one set of shares for every tool, drawn by the classes `ip-opt-pair` and `ip-opt-trio`, which a tool may also use bare; a line of help is `ip-opt-note`), and a tool with many: `columns` with `OptionColumn`s, tighter rows in the sheet and two columns in a 760 px popover | `OptionFields`, `OptionPair`, `OptionColumn` | `components/tool-flow/OptionFields.tsx`, `tool-flow.css`, `layout.css` |
| A file in the flow that is not a picked file (a web address): its tile's second line, badge, tooltip and name, taken by what made it and never by an ending | `sourceFiles` (a registry by identity), read by `FileGrid` and `hasAcceptedType` | `components/tool-flow/source-file.ts` |
| More options: the one button and its popover, dialog or sheet, in every tool that keeps options behind a button (spec U3). The count of changed options on its corner, Reset options and Done in its footer; a tool hands it `changed`, `onReset` (required) and its `content`; `pending` while a lazy body is on its way (the button shows the shared busy state) | `MoreOptions`, `MoreOptionsDialog`; group heading `Group` | `components/page-select/MoreOptions.tsx`, `MoreOptionsDialog.tsx`, `OptionGroup.tsx` |
| The page a tool makes: page size, orientation, margin, always in that order; in the row from 1280 px with "Page" in front, labelled behind More options (JPG to PDF, HTML to PDF) | `PageSetup` | `components/tool-flow/OptionFields.tsx` |
| A list of languages to choose from, named in the reader's language and sorted | `languageChoices(tags)` | `lib/intl/language-choices.ts` |
| Where a server tool's pages load from, and the one privacy sentence for an address | `pagesLoadFrom`, `addressPrivacy`, `legalFacts.serverCountry` | `components/legal/facts.ts` |
| Notices | `Notice` in the one `NoticeStack`; in the open editor, `Notice` in its own column: its messages on the stack's `useNoticeClock`, and the font notice, which is not on the clock (it stays until dismissed or the next change), with its two actions after its words; `ip-notice-under` for an alert's action that goes under the words on a phone | `components/ui/Notice.tsx`, `tool-flow/NoticeStack.tsx`, `app/globals.css` |
| Number stepper | `NumberStepper` (`.ip-stepper`) | `components/ui/NumberStepper.tsx` |
| Page and file tiles | `TilePage`, `TileHit`, `TileBadge(s)`, `TileCorner`, `TileCheck`, `TileRemove`, `TileActions`, `TileRow`, `TileLabel` | `components/tile/parts.tsx` |
| Add tile | `AddTile` | `components/page-edit/AddTile.tsx` |
| Picker card, top row, progress pill, result | `ToolFlow` parts | `components/tool-flow/` |
| A white card with the hairline edge for a file or a list of files (the result's file card with its privacy foot, a ZIP's entry list) | `.ip-filecard`, `.ip-filecard__foot` | `components/tool-flow/layout.css` |
| A short row of choices with the rest behind one menu (the result's next steps: three `soft` chips, then "More tools") | `Button variant="soft"` + `MenuButton` with `buttonClasses("soft")` and `sheet` (a bottom sheet on phones); never a "+n more" chip that grows the row | `components/tool-flow/ResultCard.tsx`, order from `tool-flow/next-steps.ts` |
| Any progress bar: the pill's fill, cloud download cards, the cloud window (slim line, or a soft sweep with no fraction) | `ProgressBar` | `components/ui/ProgressBar.tsx` |
| Open these files in another tool (a notice's "Repair PDF" or "OCR PDF", the result's next steps, Alternate's "Open in Organize"). A notice's button is named by the tool's page title, a next-step chip by its short name | `handOver(router, slug, files)`, with `asFile` for a file loaded in the flow; the tool takes them on mount with `takeHandoff` | `lib/pdf/handoff.ts` |
| A PDF to Office tool's page (Word, PowerPoint, Excel): the flow, one row with the tool's choices as tabs (none, one or several, each remembered; no row for a tool with none), the choices marked `more` as lists behind the shared More options button, the main button's words where they follow a choice, the scan notice with its hand-over to OCR, and the result card showing the PDF's first page in the shared poster slot (`ToolOutput.preview`; an Office file is not drawn here) | `OfficeTool` with the tool's `OfficeKind`, made by `officeKind(slug, choices, converter)`; `OfficeMore` for a kind that keeps choices behind More options; the three converters' page side, the run and the scan notice are one lazy part (`run.ts`, `work.ts`) | `tools/office/OfficeTool.tsx`, `tools/office/kind.ts`, `tools/office/OfficeMore.tsx`, `tools/office/work.ts` |
| The result's heading by what the file is (a ZIP, an image, text, a Word, PowerPoint, Excel or CSV file, a PDF) | `slotCopy.resultTitle(type)` | `components/tool-flow/slot-copy.ts` |

Tile marks sit inside the tile: badges top left, the tick, trash mark or remove button top right, at the page radius.

**Guard:** `src/lib/ui-rules/one-off-guard.test.ts` (runs with `pnpm test`) counts raw `<button>`, own dialogs and menus, inline `<svg>` and own page tiles per file against `one-off-baseline.json`. Counts may only go down; a clean-up lowers the baseline with `UPDATE_UI_BASELINE=1 pnpm test one-off-guard`.

## Modals

Owner, 2026-11-24, on Merge's page preview ("Page 13 of 58" at 1900x1300: a small white page in a huge, mostly empty white modal, a wave across the top, a big title and file name, three chunky full-width buttons and a heavy blue ring): "this can be better". Every modal, sheet and viewer follows these rules.

1. **Content first.** A dialog is as big as its content needs and no bigger; chrome is sized to its content, not to the dialog. The title is small (18px) and left-aligned; a file name is not a second heading (put it in the title, or in a tooltip / screen-reader text).
2. **A preview is mostly page.** The page view covers the viewport on a dark scrim and the page fills **≥ 85% of the available height** on desktop and **≥ 90% of the width** on phones, at its aspect ratio, drawn at the device pixel ratio (up to 3), with a hairline edge and a soft shadow so a white page reads. The only chrome is a quiet "13 / 58" counter, a small × and two small round arrows: beside the page from 640px, in a bottom bar (the thumb zone) on phones. Arrow keys, Home / End and a sideways swipe move; Escape, × and a tap on the backdrop close (the backdrop is the dark area around the page, not the chrome rows; it closes on the click that ends the tap, so that click can never fall through to the page underneath, and a drag never closes). A page turned 90° is centred whole in the same space. The neighbouring pages are drawn ahead so moving is instant; the page change is at most a 140ms fade (none under reduced motion).
3. **No decoration.** No waves, bands, badges, illustrations, grab handles that do nothing, or coloured header strips. Above the content there is only the title, the counter and the close button.
4. **Control size caps.** Action buttons in a dialog are 15px, about 40px tall (never over **48px**), as wide as their label, at the end of the row; they wrap on a narrow phone. Icon buttons are 34–44px. No full-width button rows on desktop.
5. **Focus.** `:focus-visible` only, so a pointer click never shows a ring. In a white dialog the ring is 2px berry (`brand`), 2px away; on the viewer's dark scrim it is 2px pale pink (`brand-tint`). Fields keep their own focus edge. A dialog opens with focus on its content (the field, the first choice), not on ×.
6. **Escape closes every dialog** (the native `cancel` event goes through `onClose`); the default modal ignores backdrop clicks so a stray click can't skip a step, the viewer closes on one.
7. **Component-local CSS.** The modal and sheet surfaces and chrome live in `components/ui/dialog.css`, imported by the screens that open them (tool routes and the editor, not the home page), the viewer in `components/tool-flow/page-preview.css` (the lazy preview chunk), page trays, tiles (PT-1) and the drawn checkbox in `components/tool-flow/tool-flow.css`, the progress bar in `components/ui/progress.css` and the tool-page guide in `components/seo/tool-guide.css` (both in the `components` layer, tool routes only); none of it is in `globals.css`.

Enforced in CI by `apps/web/e2e/ui/modals.spec.ts` at 390x844 and 1280x720: the preview's fill ratio and sharpness, a backdrop tap that closes without a click reaching the page underneath, drags that don't close, a 90° page centred and whole, action buttons ≤ 48px and (desktop) footer buttons as wide as their label, nothing above the content but title, counter and close (and no background image on the modal), no ring after a pointer click and an on-theme ring after Tab, and Escape closing it; for the preview, the password dialog, the leave guard, the page picker, Move to position and the editor's Sign dialog. Units: `components/tool-flow/preview-fit.test.ts` (fit, keys, swipe, render ratio).

Sejda, for reference (2026-11-24, Delete pages "Enlarge", 1280x720 and 390x844): the enlarged page sits on a 60% black backdrop with only a × top right; it is fitted to the width (1000px wide at 1280, so it runs below the fold and the backdrop scrolls; 351px of 390 on a phone), has no counter, no previous / next and no arrow keys; Escape closes it. We keep its bare, page-first look, fit the height so the whole page is on screen, and add the counter, arrows, keys and swipe. Screenshots: `/mnt/project-files/designs/modal-redesign/sejda-*`.

## Scrolling

Owner, 2026-11-24 (screen recording of Merge's options box scrolling inside the page with a sideways bar): "the side box … has a smaller one inside it, that needs to be better", and no horizontal scroller. Generalised for every screen:

### Rules

1. **One scroller per surface: the page.** A card, panel, dock, list or form never scrolls inside itself. If it is taller than the screen, it grows and the page scrolls. Its primary action stays in view with `position: sticky` (bottom: 0, a soft fade above it), never by capping the panel's height.
2. **Only these regions may scroll on their own**, each marked with `data-ip-scroll`:
   - `pages`: a tool's work area from 1024px (the pages grid; the editor's canvas), so its tools row and the top row stay put. Slim BerryPDF bar, shown only on overflow. Below 1024px the page scrolls.
   - `rail`: the editor's page strip (its thumbnails and objects), from 1024px. A sibling of the work area, never inside it.
   - `overlay`: the body of a dialog, sheet, menu, popover (including More options) or toast stack. It is its own layer, so its body is the scroller and the `<dialog>` element itself never scrolls. A dialog with a long list (the page picker) caps the list and lets the rest of the dialog fit.
   - `chips`: a row of chips that swipes sideways below 1024px (no bar, an edge fade says there is more) and wraps from 1024px.
3. **No scroller inside a scroller.** Two regions may sit side by side (canvas + rail), never one inside the other.
4. **Nothing scrolls sideways.** Not the page, not a panel, not a dialog, at any width. Content wraps, truncates with a tooltip, or stacks (a data table stacks its rows on phones, `.ip-stack-table`). Every registered vertical region clips x (`overflow-x: clip`, in `globals.css`), so a sub-pixel overhang (a switch at the edge, a rounding error) can never summon a sideways bar. Only `chips` scroll sideways.
5. **A region contains what it holds.** Registered regions are `position: relative`, so an absolutely placed child (an `sr-only` note, a popover) can't spill out and make the region's parent scroll too.
6. **Toolbars fit their row.** A one-row toolbar (view, sort, size, add) must fit 768px and 1024px; tighten gaps, shorten tracks or fold into a menu, never widen the page.

### Sticky surfaces

A surface that pins (the site header, the home search bar, a tool's top row on the page's grid paper, a tools row, the dock's primary) uses `position: sticky` and never jumps when it pins; the one size change is the home search field, which grows a little when pinned (owner, 2026-11-24; see "Sticky search and filter bars"). It matches the page: the header is the glass pill; everything else pinned is either transparent (the home search bar) or the same surface as the panel it belongs to (the dock's primary on white, the tools row on cream). No extra boxes or shadows appear only because something is stuck.

### Enforced in CI

- `apps/web/src/lib/ui/scroll-rules.test.ts` (unit, every PR): any TSX element whose classes make it scroll (`overflow-auto`, `lg:overflow-y-auto`, …) must carry `data-ip-scroll="pages | rail | overlay | chips"`; any CSS rule that sets `overflow` to auto/scroll must say its kind in an `/* ip-scroll: <kind> */` comment.
- `apps/web/e2e/ui/scroll-rules.spec.ts` (e2e): on the home, info, coming-soon and editor pages and on every usable tool (empty, loaded, pages view, options sheet), at 375x667, 390x664, 768x1024, 1024x768, 1280x632, 1366x657, 1440x789 and 1920x969: no sideways page scroll, nothing scrolls without a registered kind, no registered region inside another scroller, nothing but chips scrolls sideways, and chips don't scroll from 1024px.
- `apps/web/e2e/ui/viewport-fit.spec.ts`: the primary stays on screen on load and after scrolling a tall panel to its end.

### Sejda, for reference (2026-11-24, 1366x657 and 390x664)

Sejda's tool pages have no inner scrollers at all: the page is the only scroller (0 scrolling elements measured on Merge and Rotate, empty and loaded). The empty state shows only the upload button; once a file is in, a full-width bar fixed to the bottom holds the primary and a "More options" button. We keep our options visible before upload (one less click) and match the rest: one scroller, primary pinned. Screenshots: `/mnt/project-files/designs/scroll-rules/sejda-*`.

## Sticky search and filter bars

**Name:** a *sticky* element (CSS `position: sticky`), on a search box usually called a "sticky search bar" or "sticky filter bar". Owner, 2026-11-24: production sites do this and so do we.

**Behaviour:** the bar sits in its normal place; as you scroll down it reaches the header and stays pinned right under it while the list scrolls; scrolling back up, it drops back into its place when its turn comes. **Only the search pins** (owner, 2026-11-24): filters and jump chips sit below it and scroll away with the content. Pinned, the field grows a little (home: 480 to 540 px, from 768 px wide, 200 ms ease-out, none under reduced motion) and stays centred. It is **fully transparent**, pinned or not (owner, 2026-11-24): no ground, blur, border or shadow, so it never reads as a box sitting on the grid paper, and the strip beside the field lets clicks through (`pointer-events: none` on the strip, `auto` on the field).

**Rules (UX designer and UI engineer):**
1. Any long list or grid the user searches (the catalogue, the tools menu, file lists, future history/batch lists) keeps its search in a sticky bar. Filters and jump chips don't pin. Short lists (one screen) don't need one.
2. `sticky top-(--ip-header-h)` under the sticky site header; never `position: fixed` (fixed leaves a hole and needs JS).
3. The search is centred on its own row. On the home page the filter sits right of it from 1024 px and leads the chip row below that (short visible label on phones, accessible name unchanged). Keep the spec's focus order (search, filter, chips). Everything but the search (filter, chips, headings, counts, recent strip) scrolls away.
4. Stuck state comes from a 1px sentinel directly above the bar (any top margin goes on the sentinel, so stuck turns on exactly when the bar pins) and an IntersectionObserver (`data-stuck`), no scroll listeners. The bar's height goes to `--ip-catbar-h` and in-page anchors use `scroll-mt-[calc(var(--ip-header-h)+var(--ip-catbar-h,0px)+16px)]`, so a jump lands below the pinned bar, not under it.
5. The pinned field is fully usable (typing, Escape, `/` shortcut) and nothing covers it; forced colours get a plain Canvas ground (system colours can't be trusted to keep the list readable behind a transparent bar).
6. Tested by `apps/web/e2e/ui/sticky-search.spec.ts` (pins under the header, stuck state, usable while pinned, returns on the way up, jumps land below it, only the search pins, centred and wider when pinned, clicks pass beside it). Copy that pattern for new sticky bars.

## Motion

The full spec, with tokens, engine, rules, the interaction catalogue, guards and the Sejda comparison, is **[`motion.md`](motion.md)** (2026-11-24). Where this section, the owner's motion pass above or BerryPDF's bundle `motion.md` disagree with it, `motion.md` wins. In short:

- **Engine.** GSAP (core + Flip, about 38 kB gzip) behind `apps/web/src/lib/motion`. It is lazy-loaded on first intent or idle and never in any route's first load. Reduced motion is handled through `gsap.matchMedia()`. Licence: GSAP Standard "No Charge" License, an exception to CLAUDE.md rule 3, with a **pre-premium licence check** before any paid tier. CSS keeps first paint (hero, titles, tile rise, drop card) and every hover, press and focus transition.
- **Tokens.** `--motion-micro` 120ms, `--motion-quick` 200ms, `--motion-base` 320ms, stagger 24ms capped at 240ms, 400ms hard cap. Easings `--ease-out` (enter), `--ease-in` (exit), `--ease-move` (FLIP), and `--ease-pop` only for the two success ticks. Distances: 8px rise, 4px nudge, 32px sheets, scale 0.96–0.98.
- **Rules.** Transform and opacity only (layout changes use FLIP). Interruptible. Never delays or blocks the main action. Zero CLS. Exits for every menu, overlay, dialog, sheet and toast. No ambient loops on tool pages. Floating berries stop within 5s (WCAG 2.2.2). No overshoot on core flows.
- **BerryPDF values kept.** Hovers 0.2s; focus 0.15s; button lift 0.12s (−1px) and press 40ms; card lift 3px 0.2s; icon disc fill + 8° tip 0.2s; logo 14° + 1.1 0.3s; checkbox and icon button press to about 0.9 in 0.12s; switch 0.3s; berry loader 2.6s; jam seeds 2.4s.
- **BerryPDF values changed.** The modal is 320ms with no overshoot (was 0.3s with overshoot), and gets an exit. The alert is 200ms (was 0.9s with a bounce). The jam fill uses `scaleX` (was `width` 0.5s). The tool title no longer animates `font-size`. The drop-card breathe becomes pseudo-element opacity (was `box-shadow`). Thumbnails fade in 200ms (was 300ms).
- **Reduced motion.** Opacity only at 120ms, or instant. The busy indicator still pulses (F1 U-4).

## Strict CSP

No style attribute, `<style>` element or inline handler in server HTML (the build's `csp-manifest` check enforces it). The previews' inline styles became classes: the floaties' `--x/--y/--s/--r/--d/--amp/--delay` are nth-child rules in `globals.css`, the loader and sprite are JSX with classes, the jam fill width and other runtime sizes are set after hydration through the CSSOM. Decoration is inline SVG (`<use>` of the same-document sprite) or CSS `data:` images, which `img-src 'self' blob: data:` allows. Nothing loads from another origin.

## Dark mode

**Not shipped.** BerryPDF defines none yet ("not yet defined"), so the product is light only: `color-scheme: light`, and with the OS in dark mode the grid-paper ground stays (asserted by `e2e/f2/axe.spec.ts`, which also runs axe with `colorScheme: "dark"`).

## Deviations from BerryPDF

Each is forced by WCAG 2.1 AA (text 4.5:1, large text 3:1, non-text UI 3:1) or by an F1/F2 acceptance criterion. Contrast measured with the WCAG formula; the grid paper is measured at its pinkest point (a grid line, #fceeef).

| # | Where | BerryPDF | Measured | Ours | Measured |
|---|---|---|---|---|---|
| 1 | Berry button hover | `filter: brightness(1.06)` | white 4.31:1 | `brightness(1.03)` | 4.53:1 |
| 2 | Field, checkbox, switch-off and range edges (1.4.11) | #ecd5d9 / #e2b9c1 / #e6d3d6 | 1.39 / 1.76 / 1.43:1 | #a2848a (the checkbox pink, darkened) | 3.39:1 on surface, 3.02:1 on milk |
| 3 | Field placeholder | #a8959a | 2.83:1 | `muted` | 5.45:1 |
| 4 | Category eyebrows (15px 600), on grid paper | `cat-*` | gooseberry 2.33, cloudberry 2.19, huckleberry 3.94 (on a grid line) | those three darkened to 4.5:1 (table above); discs and icons keep the full colour; the other five are unchanged | 4.85–4.92:1 |
| 5 | Prose links | bold berry, no underline | berry vs prose text 1.25:1 (1.4.1) | also underlined (2px, pale berry; full berry on hover) | – |
| 6 | Header | "no bar or border" (Header README) and not sticky | – | white bar + sand line (pages.md, bundle polish), sticky for F2 AC-32/AC-38 | – |
| 7 | Small busy indicator under reduced motion | still berry | – | still berry that pulses (F1 U-4) | – |
| 8 | Hero subtitle | README: `brand-bright` | 3.41:1 (fails at 18px on phones) | `brand-strong`, as the bundle's `.mp-hero h2` | 6.01:1 |
| 9 | Page thumbnails (owner, 2026-11-26) | PagePreview: the page in a square on a pink tray, 16px padding, 2.5px ring | page 57–64% of the tile's width | [Page tiles](#page-tiles): no tray, 4px edge, page-shaped box, outline for state | page ≥ 90% (93–95% measured) |

Not deviations, recorded for clarity: white on `brand` measures **4.78:1** (BerryPDF says "about 4.8:1": confirmed, passes AA for the 17px button label); the selected ChoiceTile label `brand-strong` on `brand-tint` is 6.03:1, so BerryPDF's berry text is kept.

## Measured contrast (light)

| Pair | Ratio |
|---|---|
| White on `brand` / hover fill (×1.03) | 4.78 / 4.53 |
| `ink` on grid line / sand / milk | 12.01 / 11.15 / 12.09 |
| `ink-black` on surface | 16.34 |
| `muted` on surface / grid line / cream / milk / band / brand-tint / canvas | 5.45 / 4.83 / 5.19 / 4.87 / 4.97 / 4.85 / 4.76 |
| `brand-strong` on surface / grid line / brand-tint / pink hover / cream / milk / sand | 6.78 / 6.01 / 6.03 / 5.35 / 6.45 / 6.05 / 5.58 |
| White on `brand-strong` (pill) / `leaf` (tick) / `danger` | 6.78 / 5.33 / 7.89 |
| Prose #5b484c on surface / grid line | 8.48 / 7.52 |
| Alert success / danger / info text | 6.92 / 8.21 / 7.69 |
| Alert close at 70% (success / danger / info), non-text | 3.51 / 4.26 / 3.79 |
| Editing tool #3147b8 on white / hover; active `tool-active-ink` on `tool-active-bg` | 7.71 / 6.98; 8.80 |
| Footer: ink links / berry headings / muted, on cream | 12.88 / 6.45 / 5.19 |
| Danger text on surface | 7.89 |
| Focus `link` on surface / grid line / milk / sand / tray (non-text) | 5.15 / 4.56 / 4.60 / 4.24 / 4.58 |
| Field / checkbox / switch-off edge #a2848a on surface / milk / brand-tint (non-text) | 3.39 / 3.02 / 3.01 |
| `brand` as switch-on track and focused field edge (on surface); selected tray ring and tile edge (on brand-tint); jam fill (on cream) | 4.78; 4.25; 4.54 |

Rules: berry text is always `brand-strong`; `brand-bright`, `subtle` and the bundle's pale pinks are never used for text; colour is never the only cue for state (selected tiles get a tick badge, pages in scope a ring and a tick, errors an icon and words).

## Forced colors

Shadows and backgrounds are dropped in Windows High Contrast, so controls whose edge is a shadow (`.ip-edge`) get a 1px `ButtonText` border; the selected ChoiceTile (`.ip-seg-checked`, edges are inset shadows) gets a 2px `Highlight` border so its focus outline stays free; the switch track gets a `ButtonText` border and thumb; trays and page tiles in scope get a `Highlight` outline; decorative floaties, stickers and the vine are hidden. Covered by `e2e/ui/forced-colors.spec.ts`.
