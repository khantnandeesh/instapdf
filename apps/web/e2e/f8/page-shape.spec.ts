/** F8 Crop, Resize, Flip, N-up: spec docs/specs/f8-page-shape.md, AC-1000 onwards. The engines' geometry is unit tested. */
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { downloadResult, fixtureBytes, flow, loadPlain, pick, primary, run, textsOf, tiles } from "../support/flow";

async function open(page: Page, slug: string, ...names: string[]) {
  await page.goto(`/${slug}`);
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  await pick(page, ...names);
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
}
const sizes = async (bytes: Uint8Array) => (await loadPlain(bytes)).getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())]);
const status = (page: Page) => page.getByTestId("dock-status");

test.describe("Flip", () => {
  test("AC-1000, AC-1004: the pages are shown mirrored and the file comes out with the same pages", async ({ page }) => {
    await open(page, "flip-pdf", "three-pages.pdf");
    await expect(primary(page)).toHaveText("Flip 3 pages");
    await expect(page.locator(".ip-flip--horizontal")).toHaveCount(3);
    await page.getByRole("radio", { name: "Top to bottom" }).click();
    await expect(page.locator(".ip-flip--vertical")).toHaveCount(3);
    await run(page);
    const out = await downloadResult(page);
    expect(out.name).toBe("three-pages.pdf");
    expect(await textsOf(out.bytes)).toEqual(await textsOf(await fixtureBytes("three-pages.pdf")));
    expect(await sizes(out.bytes)).toEqual(await sizes(await fixtureBytes("three-pages.pdf")));
  });

  test("AC-1003: a picked page is the only one flipped", async ({ page }) => {
    await open(page, "flip-pdf", "three-pages.pdf");
    await tiles(page).nth(1).locator("[data-tile-button]").click();
    await expect(primary(page)).toHaveText("Flip 1 page");
    await expect(page.locator(".ip-flip--horizontal")).toHaveCount(1);
  });
});

test.describe("Resize", () => {
  test("AC-1053: a typed size reads whole in its field from 800 to 1440 and on phones", async ({ page }, info) => {
    for (const width of info.project.name === "desktop" ? [800, 1024, 1280, 1366, 1439, 1440] : [page.viewportSize()!.width]) {
      await page.setViewportSize({ width, height: 664 });
      await open(page, "resize-pdf", "twelve.pdf");
      await page.getByRole("radio", { name: "Custom" }).click();
      for (const side of ["width", "height"]) {
        const field = page.locator(`input[id$=-${side}]`);
        await field.fill("297.5");
        expect(await field.evaluate((f: HTMLInputElement) => f.scrollWidth - f.clientWidth), `${side} at ${width}: nothing cut off`).toBeLessThanOrEqual(0);
      }
      // The unit choice is whole and on top: nothing beside it covers it (it slid under Add files at 800).
      const clear = await page.getByRole("radio", { name: "in", exact: true }).evaluate((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.right - 3, r.top + r.height / 2);
        return !!hit && (el === hit || el.contains(hit) || (el as HTMLInputElement).labels?.[0]?.contains(hit) || hit.contains(el));
      });
      expect(clear, `unit at ${width}: not covered`).toBe(true);
    }
  });

  test("AC-1012: every page goes onto the chosen paper", async ({ page }) => {
    await open(page, "resize-pdf", "mixed-sizes-f4.pdf");
    await page.getByLabel("Paper", { exact: true }).selectOption("letter");
    await run(page);
    const out = await sizes((await downloadResult(page)).bytes);
    // Upright pages get the paper upright, wide pages on its side.
    for (const s of out) expect([[612, 792], [792, 612]]).toContainEqual(s);
  });

  test("AC-1010, AC-1015: margins grow the page; a margin that is not a number keeps the button waiting", async ({ page }) => {
    await open(page, "resize-pdf", "three-pages.pdf");
    const before = await sizes(await fixtureBytes("three-pages.pdf"));
    await page.getByRole("radio", { name: "Margins" }).click();
    const field = page.getByLabel("Margin on every side, mm", { exact: true });
    await field.fill("abc");
    await expect(status(page)).toHaveText("Enter a margin");
    await expect(primary(page)).toBeDisabled();
    await field.fill("25.4");
    await expect(primary(page)).toBeEnabled();
    await run(page);
    const after = await sizes((await downloadResult(page)).bytes);
    expect(after).toEqual(before.map(([w, h]) => [w + 144, h + 144]));
  });
});

test.describe("Resize, typed size", () => {
  test("AC-1049: a typed width and height is the size every page gets; each page shows its size now and after", async ({ page }) => {
    await open(page, "resize-pdf", "three-pages.pdf");
    // The fixture is A4 and the default paper is A4: nothing to become.
    await expect(tiles(page).first().getByRole("button").first()).toHaveAttribute("aria-label", "Page 1 of 3, A4");
    await page.getByRole("radio", { name: "Custom" }).click();
    const width = page.getByLabel("Width, mm", { exact: true });
    await width.fill("");
    await expect(status(page)).toHaveText("Enter a width and a height, 10 to 5,080 mm");
    await expect(primary(page)).toBeDisabled();
    await width.fill("100");
    await page.getByLabel("Height, mm", { exact: true }).fill("50");
    await expect(tiles(page).first().getByRole("button").first()).toHaveAttribute("aria-label", "Page 1 of 3, A4, becomes 100 × 50 mm");
    await run(page);
    expect(await sizes((await downloadResult(page)).bytes)).toEqual([[283, 142], [283, 142], [283, 142]]);
  });
});

test.describe("N-up", () => {
  test("AC-1045: 32 per sheet is on offer and counts the sheets", async ({ page }) => {
    await open(page, "n-up-pdf", "twelve.pdf");
    await page.getByRole("radio", { name: "32", exact: true }).click();
    await expect(status(page)).toHaveText("12 pages · 1 sheet");
    await run(page);
    expect(await sizes((await downloadResult(page)).bytes)).toHaveLength(1);
  });

  test("AC-1030, AC-1035: the status counts the sheets and the file has that many", async ({ page }) => {
    await open(page, "n-up-pdf", "twelve.pdf");
    await expect(status(page)).toHaveText("12 pages · 6 sheets");
    await page.getByRole("radio", { name: "4", exact: true }).click();
    await expect(status(page)).toHaveText("12 pages · 3 sheets");
    await run(page);
    const out = (await downloadResult(page)).bytes;
    const [w, h] = (await sizes(await fixtureBytes("twelve.pdf")))[0];
    expect(await sizes(out)).toEqual([[w * 2, h * 2], [w * 2, h * 2], [w * 2, h * 2]]);
    expect((await textsOf(out))[0]).toContain("Twelve 4");
  });
});

test.describe("Crop", () => {
  test("AC-1023, AC-1024: Trim margins measures every page, shows what stays and crops all pages alike", async ({ page }) => {
    await open(page, "crop-pdf", "twelve.pdf");
    await expect(status(page)).toHaveText("12 pages will be cropped");
    await expect(page.getByTestId("keep-area").first()).toBeVisible();
    await run(page);
    const out = await sizes((await downloadResult(page)).bytes);
    const [w, h] = (await sizes(await fixtureBytes("twelve.pdf")))[0];
    expect(out).toHaveLength(12);
    expect(new Set(out.map((s) => s.join("x"))).size).toBe(1);
    expect(out[0][0]).toBeLessThan(w / 2);
    expect(out[0][1]).toBeLessThan(h / 4);
  });

  test("AC-1020, AC-1025: Choose area waits for a box; Fit to content sets it; the result is that size", async ({ page }) => {
    await open(page, "crop-pdf", "twelve.pdf");
    await page.getByRole("radio", { name: "Choose area" }).click();
    await expect(status(page)).toHaveText("Set the crop area");
    await expect(primary(page)).toBeDisabled();
    await page.getByTestId("choose-area").click();
    await expect(page.getByTestId("area-text")).toHaveText(/^Result: \d+ × \d+ mm$/);
    const first = await page.getByTestId("area-text").innerText();
    await page.getByTestId("fit-content").click();
    await expect(page.getByTestId("area-text")).not.toHaveText(first);
    await expectNoSeriousAxeViolations(page, "Crop, area dialog");
    await page.getByRole("dialog").getByRole("button", { name: "Done", exact: true }).click();
    await expect(primary(page)).toBeEnabled();
    await run(page);
    const out = await sizes((await downloadResult(page)).bytes);
    const [w, h] = (await sizes(await fixtureBytes("twelve.pdf")))[0];
    expect(out[0][0]).toBeLessThan(w / 2);
    expect(out[0][1]).toBeLessThan(h / 4);
  });

  test("AC-1052: on a short screen the box is drawn on the page picture itself: a box over the whole picture keeps the whole page", async ({ page }) => {
    // 632 px tall: the picture is narrower than the dialog, where the frame once stayed wide (eval run 2).
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 632 });
    await open(page, "crop-pdf", "twelve.pdf");
    await page.getByRole("radio", { name: "Choose area" }).click();
    await page.getByTestId("choose-area").click();
    const dialog = page.getByRole("dialog");
    const frame = dialog.locator(".ip-area");
    const picture = dialog.locator(".ip-area canvas");
    await expect(picture).toBeVisible();
    // Measured once the dialog has finished opening.
    await dialog.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
    const f = (await frame.boundingBox())!;
    const c = (await picture.boundingBox())!;
    expect(Math.abs(f.width - c.width), "frame as wide as the picture").toBeLessThanOrEqual(1);
    expect(Math.abs(f.x - c.x)).toBeLessThanOrEqual(1);
    // A box dragged over 5% to 95% of the picture keeps about 90% of the page each way.
    await page.mouse.move(c.x + c.width * 0.05, c.y + c.height * 0.05);
    await page.mouse.down();
    await page.mouse.move(c.x + c.width * 0.5, c.y + c.height * 0.5, { steps: 4 });
    await page.mouse.move(c.x + c.width * 0.95, c.y + c.height * 0.95, { steps: 4 });
    await page.mouse.up();
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await run(page);
    const out = await sizes((await downloadResult(page)).bytes);
    const [w, h] = (await sizes(await fixtureBytes("twelve.pdf")))[0];
    // The wide-frame fault kept 42%; a small phone picture rounds a little.
    expect(out[0][0] / w).toBeGreaterThan(0.75);
    expect(out[0][0] / w).toBeLessThan(0.95);
    expect(out[0][1] / h).toBeGreaterThan(0.75);
  });

  test("AC-1026: a page with nothing to trim says so", async ({ page }) => {
    await open(page, "crop-pdf", "full-bleed.pdf");
    await expect(status(page)).toHaveText("No white margins to trim");
    await expect(primary(page)).toBeDisabled();
  });

  test("AC-1050, AC-1051: typed cuts move the box; a box for each page crops that page alone; Fit to all pages holds every page", async ({ page }) => {
    await open(page, "crop-pdf", "three-pages.pdf");
    const [w, h] = (await sizes(await fixtureBytes("three-pages.pdf")))[0];
    await page.getByRole("radio", { name: "Choose area" }).click();
    await page.getByTestId("choose-area").click();
    const dialog = page.getByRole("dialog");
    // One box for all pages, fitted to all of them: no page loses content.
    await expect(dialog.getByTestId("fit-content")).toHaveText("Fit to all pages");
    const first = await dialog.getByTestId("area-text").innerText();
    await dialog.getByTestId("fit-content").click();
    await expect(dialog.getByTestId("area-text")).toHaveText(/^Result: /);
    await expect(dialog.getByTestId("area-text")).not.toHaveText(first);
    await expect(dialog.getByTestId("fit-content")).toBeFocused();
    // A cut that leaves nothing is refused and said so; the box stays.
    const fitted = await dialog.getByTestId("area-text").innerText();
    await dialog.getByLabel("Left", { exact: true }).fill("900");
    await expect(dialog.getByTestId("area-text")).toHaveText("Left: type a cut in mm that leaves some of the page. The box has not moved.");
    await expect(dialog.getByLabel("Left", { exact: true })).toHaveAttribute("aria-invalid", "true");
    await dialog.getByLabel("Left", { exact: true }).fill("0");
    await expect(dialog.getByTestId("area-text")).not.toHaveText(/Left:/);
    expect(fitted).toMatch(/^Result: /);
    // A box per page: page 2 gets typed cuts, the others keep the shared box.
    await dialog.getByRole("switch", { name: "A box per page" }).click();
    await expect(dialog.getByTestId("fit-content")).toHaveText("Fit to content");
    await dialog.getByRole("button", { name: "Next page" }).click();
    for (const side of ["Top", "Right", "Bottom", "Left"]) await dialog.getByLabel(side, { exact: true }).fill("25.4");
    await expect(dialog.getByTestId("area-text")).toHaveText(`Result: ${Math.round((w - 144) / (72 / 25.4))} × ${Math.round((h - 144) / (72 / 25.4))} mm`);
    await expectNoSeriousAxeViolations(page, "Crop, area dialog with a box for each page");
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await run(page);
    const out = await sizes((await downloadResult(page)).bytes);
    expect(out[1]).toEqual([w - 144, h - 144]);
    expect(out[0]).toEqual(out[2]);
    expect(out[0]).not.toEqual(out[1]);
  });
});
