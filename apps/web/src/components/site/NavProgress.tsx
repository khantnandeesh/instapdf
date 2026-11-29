"use client";
/**
 * The navigation progress bar: a 3px strawberry line along the top of the window while the next
 * page is on its way after an in-app link click (the app swaps pages without the browser's own
 * loading indicator, so on a slow connection a click would otherwise look ignored).
 * - Shows only when the wait passes 150 ms, so normal clicks never flash it.
 * - Creeps towards 90% (a 10 s ease-out), fills and fades when the new page lands (its loading
 *   screen goes, or its address arrives when there was none).
 * - Leaves alone what the browser shows itself (new tab, download, another site) and a click the
 *   leave guard held (it stops the click; its Leave button starts the bar through startNavProgress).
 * - Reduced motion: no creep; the full line fades in and out.
 */
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { inAppHref } from "@/lib/perf/nav-links";
import { NAV_END, NAV_START, navHeld } from "@/lib/perf/nav-progress";
import "./nav-progress.css";

type State = "idle" | "run" | "done";

export function NavProgress() {
  const path = usePathname();
  const [state, setState] = useState<State>("idle");
  const timers = useRef<number[]>([]);
  const waiting = useRef(false);

  const clear = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };
  const finish = useRef(() => {});
  finish.current = () => {
    clear();
    waiting.current = false;
    setState((s) => (s === "run" ? "done" : "idle"));
    timers.current.push(window.setTimeout(() => setState("idle"), 450));
  };

  useEffect(() => {
    const begin = () => {
      clear();
      waiting.current = true;
      timers.current.push(
        window.setTimeout(() => setState("run"), 150),
        // A navigation that never lands (offline, an error page of the browser's own) lets the bar go.
        window.setTimeout(() => finish.current(), 20_000),
      );
    };
    const onClick = (e: MouseEvent) => {
      if (inAppHref(e, new URL(window.location.href))) begin();
    };
    // Bubble phase on window: after next/link took the click, and never for one the leave guard stopped.
    window.addEventListener("click", onClick);
    window.addEventListener(NAV_START, begin);
    const end = () => waiting.current && finish.current();
    window.addEventListener(NAV_END, end);
    // Back to a page kept in the back-forward cache (after leaving for a plain link): it shows as it was.
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      clear();
      waiting.current = false;
      setState("idle");
    };
    window.addEventListener("pageshow", onShow);
    return () => {
      window.removeEventListener("pageshow", onShow);
      window.removeEventListener("click", onClick);
      window.removeEventListener(NAV_START, begin);
      window.removeEventListener(NAV_END, end);
      clear();
    };
  }, []);

  // The address changes as the next page lands; while the skeleton holds the bar (PendingPage), its release ends it.
  useEffect(() => {
    if (waiting.current && !navHeld()) finish.current();
  }, [path]);

  return <div aria-hidden="true" className="ip-navbar" data-state={state} data-testid="nav-progress" />;
}
