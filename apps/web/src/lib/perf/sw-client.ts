/**
 * Same-origin paths (no query) among the URLs a page loaded, for the service worker's first-visit
 * keep (components/site/ServiceWorker.tsx). The worker itself keeps only content-addressed files
 * (scripts/sw/policy.mjs STATIC_PATH), so this only trims what is sent.
 */
export function swFilePaths(urls: readonly string[], origin: string): string[] {
  const out = new Set<string>();
  for (const raw of urls) {
    try {
      const u = new URL(raw);
      if (u.origin === origin && !u.search) out.add(u.pathname);
    } catch {
      /* not a URL */
    }
  }
  return [...out];
}
