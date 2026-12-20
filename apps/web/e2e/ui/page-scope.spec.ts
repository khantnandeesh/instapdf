/**
 * Spec U2 (docs/specs/u2-page-scope.md): one way to say which pages. Where the pages are the job (Extract,
 * Delete) the control sits in the top row; where they narrow the job (the pick-pages tools, Deskew) it is the
 * first thing in More options, with All first. Rotate's "Apply to" shows the same first three scopes.
 */
import { PDFDocument } from "@cantoo/pdf-lib";
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { downloadResult, fileInput, flow, isDesktop, pick, primary, run, tiles, toolFixtures, unzip } from "../support/flow";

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
  test(`AC-2008: ${slug} has Pages first in More options, on All`, async ({ page }, info) => {
    // The spec's two first screens.
    await page.setViewportSize(isDesktop(info.project.name) ? { width: 1280, height: 632 } : { width: 390, height: 664 });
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
  // Custom with nothing picked asks for the list: a click goes on to the field, which shows an example.
  // Left empty, the choice goes back to All.
  await scope(page, "Custom").click();
  await expect(list(page)).toBeFocused();
  await expect(scope(page, "Custom")).toHaveAttribute("aria-checked", "true");
  await expect(list(page)).toHaveAttribute("placeholder", "1-3, 5, 8-last");
  await list(page).blur();
  await expect(scope(page, "All")).toHaveAttribute("aria-checked", "true");
  await expect(list(page)).toHaveAttribute("placeholder", "All pages");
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
  // Pages 2 and 3, not page 1.
  expect(Object.keys(unzip(out.bytes)).sort()).toEqual(["three-pages-2.jpg", "three-pages-3.jpg"]);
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

/** A PDF of `pages` blank pages, as a file to pick. */
async function blank(name: string, pages: number) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([300, 400]);
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}
const bubble = (page: Page) => page.getByTestId("more-options-count");
/** The flow's polite message for screen readers. */
const said = (page: Page) => flow(page).locator("> [aria-live=polite]");

test("AC-2015: a list with a mistake in it keeps the run waiting and is never run as every page", async ({ page }) => {
  await open(page, "flip-pdf", "three-pages.pdf");
  await openMore(page);
  await list(page).fill("9");
  await list(page).blur();
  // The field's alert says what is wrong; the pages are not shown flipped, and the polite message does not say "All 3 pages".
  await expect(page.getByTestId("field-error")).toBeVisible();
  await expect(scope(page, "Custom")).toHaveAttribute("aria-checked", "true");
  await expect(primary(page)).toBeDisabled();
  await expect(page.locator(".ip-flip--horizontal")).toHaveCount(0);
  await page.waitForTimeout(700); // past the live message's own wait
  await expect(said(page)).not.toContainText("All 3 pages");
  // Nor does an "All 3 pages" that was about to be said for the change before the mistake: a good list, emptied,
  // and a wrong one typed straight after.
  await list(page).fill("2");
  await expect(said(page)).toHaveText("1 of 3 pages picked");
  await list(page).focus();
  await page.keyboard.press("Backspace");
  await page.keyboard.type("9");
  await expect(page.getByTestId("field-error")).toBeVisible();
  await page.waitForTimeout(700);
  await expect(said(page)).not.toContainText("All 3 pages");
  await list(page).blur();
  // Shut, the button still says a choice is set, and the status line says what is wrong with it.
  await done(page).click();
  await expect(bubble(page)).toHaveAttribute("data-count", "1");
  await expect(primary(page)).toBeDisabled();
  await expect(status(page)).toContainText("this file has 3 pages");
  await openMore(page);
  await list(page).fill("2");
  await expect(primary(page)).toBeEnabled();
  await expect(primary(page)).toHaveText("Flip 1 page");
});

test("AC-2015: a choice that picks no page (Even in a one-page file) waits too", async ({ page }) => {
  await page.goto("/flip-pdf");
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  await fileInput(page).setInputFiles(await blank("one.pdf", 1));
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
  await expect(primary(page)).toBeEnabled();
  await openMore(page);
  await scope(page, "Even").click();
  await expect(scope(page, "Even")).toHaveAttribute("aria-checked", "true");
  await expect(primary(page)).toBeDisabled();
  await expect(status(page)).toHaveText("No page matches the Pages choice");
  await expect(bubble(page)).toHaveAttribute("data-count", "1");
  // Said and shown as what it is: not "All 1 pages will be flipped", and the page is not drawn flipped.
  await expect(said(page)).toHaveText("No page matches the Pages choice");
  await expect(page.locator(".ip-flip--horizontal")).toHaveCount(0);
  // Only spaces in the list is no choice at all.
  await list(page).fill("   ");
  await list(page).blur();
  await expect(list(page)).toHaveValue("");
  await expect(scope(page, "All")).toHaveAttribute("aria-checked", "true");
  await expect(primary(page)).toBeEnabled();
  await expect(bubble(page)).toHaveCount(0);
});

test("AC-2016: a file added later reads Odd against its own pages", async ({ page }) => {
  await open(page, "flip-pdf", "three-pages.pdf");
  await openMore(page);
  await scope(page, "Odd").click();
  await expect(list(page)).toHaveValue("1, 3");
  await done(page).click();
  await pick(page, "twelve.pdf");
  // Pages 1 and 3 of the first file and the six odd pages of the second, not its pages 1 and 3 alone.
  await expect(primary(page)).toHaveText("Flip 8 pages");
  await expect(pressed(page)).toHaveCount(8);
  await openMore(page);
  await expect(scope(page, "Odd")).toHaveAttribute("aria-checked", "true");
  await expect(list(page)).toHaveValue("odd");
});

test("AC-2017: the arrow keys go round the four choices both ways, and focus is always on the chosen one", async ({ page }) => {
  await open(page, "flip-pdf", "three-pages.pdf");
  await openMore(page);
  await scope(page, "All").focus();
  const chosen = async (name: "All" | "Odd" | "Even" | "Custom") => {
    await expect(scope(page, name)).toHaveAttribute("aria-checked", "true");
    await expect(scope(page, name)).toBeFocused();
  };
  // Backwards from All: Custom first (it stays chosen while focus is in the control), then Even, Odd, All.
  for (const name of ["Custom", "Even", "Odd", "All"] as const) {
    await page.keyboard.press("ArrowLeft");
    await chosen(name);
  }
  await expect(list(page)).toHaveValue("");
  for (const name of ["Odd", "Even", "Custom", "All"] as const) {
    await page.keyboard.press("ArrowRight");
    await chosen(name);
  }
  // Custom by keyboard keeps focus on the choice; Tab reaches the list.
  await page.keyboard.press("ArrowLeft");
  await chosen("Custom");
  await page.keyboard.press("Tab");
  await expect(list(page)).toBeFocused();
  await page.keyboard.type("2");
  await expect(primary(page)).toHaveText("Flip 1 page");
});

test("AC-2017: More options opened again never puts focus on a choice that is not the chosen one", async ({ page }, info) => {
  await open(page, "flip-pdf", "three-pages.pdf");
  await openMore(page);
  await scope(page, "Odd").click();
  await done(page).click();
  await openMore(page);
  const focused = await page.evaluate(() => ({ role: document.activeElement?.getAttribute("role"), checked: document.activeElement?.getAttribute("aria-checked") }));
  if (focused.role === "radio") expect(focused.checked).toBe("true");
  // From 1024 px the popover starts on its first control: the chosen radio, where Space changes nothing.
  if (isDesktop(info.project.name)) {
    await expect(scope(page, "Odd")).toBeFocused();
    await page.keyboard.press("Space");
    await expect(scope(page, "Odd")).toHaveAttribute("aria-checked", "true");
    await expect(list(page)).toHaveValue("1, 3");
  }
});

test("AC-2018: the list's message is a line under the list and covers no choice", async ({ page }, info) => {
  for (const width of isDesktop(info.project.name) ? [800, 1280] : [390]) {
    await page.setViewportSize({ width, height: 664 });
    await open(page, "flip-pdf", "three-pages.pdf");
    await openMore(page);
    await list(page).fill("9");
    await list(page).blur();
    const error = page.getByTestId("field-error");
    await expect(error).toBeVisible();
    const [e, l, g] = await Promise.all([error.boundingBox(), list(page).boundingBox(), body(page).getByRole("radiogroup", { name: "Pages" }).boundingBox()]);
    expect(e!.y, `at ${width}: under the list`).toBeGreaterThanOrEqual(l!.y + l!.height - 1);
    expect(e!.y, `at ${width}: clear of the choices`).toBeGreaterThanOrEqual(g!.y + g!.height);
    await expect(error).toBeInViewport({ ratio: 1 });
  }
});
