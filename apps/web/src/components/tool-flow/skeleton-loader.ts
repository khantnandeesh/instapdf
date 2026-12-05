import type { ComponentType } from "react";
import { onIntent } from "./intent";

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
export const primeSkeletonSoon = (): (() => void) => onIntent(() => void primeSkeleton(), 3000, ["pointerover", "pointerdown", "touchstart", "keydown", "focusin"]);

/** ToolSkeleton once fetched (rendered on the click's own frame, never through a Suspense round). */
export const loadedSkeleton = (): Skeleton | null => loaded;
