/**
 * F17 AC-1298: the camera works when Fill & sign is reached by a link inside the site, which is how
 * most visitors arrive. A document keeps the Permissions-Policy it was loaded with, so a policy that
 * allowed the camera on the editor pages alone left it blocked after an in-site link. This runs the
 * browser's real getUserMedia against Chromium's stand-in camera: nothing is stubbed.
 */
import { expect, test } from "@playwright/test";

test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

test("AC-1298: arriving at Fill & sign by a link, the camera opens, a photo is taken and the camera stops", async ({ page }) => {
  test.skip(page.viewportSize()!.width < 1024, "the live view is for computers; a phone uses its own camera app");
  await page.goto("/");
  // A link of the site's own, followed without a fresh document.
  await page.evaluate(() => ((window as unknown as { __same: boolean }).__same = true));
  const link = page.locator('a[href="/sign-pdf"]').first();
  await link.scrollIntoViewIfNeeded();
  await link.click();
  await page.waitForURL("**/sign-pdf");
  expect(await page.evaluate(() => (window as unknown as { __same?: boolean }).__same)).toBe(true);

  await page.getByTestId("editor-input").setInputFiles("tests/fixtures/forms/form-basic.pdf");
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("s");
  const dialog = page.getByTestId("sign-dialog");
  await dialog.getByRole("radio", { name: "Upload" }).click();
  await dialog.getByTestId("sign-camera").click();
  await expect(dialog.getByTestId("sign-shot")).toBeEnabled({ timeout: 15_000 });
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  // Leaving the tab ends the camera view: coming back shows the buttons, not a camera that starts by itself (eval G-13).
  await dialog.getByRole("radio", { name: "Type" }).click();
  await dialog.getByRole("radio", { name: "Upload" }).click();
  await expect(dialog.getByTestId("sign-live")).toHaveCount(0);
  await dialog.getByTestId("sign-camera").click();
  await expect(dialog.getByTestId("sign-shot")).toBeEnabled({ timeout: 15_000 });
  await dialog.getByTestId("sign-shot").click();
  // The stand-in camera shows a test pattern, not ink on paper: either answer means the frame was taken and read.
  await expect(dialog.getByRole("img", { name: "Photographed signature" }).or(dialog.getByRole("alert"))).toBeVisible();
  await expect(dialog.getByTestId("sign-live")).toHaveCount(0);
});
