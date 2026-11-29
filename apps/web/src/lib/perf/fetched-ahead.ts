/**
 * Pages fetched ahead of a click (IntentPrefetch): their content and code are already here, so after
 * the click only the render is left, and the pending page (PendingPage) gives that render more time
 * before it shows the skeleton. Shown on a page that lands a moment later, the skeleton would only flicker.
 */
export const fetchedAhead = new Set<string>();

/** How long after an in-app click the skeleton waits for the page: a page still on its way, or one fetched ahead. */
export const PENDING_DELAY_MS = { onTheWay: 80, fetched: 500 } as const;
