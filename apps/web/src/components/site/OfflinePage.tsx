"use client";
import { useEffect, useState } from "react";
import { Floaties } from "../berry/Berry";
import { ToolCard } from "../catalogue/ToolCard";
import { useToolIndex } from "../catalogue/ToolIndexProvider";
import { usable } from "../catalogue/types";
import { Button } from "../ui/Button";
import { siteCopy } from "./copy";

const container = "mx-auto w-full max-w-[1170px] px-[15px]";

/** Paths of the pages the service worker kept (its "ip-pages-<release>" cache). */
async function keptPaths(): Promise<Set<string>> {
  const out = new Set<string>();
  if (typeof caches === "undefined") return out;
  for (const name of await caches.keys()) {
    if (!name.startsWith("ip-pages-")) continue;
    for (const req of await (await caches.open(name)).keys()) out.add(new URL(req.url).pathname);
  }
  return out;
}

/**
 * The offline page (app/offline): the NotFound empty state's look with "Try again", then the tools
 * this browser already kept, which open and run without a connection (they work on the device).
 * Retries on its own when the connection comes back.
 */
export function OfflinePage() {
  const { items } = useToolIndex();
  const [kept, setKept] = useState<Set<string> | null>(null);
  useEffect(() => {
    keptPaths().then(setKept, () => setKept(new Set()));
    const back = () => location.reload();
    addEventListener("online", back);
    return () => removeEventListener("online", back);
  }, []);
  const ready = kept ? items.filter((t) => usable(t) && kept.has(`/${t.slug}`)) : [];
  return (
    <main id="main" tabIndex={-1} className="outline-none" data-testid="offline">
      <div className="mp-empty">
        <Floaties set="empty" />
        <div className={`mp-empty__in mp-enter ${container} pt-(--space-8)`}>
          <h1 className="text-page-title text-balance text-ink-black">{siteCopy.offlineTitle}</h1>
          <p className="mt-2.5 text-subtitle text-muted">{siteCopy.offlineBody}</p>
          <Button variant="primary" className="mt-6" onClick={() => location.reload()}>
            {siteCopy.offlineRetry}
          </Button>
        </div>
      </div>
      {ready.length > 0 && (
        <section aria-labelledby="offline-ready" className="pt-(--space-6)" data-testid="offline-ready">
          <div className={container}>
            <h2 id="offline-ready" className="text-center text-section-title text-ink">
              {siteCopy.offlineReady}
            </h2>
            <ul className="mp-rise mt-6 flex flex-wrap justify-center gap-3 lg:gap-4">
              {ready.map((item) => (
                <li key={item.slug} className="w-[calc(50%-6px)] sm:w-[224px]">
                  <ToolCard item={item} idPrefix="offline" />
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </main>
  );
}
