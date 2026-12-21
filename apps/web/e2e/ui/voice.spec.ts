/**
 * Spec U4 (docs/specs/u4-one-voice.md): one voice. The rule for the main button and the progress word is
 * checked on the tool list (src/tools/voice.test.ts) and the spelling in src/lib/ui-rules/one-spelling.test.ts;
 * here are the words as the page shows them.
 */
import { expect, test, type Page } from "@playwright/test";
import { tools } from "../../src/tools/registry";
import { flow, isDesktop, makeRunnable, pick, primary, run, toolFixtures } from "../support/flow";

async function open(page: Page, slug: string, ...names: string[]) {
  await page.goto(`/${slug}`);
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  if (names.length) await pick(page, ...names);
  else await page.getByTestId("file-input").setInputFiles(toolFixtures(slug, "three-pages.pdf"));
  await expect(flow(page)).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
}
const more = (page: Page) => page.getByTestId("more-options");
const body = (page: Page) => page.getByTestId("more-options-dialog");

test.describe("U4: one voice", () => {
  for (const [slug, label] of [
    ["compress-pdf", "Compress PDF"],
    ["rename-pdf", "Rename PDF"],
    ["deskew-pdf", "Straighten pages"],
  ] as const) {
    test(`AC-2028: ${slug}'s main button says what it works on: "${label}"`, async ({ page }) => {
      // On a phone too, where a longer label has the least room.
      await open(page, slug);
      await expect(primary(page)).toHaveText(label);
      // The longer words push nothing: the button is whole and the row does not scroll.
      const b = (await primary(page).boundingBox())!;
      expect(b.x + b.width).toBeLessThanOrEqual(page.viewportSize()!.width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }

  test("AC-2030: Clear annotations says Clear on its title and its button, counted or not", async ({ page }) => {
    await open(page, "remove-pdf-annotations", "annotated.pdf");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Clear annotations");
    await expect(primary(page)).toHaveText(/^Clear from \d+ pages?$/);
    // In the tool itself (the page text below it may still speak of clean files).
    await expect(flow(page).getByText(/\bClean\b/)).toHaveCount(0);
  });

  test("AC-2032: the number a stamp starts from is First number in Page numbers, Header and footer and Bates", async ({ page }, info) => {
    test.skip(!isDesktop(info.project.name), "the names are the same on a phone");
    for (const slug of ["add-page-numbers", "pdf-header-footer", "bates-numbering"]) {
      await open(page, slug);
      await more(page).click();
      await expect(body(page)).toBeVisible();
      const all = page.getByRole("textbox", { name: "First number", exact: true });
      await expect(all.first(), slug).toBeVisible();
      await expect(body(page).getByText("Starts at"), slug).toHaveCount(0);
      await page.keyboard.press("Escape");
    }
  });

  // One file in Repair, PDF to text and PDF to PowerPoint; Unlock's run takes two (a plain one and a protected one).
  for (const [slug, files] of [["repair-pdf", 1], ["unlock-pdf", 2], ["pdf-to-text", 1], ["pdf-to-ppt", 1]] as const) {
    test(`AC-2033: ${slug} has nothing to edit, so its result offers the way back to the ${files > 1 ? "files" : "file"}`, async ({ page }, info) => {
      test.skip(!isDesktop(info.project.name), "the words are the same on a phone");
      const tool = tools.find((t) => t.slug === slug)!;
      await open(page, slug);
      await makeRunnable(page);
      await run(page);
      const back = page.getByRole("button", { name: files > 1 ? "Back to files" : "Back to file", exact: true });
      await expect(back).toBeVisible();
      await expect(page.getByRole("button", { name: "Back to editing" })).toHaveCount(0);
      // It is the same way back: the files are there again and the button waits.
      await back.click();
      await expect(flow(page)).toHaveAttribute("data-state", "ready");
      await expect(primary(page)).toHaveText(tool.flow!.actionLabel);
    });
  }

  test("AC-2033: a tool with something to choose keeps Back to editing", async ({ page }, info) => {
    test.skip(!isDesktop(info.project.name), "the words are the same on a phone");
    for (const slug of ["rotate-pdf", "compress-pdf", "merge-pdf"]) {
      await open(page, slug, ...(slug === "merge-pdf" ? ["twelve.pdf", "three-pages.pdf"] : []));
      if (slug === "rotate-pdf") await page.getByRole("button", { name: "Rotate right", exact: true }).click();
      await makeRunnable(page);
      await run(page);
      await expect(page.getByRole("button", { name: "Back to editing", exact: true }), slug).toBeVisible();
    }
  });

  test("AC-2034: no group inside More options is called Extras or Options", async ({ page }, info) => {
    test.skip(!isDesktop(info.project.name), "the dialog's content is the same on a phone");
    for (const slug of ["compress-pdf", "grayscale-pdf", "ocr-pdf"]) {
      await open(page, slug);
      await more(page).click();
      await expect(body(page)).toBeVisible();
      await expect(body(page).getByRole("switch").first(), slug).toBeVisible();
      await expect(body(page).getByRole("heading", { name: /^(Extras|Options)$/ }), slug).toHaveCount(0);
      await page.keyboard.press("Escape");
    }
  });

  test("AC-2031: the words a user reads are in one spelling: color, gray, center, canceled", async ({ page }, info) => {
    test.skip(!isDesktop(info.project.name), "the words are the same on a phone");
    await open(page, "watermark-pdf");
    await more(page).click();
    await expect(body(page)).toBeVisible();
    await expect(body(page).getByText("Color", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/\b(colour|grey|centre)\b/i)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await open(page, "compress-pdf");
    await more(page).click();
    await expect(body(page).getByRole("switch", { name: "Pictures in gray" })).toBeVisible();
  });
});
