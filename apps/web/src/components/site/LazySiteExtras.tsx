"use client";
import { useEffect, useState, type ComponentType } from "react";

/**
 * SiteExtras (navigation progress bar, service worker) as a chunk of its own, fetched once the page
 * has hydrated: none of it is needed for the first paint, and none of it weighs on a page's first load.
 */
export function LazySiteExtras() {
  const [Extras, setExtras] = useState<ComponentType | null>(null);
  useEffect(() => {
    let live = true;
    void import("./SiteExtras").then((m) => live && setExtras(() => m.default));
    return () => {
      live = false;
    };
  }, []);
  return Extras ? <Extras /> : null;
}
