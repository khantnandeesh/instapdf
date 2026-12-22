/**
 * The service worker (scripts/sw/, docs/perf/loading.md): repeat visits from its cache, offline
 * pages, and a stale copy from an earlier release replaced before the visitor starts.
 * The rest of the suite blocks service workers (playwright.config.ts); these tests allow them.
 */
import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "allow" });

/** Opens a page and waits until the worker controls it and has kept the page. */
async function visitAndKeep(page: Page, path: string) {
  await page.goto(path);
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller, undefined, { timeout: 20_000 });
  await page.waitForFunction(
    async (p) => {
      for (const name of await caches.keys()) if (name.startsWith("ip-pages-") && (await (await caches.open(name)).match(location.origin + p))) return true;
      return false;
    },
    path,
    { timeout: 20_000 },
  );
}

test.describe("service worker", () => {
  test("a second visit is served by the worker, with the page's hashed files from its cache", async ({ page }) => {
    await visitAndKeep(page, "/merge-pdf");
    const fromWorker: string[] = [];
    page.on("response", (r) => {
      if (r.fromServiceWorker() && /\/_next\/static\//.test(r.url())) fromWorker.push(r.url());
    });
    const res = await page.reload();
    expect(res?.fromServiceWorker()).toBe(true);
    await expect(page.getByRole("heading", { level: 1, name: "Merge PDF" })).toBeVisible();
    expect(fromWorker.length).toBeGreaterThan(5);
  });

  test("offline: a tool used before opens and works; another page shows the offline page with it listed", async ({ page, context }) => {
    await visitAndKeep(page, "/rotate-pdf");
    // Used once online: its code for reading files is now kept too.
    await page.getByTestId("file-input").setInputFiles("tests/fixtures/alpha.pdf");
    await expect(page.getByTestId("tool-flow")).toHaveAttribute("data-state", "ready");
    // The offline page is kept when the worker installs.
    await page.waitForFunction(async () => {
      for (const name of await caches.keys()) if (name.startsWith("ip-pages-") && (await (await caches.open(name)).match(location.origin + "/offline"))) return true;
      return false;
    });
    await context.setOffline(true);
    await page.goto("/rotate-pdf");
    await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
    await page.getByTestId("file-input").setInputFiles("tests/fixtures/alpha.pdf");
    await expect(page.getByTestId("tool-flow")).toHaveAttribute("data-state", "ready");

    await page.goto("/split-pdf");
    await expect(page.getByTestId("offline")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "You're offline" })).toBeVisible();
    await expect(page.getByTestId("offline-ready").getByRole("link", { name: /rotate/i })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("offline.png") });
    await context.setOffline(false);
  });

  test("a kept copy from an earlier release is replaced, and the page reloads before the visitor starts", async ({ page }) => {
    await visitAndKeep(page, "/merge-pdf");
    // Stand in for an earlier release: the kept copy differs from what the server sends now.
    await page.evaluate(async () => {
      for (const name of await caches.keys()) {
        if (!name.startsWith("ip-pages-")) continue;
        const cache = await caches.open(name);
        const key = location.origin + "/merge-pdf";
        const kept = await cache.match(key);
        if (!kept) continue;
        const html = (await kept.text()).replace("<body", '<body data-old-release=""');
        await cache.put(key, new Response(html, { headers: kept.headers }));
      }
    });
    await page.reload();
    await expect(page.locator("body[data-old-release]")).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByRole("heading", { level: 1, name: "Merge PDF" })).toBeVisible();
  });

  test("a page from another release (another webpack runtime) is told to reload, and this release's is not", async ({ page }) => {
    // The visit that finds a new release is often shown by the last release's worker; the new worker
    // takes over a moment later and must still know the page is out of date.
    // A page that is told it is out of date reloads at once (ServiceWorker.tsx; its listener is there from
    // hydration), and what the old page says after it has called for the reload can be lost with it: under
    // load, a promise that a later listener resolved never came back ("execution context was destroyed").
    // So the test listens first (an init script runs before the page's own code) and writes each answer
    // to the console, which is on its way before the page's listener asks for the reload.
    const MARK = "ip-answer:";
    let heard: (type: string) => void = () => {};
    page.on("console", (m) => {
      if (m.text().startsWith(MARK)) heard(m.text().slice(MARK.length));
    });
    await page.addInitScript((mark) => {
      navigator.serviceWorker?.addEventListener("message", (e: MessageEvent) => console.log(mark + ((e.data as { type?: string } | null)?.type ?? "")));
    }, MARK);
    await visitAndKeep(page, "/merge-pdf");
    const answer = async (runtime: string) => {
      const got = new Promise<string>((resolve) => (heard = resolve));
      await page.evaluate((rt) => navigator.serviceWorker.controller!.postMessage({ type: "ip:check", url: location.href, runtime: rt }), runtime);
      return Promise.race([got, new Promise<string>((resolve) => setTimeout(() => resolve("none"), 1500))]);
    };
    const own = await page.evaluate(() => new URL(document.querySelector<HTMLScriptElement>('script[src*="/_next/static/chunks/webpack-"]')!.src).pathname);
    expect(await answer(own)).toBe("none");
    expect(await answer("/_next/static/chunks/webpack-0000000000000000.js")).toBe("ip:stale");
  });

  test("a visitor who started on a page of another release keeps it, until one of its files fails to load", async ({ page }) => {
    await visitAndKeep(page, "/merge-pdf");
    await page.mouse.click(5, 300); // started: no reload on the word alone
    await page.evaluate(() => {
      (window as unknown as { __ipMark: boolean }).__ipMark = true;
      navigator.serviceWorker.controller!.postMessage({ type: "ip:check", url: location.href, runtime: "/_next/static/chunks/webpack-0000000000000000.js" });
    });
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => (window as unknown as { __ipMark?: boolean }).__ipMark)).toBe(true);
    // The old release's lazy file is gone from the server: the page reloads rather than break.
    await page.evaluate(() => {
      const s = document.createElement("script");
      s.src = "/_next/static/chunks/0000-gone-from-the-server.js";
      document.head.append(s);
    });
    // A read that lands in the middle of the reload has no page to ask ("execution context was destroyed"): asked again.
    await expect.poll(() => page.evaluate(() => (window as unknown as { __ipMark?: boolean }).__ipMark ?? false).catch(() => "reloading"), { timeout: 10_000 }).toBe(false);
    await expect(page.getByRole("heading", { level: 1, name: "Merge PDF" })).toBeVisible();
  });
});
