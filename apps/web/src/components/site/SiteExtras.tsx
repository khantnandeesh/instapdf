"use client";
/**
 * Site-wide helpers that need not be in any page's first load: the navigation progress bar, the next
 * page's skeleton on an in-app click, fetching the next page on intent, the service worker
 * registration, and the two motion chunks (the engine on intent, the wheel glide for a mouse). Loaded as their own chunk right after hydration (LazySiteExtras).
 */
import { useEffect } from "react";
import { primeGlide } from "@/lib/motion/glide-load";
import { primeMotion } from "@/lib/motion/load";
import { onIntent } from "../tool-flow/intent";
import { primeSkeletonSoon } from "../tool-flow/skeleton-loader";
import { IntentPrefetch } from "./IntentPrefetch";
import { NavProgress } from "./NavProgress";
import { PendingPage } from "./PendingPage";
import { ServiceWorker } from "./ServiceWorker";

export default function SiteExtras() {
  // The tool skeleton PendingPage shows on an in-app click: fetched on the first sign of a visitor (or
  // 3 s in), so the click finds it ready.
  useEffect(() => primeSkeletonSoon(), []);
  // The motion engine (lib/motion, a lazy chunk): fetched on the first pointer, key, focus or drag, or after
  // 4 s, and then only when the browser is idle (docs/design/motion.md §2, rule 2). It is on its way while
  // the visitor reaches for the file picker; a phone that only reads the page doesn't fetch it in the first
  // 4 s. Until it arrives, every motion call completes at once.
  useEffect(() => onIntent(() => ("requestIdleCallback" in window ? requestIdleCallback(primeMotion) : setTimeout(primeMotion))), []);
  // The wheel glide, for a mouse or trackpad only (lib/motion/glide-load).
  useEffect(primeGlide, []);
  return (
    <>
      <NavProgress />
      <PendingPage />
      <IntentPrefetch />
      <ServiceWorker />
    </>
  );
}
