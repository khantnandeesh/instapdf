/** Which link clicks navigate inside the app (the leave guard, the progress bar, the pending page). */
type LinkClick = Pick<MouseEvent, "target" | "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "defaultPrevented">;

/**
 * Same-origin link click that would leave this page (another path), or null.
 * Modified clicks (new tab or window), downloads and other targets are let through.
 */
export function leavingHref(e: LinkClick, here: URL): URL | null {
  return e.defaultPrevented ? null : inAppHref(e, here);
}

/**
 * The same, whether or not a handler already took the click (next/link prevents the default to
 * navigate in the app): what the navigation progress bar (components/site/NavProgress.tsx) waits on.
 */
export function inAppHref(e: LinkClick, here: URL): URL | null {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
  if (!(a instanceof HTMLAnchorElement) || a.hasAttribute("download")) return null;
  if (a.target && a.target !== "_self") return null;
  const url = new URL(a.href, here);
  if (url.origin !== here.origin || url.pathname === here.pathname) return null;
  return url;
}
