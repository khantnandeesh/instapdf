/**
 * F14 key checks G-7 (both server tools), on the build with cloud sources (the CI "cloud" rows): a file
 * brought in from a cloud is then uploaded for the conversion, so the sources menu and the provider
 * window say that, in the page's own privacy words, and never that the file stays on the device.
 * (A browser tool's menu and window keep their words: e2e/f23/pick.spec.ts.)
 */
import { expect, test } from "@playwright/test";
import { caret, openWindow, pickSource } from "../f23/support";
import { cloudOn } from "../support/flow";
import { mockJobs, mockServerTools } from "../support/jobs";

const UPLOADED = "Uploaded securely, deleted after 2 hours.";

for (const slug of ["word-to-pdf", "html-to-pdf"]) {
  test(`G-7: ${slug}: the sources menu and the Google Drive window say the file is uploaded and deleted`, async ({ page }) => {
    test.skip(!cloudOn, "the sources menu is in the build with cloud sources");
    await mockServerTools(page);
    await mockJobs(page);
    await page.goto(`/${slug}`);
    await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
    // The same words as the line under the picker: one source for both.
    await expect(page.getByTestId("privacy-intro")).toHaveText(UPLOADED);
    await caret(page).click();
    await expect(page.getByRole("menu")).toHaveAccessibleDescription(UPLOADED);
    await expect(page.getByRole("menu").locator("..")).not.toContainText(/straight to this device/i);
    const win = await openWindow(page, () => pickSource(page, "Google Drive"));
    await expect(win.getByTestId("cloud-privacy")).toHaveText(`${UPLOADED} We never see your Google Drive sign‑in.`);
    await expect(win.getByTestId("cloud-privacy")).not.toContainText(/straight to|never see them/);
  });
}
