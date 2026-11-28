/**
 * What the service worker (scripts/sw/sw.template.js) does with each request. Pure, so it is unit
 * tested (scripts/sw/policy.test.mjs) and inlined into public/sw.js at build by scripts/sw/build.mjs.
 *
 * - "page": a same-origin document navigation. Served from the page cache at once when there is a
 *   copy (repeat visits paint without waiting for the network or a Cloud Run cold start) and
 *   refreshed in the background; fetched and kept when there is none; the offline page when the
 *   network is gone and nothing was kept.
 * - "static": a content-addressed file that never changes at its address (Next's hashed chunks,
 *   CSS and fonts, the editor engine under its hash, the versioned text recogniser, the font
 *   library's hashed files). Cache first: a second visit reads them from disk even after the HTTP
 *   cache let them go, and a tool used once keeps working offline.
 * - null: everything else goes to the network untouched (API calls, the cloud windows and their
 *   providers, RSC requests, test fixtures, other origins, anything not GET).
 *
 * The user's own files never pass through here: tools read them from the device in the page.
 */

/** Never changes at its address. */
export const STATIC_PATH = /^\/(?:_next\/static\/|engine\/[0-9a-f]{16}\/|ocr\/|fonts\/lib\/(?:index|families|fonts)\/)/;

/** Pages the worker leaves alone: server routes, the cloud sign-in windows, test-only routes. */
export const BYPASS_PATH = /^\/(?:api|cloud|cloud-mock|test-fixtures|_next)(?:\/|$)/;

/**
 * @param {{ url: string, method: string, mode: string, headers: { get(name: string): string | null } }} request
 * @param {string} origin the worker's own origin
 * @returns {"page" | "static" | null}
 */
export function routeOf(request, origin) {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  if (url.origin !== origin) return null;
  // Ranged reads (media) and React Server Component fetches (client navigations) stay on the network.
  if (request.headers.get("range") || request.headers.get("rsc") || url.searchParams.has("_rsc")) return null;
  if (request.mode === "navigate") return BYPASS_PATH.test(url.pathname) ? null : "page";
  return STATIC_PATH.test(url.pathname) ? "static" : null;
}

/** The page cache's key for a navigation: the path alone. Null when the address carries a query (not kept). */
export function pageKey(url) {
  const u = new URL(url);
  return u.search ? null : u.origin + u.pathname;
}

/**
 * Whether a network answer may be kept: a plain 200 from our own origin that was not redirected,
 * and for pages an HTML document the server did not mark no-store.
 * @param {{ ok: boolean, status: number, type: string, redirected: boolean, headers: { get(name: string): string | null } }} res
 * @param {"page" | "static"} kind
 */
export function keepable(res, kind) {
  if (!res || !res.ok || res.status !== 200 || res.type !== "basic" || res.redirected) return false;
  if (/\bno-store\b/i.test(res.headers.get("cache-control") ?? "")) return false;
  if (kind === "page") return /^text\/html\b/i.test(res.headers.get("content-type") ?? "");
  return true;
}

/** Same-origin file paths a page's HTML loads (scripts, styles, fonts), to keep with the page. */
export function assetPaths(html) {
  const out = new Set();
  for (const m of html.matchAll(/(?:src|href)="(\/_next\/static\/[^"?#]+)"/g)) out.add(m[1]);
  return [...out];
}

/** At most this many static files are kept; the oldest go first. */
export const STATIC_LIMIT = 600;
