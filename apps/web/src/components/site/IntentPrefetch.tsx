"use client";
/**
 * Fetches the next page ahead of the click: the first pointer over, touch on or keyboard focus of an
 * in-app link asks the router for that page (its content and, through it, its code), so the usual
 * 100-300 ms between pointing and clicking is spent loading. Links keep prefetch={false} (a page of 50
 * tool cards must not fetch 50 pages on sight); this fetches only what the visitor reaches for.
 * Not with Data Saver on or on 2g, and once per address.
 */
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { frugal } from "@/lib/perf/connection";
import { watchFetchedAhead } from "@/lib/perf/fetched-ahead";
import { linkHref, NOT_A_PAGE } from "@/lib/perf/nav-links";

export function IntentPrefetch() {
  const router = useRouter();
  useEffect(() => {
    if (frugal()) return;
    const done = new Set<string>([location.pathname]);
    const unwatch = watchFetchedAhead();
    const on = (e: Event) => {
      const url = linkHref(e.target, location);
      if (!url || done.has(url.pathname) || NOT_A_PAGE.test(url.pathname)) return;
      done.add(url.pathname);
      router.prefetch(url.pathname);
    };
    const events = ["pointerover", "touchstart", "focusin"] as const;
    events.forEach((t) => document.addEventListener(t, on, { capture: true, passive: true }));
    return () => {
      unwatch();
      events.forEach((t) => document.removeEventListener(t, on, { capture: true }));
    };
  }, [router]);
  return null;
}
