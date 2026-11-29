import type { ComponentType } from "react";

type Skeleton = ComponentType<{ path: string }>;
let loaded: Skeleton | null = null;
let fetching: Promise<Skeleton> | null = null;

/** Fetches ToolSkeleton (its own chunk), once. */
export const primeSkeleton = (): Promise<Skeleton> =>
  (fetching ??= import("./ToolSkeleton").then((m) => (loaded = m.default)));

/**
 * Fetches ToolSkeleton once the visitor reaches for the page (first pointer, touch, key or focus) or
 * 3 s after the page loaded, whichever comes first: ready for the first in-app click, but not part of
 * the page's first-second JS (e2e/seo phone budget).
 */
export function primeSkeletonSoon(): () => void {
  const events = ["pointerover", "pointerdown", "touchstart", "keydown", "focusin"] as const;
  let timer = 0;
  const go = () => {
    stop();
    void primeSkeleton();
  };
  const stop = () => {
    window.clearTimeout(timer);
    events.forEach((t) => document.removeEventListener(t, go, { capture: true }));
  };
  events.forEach((t) => document.addEventListener(t, go, { capture: true, passive: true }));
  timer = window.setTimeout(go, 3000);
  return stop;
}

/** ToolSkeleton once fetched (rendered on the click's own frame, never through a Suspense round). */
export const loadedSkeleton = (): Skeleton | null => loaded;
