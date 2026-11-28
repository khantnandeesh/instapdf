import type { ComponentType } from "react";

type Skeleton = ComponentType<{ path: string }>;
let loaded: Skeleton | null = null;

/** Fetches ToolSkeleton (its own chunk); SiteExtras calls it at idle so the first in-app click finds it ready. */
export const primeSkeleton = () => import("./ToolSkeleton").then((m) => (loaded = m.default));

/** ToolSkeleton once fetched (rendered on the click's own frame, never through a Suspense round). */
export const loadedSkeleton = (): Skeleton | null => loaded;
