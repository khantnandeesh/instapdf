import type { Metadata } from "next";
import { OfflinePage } from "@/components/site/OfflinePage";

/**
 * What the service worker shows when the network is gone and the page asked for was never kept
 * (scripts/sw/sw.template.js). Kept by the worker when it installs; never indexed or linked.
 */
export const metadata: Metadata = { title: { absolute: "Offline | BerryPDF" }, robots: { index: false } };

export default function Offline() {
  return <OfflinePage />;
}
