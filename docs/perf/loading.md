# Loading on slow links

How BerryPDF stays fast and responsive on a slow phone connection, and what guards it. Measured on
28 Nov 2026 with Chrome's own throttling on a 390 px phone. Slow 4G is 150 ms, 1.6 Mbps down and a
4x slower CPU. 3G is 400 ms, 400 kbps and a 4x slower CPU. We ran the same profiles against the
reference product. The filmstrips are in `designs/perf-loading/`, in the project files.

## Where we stood

- **Cold loads already beat the reference.** On 3G our home page paints in 2.6 s and theirs in
  3.4 s. Our editor paints in 2.8 s and theirs in 4.3 s. On Slow 4G both sides land between 1.1
  and 1.5 s.
- **Repeat visits did not.** The reference paints a repeat visit in about 0.6 s. Ours took 0.8 to
  1.4 s, because every page went back to the server (and to a Cloud Run cold start).
- **A click looked ignored.** The tool cards don't prefetch, so after a click the old page stayed
  on screen until the server answered, up to a second or more on a slow link.
- **The picker was dead before hydration.** The drop card paints well before its code arrives. A
  tap in that window did nothing, and a dropped file opened in place of the page.

## After this change

These are local production builds with the same profiles. "Before" is staging today, which runs the
same code without this change. Times are milliseconds to the largest paint.

| | Before | After | Reference |
|---|---|---|---|
| Repeat visit, home, 3G | 972 (860 local) | **396** | 760 |
| Repeat visit, Merge, 3G | 960 (968 local) | **648** | 700 |
| Repeat visit, home, Slow 4G | 800 (632 local) | **368** | 504 |
| Cold load, home, 3G | 2,596 | 2,544 | 3,432 |
| Tap a tool card: the page changes (Slow 4G, normal CPU) | 1,240 | **140** | n/a |
| Tap a tool card: the page changes (Slow 4G, CPU 4x) | 1,500 | **300-530** | n/a |
| Tap a tool card: the tool is ready (Slow 4G, CPU 4x) | 1,800 | 1,150-1,650 | n/a |
| Read 20 files at once (rotate) | 1.3 s (spinners unstyled) | 2.1 s with styled spinners (5.5 s animated) | n/a |

The tool-ready time after a tap also drops because the local server answers faster than Cloud
Run. The filmstrip `designs/perf-loading/tool-click-before-after.png` shows the tap. Staging
(before) also lands the tool page scrolled under the header.

## What each piece does

| Piece | Where | What it does |
|---|---|---|
| Service worker | `apps/web/scripts/sw/` (policy, template, build), `components/site/ServiceWorker.tsx` | A page seen before paints from disk and refreshes in the background. Hashed files are cache first. A tool used once works offline, and any other page offline gets `/offline`. It never sees the user's files. |
| Release swap | same | Every build installs a new worker, which drops the last release's pages. A page shown from an old copy reloads once, and only if the visitor has not started yet. The worker knows its release's webpack runtime, and the page asks again whenever a new worker takes over, so the visit that is shown by the last release's worker still reloads. |
| Kill switch | `IP_SW=off` at build | Ships a worker that empties its caches and unregisters itself. The page also unregisters any worker it finds. On staging and prod: set the repository variable `IP_SW` to `off` and redeploy staging, then promote (`deploy-staging.yml` passes it to the image build). |
| Early pick | `components/site/EarlyIntakeScript.tsx`, `lib/perf/early-intake.ts`, `FilePicker`, `Button` `wake` | Before the code runs, the picker button opens the file dialog and keeps the files (picked or dropped). The button shows its busy berry, and the tool takes the files when it mounts. |
| Pending page | `components/site/PendingPage.tsx`, `tool-flow/ToolSkeleton.tsx`, `lib/perf/fetched-ahead.ts` | 80 ms after an in-app click (500 ms for a page whose content was fetched ahead and has arrived), the next page's skeleton replaces the old page: the tool's own empty state with a busy button, in the same frame as the real page, so the swap moves nothing. A click that lands sooner never shows it. We don't use a route-level `loading.tsx`: it shows only for prefetched pages, and its boundary delays the page's hydration behind the header's. |
| Progress bar | `components/site/NavProgress.tsx` | A 3 px line that shows after 150 ms, creeps toward 90 % and fills when the page lands. Under reduced motion it only fades. |
| Intent prefetch | `components/site/IntentPrefetch.tsx` | The first hover, touch or focus on an in-app link fetches that page. It is off with Data Saver or on 2g. |
| Font subset | `scripts/fonts/subset-fredoka.py`, `src/fonts/` | The display font is split into a preloaded Latin core and a rest file loaded by `unicode-range`. That takes 9 KB off the critical path. |
| Still loaders in grids | `Spinner` `still`, `berry-loader.css` | A grid of files or pages being read shows a still, pulsing berry on each, not twenty animated ones. Animated, they repainted every frame and made reading 20 files take 5.5 s instead of 2.1 s. |
| Landing in place | `#main` `scroll-margin-top` in `globals.css` | Next focuses the new page's `<main>` after a client navigation. Tool pages used to land 64 to 72 px under the sticky header. |

## Guards

- `scripts/critical-bytes.mjs` runs in the CI checks job. It adds up the HTML, the blocking CSS and
  the preloaded fonts of six key pages against a per-page budget.
- `scripts/first-load-budget.mjs` keeps its per-route JS budgets on both builds.
- `e2e/perf/slow-link.spec.ts` (`@serial`, phone profile) checks cold FCP ≤ 2.2 s, LCP ≤ 2.8 s and
  CLS ≤ 0.02 on Slow 4G.
- The rest of `e2e/perf/` covers the worker, early pick and the click. All of it runs on any app
  change.
- The e2e suite blocks service workers (`playwright.config.ts`). Only `service-worker.spec.ts`
  allows them.

## Rules for new work

- Keep per-tool CSS and copy in the tool's own files. The home page and the shared sheet are at
  their budgets.
- A new same-origin path that never changes at its address goes in `STATIC_PATH`
  (`scripts/sw/policy.mjs`). A server route goes in `BYPASS_PATH`.
- Anything shown before hydration has to be plain CSS from server HTML. The strict CSP allows no
  inline styles, and inline scripts need hashes (`scripts/csp-manifest.mjs` computes them).
- No paid CDN. Everything here costs ₹0 on GCP.
