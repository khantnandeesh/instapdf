# SEO strategy

Goal: when anyone searches for a PDF task, in any language, BerryPDF is the first result they trust. We build the foundations into every tool as it ships (not at the end), then add languages, comparison pages and content at launch. The plan for keywords and content is in [keyword-plan.md](keyword-plan.md).

## 1. Competitor teardown (measured 2026-11-23)

Method: fetched the home page and five tool pages (merge, compress, PDF to Word, JPG to PDF, editor) of each site plus their robots.txt and sitemap, parsed the HTML, and loaded each merge page in headless Chromium as a Pixel 7 (lab numbers, one run, US cloud region). Adobe answers bots with 403, so it is not measured. Raw data: `docs/seo/teardown-2026-11-23.json`.

| | Sejda | iLovePDF | Smallpdf | PDF24 | BerryPDF (staging) |
|---|---|---|---|---|---|
| Tool URL | `/merge-pdf` | `/merge_pdf` (underscores) | `/merge-pdf` | `/en/merge-pdf` | `/merge-pdf` |
| Languages in sitemap | 29 | locales exist, **no hreflang anywhere** | 25 | 44 | en (scaffold ready) |
| Translated slugs | no (`/de/merge-pdf`) | no | **yes** (`/es/unir-pdf`, `/de/pdfs-zusammenfuegen`) | no | planned (yes) |
| hreflang | in HTML + sitemap | none | sitemap only | sitemap only | HTML + sitemap |
| Sitemap URLs | 1,396 | 1,415 | 5,248 | 5,633 | indexable pages only |
| Title (merge) | "Merge PDF Files Online" (22) | "Merge PDF files online. Free service to merge PDF" (49) | "Merge PDF: Combine PDF Files with Free PDF Combiner" (51) | "Merge PDF - 100% free & online - PDF24" (38) | "Merge PDF: Combine PDF Files Free \| BerryPDF" (44) |
| Descriptions | 39–183 chars, one is 39 | 103–168 | 114–144 | 116–158, "✓" lists | 110–160, tested |
| Structured data | **none** | **none** | WebApplication, SoftwareApplication, HowTo, FAQPage, BreadcrumbList, AggregateRating, Organization | WebApplication, AggregateRating, Organization | WebApplication, BreadcrumbList, HowTo, FAQPage, Organization, WebSite |
| h1 per tool page | 2–6 | 1 | 1 | 1 | 1 (tested) |
| h2 quality | limit/error messages render as h2s | 1 tagline | how-to, FAQ, features, blog | how-to, FAQ, reviews, related | how-to, FAQ, related |
| Words on tool page | 2,000–3,900 | 340–440 | 940–1,360 | 840–1,260 | ~350 below the fold |
| FAQ in `<details>` | no | no | yes (6–10) | no | yes |
| Third-party hosts | 0 | 16 | 11 | 9 | 0 |
| Mobile lab: TTFB / LCP | 763 / 1,496 ms | 240 / 664 ms | 192 / 384 ms | 186 / 508 ms | **159 / 440 ms warm, 3,493 ms TTFB cold** |
| Page weight / JS | 348 KB / 2 KB | 979 / 573 KB | 1,150 KB | 674 / 352 KB | 212 / 139 KB |
| robots.txt | `Crawl-delay: 10`, blog sitemap | `Disallow: /upload/` | sitemap | sitemap | sitemap, staging blocked |

What each does well, and the gap we take:

- **Sejda** wins on long, real how-to guides and 29 languages. Gaps: zero structured data, very short titles that skip "free" and "online", several `h1`s per page, and its free-tier limit messages sit in the HTML as `h2` headings on every tool page. Its free tier is capped (3 tasks an hour, 50 pages, 50 MB), which our "no limits on browser tools" answers directly.
- **iLovePDF** wins on brand and speed of the first paint. Gaps: no hreflang at all, so Google has to guess which language page to show; thin tool pages (one `h2`, ~350 words); underscore URLs; heavy third-party script.
- **Smallpdf** is the SEO benchmark: translated slugs, the full schema set, FAQ in `<details>`, blog posts linked from tools, and **format long-tail pages** (`heic-to-pdf`, `webp-to-pdf`, `tiff-to-pdf`, `pdf-annotator`, `pdf-form-filler`) that each target their own query with the same engine. Gaps: 1.1 MB pages with 40 scripts, ratings markup, hreflang only in the sitemap.
- **PDF24** has the most languages (44, including Bengali and Hindi) and the most URLs. Gaps: one template title for every tool ("- 100% free & online - PDF24"), reviews widget and desktop-app upsell as `h2`s, and no HowTo/FAQ markup.
- **Nobody can prove privacy.** All four upload files. Our tools run in the browser and the CSP blocks uploads, so "nothing is uploaded" is a claim only we can make, in titles, descriptions, FAQ and comparison pages.

## 2. What we build (and where it lives)

| Area | Rule | Code |
|---|---|---|
| URLs | One page per task, keyword-first slug with hyphens (`/jpg-to-pdf`, `/delete-pdf-pages`, `/sign-pdf`), English at the root, other languages under `/<locale>/<translated-slug>`. Slugs never change after launch; if they must, 308 redirect. | `src/tools/registry.ts` |
| Titles and descriptions | Primary keyword first, ≤ 60 characters with " \| BerryPDF", descriptions 110–160 with the keyword in the first sentence; unique; no competitor names; "nothing is uploaded" only on browser tools. | `src/tools/seo.ts`, tested in `seo.test.ts` |
| Metadata | Everything goes through `pageMetadata` / `toolMetadata`: canonical, hreflang, Open Graph, X card, robots. | `src/lib/seo/metadata.ts` |
| Indexing | Only the canonical host is indexable. Staging and raw Cloud Run URLs get `X-Robots-Tag: noindex` and a disallow-all robots.txt. Coming-soon tools and placeholders are `noindex` and stay out of the sitemap until they work. | `src/lib/seo/site.ts`, `src/middleware.ts`, `src/app/robots.ts` |
| Sitemap | Exactly the indexable pages, with hreflang alternates. No fake `lastmod`. | `src/app/sitemap.ts`, `src/lib/seo/routes.ts` |
| Structured data | Home: Organization + WebSite. Tools: WebApplication (free offer), BreadcrumbList, HowTo, FAQPage, all matching visible text. *(26 Nov 2026: Google no longer shows HowTo or FAQ rich results. We keep that markup because it matches visible text and helps Google understand the page, but we only expect rich results for WebApplication and BreadcrumbList.)* **Never** AggregateRating or Review without real on-page user reviews: that breaks Google's spam policies. | `src/lib/seo/jsonld.ts`, `src/components/seo/ToolSeo.tsx` |
| Social cards | 1200×630 PNG per tool, built once at build time, in BerryPDF style. `toolMetadata` names each tool's own card (an explicit site card would hide it; that bug shipped every tool with the site card until 28 Nov). | `src/lib/seo/og.tsx`, `src/app/**/opengraph-image.tsx` |
| Tool-page content | Below the tool only: breadcrumb, a 45–80 word lead and 4 features under a keyword heading, 3–5 how-to steps, 6–8 FAQ answers folded in `<details>`, related tools. At least 500 words (median ~575; 28 Nov). The tool fills the first screen (`.mp-toolstage`), so nothing is added above the fold. | `src/tools/seo.ts` (`seoContent`) |
| Variant pages | Same engine, own query, own preset (`/pdf-to-png`, `/pdf-to-tiff` open on their format). Own h1, metadata, card and guide; out of the catalogue; the parent's guide links to them and the breadcrumb runs Home › parent › variant. | `src/tools/variants.ts` |
| Trust pages | About, Help and Security are real, indexable pages (F21); `/licenses` is noindex and out of the sitemap (3 MB of notices, no search value). | `src/app/(info)/` |
| Languages | Scaffold now (English only, self-referencing hreflang + x-default). A locale ships only with human-reviewed translations of every indexable page; partially translated locales are not listed. | `src/lib/seo/i18n.ts` |
| Performance budgets | Per indexable page on a phone: ≤ 170 KB JS transferred, LCP ≤ 2.5 s, CLS ≤ 0.1 (lab, enforced in e2e); Lighthouse performance ≥ 90 mobile (evaluator). Zero third-party scripts. | `e2e/seo/seo.spec.ts` |
| Favicon and app | `logo.png` 512 px, `apple-touch-icon.png`, `manifest.webmanifest`. | `public/`, `src/app/manifest.ts` |

## 3. The minimal-text rule and SEO

The owner's rule is "only the text a task needs" on tool screens. Search engines rank pages that answer the query, which needs some text. We resolve it this way:

1. Nothing new above the fold or inside the tool flow. The `h1` stays the tool name, which is also the primary keyword.
2. The guide sits below the tool, starts after the first screen on every device (tested), and keeps FAQ answers folded. Google indexes content in `<details>` normally.
3. Metadata and structured data carry the rest; they are invisible on the page.

**Tension to flag:** the guide was ~300 words against Sejda's 2,000+ and Smallpdf's ~1,100–1,300 (re-measured 28 Nov for compress, merge, OCR, rotate, watermark). It is now ~575 words of guide, ~750 on the page, all below the fold. For head terms like "merge pdf" we may still need more (a comparison table, tips). We will measure in Search Console after launch and add depth where a page stalls on page 2.

## 4. Risks and owner decisions

- **Domain (owner):** canonical URLs use `https://www.berrypdf.com` as a placeholder (`SITE_ORIGIN` in `src/lib/seo/site.ts`, or the `NEXT_PUBLIC_SITE_ORIGIN` build variable). Nothing is indexable until the real domain is set and live. Every week without it delays ranking.

## 5. AI search (owner, 28 Nov: much traffic now arrives through AI assistants)

Assistants (ChatGPT search, Claude, Perplexity, Gemini, Copilot) answer from pages they can fetch and quote. What we do:

| Area | Rule | Code |
|---|---|---|
| Crawlers | robots.txt on prod names the AI search and assistant crawlers (GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-SearchBot, PerplexityBot, Google-Extended, Applebot-Extended and others) with the same allow as everyone. | `src/app/robots.ts` |
| llms.txt | `/llms.txt` (site summary, quotable facts: price, privacy, limits, devices; every indexable page by category; what is *not* available yet) and `/llms-full.txt` (every tool's lead, features, steps and FAQ). Built from the page sources, so they can't disagree with the pages. | `src/lib/seo/llms.ts` |
| Readable without JS | Every page is prerendered; the guide, FAQ answers (in `<details>`) and structured data are in the server HTML. | e2e/seo |
| Answer-first copy | Each guide opens with a 45–80 word answer to "what does this do and when do I need it"; FAQ answers are 1–3 sentences that stand alone. | `src/tools/seo.ts` |
| One entity | The same site description in Organization, WebSite and llms.txt (`SITE_DESCRIPTION`). | `src/lib/seo/jsonld.ts` |
| Bing | ChatGPT search and Copilot draw on Bing's index: verify Bing Webmaster Tools at go-live and add IndexNow pings from the deploy (needs the domain). | step 4 below |
| Agents using the tools | Tools are real buttons, inputs and labelled controls (axe runs in CI), so browser agents can operate them. A public API or MCP server is a later premium extra. | – |

Next: comparison pages ("BerryPDF vs …", facts only, dated and sourced) and task guides, both quoted heavily by assistants.

## 6. Going live (once the domain is bought)

1. Change the one line in `src/lib/seo/site.ts` to the domain (for berrypdf.app: `https://berrypdf.app`, no `www`). Canonicals, hreflang, the sitemap, structured data and social cards follow it; on prod the other spelling (`www.` or not) 308-redirects to it (`canonicalHostRedirect`, tested).
2. Map the domain (and its `www` twin) to the prod Cloud Run service and point DNS at it (devops; Cloudflare DNS is free).
3. Tag a release; prod sets `SITE_INDEXABLE=1`, so robots.txt opens and `X-Robots-Tag: noindex` goes away on the canonical host only.
4. Verify Google Search Console and Bing Webmaster Tools (DNS TXT), submit `/sitemap.xml`, add an IndexNow key and ping on each prod deploy, and run the Rich Results Test on 3 tool pages.
5. Put the legal details in (company, contact, dates): the privacy, terms, about, help and security pages still show the owner placeholders.
- **Cold starts:** scale-to-zero gives a 3.5 s first byte after idle. Googlebot sees that as a slow site. Fix in Q3: serve the static pages from Cloud CDN / a cached load balancer (pages are all prerendered), not min-instances (budget rule).
- **Coming-soon pages are `noindex`.** They can't rank until the tool works. That is deliberate: 44 thin pages would drag the whole site down.
- **No fake ratings.** Competitors show stars from their own widgets. We can add a real "Was this helpful?" rating later and mark it up only once it is real.
- **Search Console and Bing Webmaster Tools** need the domain verified (DNS TXT record). Once the domain exists, devops verifies both and submits the sitemap.
