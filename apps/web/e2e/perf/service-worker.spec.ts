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
});
