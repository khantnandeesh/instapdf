/** F1 shared flow, sections "Accessibility and mobile" (AC-48 to AC-51) and improvements AC-52, AC-53. Spec: docs/specs/f1-shared-flow.md */
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeViolations } from "../support/axe";
import {
  dialog,
  downloadLink,
  downloadResult,
  flow,
  fx,
  isDesktop,
  openRotate,
  passwordField,
  pick,
  pickReady,
  primary,
  rotateRight,
  rotationsOf,
  run,
  tabTo,
  tiles,
} from "../support/flow";
import { paintedTheme, THEME_COLOURS, useLightTheme } from "../support/theme";

test.beforeEach(async ({ page }) => {
  await openRotate(page);
});

const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("AC-48: the whole flow works by keyboard alone, and the password modal traps and returns focus", async ({ page }, info) => {
  test.skip(!isDesktop(info.project.name), "keyboard path checked on desktop");
  // Playwright turns on file-chooser interception asynchronously when the first listener is
  // added; attach one now so it is active before the first keyboard activation below.
  page.on("filechooser", () => {});
  await page.evaluate(() => 0);
  const chooseButton = page.getByRole("button", { name: "Choose files" });

  // Modal: focus trap and return.
  await tabTo(page, chooseButton);
  let chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles(fx("user-pw.pdf"));
  await expect(passwordField(page)).toBeFocused();
  // Native modal: the page behind is inert. Focus may pass through the browser's own UI
  // (seen as <body> from the page), which the spec accepts; it must never reach a page control.
  let insideCount = 0;
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press("Tab");
    const where = await page.evaluate(() => {
      const el = document.activeElement;
      return !el || el === document.body ? "browser" : el.closest("dialog[open]") ? "dialog" : el.outerHTML.slice(0, 80);
    });
    expect(["dialog", "browser"], `Tab ${i + 1} reached a control behind the modal`).toContain(where);
    if (where === "dialog") insideCount++;
  }
  expect(insideCount).toBeGreaterThanOrEqual(8); // it cycles back into the dialog
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(flow(page)).toHaveAttribute("data-state", "empty");
  await page.waitForTimeout(300); // focus must stay on the trigger, not just pass through it
  await expect(chooseButton).toBeFocused();

  // Pick, rotate, run, download, start over.
  chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles(fx("three-pages.pdf"));
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
  // The empty-state picker is gone; focus moves to the workspace's picker, not <body>.
  const addFiles = page.getByRole("button", { name: "Add files", exact: true });
  await expect(addFiles).toBeFocused();
  expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe("Add files");
  await tabTo(page, rotateRight(page));
  await page.keyboard.press("Enter");
  await expect(tiles(page).nth(0)).toHaveAttribute("data-rotation", "90");
  await tabTo(page, primary(page));
  await page.keyboard.press("Enter");
  await expect(flow(page)).toHaveAttribute("data-state", "done");
  await expect(downloadLink(page)).toBeFocused();
  const [download] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
  expect(await rotationsOf(new Uint8Array(await readFile((await download.path())!)))).toEqual([90, 90, 90]);
  await tabTo(page, page.getByRole("button", { name: "Start over" }));
  await page.keyboard.press("Enter");
  await expect(flow(page)).toHaveAttribute("data-state", "empty");
  await expect(chooseButton).toBeFocused();
});

test.describe("AC-49 at 375 px", () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test("AC-49: empty, ready and result have no horizontal scroll; the primary is visible without scrolling when ready", async ({ page }) => {
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    expect(await noHorizontalScroll(page)).toBe(true);

    await pickReady(page, "three-pages.pdf");
    await expect(tiles(page)).toHaveCount(3);
    expect(await noHorizontalScroll(page)).toBe(true);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(primary(page)).toBeInViewport({ ratio: 1 });
    await expect(primary(page)).toBeEnabled();

    // Long names and several files must not widen the page either.
    await pick(page, "sixty-pages.pdf");
    await page.getByRole("radio", { name: "Files" }).click();
    expect(await noHorizontalScroll(page)).toBe(true);
    await expect(primary(page)).toBeInViewport({ ratio: 1 });

    await page.getByRole("button", { name: "Remove sixty-pages.pdf" }).click();
    await rotateRight(page).click();
    await run(page);
    expect(await noHorizontalScroll(page)).toBe(true);
    const out = await downloadResult(page);
    expect(await rotationsOf(out.bytes)).toEqual([90, 90, 90]);
  });

  test("the page preview keeps its controls on screen and nothing overflows at 375 px", async ({ page }) => {
    await pickReady(page, "three-pages.pdf");
    await page.getByRole("button", { name: /^Page 1 of 3/ }).click();
    await expect(dialog(page)).toBeVisible();
    // Close at the top; Previous / Next in the bottom bar (docs/design/berrypdf.md "Modals").
    const buttons = dialog(page).getByRole("button");
    await expect(buttons).toHaveCount(3);
    const boxes = await buttons.evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      }),
    );
    const vh = page.viewportSize()!.height;
    for (const b of boxes) {
      expect(b.left).toBeGreaterThanOrEqual(0);
      expect(b.right).toBeLessThanOrEqual(375);
      expect(b.top).toBeGreaterThanOrEqual(0);
      expect(b.bottom).toBeLessThanOrEqual(vh);
    }
    expect(await noHorizontalScroll(page)).toBe(true);
  });
});

// Both themes (spec U8). The OS setting is not read, so each runs with the OS set the other way:
// the dark default with the OS in light mode, a stored light choice with the OS in dark mode.
for (const theme of ["dark", "light"] as const) {
  test.describe(`${theme} theme, with the OS set to ${theme === "dark" ? "light" : "dark"}`, () => {
    test.use({ colorScheme: theme === "dark" ? "light" : "dark" });

    test(`AC-50: axe finds no critical or serious violations in empty, password, ready and result states (${theme})`, async ({ page }) => {
      if (theme === "light") {
        await useLightTheme(page);
        await openRotate(page);
      }
      expect(await paintedTheme(page)).toEqual({ theme, ...THEME_COLOURS[theme] });
      const check = (state: string) => expectNoSeriousAxeViolations(page, `${theme}, ${state}`);
      await check("empty");
      await pick(page, "user-pw.pdf");
      await expect(dialog(page)).toBeVisible();
      await check("password");
      await passwordField(page).fill("test");
      await page.keyboard.press("Enter");
      await expect(flow(page)).toHaveAttribute("data-state", "ready");
      await check("ready");
      await run(page);
      await check("result");
    });
  });
}
