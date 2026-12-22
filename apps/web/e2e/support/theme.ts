/** The two themes in browser tests (spec U8, docs/specs/u8-dark-mode.md). Dark is what a new visitor gets. */
import type { Page } from "@playwright/test";
import { THEME_KEY } from "../../src/lib/theme/theme";

/** What each theme paints: the page ground and the reading ink, as the browser reports them. */
export const THEME_COLOURS = {
  dark: { ground: "rgb(22, 17, 19)", ink: "rgb(241, 230, 232)", scheme: "dark" },
  light: { ground: "rgb(255, 253, 251)", ink: "rgb(58, 42, 46)", scheme: "light" },
} as const;

export type Theme = keyof typeof THEME_COLOURS;

/**
 * Store the light choice before any page script runs, as a visitor who picked it earlier. Call before
 * the first `goto`. A test written against the light colours calls this and keeps its numbers.
 */
export async function useLightTheme(page: Page): Promise<void> {
  await page.addInitScript((key) => {
    try {
      localStorage.setItem(key, "light");
    } catch {
      // Storage off: the page stays dark, and the test that needed light fails on its own assertion.
    }
  }, THEME_KEY);
}

/** The theme the page is in now, with what it paints. */
export async function paintedTheme(page: Page): Promise<{ theme: string | undefined; ground: string; ink: string; scheme: string }> {
  return page.evaluate(() => {
    const body = getComputedStyle(document.body);
    return {
      theme: document.documentElement.dataset.theme,
      ground: body.backgroundColor,
      ink: body.color,
      scheme: getComputedStyle(document.documentElement).colorScheme,
    };
  });
}

/** The switch in the top bar. Its name does not change; `aria-pressed` says whether light is on. */
export const themeSwitch = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Light theme" });
