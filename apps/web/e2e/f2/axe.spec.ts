/**
 * F2 AC-56 (and gap G-1): axe across the home page, the header menu and the shared pages, in both
 * themes. Spec: docs/specs/f2-home.md; the themes: docs/specs/u8-dark-mode.md (AC-2103).
 * The tests with no theme in their name run in dark, which is what a visitor gets.
 */
import { expect, test } from "@playwright/test";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { paintedTheme, THEME_COLOURS, useLightTheme } from "../support/theme";
import { catalogueSearch, isDesktop, menu, menuButton, menuLinks, menuSearch, openHydrated, openMenu, tools } from "./support";

test.describe("AC-56 at 1366x900 (the dark theme, with the OS in light mode)", () => {
  test.use({ viewport: { width: 1366, height: 900 }, colorScheme: "light" });

  test("AC-56: axe (default ruleset + WCAG 2.0/2.1/2.2 A and AA) finds no serious or critical violations on home, desktop menu, menu search with no results, coming-soon, 404 and /rotate-pdf", async ({ page }, info) => {
    // Six pages, two axe passes each, over every tool card: about 35s alone, past the default 60s on a shared runner.
    test.setTimeout(180_000);
    test.skip(!isDesktop(info.project.name), "desktop states");

    await openHydrated(page);
    // U8 AC-2092: dark is the default and the OS setting is not read.
    expect(await paintedTheme(page)).toEqual({ theme: "dark", ...THEME_COLOURS.dark });
    await expectNoSeriousAxeViolations(page, "home, menu closed");

    await catalogueSearch(page).fill("zzqx");
    await expect(page.getByTestId("no-results")).toBeVisible();
    await expectNoSeriousAxeViolations(page, "home, catalogue search with no results");
    await catalogueSearch(page).fill("");

    await openMenu(page);
    await expect(menuLinks(page)).toHaveCount(tools.length);
    await expectNoSeriousAxeViolations(page, "desktop menu open");

    await menuSearch(page).fill("zzqx");
    await expect(page.getByTestId("tool-menu-no-results")).toBeVisible();
    await expectNoSeriousAxeViolations(page, "desktop menu search with no results");
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);

    await openHydrated(page, "/workflows");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoSeriousAxeViolations(page, "coming-soon page /workflows");

    const notFound = await page.goto("/does-not-exist");
    expect(notFound?.status()).toBe(404);
    await expectNoSeriousAxeViolations(page, "404 page");

    await openHydrated(page, "/rotate-pdf");
    await expectNoSeriousAxeViolations(page, "/rotate-pdf, empty");
  });
});

test.describe("AC-56 at 375x812 (the dark theme, with the OS in light mode)", () => {
  test.use({ viewport: { width: 375, height: 812 }, colorScheme: "light" });

  test("AC-56: axe (default ruleset + WCAG 2.0/2.1/2.2 A and AA) finds no serious or critical violations on home and with the mobile menu open at 375 px", async ({ page }) => {
    await openHydrated(page);
    expect((await paintedTheme(page)).ground).toBe(THEME_COLOURS.dark.ground);
    await expectNoSeriousAxeViolations(page, "375 px home");

    await menuButton(page).click();
    await expect(page.getByRole("dialog", { name: "All tools" })).toBeVisible();
    await expectNoSeriousAxeViolations(page, "375 px menu open");
  });
});

test.describe("AC-56 and U8 AC-2103 in the light theme at 1366x900, with the OS in dark mode", () => {
  // The OS setting is not read: the stored choice is light, so the page is light whatever the OS says.
  test.use({ viewport: { width: 1366, height: 900 }, colorScheme: "dark" });

  test("AC-56, AC-2103: a visitor who chose light gets the light palette with the OS in dark mode, and axe finds no serious or critical violations on home, catalogue and menu no-results, desktop menu, coming-soon, 404 and /rotate-pdf", async ({ page }, info) => {
    // Six pages, two axe passes each, over every tool card: about 35s alone, past the default 60s on a shared runner.
    test.setTimeout(180_000);
    test.skip(!isDesktop(info.project.name), "desktop states");

    await useLightTheme(page);
    await openHydrated(page);
    // BerryPDF grid paper: the light ground (#fffdfb), as before the dark theme shipped.
    expect(await paintedTheme(page)).toEqual({ theme: "light", ...THEME_COLOURS.light });
    await expectNoSeriousAxeViolations(page, "light, home, menu closed");

    await catalogueSearch(page).fill("zzqx");
    await expect(page.getByTestId("no-results")).toBeVisible();
    await expectNoSeriousAxeViolations(page, "light, home, catalogue search with no results");
    await catalogueSearch(page).fill("");

    await openMenu(page);
    await expect(menuLinks(page)).toHaveCount(tools.length);
    await expectNoSeriousAxeViolations(page, "light, desktop menu open");

    await menuSearch(page).fill("zzqx");
    await expect(page.getByTestId("tool-menu-no-results")).toBeVisible();
    await expectNoSeriousAxeViolations(page, "light, desktop menu search with no results");
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);

    await openHydrated(page, "/workflows");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoSeriousAxeViolations(page, "light, coming-soon page /workflows");

    const notFound = await page.goto("/does-not-exist");
    expect(notFound?.status()).toBe(404);
    await expectNoSeriousAxeViolations(page, "light, 404 page");

    await openHydrated(page, "/rotate-pdf");
    await expectNoSeriousAxeViolations(page, "light, /rotate-pdf, empty");
  });
});

test.describe("AC-56 and U8 AC-2103 in the light theme at 375x812, with the OS in dark mode", () => {
  test.use({ viewport: { width: 375, height: 812 }, colorScheme: "dark" });

  test("AC-56, AC-2103: in the light theme axe finds no serious or critical violations on home and with the mobile menu open at 375 px", async ({ page }) => {
    await useLightTheme(page);
    await openHydrated(page);
    expect((await paintedTheme(page)).ground).toBe(THEME_COLOURS.light.ground);
    await expectNoSeriousAxeViolations(page, "light, 375 px home");

    await menuButton(page).click();
    await expect(page.getByRole("dialog", { name: "All tools" })).toBeVisible();
    await expectNoSeriousAxeViolations(page, "light, 375 px menu open");
  });
});
