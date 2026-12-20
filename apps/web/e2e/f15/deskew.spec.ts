import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { PDFArray, PDFDocument, decodePDFRawStream, type PDFRawStream } from "@cantoo/pdf-lib";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { downloadResult, fx, primary, run } from "../support/flow";

/** The matrix the page's content is drawn through, when it was turned. */
async function turnOf(bytes: Uint8Array, index: number) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const contents = doc.getPage(index).node.Contents();
  const first = contents instanceof PDFArray ? doc.context.lookup(contents.get(0)) : contents;
  const text = new TextDecoder("latin1").decode(decodePDFRawStream(first as PDFRawStream).decode());
  const m = /^q ([-\d.]+) ([-\d.]+) [-\d.]+ [-\d.]+ [-\d.]+ [-\d.]+ cm/.exec(text);
  // Degrees clockwise as seen: the matrix holds the same angle the other way.
  return m ? (-Math.atan2(Number(m[2]), Number(m[1])) * 180) / Math.PI : 0;
}

test.describe("Deskew", () => {
  test("AC-1520: tilted pages are found, shown straightened, and turned in the file; the straight page is left alone", async ({ page }) => {
    await page.goto("/deskew-pdf");
    await page.getByTestId("file-input").setInputFiles(fx("tilted.pdf"));
    await expect(page.getByText("3 pages to straighten")).toBeVisible();
    const tiles = page.locator("[data-page-index]");
    await expect(tiles.nth(0)).toContainText(/−(2\.9|3\.0|3\.1)°/);
    await expect(tiles.nth(1)).toContainText(/\+1\.[456]°/);
    await expectNoSeriousAxeViolations(page, "Deskew, loaded");
    await run(page);
    const out = await downloadResult(page);
    expect(out.name).toBe("tilted.pdf");
    expect(Math.abs((await turnOf(out.bytes, 0)) + 3)).toBeLessThanOrEqual(0.15);
    expect(Math.abs((await turnOf(out.bytes, 1)) - 1.5)).toBeLessThanOrEqual(0.15);
    expect(await turnOf(out.bytes, 2)).toBe(0);
    expect(Math.abs((await turnOf(out.bytes, 3)) + 0.6)).toBeLessThanOrEqual(0.15);
  });

  test("AC-1521: a page is set by hand in the dialog, a tenth of a degree at a time, and can go back to the detected turn", async ({ page }) => {
    await page.goto("/deskew-pdf");
    await page.getByTestId("file-input").setInputFiles(fx("tilted.pdf"));
    await expect(page.getByText("3 pages to straighten")).toBeVisible();
    await page.locator("[data-page-index='2'] [data-tile-button]").click();
    const dialog = page.getByRole("dialog", { name: "Straighten this page" });
    await expect(dialog.getByTestId("turn-value")).toHaveText("0.0°");
    await dialog.getByRole("button", { name: "Larger turn" }).click();
    await dialog.getByRole("button", { name: "Larger turn" }).click();
    await expect(dialog.getByTestId("turn-value")).toHaveText("+0.2°");
    await expect(dialog.getByTestId("straighten-frame")).toHaveAttribute("data-turn", "0.2");
    await expectNoSeriousAxeViolations(page, "Deskew, dialog");
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(page.getByText("4 pages to straighten")).toBeVisible();
    await page.locator("[data-page-index='2'] [data-tile-button]").click();
    await dialog.getByTestId("use-detected").click();
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(page.getByText("3 pages to straighten")).toBeVisible();
  });

  test("AC-1522: slight tilts can be skipped; a file with nothing to straighten says so", async ({ page }) => {
    await page.goto("/deskew-pdf");
    await page.getByTestId("file-input").setInputFiles(fx("tilted.pdf"));
    await expect(page.getByText("3 pages to straighten")).toBeVisible();
    // Page 4 is tilted by 0.6°: a slight tilt, left alone once the option is on.
    await page.getByRole("switch", { name: /Skip slight tilts/ }).check({ force: true });
    await expect(page.getByText("2 pages to straighten")).toBeVisible();
    await expect(page.locator("[data-page-index='3']")).not.toContainText("°");
    await page.goto("/deskew-pdf");
    await page.getByTestId("file-input").setInputFiles(fx("twelve.pdf"));
    await expect(page.getByText("Every page is straight").first()).toBeVisible();
    await expect(primary(page)).toBeDisabled();
  });

  test("AC-2009, AC-2015 on Deskew: Odd, Even and All set which pages are straightened; a choice with no page straightens none", async ({ page }) => {
    await page.goto("/deskew-pdf");
    await page.getByTestId("file-input").setInputFiles(fx("tilted.pdf"));
    // Pages 1, 2 and 4 are tilted; page 3 is straight.
    await expect(page.getByText("3 pages to straighten")).toBeVisible();
    await page.getByTestId("more-options").click();
    const scope = (name: string) => page.getByTestId("more-options-dialog").getByRole("radio", { name, exact: true });
    await scope("Odd").click();
    await expect(page.getByText("1 page to straighten")).toBeVisible();
    await expect(page.locator("[data-page-index='1']")).not.toContainText("°");
    await scope("Even").click();
    await expect(page.getByText("2 pages to straighten")).toBeVisible();
    await expect(page.locator("[data-page-index='0']")).not.toContainText("°");
    // A list that picks only the straight page: nothing to do, and the run waits (it is not "every page").
    await page.getByTestId("more-options-dialog").getByRole("textbox", { name: "Pages" }).fill("3");
    await expect(page.getByTestId("dock-status")).not.toContainText("to straighten");
    await expect(primary(page)).toBeDisabled();
    await scope("All").click();
    await expect(page.getByText("3 pages to straighten")).toBeVisible();
    await scope("Even").click();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await run(page);
    const out = await downloadResult(page);
    expect(await turnOf(out.bytes, 0)).toBe(0);
    expect(Math.abs((await turnOf(out.bytes, 1)) - 1.5)).toBeLessThanOrEqual(0.15);
    expect(await turnOf(out.bytes, 2)).toBe(0);
    expect(Math.abs((await turnOf(out.bytes, 3)) + 0.6)).toBeLessThanOrEqual(0.15);
    // Start over forgets the choice.
    await page.getByRole("button", { name: "Start over" }).click();
    await page.getByTestId("file-input").setInputFiles(fx("tilted.pdf"));
    await expect(page.getByText("3 pages to straighten")).toBeVisible();
    await expect(page.getByTestId("more-options-count")).toHaveCount(0);
  });

  test("AC-2015 on Deskew: Even in a one-page file straightens nothing, and the run waits", async ({ page }) => {
    // The first page of the fixture alone: one page, tilted.
    const from = await PDFDocument.load(await readFile(fx("tilted.pdf")));
    const one = await PDFDocument.create();
    one.addPage((await one.copyPages(from, [0]))[0]);
    await page.goto("/deskew-pdf");
    await page.getByTestId("file-input").setInputFiles({ name: "one-tilted.pdf", mimeType: "application/pdf", buffer: Buffer.from(await one.save()) });
    await expect(page.getByText("1 page to straighten")).toBeVisible();
    await page.getByTestId("more-options").click();
    await page.getByTestId("more-options-dialog").getByRole("radio", { name: "Even", exact: true }).click();
    // The reason is the choice, not "every page is straight" (the page is tilted).
    await expect(page.getByTestId("dock-status")).toHaveText("No page matches the Pages choice");
    await expect(page.locator("[data-page-index='0']")).not.toContainText("°");
    await expect(primary(page)).toBeDisabled();
    await expect(page.getByTestId("more-options-count")).toHaveAttribute("data-count", "1");
    // A page set by hand counts wherever it is (F15): it can run, outside the choice.
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.locator("[data-page-index='0'] [data-tile-button]").click();
    const dialog = page.getByRole("dialog", { name: "Straighten this page" });
    await dialog.getByRole("button", { name: "Larger turn" }).click();
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(page.getByText("1 page to straighten")).toBeVisible();
    await expect(primary(page)).toBeEnabled();
    await page.locator("[data-page-index='0'] [data-tile-button]").click();
    await dialog.getByTestId("leave-as-is").click();
    await dialog.getByRole("button", { name: "Done" }).click();
    await page.locator("[data-page-index='0'] [data-tile-button]").click();
    await dialog.getByTestId("use-detected").click();
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(page.getByTestId("dock-status")).toHaveText("No page matches the Pages choice");
    await page.getByTestId("more-options").click();
    await page.getByTestId("more-options-dialog").getByRole("radio", { name: "All", exact: true }).click();
    await expect(page.getByText("1 page to straighten")).toBeVisible();
    await expect(primary(page)).toBeEnabled();
  });

  test("AC-1523: the run can be kept to chosen pages, and one click in the dialog leaves a page as it is", async ({ page }) => {
    await page.goto("/deskew-pdf");
    await page.getByTestId("file-input").setInputFiles(fx("tilted.pdf"));
    await expect(page.getByText("3 pages to straighten")).toBeVisible();
    // More options, "Pages" (spec U2): the shared page choice, where a list keeps the fix to those pages.
    await page.getByTestId("more-options").click();
    const only = page.getByTestId("more-options-dialog").getByRole("textbox", { name: "Pages" });
    await only.fill("2-4");
    await expect(page.getByText("2 pages to straighten")).toBeVisible();
    await expect(page.locator("[data-page-index='0']")).not.toContainText("°");
    // A page number the file does not have is said, and the run waits.
    await only.fill("2-9");
    await expect(primary(page)).toBeDisabled();
    await only.fill("2-4");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    // Page 2: left as it is with one click, and brought back with another.
    await page.locator("[data-page-index='1'] [data-tile-button]").click();
    const dialog = page.getByRole("dialog", { name: "Straighten this page" });
    await dialog.getByTestId("leave-as-is").click();
    await expect(dialog.getByTestId("turn-value")).toHaveText("0.0°");
    await expect(dialog.getByTestId("leave-as-is")).toBeDisabled();
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(page.getByText("1 page to straighten")).toBeVisible();
    await run(page);
    const out = await downloadResult(page);
    expect(await turnOf(out.bytes, 0)).toBe(0);
    expect(await turnOf(out.bytes, 1)).toBe(0);
    expect(await turnOf(out.bytes, 2)).toBe(0);
    expect(Math.abs((await turnOf(out.bytes, 3)) + 0.6)).toBeLessThanOrEqual(0.15);
  });
});
