"use client";
/**
 * Registers the service worker (public/sw.js, built from scripts/sw/) once the page has loaded and the
 * browser is idle, so it never competes with the first load. Production builds only.
 *
 * - First visit (no worker in control yet): hands the worker the files this page already loaded and
 *   the page's address, so the next visit paints from disk. Not the page itself with Data Saver on
 *   or on 2g, where only files the visitor loads anyway are kept.
 * - Later visits: the page was shown from the worker's copy. If the copy turns out to be from an
 *   earlier release, the page reloads once, but only while the visitor has not started (no tap, key,
 *   drop or pick yet); otherwise the next visit gets the new release. The page asks the worker in
 *   control as soon as it registers, and again whenever a new worker takes over: the visit that
 *   finds a new release is often shown by the last release's worker, which the new one replaces a
 *   moment later. The worker tells an earlier release by its webpack runtime (scripts/sw/build.mjs).
 *   If the visitor has started by then, the page stays, and reloads only if one of its files fails
 *   to load (the server no longer has the old release's lazy files): a fresh page beats a broken tool.
 * - Kill switch: a build with IP_SW=off unregisters any worker (and sw.js then removes itself).
 */
import { useEffect } from "react";
import { swFilePaths } from "@/lib/perf/sw-client";

type Conn = { saveData?: boolean; effectiveType?: string };

/** The webpack runtime this page loaded: names the release its lazy files belong to. */
function runtime(): string | undefined {
  const src = document.querySelector<HTMLScriptElement>('script[src*="/_next/static/chunks/webpack-"]')?.src;
  return src ? new URL(src).pathname : undefined;
}

/** Once per page and tab session: a reload that lands on the same copy again does not loop. */
function reloadOnce() {
  const key = `ip-sw-reload:${location.pathname}:${runtime() ?? ""}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch {
    return; // no storage, no way to tell a second time: leave the page as it is
  }
  location.reload();
}

export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const sw = navigator.serviceWorker;
    if (process.env.NEXT_PUBLIC_SW === "off") {
      void sw.getRegistrations().then((rs) => rs.forEach((r) => void r.unregister()));
      return;
    }
    let started = false;
    const start = () => (started = true);
    const events = ["pointerdown", "keydown", "drop", "change"] as const;
    events.forEach((t) => addEventListener(t, start, { capture: true, passive: true, once: true }));
    let stale = false;
    const onMessage = (e: MessageEvent) => {
      if ((e.data as { type?: string } | null)?.type !== "ip:stale") return;
      stale = true;
      if (!started) reloadOnce();
    };
    sw.addEventListener("message", onMessage);
    // Script load errors don't bubble: caught on the way down.
    const onError = (e: Event) => {
      const t = e.target;
      if (stale && t instanceof HTMLScriptElement && t.src.includes("/_next/static/")) reloadOnce();
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      if (stale && (e.reason as { name?: string } | null)?.name === "ChunkLoadError") reloadOnce();
    };
    addEventListener("error", onError, true);
    addEventListener("unhandledrejection", onRejection);
    const check = () => sw.controller?.postMessage({ type: "ip:check", url: location.href, runtime: runtime() });
    sw.addEventListener("controllerchange", check);

    let idle = 0;
    const register = () => {
      sw.register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then(async () => {
          if (sw.controller) {
            check();
            return;
          }
          const reg = await sw.ready;
          const c = (navigator as Navigator & { connection?: Conn }).connection;
          const frugal = !!c && (c.saveData || /(^|-)2g$/.test(c.effectiveType ?? ""));
          reg.active?.postMessage({
            type: "ip:keep",
            page: frugal || location.search ? null : location.pathname,
            paths: swFilePaths(performance.getEntriesByType("resource").map((e) => e.name), location.origin),
          });
        })
        .catch(() => {
          /* no worker (private mode, blocked storage): the site works as before */
        });
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    const later = () => {
      idle = w.requestIdleCallback ? w.requestIdleCallback(register, { timeout: 5000 }) : window.setTimeout(register, 2000);
    };
    if (document.readyState === "complete") later();
    else addEventListener("load", later, { once: true });
    return () => {
      sw.removeEventListener("message", onMessage);
      sw.removeEventListener("controllerchange", check);
      removeEventListener("error", onError, true);
      removeEventListener("unhandledrejection", onRejection);
      events.forEach((t) => removeEventListener(t, start, { capture: true }));
      removeEventListener("load", later);
      if (idle) (w.cancelIdleCallback ?? clearTimeout)(idle);
    };
  }, []);
  return null;
}
