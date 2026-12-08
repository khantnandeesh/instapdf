/**
 * F14 PDF to Word: spec docs/specs/f14-pdf-to-office.md §1, AC-1912 to AC-1914.
 *
 * Two pages are under test. `/pdf-to-word` is the tool itself, with the converter of `lib/office`: what
 * the downloaded .docx holds is checked there. `/test-fixtures/pdf-to-word` is the same page component and
 * options with a stand-in converter and scan check (src/tools/test-fixture/OfficeFixture.tsx), so the page's
 * own wiring (the layout passed on, the result card, the scan notice and its hand-over, the password) is
 * checked apart from the converter. The stand-in writes what it was asked for into `word/document.xml`.
 */
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { FIXTURES_OFF, fixturesServed } from "../support/fixtures";
import { backToOptions, dialog, downloadResult, flow, passwordField, pick, primary, run, startOver, unzip } from "../support/flow";

const TOOL = "/pdf-to-word";
const STAND_IN = "/test-fixtures/pdf-to-word";
const SCAN_WORDS = "This PDF is a scan. Run OCR first to get text you can edit.";

async function open(page: Page, path: string, ...names: string[]) {
  // Each test starts on the default layout; a test that reloads to check what is remembered sets `office-keep`.
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("office-keep")) localStorage.removeItem("berrypdf:pdf-to-word-options");
  });
  await page.goto(path);
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  if (!names.length) return;
  await pick(page, ...names);
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
}
/** Picks a file locked with the password "test" and opens it at the one prompt. */
async function unlock(page: Page, name: string) {
  await pick(page, name);
  await expect(dialog(page)).toContainText(name);
  await passwordField(page).fill("test");
  await dialog(page).getByRole("button", { name: "Unlock" }).click();
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
}
const layout = (page: Page) => page.locator("[data-ip-dock]").getByRole("radiogroup", { name: "Layout" });
const choice = (page: Page, name: "Same as the PDF" | "Flowing text") => layout(page).getByRole("radio", { name, exact: true });
const notice = (page: Page, words: string) => page.getByTestId("notice").filter({ hasText: words });
/** Everything a page sends that is not a GET to this site (blob: and data: URLs never leave the tab). */
function watchSent(page: Page, baseURL: string) {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (/^(blob|data):/.test(r.url())) return;
    if (r.method() !== "GET" || new URL(r.url()).origin !== new URL(baseURL).origin) sent.push(`${r.method()} ${r.url()}`);
  });
  return sent;
}
/** The words of a .docx: its `word/document.xml` with the tags taken out. */
const wordsOf = (docx: Uint8Array) => new TextDecoder().decode(unzip(docx)["word/document.xml"]).replace(/<[^>]+>/g, "");
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe("PDF to Word, the tool", () => {
  test("AC-1912: a browser tool: it says nothing is uploaded, its policy allows no upload, and the layout is the shared segmented control", async ({ page }) => {
    const response = await page.goto(TOOL);
    const csp = response!.headers()["content-security-policy"];
    expect(csp.split(";").map((d) => d.trim()), "the strict policy: this site only").toContain("connect-src 'self'");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("PDF to Word");
    await expect(page.getByTestId("privacy-intro")).toHaveText("Your files stay on this device.");
    await expect(page.getByTestId("coming-soon")).toHaveCount(0);

    await open(page, TOOL, "three-pages.pdf");
    await expect(primary(page)).toHaveText("Convert to Word");
    await expect(primary(page)).toBeEnabled();
    // The shared kit's tabs: a radio group whose options are radios, moved with the arrow keys.
    await expect(layout(page)).toHaveClass(/mp-tabs/);
    await expect(layout(page).getByRole("radio")).toHaveText(["Same as the PDF", "Flowing text"]);
    await expect(choice(page, "Same as the PDF")).toBeChecked();
    await choice(page, "Same as the PDF").focus();
    await page.keyboard.press("ArrowRight");
    await expect(choice(page, "Flowing text")).toBeChecked();
    await expect(choice(page, "Flowing text")).toBeFocused();
    // The choice is remembered for the next visit.
    await page.evaluate(() => sessionStorage.setItem("office-keep", "1"));
    await page.reload();
    await pick(page, "three-pages.pdf");
    await expect(choice(page, "Flowing text")).toBeChecked();
  });

  test("AC-1912: Convert to Word gives <name>.docx, a ZIP that holds the PDF's text; two PDFs give a ZIP of two; nothing is sent anywhere", async ({ page, baseURL }) => {
    const sent = watchSent(page, baseURL!);
    await open(page, TOOL, "alpha.pdf");
    await run(page);
    await expect(page.getByTestId("result-name")).toHaveText("alpha.docx");
    const one = await downloadResult(page);
    expect(one.name).toBe("alpha.docx");
    expect(Object.keys(unzip(one.bytes))).toEqual(expect.arrayContaining(["[Content_Types].xml", "word/document.xml"]));
    expect(wordsOf(one.bytes)).toContain("Alpha 1");

    await startOver(page);
    await pick(page, "alpha.pdf", "bravo.pdf");
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await run(page);
    const two = await downloadResult(page);
    expect(two.name).toBe("berrypdf-word.zip");
    const inside = unzip(two.bytes);
    expect(Object.keys(inside).sort()).toEqual(["alpha.docx", "bravo.docx"]);
    expect(wordsOf(inside["alpha.docx"])).toContain("Alpha 1");
    expect(wordsOf(inside["bravo.docx"])).toContain("Bravo 1");
    expect(sent, "only GET requests to this site").toEqual([]);
  });

  test("AC-1913: a scanned PDF is named as one before converting, with the way to OCR", async ({ page }) => {
    await open(page, TOOL, "scanned.pdf");
    await expect(notice(page, SCAN_WORDS)).toBeVisible();
    await expect(notice(page, SCAN_WORDS).getByRole("button", { name: "OCR PDF", exact: true })).toBeVisible();
    // Converting anyway is still allowed.
    await expect(primary(page)).toBeEnabled();
    // A PDF with text gets no such notice.
    await open(page, TOOL, "alpha.pdf");
    await expect(page.getByTestId("page-tile").first()).toBeVisible();
    // The check has run by the time the converter it loads with is in: a press finds no notice either.
    await run(page);
    await expect(notice(page, "is a scan")).toHaveCount(0);
  });

  test("AC-1913: a password-protected PDF asks once and converts", async ({ page }) => {
    await open(page, TOOL);
    await unlock(page, "aes-128.pdf");
    await run(page);
    await expect(dialog(page)).toHaveCount(0);
    const out = await downloadResult(page);
    expect(out.name).toBe("aes-128.docx");
    expect(Object.keys(unzip(out.bytes))).toContain("word/document.xml");
  });

  test("AC-1913: a damaged PDF and a wrong type are turned away in the shared words", async ({ page }) => {
    await open(page, TOOL);
    await pick(page, "notes.txt");
    await expect(page.getByRole("alert").filter({ hasText: "notes.txt isn't a PDF, so it was skipped. This tool accepts PDF files." })).toBeVisible();
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    await pick(page, "corrupt.pdf");
    const damaged = page.getByRole("alert").filter({ hasText: "corrupt.pdf couldn't be opened. It may be damaged or not really a PDF." });
    await expect(damaged).toBeVisible();
    // The shared hand-over: the tool that may mend it.
    await expect(damaged.getByRole("button", { name: "Repair PDF", exact: true })).toBeVisible();
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
  });

  test("AC-1914: the empty and loaded screens fit a laptop and a phone, with no serious axe finding", async ({ page }) => {
    for (const [width, height] of [
      [1366, 657],
      [390, 664],
    ]) {
      await page.setViewportSize({ width, height });
      await open(page, TOOL);
      const fits = async (what: string, el = primary(page)) => {
        await expect(el, `${what} at ${width}`).toBeVisible();
        const box = (await el.boundingBox())!;
        expect(box.y, `${what} at ${width}: below the top`).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height, `${what} at ${width}: above the fold`).toBeLessThanOrEqual(height);
        expect(await noSidewaysScroll(page), `${what} at ${width}: no sideways scroll`).toBe(true);
      };
      await fits("the title", page.getByRole("heading", { level: 1 }));
      await fits("the picker", page.getByTestId("drop-card").getByRole("button").first());
      await fits("the privacy line", page.getByTestId("privacy-intro"));
      await expectNoSeriousAxeViolations(page, `PDF to Word, empty, ${width}`);
      await pick(page, "sixty-pages.pdf");
      await expect(flow(page)).toHaveAttribute("data-state", "ready");
      await fits("Convert to Word");
      await fits("the layout", layout(page));
      // Both names are whole: nothing is cut or wrapped out of the control.
      for (const tab of await layout(page).getByRole("radio").all()) expect(await tab.evaluate((el) => el.scrollWidth <= el.clientWidth), `a layout name at ${width}`).toBe(true);
      await expectNoSeriousAxeViolations(page, `PDF to Word, loaded, ${width}`);
    }
  });
});

test.describe("PDF to Word, the page around a stand-in converter", () => {
  test.skip(!fixturesServed, FIXTURES_OFF);

  test("AC-1912: the result card names the .docx with its page count and size, shows the PDF's first page, and the chosen layout reaches the converter", async ({ page, baseURL }) => {
    const sent = watchSent(page, baseURL!);
    await open(page, STAND_IN, "three-pages.pdf");
    await run(page);
    const result = page.getByTestId("result");
    await expect(result.getByRole("heading", { level: 2 })).toHaveText("Your Word file is ready");
    await expect(page.getByTestId("result-name")).toHaveText("three-pages.docx");
    await expect(result.locator("#ip-result-summary")).toHaveText(/^3 pages, [\d.,]+ (B|KB)\.$/);
    await expect(page.getByTestId("privacy-result")).toHaveText("Done on this device. Never uploaded.");
    // No preview of the Word file: the picture is the first page of the PDF, drawn whole.
    const picture = result.locator("img[data-testid=result-preview]");
    await expect(picture).toBeVisible();
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(300);
    const exact = await downloadResult(page);
    expect(exact.name).toBe("three-pages.docx");
    expect(wordsOf(exact.bytes)).toBe("three-pages.pdf|3 pages|layout=exact|password=none");

    await backToOptions(page);
    await choice(page, "Flowing text").click();
    await run(page);
    expect(wordsOf((await downloadResult(page)).bytes)).toBe("three-pages.pdf|3 pages|layout=flow|password=none");
    expect(sent, "only GET requests to this site").toEqual([]);
  });

  test("AC-1912: two PDFs come back as one ZIP of two .docx files, each listed on the result", async ({ page }) => {
    await open(page, STAND_IN, "alpha.pdf", "bravo.pdf");
    await run(page);
    const result = page.getByTestId("result");
    await expect(result.getByRole("heading", { level: 2 })).toHaveText("Your files are ready");
    await expect(page.getByTestId("result-name")).toHaveText("berrypdf-word.zip");
    await expect(result.locator("#ip-result-summary")).toHaveText(/^2 documents, /);
    await expect(result).toContainText("alpha.docx");
    await expect(result).toContainText("bravo.docx");
    const out = await downloadResult(page);
    const inside = unzip(out.bytes);
    expect(Object.keys(inside)).toEqual(["alpha.docx", "bravo.docx"]);
    expect(wordsOf(inside["bravo.docx"])).toContain("bravo.pdf|");
  });

  test("AC-1913: a scan is named before converting, hands the file to OCR in one press, and can still be converted", async ({ page }) => {
    await open(page, STAND_IN, "scanned.pdf");
    await expect(notice(page, SCAN_WORDS)).toBeVisible();
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    // Converting anyway is allowed.
    await run(page);
    await expect(page.getByTestId("result-name")).toHaveText("scanned.docx");
    // The notice was answered by converting: it never lies over the result.
    await expect(notice(page, "is a scan")).toHaveCount(0);
    await startOver(page);
    await expect(notice(page, "is a scan")).toHaveCount(0);

    // With several files in, the notice names the scan; a file that is not one gets none.
    await pick(page, "alpha.pdf", "scanned.pdf");
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await expect(notice(page, "scanned.pdf is a scan. Run OCR first to get text you can edit.")).toBeVisible();
    await expect(notice(page, "is a scan")).toHaveCount(1);

    // The hand-over: OCR opens with the same file loaded.
    await open(page, STAND_IN, "scanned.pdf");
    await notice(page, SCAN_WORDS).getByRole("button", { name: "OCR PDF", exact: true }).click();
    await expect(page).toHaveURL(/\/ocr-pdf$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("OCR PDF");
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await expect(page.getByTestId("page-tile")).toHaveCount(2);
  });

  test("AC-1913: a password-protected PDF asks once, and the converter is given the password", async ({ page }) => {
    await open(page, STAND_IN);
    await unlock(page, "aes-128.pdf");
    await run(page);
    await expect(dialog(page)).toHaveCount(0);
    expect(wordsOf((await downloadResult(page)).bytes)).toMatch(/^aes-128\.pdf\|\d+ pages\|layout=exact\|password=given$/);
  });

  test("AC-1913: a file whose owner has switched off copying waits for its owner password, as for PDF to text", async ({ page }) => {
    await open(page, STAND_IN);
    // Opened with its user password, this file still denies copying.
    await unlock(page, "user-pw.pdf");
    await expect(page.getByRole("alert").filter({ hasText: "user-pw.pdf has limited permissions" }).getByRole("button", { name: "Enter owner password" })).toBeVisible();
    await expect(primary(page)).toBeDisabled();
  });

  test("AC-1914: the result fits a laptop and a phone with Download in view, and has no serious axe finding", async ({ page }) => {
    for (const [width, height] of [
      [1366, 657],
      [390, 664],
    ]) {
      await page.setViewportSize({ width, height });
      await open(page, STAND_IN, "sixty-pages.pdf");
      await run(page);
      const download = page.getByRole("link", { name: "Download" });
      await expect(download).toBeVisible();
      const box = (await download.boundingBox())!;
      expect(box.y, `Download at ${width}: below the top`).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, `Download at ${width}: above the fold`).toBeLessThanOrEqual(height);
      expect(await noSidewaysScroll(page), `the result at ${width}: no sideways scroll`).toBe(true);
      await expect(page.getByTestId("result-name")).toHaveText("sixty-pages.docx");
      await expectNoSeriousAxeViolations(page, `PDF to Word, result, ${width}`);
    }
  });
});
