/**
 * Site identity for SEO (docs/seo/strategy.md).
 *
 * The same container image runs on staging and production (prod promotes the image staging
 * built), so the canonical origin is a build-time constant and indexing is a runtime switch
 * (see `isIndexable`). Staging, the raw Cloud Run URLs and previews all get
 * `X-Robots-Tag: noindex` and a robots.txt that disallows everything.
 *
 * SITE_ORIGIN is a placeholder until the owner's launch domain is live (docs/seo/strategy.md,
 * "Going live"). Changing the one line below is the only code change needed: canonicals, hreflang,
 * the sitemap, structured data, social cards and the www/apex redirect all follow it.
 */
export const SITE_NAME = "BerryPDF";

export const SITE_ORIGIN = (process.env.NEXT_PUBLIC_SITE_ORIGIN ?? "https://www.berrypdf.com").replace(/\/+$/, "");

export const SITE_HOST = new URL(SITE_ORIGIN).host;

/** Default social image size (Open Graph and X/Twitter large card). */
export const OG_SIZE = { width: 1200, height: 630 } as const;

/** Absolute URL for a site path ("/rotate-pdf" → "https://…/rotate-pdf"). The root has no trailing slash issue: "/" → origin + "/". */
export function absoluteUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return `${SITE_ORIGIN}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * True when a response may be indexed. Two conditions, both required:
 * 1. `SITE_INDEXABLE=1` in the runtime environment. Only the prod Cloud Run service sets it
 *    (.github/workflows/deploy-prod.yml); staging runs the same image without it.
 * 2. The `Host` header is exactly the canonical host (or localhost, for local and CI checks).
 *    We never read `X-Forwarded-Host`: clients can set it, and a cache in front of prod
 *    could store a spoofed noindex for everyone.
 */
export function isIndexable(host: string | null | undefined, env: Record<string, string | undefined> = process.env): boolean {
  if (env.SITE_INDEXABLE !== "1" || !host) return false;
  const h = host.toLowerCase();
  return h === SITE_HOST || /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h);
}

/**
 * The canonical host to send a request to, when it came in on the other spelling of our domain
 * (`www.` added or dropped), on prod only; otherwise null. One host per page keeps every link
 * and signal on the canonical URL. Other hosts (staging, raw Cloud Run URLs) are left alone:
 * they are noindex already, and health checks use them.
 */
export function canonicalHostRedirect(host: string | null | undefined, env: Record<string, string | undefined> = process.env): string | null {
  if (env.SITE_INDEXABLE !== "1" || !host) return null;
  const h = host.toLowerCase().replace(/:\d+$/, "");
  const twin = SITE_HOST.startsWith("www.") ? SITE_HOST.slice(4) : `www.${SITE_HOST}`;
  return h === twin ? SITE_HOST : null;
}
