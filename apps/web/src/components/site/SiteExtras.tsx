"use client";
/**
 * Site-wide helpers that need not be in any page's first load: the navigation progress bar, the next
 * page's skeleton on an in-app click, fetching the next page on intent, and the service worker
 * registration. Loaded as their own chunk right after hydration (LazySiteExtras).
 */
import { useEffect } from "react";
import { primeSkeleton } from "../tool-flow/skeleton-loader";
import { IntentPrefetch } from "./IntentPrefetch";
import { NavProgress } from "./NavProgress";
import { PendingPage } from "./PendingPage";
import { ServiceWorker } from "./ServiceWorker";

export default function SiteExtras() {
  // The tool skeleton PendingPage shows on an in-app click: fetched now, so the click finds it ready.
  useEffect(() => void primeSkeleton(), []);
  return (
    <>
      <NavProgress />
      <PendingPage />
      <IntentPrefetch />
      <ServiceWorker />
    </>
  );
}
