"use client";
/**
 * The page changes the moment an in-app link is clicked. Next keeps the old page on screen until the
 * next one's code and content are in (tool cards and menus don't prefetch, so 50 cards don't fetch 50
 * pages), which on a slow link reads as an ignored click. A route-level loading.tsx would not do:
 * it shows at once only for a page fetched ahead, and it wraps every page in a boundary that hydrates
 * after the header, so typing into the page right after load could be lost.
 *
 * So, 80 ms after such a click (a page that lands sooner never flashes; 500 ms for a page whose
 * content was fetched ahead and has arrived, lib/perf/fetched-ahead.ts), the old page hides and the
 * next one's skeleton takes its place: ToolSkeleton (the tool's own empty state in its busy look,
 * the same frame as the real page, so the swap does not move anything) or PageBlank. It goes in the
 * same render the address changes, as the real page arrives. The progress bar (NavProgress) runs
 * meanwhile and ends when the real page lands.
 *
 * Leaves alone clicks the leave guard holds, other tabs and windows, downloads and other sites
 * (inAppHref), and pages under server routes. A navigation that never lands gives the old page back
 * after 20 s; a page restored from the back-forward cache shows as it was.
 */
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { inAppHref } from "@/lib/perf/nav-links";
import { fetchedAhead, PENDING_DELAY_MS } from "@/lib/perf/fetched-ahead";
import { holdNav } from "@/lib/perf/nav-progress";
import { PageBlank } from "../tool-flow/PageBlank";
import { loadedSkeleton, primeSkeleton } from "../tool-flow/skeleton-loader";

const BYPASS = /^\/(?:api|cloud|cloud-mock|test-fixtures|_next)(?:\/|$)/;

type Pending = { from: string; to: string };

export function PendingPage() {
  const path = usePathname();
  const [pending, setPending] = useState<Pending | null>(null);
  // Re-renders once ToolSkeleton arrives, for a click that beat its fetch (PageBlank meanwhile).
  const [, setSkeletonIn] = useState(false);
  // Shown only while the address is still the old page's: the render that moves it drops the skeleton.
  const showing = pending !== null && pending.from === path;

  useEffect(() => {
    let wait = 0;
    let giveUp = 0;
    const onClick = (e: MouseEvent) => {
      const url = inAppHref(e, new URL(location.href));
      if (!url) return;
      // From the first in-app click on, pages swap in place: their titles don't rise in (globals.css).
      document.documentElement.dataset.ipNav = "";
      if (BYPASS.test(url.pathname)) return;
      const from = location.pathname;
      if (!loadedSkeleton()) void primeSkeleton().then(() => setSkeletonIn(true));
      window.clearTimeout(wait);
      window.clearTimeout(giveUp);
      wait = window.setTimeout(() => {
        if (location.pathname === from) setPending({ from, to: url.pathname });
      }, fetchedAhead.has(url.pathname) ? PENDING_DELAY_MS.fetched : PENDING_DELAY_MS.onTheWay);
      giveUp = window.setTimeout(() => setPending(null), 20_000);
    };
    const onShow = (e: PageTransitionEvent) => e.persisted && setPending(null);
    // Bubble phase on window, like the progress bar: after next/link took the click, never one the leave guard stopped.
    window.addEventListener("click", onClick);
    window.addEventListener("pageshow", onShow);
    return () => {
      window.removeEventListener("click", onClick);
      window.removeEventListener("pageshow", onShow);
      window.clearTimeout(wait);
      window.clearTimeout(giveUp);
    };
  }, []);

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!showing) {
      delete root.dataset.ipPending;
      return;
    }
    root.dataset.ipPending = "";
    // Instant: the home page scrolls smoothly for its own anchors (globals.css).
    window.scrollTo({ top: 0, behavior: "instant" });
    // The progress bar waits for the real page (lib/perf/nav-progress.ts); released a task later, after
    // the address change has reached the bar.
    const release = holdNav();
    return () => void window.setTimeout(release, 0);
  }, [showing]);

  useEffect(() => {
    if (pending && !showing) setPending(null);
  }, [pending, showing]);

  if (!showing) return null;
  const host = document.querySelector("[data-ip-page]");
  if (!host) return null;
  const Skeleton = loadedSkeleton();
  return createPortal(<div data-ip-pending-view="" className="contents">{Skeleton ? <Skeleton path={pending.to} /> : <PageBlank />}</div>, host);
}
