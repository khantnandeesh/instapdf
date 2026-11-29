/**
 * Pages fetched ahead of a click whose content has arrived: after the click only
 * their code and render are left, so the pending page (PendingPage) gives them more time before it
 * shows the skeleton. Shown on a page that lands a moment later, the skeleton would only flicker.
 * A fetch still on its way does not count: the click that started it (a tap starts with a pointer
 * over the link) gets the skeleton as soon as any other.
 */
export const fetchedAhead = new Set<string>();

/** How long after an in-app click the skeleton waits for the page: a page still on its way, or one fetched ahead. */
export const PENDING_DELAY_MS = { onTheWay: 80, fetched: 500 } as const;

/**
 * Marks each page whose content has arrived: any fetch of it by the router (`?_rsc=`), whether ours
 * on intent (IntentPrefetch), the router's own for links in view (the header's), or a visit. Earlier
 * ones too (buffered): the router may have fetched a page before this code arrived.
 */
export function watchFetchedAhead(): () => void {
  if (typeof PerformanceObserver === "undefined") return () => {};
  const po = new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      const url = new URL(e.name, location.href);
      if (url.origin === location.origin && url.searchParams.has("_rsc")) fetchedAhead.add(url.pathname);
    }
  });
  po.observe({ type: "resource", buffered: true });
  return () => po.disconnect();
}
