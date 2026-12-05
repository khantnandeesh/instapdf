"use client";
/**
 * Site-wide helpers that need not be in any page's first load: the navigation progress bar, the next
 * page's skeleton on an in-app click, fetching the next page on intent, the service worker
 * registration, and the wheel glide. Loaded as their own chunk right after hydration (LazySiteExtras).
 */
import { useEffect } from "react";
import { primeSkeletonSoon } from "../tool-flow/skeleton-loader";
import { IntentPrefetch } from "./IntentPrefetch";
import { NavProgress } from "./NavProgress";
import { PendingPage } from "./PendingPage";
import { ServiceWorker } from "./ServiceWorker";
import { WheelGlide } from "./WheelGlide";

export default function SiteExtras() {
  // The tool skeleton PendingPage shows on an in-app click: fetched on the first sign of a visitor (or
  // 3 s in), so the click finds it ready.
  useEffect(() => primeSkeletonSoon(), []);
  return (
    <>
      <NavProgress />
      <PendingPage />
      <IntentPrefetch />
      <ServiceWorker />
      <WheelGlide />
    </>
  );
}
