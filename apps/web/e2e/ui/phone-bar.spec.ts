/**
 * Spec U5 (docs/specs/u5-phone-bar.md, docs/design/berrypdf.md "The bottom bar"): what the bottom bar holds
 * below 1024 px, the same in every tool, and the three sizes that were their own.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { splitMode, stepper } from "../f4/support";
import { downloadLink, flow, isDesktop, makeRunnable, passwordField, pick, primary, run } from "../support/flow";

const PHONE = { width: 390, height: 664 };

async function open(page: Page, slug: string, ...names: string[]) {
  await page.goto(`/${slug}`);
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  if (names.length) await add(page, ...names);
}
/** Adds files and waits until each is read. */
async function add(page: Page, ...names: string[]) {
  await pick(page, ...names);
  await expect(flow(page)).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
}
const box = async (l: Locator) => {
  const b = (await l.boundingBox())!;
  return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)];
};
/** Where each picker on screen is: "bar", or "row" for the row over the pages. The grid's end tile is not one. */
const pickers = (page: Page) =>
  page
    .getByRole("button", { name: /^(Add files|Add|Replace file)$/ })
    .and(page.locator(":not([data-testid=add-tile])"))
    .locator("visible=true")
    .evaluateAll((els) => els.map((el) => (el.closest("[data-ip-dock]") ? "bar" : "row")));

test.describe("U5: the phone's bottom bar", () => {
  // A tablet's bar too (768 px), where the row over the pages stays for the size slider.
  for (const [slug, size] of [["compress-pdf", PHONE], ["repair-pdf", PHONE], ["ocr-pdf", PHONE], ["grayscale-pdf", PHONE], ["compress-pdf", { width: 768, height: 664 }]] as const) {
    test(`AC-2035, AC-2036: at ${size.width} px ${slug} keeps Add files in the bar and one width for its button, with one file or two`, async ({ page }, info) => {
      test.skip(isDesktop(info.project.name), "the bar is the phone's");
      await page.setViewportSize(size);
      await open(page, slug, "three-pages.pdf");
      expect(await pickers(page), "one file").toEqual(["bar"]);
      const one = await box(primary(page));
      await add(page, "twelve.pdf");
      await expect(page.getByRole("radiogroup", { name: "View" })).toBeVisible();
      expect(await pickers(page), "two files").toEqual(["bar"]);
      expect(await box(primary(page)), "the main button does not move when a file comes in").toEqual(one);
      // Nothing is pushed off the screen by the second file.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      // AC-2036: Download has the main button's box.
      await makeRunnable(page);
      const before = await box(primary(page));
      await run(page);
      const dl = await box(downloadLink(page));
      expect([dl[0], dl[2], dl[3]], "Download's left edge, width and height").toEqual([before[0], before[2], before[3]]);
    });
  }

  for (const slug of ["merge-pdf", "alternate-mix-pdf"]) {
    test(`AC-2037: ${slug} keeps its Add in the row over the pages, with one file or two`, async ({ page }, info) => {
      test.skip(isDesktop(info.project.name), "the bar is the phone's");
      await page.setViewportSize(PHONE);
      await open(page, slug, "three-pages.pdf");
      expect(await pickers(page), "one file").toEqual(["row"]);
      const one = await box(primary(page));
      await add(page, "twelve.pdf");
      expect(await pickers(page), "two files").toEqual(["row"]);
      expect(await box(primary(page))).toEqual(one);
    });
  }

  test("AC-2038: the password field is as high as a text field, in Protect and in the password dialog", async ({ page }, info) => {
    if (!isDesktop(info.project.name)) await page.setViewportSize(PHONE);
    await open(page, "protect-pdf", "three-pages.pdf");
    const field = page.locator("#protect-open").locator("visible=true");
    expect((await box(field))[3]).toBe(44);
    // The eye stays inside the field, centered on it.
    const eye = await box(page.getByRole("button", { name: "Show password" }).locator("visible=true"));
    const f = await box(field);
    expect(eye[1] - f[1], "the eye is centered in the field").toBe(f[1] + f[3] - (eye[1] + eye[3]));
    await open(page, "rotate-pdf");
    await pick(page, "user-pw.pdf");
    await expect(passwordField(page)).toBeVisible();
    expect((await box(passwordField(page)))[3]).toBe(44);
  });

  test("AC-2038: the editor's picker is as high as every landing's", async ({ page }) => {
    for (const slug of ["merge-pdf", "edit-pdf", "sign-pdf"]) {
      await page.goto(`/${slug}`);
      await expect(page.locator("[data-testid=tool-flow][data-hydrated], [data-testid=editor][data-hydrated]")).toBeVisible();
      // Polled: the card's entrance scales it for a moment.
      await expect.poll(async () => (await box(page.getByTestId("drop-card").getByRole("button", { name: /^Choose / }).first()))[3], slug).toBe(56);
    }
  });

  for (const width of [1280, 1366, 1440]) {
    test(`AC-2039: at ${width} px Split's "Every N" error is under the stepper and leaves More options free`, async ({ page }, info) => {
      test.skip(!isDesktop(info.project.name), "the top row is the desktop's");
      await page.setViewportSize({ width, height: 720 });
      await open(page, "split-pdf", "twelve.pdf");
      await splitMode(page, "Every N pages");
      await stepper(page).fill("0");
      await stepper(page).blur();
      const error = page.getByTestId("field-error");
      await expect(error).toBeVisible();
      const e = await box(error);
      const s = await box(page.getByTestId("number-stepper"));
      expect(e[1], "under the stepper").toBeGreaterThanOrEqual(s[1] + s[3]);
      expect(e[0], "starting at its left edge").toBe(s[0]);
      const more = page.getByTestId("more-options");
      const m = await box(more);
      expect(e[1] >= m[1] + m[3] || e[0] + e[2] <= m[0] || e[0] >= m[0] + m[2], "the error and More options do not overlap").toBe(true);
      // A press on More options reaches More options.
      expect(await more.evaluate((el) => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!hit && el.contains(hit); })).toBe(true);
    });
  }
});
