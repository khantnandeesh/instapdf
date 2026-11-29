/** F7 Split variants: spec docs/specs/f7-split-variants.md, AC-900 onwards. */
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { downloadResult, flow, pick, primary, run, textsOf, unzip } from "../support/flow";

async function open(page: Page, slug: string, ...names: string[]) {
  await page.goto(`/${slug}`);
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  if (names.length) await pick(page, ...names);
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
}
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 640;

test.describe("Split by bookmarks", () => {
  test("AC-900, AC-901: a file starts at each top-level bookmark and is named after it", async ({ page }) => {
    await open(page, "split-pdf-by-bookmarks", "twelve.pdf");
    await expect(primary(page)).toHaveText("Split into 3 files");
    await expect(page.getByTestId("cut-line")).toHaveCount(2);
    await run(page);
    const files = unzip((await downloadResult(page)).bytes);
    expect(Object.keys(files)).toEqual(["01 Intro.pdf", "02 Middle.pdf", "03 End.pdf"]);
    expect(await textsOf(files["02 Middle.pdf"])).toEqual(["Twelve 5", "Twelve 6", "Twelve 7", "Twelve 8", "Twelve 9"]);
  });

  test("AC-950: with the extra end page, each file also ends with the page the next one starts on", async ({ page }) => {
    await open(page, "split-pdf-by-bookmarks", "twelve.pdf");
    await page.getByRole("button", { name: /More options/ }).click();
    await page.getByRole("switch", { name: "Overlap one page between files" }).check({ force: true });
    await page.keyboard.press("Escape");
    await run(page);
    const files = unzip((await downloadResult(page)).bytes);
    expect(await textsOf(files["02 Middle.pdf"])).toEqual(["Twelve 5", "Twelve 6", "Twelve 7", "Twelve 8", "Twelve 9", "Twelve 10"]);
    // The last file has no next one.
    expect((await textsOf(files["03 End.pdf"])).at(-1)).toBe("Twelve 12");
  });

  test("AC-902: a deeper level splits at its bookmarks and keeps the pages before the first one", async ({ page }) => {
    await open(page, "split-pdf-by-bookmarks", "twelve.pdf");
    await page.getByLabel("Bookmark level").selectOption("2");
    await expect(primary(page)).toHaveText("Split into 2 files");
    await run(page);
    const files = unzip((await downloadResult(page)).bytes);
    expect(Object.keys(files)).toEqual(["01 twelve-1-5.pdf", "02 Detail.pdf"]);
  });

  test("AC-903: the title filter keeps only matching bookmarks", async ({ page }) => {
    await open(page, "split-pdf-by-bookmarks", "twelve.pdf");
    if (isPhone(page)) await page.getByRole("button", { name: /More options/ }).click();
    await page.getByLabel("Title contains").locator("visible=true").fill("end");
    if (isPhone(page)) await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
    await expect(primary(page)).toHaveText("Split into 2 files");
    await expect(page.getByTestId("cut-line")).toHaveCount(1);
  });

  test("AC-904: a mark can still be moved by hand", async ({ page }) => {
    await open(page, "split-pdf-by-bookmarks", "twelve.pdf");
    // The bookmarks place their marks first; a mark moved before that would be replaced by them.
    await expect(primary(page)).toHaveText("Split into 3 files");
    await page.getByRole("button", { name: "Split after page 2", exact: true }).click();
    await expect(primary(page)).toHaveText("Split into 4 files");
    // Adding a file keeps the mark that was moved by hand.
    await pick(page, "alpha.pdf");
    await expect(primary(page)).toHaveText("Split into 6 files");
    await expect(page.getByRole("button", { name: "Split after page 2", exact: true }).first()).toHaveAttribute("aria-pressed", "true");
  });

  test("AC-905: a file with no bookmarks says so and the button waits", async ({ page }) => {
    await open(page, "split-pdf-by-bookmarks", "three-pages.pdf");
    await expect(page.getByTestId("dock-status")).toHaveText("This PDF has no bookmarks");
    await expect(primary(page)).toBeDisabled();
  });
});

test.describe("Split by size", () => {
  test("AC-910, AC-911: every part stays under the limit, pages in order, none lost", async ({ page }) => {
    await open(page, "split-pdf-by-size", "sixty-pages.pdf");
    await page.getByRole("radio", { name: "KB" }).click();
    await page.getByLabel("Largest file size").fill("20");
    await expect(page.getByTestId("dock-status")).toContainText("files up to 20 KB");
    await run(page);
    const files = Object.entries(unzip((await downloadResult(page)).bytes));
    expect(files.length).toBeGreaterThan(1);
    let pages = 0;
    for (const [name, bytes] of files) {
      expect(bytes.length, name).toBeLessThanOrEqual(20 * 1024);
      pages += (await textsOf(bytes)).length;
    }
    expect(pages).toBe(60);
    // Greedy: each part but the last could not have taken one more page; so at most one part is under half.
    expect(files.filter(([, b]) => b.length < 10 * 1024).length).toBeLessThanOrEqual(1);
  });

  test("AC-912: a file already under the limit stays one file and the result says so", async ({ page }) => {
    await open(page, "split-pdf-by-size", "three-pages.pdf");
    await run(page);
    await expect(page.getByText("three-pages.pdf is already under the limit, so it stays one file.")).toBeVisible();
    expect((await downloadResult(page)).name).toBe("three-pages.pdf");
  });

  test("AC-913: a limit that is not a usable number keeps the button waiting", async ({ page }) => {
    await open(page, "split-pdf-by-size", "three-pages.pdf");
    await page.getByRole("radio", { name: "KB" }).click();
    await page.getByLabel("Largest file size").fill("5");
    await expect(primary(page)).toBeDisabled();
    await expect(page.getByTestId("dock-status")).toHaveText("At least 20 KB");
    await page.getByLabel("Largest file size").fill("");
    await expect(page.getByTestId("dock-status")).toHaveText("Enter a size");
  });
});

test.describe("Split in half", () => {
  /** Landscape sheets with a word in each half. */
  async function sheets(labels: [string, string][]) {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const [l, r] of labels) {
      const p = doc.addPage([842, 595]);
      p.drawText(l, { x: 100, y: 300, size: 30, font });
      p.drawText(r, { x: 521, y: 300, size: 30, font });
    }
    return { name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
  }
  async function openWith(page: Page, labels: [string, string][]) {
    await page.goto("/split-pdf-in-half");
    await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
    await page.getByTestId("file-input").setInputFiles(await sheets(labels));
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
  }
  const sizes = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPages().map((p) => [Math.round(p.getCropBox().width), Math.round(p.getCropBox().height)]);

  test("AC-920: every sheet becomes two pages of half the width", async ({ page }) => {
    await openWith(page, [["L1", "R1"], ["L2", "R2"]]);
    await expect(primary(page)).toHaveText("Split 2 pages in half");
    await run(page);
    const out = await downloadResult(page);
    expect(out.name).toBe("scan.pdf");
    expect(await sizes(out.bytes)).toEqual([[421, 595], [421, 595], [421, 595], [421, 595]]);
  });

  test("AC-922: only the picked pages are cut; the others stay whole", async ({ page }) => {
    await openWith(page, [["Cover", "page"], ["L2", "R2"]]);
    await page.getByRole("button", { name: "Page 2 of 2" }).click();
    await expect(primary(page)).toHaveText("Split 1 page in half");
    await run(page);
    expect(await sizes((await downloadResult(page)).bytes)).toEqual([[842, 595], [421, 595], [421, 595]]);
  });

  test("AC-951, AC-952: a page of another shape stays whole by itself; the cut line can be moved off the middle", async ({ page }) => {
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    doc.addPage([842, 595]);
    doc.addPage([842, 595]);
    await page.goto("/split-pdf-in-half");
    await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
    await page.getByTestId("file-input").setInputFiles({ name: "book.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    // The upright cover is not cut; the two spreads show the line.
    await expect(primary(page)).toHaveText("Split 2 pages in half");
    await expect(page.getByTestId("dock-status")).toHaveText("2 of 3 pages");
    await expect(page.getByTestId("half-line")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Page 1 of 3, stays whole" })).toBeVisible();
    await page.getByRole("button", { name: /More options/ }).click();
    const slider = page.getByRole("slider", { name: "Cut line" });
    await slider.focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("cut-at")).toHaveText("40% from the left or top");
    await expectNoSeriousAxeViolations(page, "Split in half, more options");
    await page.keyboard.press("Escape");
    await run(page);
    expect(await sizes((await downloadResult(page)).bytes)).toEqual([[595, 842], [337, 595], [505, 595], [337, 595], [505, 595]]);
  });

  test("AC-925: Top / bottom cuts the other way", async ({ page }) => {
    await openWith(page, [["L1", "R1"]]);
    if ((page.viewportSize()?.width ?? 0) < 1024 && !(await page.getByRole("radio", { name: "Top / bottom" }).isVisible())) await page.getByRole("button", { name: /Options/ }).click();
    await page.getByRole("radio", { name: "Top / bottom" }).click();
    await page.keyboard.press("Escape");
    await run(page);
    expect(await sizes((await downloadResult(page)).bytes)).toEqual([[842, 298], [842, 298]]);
  });
});

test.describe("Split by text", () => {
  /** Drags a box over the page in the dialog, in fractions of the page. */
  async function drawBox(page: Page, from: [number, number], to: [number, number]) {
    // The hover waits until the dialog has stopped moving in, so the box is measured where it stays.
    await page.getByTestId("area-select").hover();
    // From 1024 px the page fills a wide dialog and scrolls in its own view (F10 AC-1273): bring the box's start into it.
    await page.getByTestId("area-select").evaluate((el, y) => {
      const view = el.closest<HTMLElement>("[data-testid=page-view]");
      if (view) view.scrollTop = Math.max(0, el.getBoundingClientRect().height * y - 24);
    }, Math.min(from[1], to[1]));
    const box = (await page.getByTestId("area-select").boundingBox())!;
    await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 4 });
    await page.mouse.up();
  }
  const done = (page: Page) => page.getByRole("dialog").getByRole("button", { name: "Done", exact: true }).click();

  test("AC-940, AC-941, AC-942: a new file where the text in the box changes, named after it", async ({ page }) => {
    await open(page, "split-pdf-by-text", "invoices.pdf");
    await expect(page.getByTestId("dock-status")).toHaveText("Choose the text area");
    await expect(primary(page)).toBeDisabled();
    await page.getByTestId("choose-area").click();
    await expect(page.getByTestId("area-text")).toHaveText("Text here: Invoice 1001");
    await expectNoSeriousAxeViolations(page, "Split by text, area dialog");
    await done(page);
    await expect(primary(page)).toHaveText("Split into 3 files");
    await expect(page.getByTestId("cut-line")).toHaveCount(2);
    await run(page);
    const files = unzip((await downloadResult(page)).bytes);
    expect(Object.keys(files)).toEqual(["Invoice 1001.pdf", "Invoice 1002.pdf", "Invoice 1003.pdf"]);
    // Sheet 4 has no number: it stays with the invoice before it.
    expect(await textsOf(files["Invoice 1002.pdf"])).toEqual(["Invoice 1002Sheet 3", "Sheet 4"]);
  });

  test("AC-953: with a start typed, only text that starts with it begins a file", async ({ page }) => {
    await open(page, "split-pdf-by-text", "invoices.pdf");
    await page.getByTestId("choose-area").click();
    await done(page);
    await expect(primary(page)).toHaveText("Split into 3 files");
    if (isPhone(page)) await page.getByRole("button", { name: /More options/ }).click();
    const field = page.getByLabel("Text starts with").locator("visible=true");
    await field.fill("invoice 1003");
    if (isPhone(page)) await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
    await expect(primary(page)).toHaveText("Split into 2 files");
    if (isPhone(page)) await page.getByRole("button", { name: /More options/ }).click();
    await field.fill("zzz");
    if (isPhone(page)) await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
    await expect(page.getByTestId("dock-status")).toHaveText("No text there starts with that");
    await expect(primary(page)).toBeDisabled();
  });

  test("AC-943: the box can be drawn anywhere, and moved with the keyboard", async ({ page }) => {
    await open(page, "split-pdf-by-text", "invoices.pdf");
    await page.getByTestId("choose-area").click();
    await drawBox(page, [0.02, 0.42], [0.6, 0.56]);
    await expect(page.getByTestId("area-text")).toHaveText("Text here: Sheet 1");
    // The next page shows what the same box catches there.
    await page.getByRole("button", { name: "Next page", exact: true }).click();
    await expect(page.getByTestId("area-text")).toHaveText("Text here: Sheet 2");
    await page.getByTestId("area-box").focus();
    for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("area-text")).toHaveText("No text in the box on this page");
    for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowUp");
    await done(page);
    await expect(primary(page)).toHaveText("Split into 6 files");
  });

  test("AC-944: a box with no text keeps the button waiting", async ({ page }) => {
    await open(page, "split-pdf-by-text", "invoices.pdf");
    await page.getByTestId("choose-area").click();
    await drawBox(page, [0.1, 0.75], [0.8, 0.95]);
    await done(page);
    await expect(page.getByTestId("dock-status")).toHaveText("No text in that area");
    await expect(primary(page)).toBeDisabled();
  });
});

