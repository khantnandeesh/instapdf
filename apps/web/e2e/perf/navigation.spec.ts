/**
 * An in-app click on a slow connection (docs/perf/loading.md): the page changes at once to the tool's
 * own empty state in its busy look (components/site/PendingPage.tsx, ToolSkeleton),
 * the progress bar runs along the top, and the real page replaces the skeleton without moving the
 * title or the picker. The tool cards don't prefetch (only the header's few shortcuts do), so this is the path a visitor's first
 * click on a card takes.
 */
import { expect, test, type Page } from "@playwright/test";

type Box = { x: number; y: number; width: number; height: number } | null;

/** The same place and size, to a quarter pixel (sub-pixel centring rounds differently between trees). */
function expectSameBox(after: Box, before: Box) {
  expect(after && before).toBeTruthy();
  for (const k of ["x", "y", "width", "height"] as const) expect(Math.abs(after![k] - before![k]), k).toBeLessThanOrEqual(0.25);
}

async function slowNextPage(page: Page) {
  await page.goto("/");
  // The site helpers (progress bar, skeleton chunk) load after hydration.
  await expect(page.getByTestId("nav-progress")).toBeAttached();
  await page.waitForLoadState("networkidle");
  // The next page's content arrives late, as on a slow link.
  await page.route("**/*", async (route) => {
    if (route.request().headers()["rsc"]) await new Promise((r) => setTimeout(r, 1500));
    await route.continue().catch(() => {});
  });
}

test("a tool card click shows the tool's skeleton and the progress bar at once; the page then lands with no shift", async ({ page }) => {
  await slowNextPage(page);
  const card = page.locator('a.mp-card[href="/grayscale-pdf"]:visible').first();
  await card.scrollIntoViewIfNeeded();
  await card.click();

  const skeleton = page.getByTestId("tool-skeleton");
  await expect(skeleton).toBeVisible({ timeout: 400 });
  // The old address stays until the next page is in; the old page hides behind the skeleton.
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("[data-ip-page] > main:not([data-testid=tool-skeleton])")).toBeHidden();
  await expect(skeleton.getByRole("heading", { level: 1, name: "Grayscale PDF" })).toBeVisible();
  await expect(page.getByTestId("nav-progress")).toHaveAttribute("data-state", "run");
  expect(await page.evaluate(() => scrollY)).toBe(0);
  // The busy berry is the button's 20px spinner (its sizes come with the tool's own CSS).
  const berry = await skeleton.locator(".mp-berry").boundingBox();
  expect(Math.round(berry?.width ?? 0)).toBe(20);
  expect(Math.round(berry?.height ?? 0)).toBe(20);
  const h1Before = await skeleton.getByRole("heading", { level: 1 }).boundingBox();
  const buttonBefore = await skeleton.getByRole("button").boundingBox();
  await page.screenshot({ path: test.info().outputPath("skeleton.png") });

  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/grayscale-pdf$/);
  await expect(skeleton).toHaveCount(0);
  await expect(page.getByTestId("nav-progress")).toHaveAttribute("data-state", "idle", { timeout: 2_000 });
  const h1 = page.getByTestId("tool-flow").getByRole("heading", { level: 1 });
  // In place, not rising in again.
  expect(await h1.evaluate((el) => el.getAnimations().length)).toBe(0);
  expect(await page.locator(".mp-dropcard").evaluate((el) => el.getAnimations().length)).toBe(0);
  expectSameBox(await h1.boundingBox(), h1Before);
  expectSameBox(await page.locator("[data-ip-pick]").boundingBox(), buttonBefore);
  await page.screenshot({ path: test.info().outputPath("landed.png") });
});

test("a page fetched ahead swaps with no skeleton flash", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("nav-progress")).toBeAttached();
  await page.waitForLoadState("networkidle");
  const card = page.locator('a.mp-card[href="/merge-pdf"]:visible').first();
  await card.scrollIntoViewIfNeeded();
  await card.hover();
  await page.waitForLoadState("networkidle");
  // When the skeleton showed after the click, if it did: only its render is left for a page fetched
  // ahead, so the skeleton waits 500 ms for it (lib/perf/fetched-ahead.ts). A loaded machine may take
  // longer to render, and then the skeleton is right to show; what must not happen is a flicker
  // within the first 500 ms.
  await page.evaluate(() => {
    const w = window as unknown as { __ipClick?: number; __ipPendingAt?: number };
    document.addEventListener("click", () => (w.__ipClick = performance.now()), { capture: true, once: true });
    const mo = new MutationObserver(() => {
      if (w.__ipPendingAt === undefined && document.documentElement.hasAttribute("data-ip-pending")) w.__ipPendingAt = performance.now();
    });
    mo.observe(document.documentElement, { attributes: true });
  });
  await card.click();
  await expect(page.locator("[data-testid=tool-flow]")).toBeVisible();
  await expect(page.getByTestId("nav-progress")).toHaveAttribute("data-state", "idle");
  // The same document (an in-app navigation keeps the window): what it recorded.
  const t = await page.evaluate(() => {
    const w = window as unknown as { __ipClick?: number; __ipPendingAt?: number };
    return { click: w.__ipClick ?? null, pendingAt: w.__ipPendingAt ?? null };
  });
  expect(t.click).not.toBeNull();
  if (t.pendingAt !== null) expect(t.pendingAt - t.click!).toBeGreaterThanOrEqual(480);
});
