/**
 * Spec U2 (docs/specs/u2-page-scope.md): one way to say which pages. Where the pages are the job (Extract,
 * Delete) the control sits in the top row; where they narrow the job (the pick-pages tools, Deskew) it is the
 * first thing in More options, with All first. Rotate's "Apply to" shows the same first three scopes.
 */
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { downloadResult, flow, pick, primary, run, tiles, toolFixtures, unzip } from "../support/flow";

/** Every tool whose pages narrow the job. */
const NARROWING = [
  "flip-pdf",
  "resize-pdf",
  "watermark-pdf",
  "add-page-numbers",
  "pdf-header-footer",
  "bates-numbering",
  "remove-pdf-annotations",
  "pdf-to-jpg",
  "pdf-to-png",
  "pdf-to-tiff",
  "extract-images",
  "split-pdf-in-half",
  "deskew-pdf",
];

async function open(page: Page, slug: string, ...names: string[]) {
  await page.goto(`/${slug}`);
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  await pick(page, ...(names.length ? names : toolFixtures(slug)));
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
}
const status = (page: Page) => page.getByTestId("dock-status");
const body = (page: Page) => page.getByTestId("more-options-dialog");
const scope = (page: Page, name: "All" | "Odd" | "Even" | "Custom") => body(page).getByRole("radiogroup", { name: "Pages" }).getByRole("radio", { name, exact: true });
const list = (page: Page) => body(page).getByRole("textbox", { name: "Pages" });
async function openMore(page: Page) {
  await page.getByTestId("more-options").click();
  await expect(body(page)).toBeVisible();
  // At rest: the sheet or popover has finished coming in.
  await body(page).evaluate((el) => Promise.all((el.closest("dialog, [role=dialog]") ?? el).getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => undefined))));
}
const done = (page: Page) => page.getByRole("button", { name: "Done", exact: true });
const pressed = (page: Page) => tiles(page).locator("[data-tile-button][aria-pressed=true]");

for (const slug of NARROWING) {
  test(`AC-2008: ${slug} has Pages first in More options, on All`, async ({ page }) => {
    await open(page, slug);
    await openMore(page);
    // The first thing in the dialog, in the one order, with All chosen and the list empty.
    await expect(body(page).locator(":scope > *").first()).toHaveAttribute("aria-labelledby", /-pages$/);
    await expect(body(page).getByRole("radiogroup", { name: "Pages" }).getByRole("radio")).toHaveText(["All", "Odd", "Even", "Custom"]);
    await expect(scope(page, "All")).toHaveAttribute("aria-checked", "true");
    await expect(list(page)).toHaveValue("");
    await expect(list(page)).toHaveAttribute("placeholder", "All pages");
    // Whole on the first screen, with Done.
    for (const el of [scope(page, "All"), scope(page, "Custom"), list(page), done(page)]) await expect(el).toBeInViewport({ ratio: 1 });
  });
}

test("AC-2009: Odd narrows the run, the button and the status say so, and All takes it back", async ({ page }) => {
  await open(page, "flip-pdf", "three-pages.pdf");
  await expect(primary(page)).toHaveText("Flip 3 pages");
  await expect(page.getByTestId("more-options-count")).toHaveCount(0);
  await openMore(page);
  await scope(page, "Odd").click();
  await expect(scope(page, "Odd")).toHaveAttribute("aria-checked", "true");
  await expect(list(page)).toHaveValue("1, 3");
  await expect(primary(page)).toHaveText("Flip 2 pages");
  await expect(status(page)).toHaveText("2 of 3 pages");
  await expect(pressed(page)).toHaveCount(2);
  await expect(page.locator(".ip-flip--horizontal")).toHaveCount(2);
  // The button says a choice is set while the dialog is shut.
  await expect(page.getByTestId("more-options-count")).toHaveAttribute("data-count", "1");
  await scope(page, "Even").click();
  await expect(list(page)).toHaveValue("2");
  await expect(primary(page)).toHaveText("Flip 1 page");
  await scope(page, "All").click();
  await expect(list(page)).toHaveValue("");
  await expect(primary(page)).toHaveText("Flip 3 pages");
  await expect(pressed(page)).toHaveCount(0);
  await expect(page.getByTestId("more-options-count")).toHaveCount(0);
});

test("AC-2010: a typed list is Custom, picks the pages, and the run takes only those", async ({ page }) => {
  await open(page, "pdf-to-jpg", "three-pages.pdf");
  await openMore(page);
  // Custom with nothing picked asks for the list: the field has focus. Left empty, the choice goes back to All.
  await scope(page, "Custom").click();
  await expect(list(page)).toBeFocused();
  await expect(scope(page, "Custom")).toHaveAttribute("aria-checked", "true");
  await list(page).blur();
  await expect(scope(page, "All")).toHaveAttribute("aria-checked", "true");
  await list(page).fill("2-3");
  await expect(scope(page, "Custom")).toHaveAttribute("aria-checked", "true");
  await expect(status(page)).toHaveText("2 of 3 pages");
  await expect(pressed(page)).toHaveCount(2);
  // A page the file does not have is said in the field, and the pages stay as they were.
  await list(page).fill("2-9");
  await list(page).blur();
  await expect(page.getByTestId("field-error")).toBeVisible();
  await expect(pressed(page)).toHaveCount(2);
  await list(page).fill("2-3");
  await done(page).click();
  await run(page);
  const out = await downloadResult(page);
  expect(Object.keys(unzip(out.bytes)).length).toBe(2);
});

test("AC-2011: pages picked by clicking show in the list, and the list follows them", async ({ page }) => {
  await open(page, "flip-pdf", "three-pages.pdf");
  await tiles(page).nth(0).locator("[data-tile-button]").click();
  await tiles(page).nth(2).locator("[data-tile-button]").click();
  await expect(page.getByTestId("more-options-count")).toHaveAttribute("data-count", "1");
  await openMore(page);
  await expect(scope(page, "Custom")).toHaveAttribute("aria-checked", "true");
  await expect(list(page)).toHaveValue("1, 3");
  await body(page).getByRole("button", { name: "Clear selection" }).click();
  await expect(scope(page, "All")).toHaveAttribute("aria-checked", "true");
  await expect(pressed(page)).toHaveCount(0);
});

test("AC-2012: Delete and Extract have the same three choices and list in the top row", async ({ page }) => {
  for (const [slug, name] of [
    ["extract-pdf-pages", "Pages to keep"],
    ["delete-pdf-pages", "Pages to delete"],
  ] as const) {
    await open(page, slug, "twelve.pdf");
    const group = page.getByTestId("dock-options").getByRole("radiogroup", { name });
    await expect(group.getByRole("radio")).toHaveText(["Odd", "Even", "Custom"]);
    await expect(group.getByRole("radio", { name: "Custom" })).toHaveAttribute("aria-checked", "true");
    await group.getByRole("radio", { name: "Even" }).click();
    await expect(page.getByTestId("dock-options").getByRole("textbox", { name })).toHaveValue("2, 4, 6, 8, 10, 12");
    await expect(pressed(page)).toHaveCount(6);
    await expect(status(page)).toHaveText(slug === "delete-pdf-pages" ? "6 of 12 pages kept" : "6 of 12 pages");
    for (const el of [group, page.getByTestId("dock-options").getByRole("textbox", { name }), primary(page)]) await expect(el).toBeInViewport({ ratio: 1 });
  }
});

test("AC-2013: Rotate's Apply to is the same first three scopes, in the same order", async ({ page }) => {
  await open(page, "rotate-pdf", "three-pages.pdf");
  // The full names where there is room, the short ones where there is not: the same three, in order.
  const names = await page.getByRole("radiogroup", { name: "Apply to" }).getByRole("radio").evaluateAll((els) => els.map((el) => (el as HTMLElement).innerText.trim()));
  expect(names.map((n) => n.replace(/ pages$/, ""))).toEqual(["All", "Odd", "Even"]);
});

test("AC-2014: the open Pages choice has no serious axe finding", async ({ page }) => {
  await open(page, "flip-pdf", "three-pages.pdf");
  await openMore(page);
  await scope(page, "Odd").click();
  await expectNoSeriousAxeViolations(page, "Flip, More options open, Odd pages");
});
