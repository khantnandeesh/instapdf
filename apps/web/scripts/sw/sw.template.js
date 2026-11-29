/*
 * BerryPDF service worker. Built into public/sw.js by scripts/sw/build.mjs (after `next build`); edit
 * this template and scripts/sw/policy.mjs, never the output. What it does and why: docs/perf/loading.md.
 *
 * Pages: shown from the page cache at once and refreshed in the background (repeat visits paint
 * without the network or a server cold start); when the refreshed copy differs (a new release), the
 * page is told so it can reload before the visitor starts. Hashed files: cache first. Offline: a page
 * seen before still opens and its tool still runs; any other page gets /offline.
 * It never sees the visitor's files: tools read those from the device inside the page.
 */
const VERSION = "__VERSION__";
const PAGES = "ip-pages-" + VERSION;
const STATIC = "ip-static-v1";
/** This release's webpack runtime: a page that loaded another one is from another release. */
const RUNTIME = "__RUNTIME__";
const OFFLINE = "/offline";

/*__POLICY__*/

/** Data Saver or a 2g link: keep only what the visitor loads anyway, fetch nothing extra. */
function frugal() {
  const c = self.navigator && self.navigator.connection;
  return !!c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || ""));
}

async function keepStatic(paths) {
  const cache = await caches.open(STATIC);
  await Promise.all(
    paths.map(async (p) => {
      try {
        if (await cache.match(p, { ignoreVary: true })) return;
        // Already in the HTTP cache after the page loaded it, so this is normally not a download.
        const res = await fetch(p);
        if (keepable(res, "static")) await cache.put(p, res);
      } catch {
        /* a file that cannot be kept now is kept the next time it loads */
      }
    }),
  );
  await trim(cache);
}

/** Fetches a page and keeps it with the files its HTML loads. */
async function keepPage(path) {
  const res = await fetch(path, { cache: "no-cache" });
  if (!keepable(res, "page")) return;
  const html = await res.clone().text();
  await (await caches.open(PAGES)).put(self.location.origin + path, res);
  await keepStatic(assetPaths(html));
}

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - STATIC_LIMIT; i++) await cache.delete(keys[i]);
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  // The offline page, so a first offline moment is never the browser's error page (not with Data Saver).
  event.waitUntil(frugal() ? Promise.resolve() : keepPage(OFFLINE).catch(() => {}));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Pages of an earlier release point at files the server no longer has: drop them.
      for (const key of await caches.keys()) if (key.startsWith("ip-pages-") && key !== PAGES) await caches.delete(key);
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => {});
      await self.clients.claim();
    })(),
  );
});

/** Pages whose background refresh came back different in this worker's life (a new release). */
const stale = new Set();

async function tellStale(clientId) {
  const client = clientId && (await self.clients.get(clientId));
  if (client) client.postMessage({ type: "ip:stale" });
}

async function page(event) {
  const req = event.request;
  const key = pageKey(req.url);
  const cache = await caches.open(PAGES);
  const kept = key ? await cache.match(key) : undefined;
  const network = Promise.resolve(event.preloadResponse).then((pre) => pre || fetch(req));
  if (kept) {
    const before = kept.clone();
    event.waitUntil(
      network
        .then(async (res) => {
          if (!keepable(res, "page")) return;
          const [now, was] = await Promise.all([res.clone().text(), before.text()]);
          await cache.put(key, res);
          if (now !== was) {
            stale.add(key);
            await tellStale(event.resultingClientId);
          }
        })
        .catch(() => {}),
    );
    return kept;
  }
  try {
    const res = await network;
    if (key && keepable(res, "page")) event.waitUntil(cache.put(key, res.clone()).catch(() => {}));
    return res;
  } catch (error) {
    const offline = await cache.match(self.location.origin + OFFLINE);
    if (offline) return offline;
    throw error;
  }
}

async function fromStatic(req) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (keepable(res, "static")) {
    const copy = res.clone();
    cache
      .put(req, copy)
      .then(() => trim(cache))
      .catch(() => {});
  }
  return res;
}

self.addEventListener("fetch", (event) => {
  const kind = routeOf(event.request, self.location.origin);
  if (kind === "page") event.respondWith(page(event));
  else if (kind === "static") event.respondWith(fromStatic(event.request));
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  // A page asks whether it is out of date: a newer copy of it arrived while it was loading, or it is
  // from another release (shown from an earlier worker's cache just before this worker took over, so
  // its lazy files' names are ones the server no longer has).
  if (data.type === "ip:check" && event.source) {
    // While a newer worker is on its way, it answers for the release (on controllerchange): this one
    // would take a page of the new release for an old one.
    const updating = !!(self.registration.installing || self.registration.waiting);
    const otherRelease = !updating && typeof data.runtime === "string" && data.runtime !== RUNTIME;
    if (otherRelease || stale.has(pageKey(data.url))) event.source.postMessage({ type: "ip:stale" });
  }
  // First visit (the page loaded before this worker ran): keep what it loaded, and the page itself.
  if (data.type === "ip:keep") {
    const paths = Array.isArray(data.paths) ? data.paths.filter((p) => typeof p === "string" && STATIC_PATH.test(p)) : [];
    const pagePath = typeof data.page === "string" && !BYPASS_PATH.test(data.page) && !frugal() ? data.page : null;
    event.waitUntil(Promise.all([keepStatic(paths), pagePath ? keepPage(pagePath).catch(() => {}) : null]));
  }
});
