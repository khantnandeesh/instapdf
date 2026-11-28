/**
 * A picker that works before the page's code arrives (components/site/EarlyIntakeScript.tsx,
 * docs/perf/loading.md): on a slow connection the picker card paints seconds before its code.
 * The page's scripts are held here until the test lets them go.
 */
import { expect, test, type Page } from "@playwright/test";
import { dropFixtures, flow, fx } from "../support/flow";

/** Holds every script chunk until the returned release() is called. */
async function holdScripts(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route(/\/_next\/static\/chunks\/.+\.js$/, async (route) => {
    await gate;
    await route.continue().catch(() => {});
  });
  return release;
}

test.describe("early pick and drop", () => {
  test("the button opens the file dialog before the code runs; the tool takes the file once it does", async ({ page }) => {
    const release = await holdScripts(page);
    await page.goto("/rotate-pdf", { waitUntil: "commit" });
    const button = page.locator("[data-ip-pick]");
    await expect(button).toHaveAccessibleName(/choose file/i);
    await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toHaveCount(0);

    const chooser = page.waitForEvent("filechooser");
    await button.click();
    await (await chooser).setFiles(fx("alpha.pdf"));
    // The busy look until the tool takes the file; the label is hidden, the berry spins.
    await expect(page.locator("html")).toHaveAttribute("data-ip-waking", "");
    await expect(button.locator(".ip-wake")).toBeVisible();
    await expect(button).toHaveAccessibleName("Reading files…");
    await page.screenshot({ path: test.info().outputPath("waking.png") });

    release();
    await expect(flow(page)).toHaveAttribute("data-state", "ready", { timeout: 20_000 });
    await expect(page.locator("html")).not.toHaveAttribute("data-ip-waking", "");
  });

  test("a file dropped before the code runs is kept, and the browser does not open it in place of the page", async ({ page }) => {
    const release = await holdScripts(page);
    await page.goto("/rotate-pdf", { waitUntil: "commit" });
    await expect(page.getByRole("button", { name: /choose file/i })).toBeVisible();
    await dropFixtures(page, ["alpha.pdf"]);
    await expect(page).toHaveURL(/\/rotate-pdf$/);
    await expect(page.locator("html")).toHaveAttribute("data-ip-waking", "");
    release();
    await expect(flow(page)).toHaveAttribute("data-state", "ready", { timeout: 20_000 });
  });

  test("once the code runs, a pick goes through the tool alone (one dialog, no busy look)", async ({ page }) => {
    await page.goto("/rotate-pdf");
    await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
    let dialogs = 0;
    page.on("filechooser", () => dialogs++);
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: /choose file/i }).click();
    await (await chooser).setFiles(fx("alpha.pdf"));
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    expect(dialogs).toBe(1);
    await expect(page.locator("html")).not.toHaveAttribute("data-ip-waking", "");
  });
});
