/**
 * F14 PDF to PowerPoint, the page: spec docs/specs/f14-pdf-to-office.md §5 "The page", AC-1971 to AC-1973.
 * What every PDF to Office page does is in office-pages.ts; here is what is PowerPoint's own: the .pptx the
 * real converter hands out, and a page with nothing to choose.
 */
import { expect, test } from "@playwright/test";
import { dialog, downloadResult, fixtureBytes, flow, pageCountOf, pick, primary, run, startOver, unzip } from "../support/flow";
import { expectBrowserTool, OFFICE_FIXTURE, open, sharedOfficeTests, toolPath, unlock, watchSent, wordsOf, type OfficePage } from "./office-pages";

const PPT: OfficePage = {
  slug: "pdf-to-ppt",
  title: "PDF to PowerPoint",
  action: "Convert to PowerPoint",
  extension: ".pptx",
  part: "ppt/slides/slide1.xml",
  heading: "Your PowerPoint file is ready",
  zip: "berrypdf-powerpoint.zip",
  noun: "presentations",
  firstOptions: "",
  plain: "alpha.pdf",
  ac: { files: "AC-1972", fit: "AC-1973", result: "AC-1972" },
};
const TOOL = toolPath(PPT);
/** The slide parts of a .pptx, in order. */
const slidesOf = (pptx: Uint8Array) =>
  Object.keys(unzip(pptx))
    .filter((part) => /^ppt\/slides\/slide\d+\.xml$/.test(part))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));

test.describe("PDF to PowerPoint, the tool", () => {
  test("AC-1971: a browser tool with nothing to choose: its policy allows no upload, and no options row, More options button or empty row is drawn", async ({ page }) => {
    await expectBrowserTool(page, PPT);
    for (const [width, height] of [
      [1366, 657],
      [390, 664],
    ]) {
      await page.setViewportSize({ width, height });
      await open(page, PPT, TOOL, "three-pages.pdf");
      await expect(primary(page)).toHaveText("Convert to PowerPoint");
      await expect(primary(page)).toBeEnabled();
      const dock = page.locator("[data-ip-dock]");
      await expect(dock).toHaveAttribute("data-ip-dock", width >= 1024 ? "row" : "bar");
      for (const control of ["[role=radiogroup]", "select", "[data-testid=more-options]", "[data-testid=options-button]"]) await expect(dock.locator(control), `${control} at ${width}`).toHaveCount(0);
      // No row is kept for options that do not exist: in the bar, nothing stands above the main button's row.
      if (width < 1024) {
        const [bar, button] = [(await dock.boundingBox())!, (await primary(page).boundingBox())!];
        expect(button.y - bar.y, "the main button's row is the bar's first").toBeLessThan(24);
        expect(bar.height, "a bar of one row").toBeLessThan(button.height + 40);
      }
    }
  });

  test("AC-1971: Convert to PowerPoint gives <name>.pptx, a package with a slide per page that holds the PDF's text; two PDFs give a ZIP of two; nothing is sent anywhere", async ({ page, baseURL }) => {
    const sent = watchSent(page, baseURL!);
    await open(page, PPT, TOOL, OFFICE_FIXTURE("report.pdf"));
    await run(page);
    await expect(page.getByTestId("result").getByRole("heading", { level: 2 })).toHaveText("Your PowerPoint file is ready");
    await expect(page.getByTestId("result-name")).toHaveText("report.pptx");
    const report = await downloadResult(page);
    expect(report.name).toBe("report.pptx");
    expect(Object.keys(unzip(report.bytes))).toEqual(expect.arrayContaining(["[Content_Types].xml", "_rels/.rels", "ppt/presentation.xml", "ppt/slideMasters/slideMaster1.xml", "ppt/slides/slide1.xml"]));
    expect(slidesOf(report.bytes)).toEqual(["ppt/slides/slide1.xml"]);
    const words = wordsOf(report.bytes, "ppt/slides/slide1.xml");
    for (const text of ["Quarterly sales report", "Sales rose in every region this quarter.", "14,950", "New store in Leeds"]) expect(words, text).toContain(text);
    // The page's picture is kept as a picture of its own.
    expect(Object.keys(unzip(report.bytes)).some((part) => /^ppt\/media\/image\d+\.jpeg$/.test(part)), "the report's JPEG").toBe(true);

    // A slide for each page, each with its page's text.
    await startOver(page);
    await pick(page, "three-pages.pdf");
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await run(page);
    const three = await downloadResult(page);
    expect(three.name).toBe("three-pages.pptx");
    expect(await pageCountOf(await fixtureBytes("three-pages.pdf"))).toBe(3);
    expect(slidesOf(three.bytes)).toHaveLength(3);

    await startOver(page);
    await pick(page, "alpha.pdf", "bravo.pdf");
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await run(page);
    await expect(page.getByTestId("result").locator("#ip-result-summary")).toHaveText(/^2 presentations, /);
    const two = await downloadResult(page);
    expect(two.name).toBe("berrypdf-powerpoint.zip");
    const inside = unzip(two.bytes);
    expect(Object.keys(inside).sort()).toEqual(["alpha.pptx", "bravo.pptx"]);
    expect(wordsOf(inside["alpha.pptx"], "ppt/slides/slide1.xml")).toContain("Alpha 1");
    expect(wordsOf(inside["bravo.pptx"], "ppt/slides/slide1.xml")).toContain("Bravo 1");
    expect(sent, "only GET requests to this site").toEqual([]);
  });

  test("AC-1972: a password-protected PDF asks once and converts", async ({ page }) => {
    await open(page, PPT, TOOL);
    await unlock(page, "aes-128.pdf");
    await run(page);
    await expect(dialog(page)).toHaveCount(0);
    const out = await downloadResult(page);
    expect(out.name).toBe("aes-128.pptx");
    expect(Object.keys(unzip(out.bytes))).toContain("ppt/slides/slide1.xml");
  });
});

sharedOfficeTests(PPT);
