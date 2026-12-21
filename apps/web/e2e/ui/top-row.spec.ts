/**
 * Spec U3 (docs/specs/u3-top-row.md): one top row. One order for the Pages and Files switch, one look for
 * "choose one", Rotate on the shared status line, one More options in every tool (with Reset options), and
 * one page setup (size, orientation, margin) for the two tools that make pages.
 */
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { flow, isDesktop, pick, primary, rotateRight, toolFixtures } from "../support/flow";
import { open as openHtml, pickPage } from "../support/html-to-pdf";

async function open(page: Page, slug: string, ...names: string[]) {
  if (slug === "html-to-pdf") {
    await openHtml(page);
    return pickPage(page);
  }
  await page.goto(`/${slug}`);
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  // Two pictures are enough here: the long list is for the guards that need the pages area to overflow.
  await pick(page, ...(names.length ? names : slug === "jpg-to-pdf" ? ["delta.jpg", "charlie.png"] : toolFixtures(slug)));
  await expect(flow(page)).toHaveAttribute("data-state", "ready", { timeout: 20_000 });
}
const status = (page: Page) => page.getByTestId("dock-status");
const more = (page: Page) => page.getByTestId("more-options");
const count = (page: Page) => page.getByTestId("more-options-count");
const surface = (page: Page) => page.getByRole("dialog", { name: "More options" });
const body = (page: Page) => page.getByTestId("more-options-dialog");
const reset = (page: Page) => surface(page).getByRole("button", { name: "Reset options" });
const done = (page: Page) => surface(page).getByRole("button", { name: "Done", exact: true });
async function openMore(page: Page) {
  await more(page).click();
  await expect(body(page)).toBeVisible();
  // At rest: the sheet or popover has finished coming in.
  await body(page).evaluate((el) => Promise.all((el.closest("dialog, [role=dialog]") ?? el).getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => undefined))));
}
/** Left edge and width of what the locator shows, rounded. */
const box = async (page: Page, selector: string) => {
  const b = (await page.locator(selector).first().boundingBox())!;
  return { x: Math.round(b.x), y: Math.round(b.y), right: Math.round(b.x + b.width), bottom: Math.round(b.y + b.height) };
};

test.describe("U3: the Pages and Files switch", () => {
  for (const slug of ["merge-pdf", "combine-reorder-pdf", "jpg-to-pdf", "organize-pdf", "alternate-mix-pdf"]) {
    test(`AC-2019: ${slug} lists Pages, then Files`, async ({ page }) => {
      await open(page, slug, ...(slug === "jpg-to-pdf" ? [] : ["twelve.pdf", "three-pages.pdf"]));
      const view = page.getByRole("radiogroup", { name: "View" });
      await expect(view.getByRole("radio")).toHaveText(["Pages", "Files"]);
      // The order is the same whichever view the tool opens in.
      await expect(view.getByRole("radio", { checked: true })).toHaveCount(1);
    });
  }
});

test.describe("U3: one look for a choice of one", () => {
  for (const [slug, name] of [
    ["rotate-pdf", "Apply to"],
    ["extract-pdf-pages", "Pages to keep"],
    ["delete-pdf-pages", "Pages to delete"],
    ["split-pdf", "Split"],
    ["n-up-pdf", "Pages per sheet"],
    ["crop-pdf", "Crop"],
  ] as const) {
    test(`AC-2020: ${slug} shows its choice in the row as the track, not as chips`, async ({ page }, info) => {
      test.skip(!isDesktop(info.project.name), "the top row is the desktop layout; the bar shares the control");
      await open(page, slug);
      const row = page.locator("[data-ip-dock=row]");
      const group = row.getByRole("radiogroup").first();
      await expect(group, name).toBeVisible();
      // Every choice is a tab of the track; no chip, no tick badge and no icon in the row itself.
      expect(await group.getByRole("radio").evaluateAll((all) => all.every((r) => r.classList.contains("mp-tab")))).toBe(true);
      await expect(row.locator("[data-testid=dock-options] .mp-choice")).toHaveCount(0);
      await expect(group.locator("svg")).toHaveCount(0);
    });
  }

  /**
   * In every mode of the row's first choice: the options fit their box, end before what follows them, the
   * row does not scroll, and every control in the row is the thing under its own centre (nothing is drawn
   * over it). `spare` takes that many px from the row first: the room a row keeps for wider text.
   */
  async function fits(page: Page, slug: string, width: number, spare = 0) {
    await page.setViewportSize({ width, height: 700 });
    await open(page, slug);
    const row = page.locator("[data-ip-dock=row]");
    if (spare) await row.evaluate((d, px) => ((d as HTMLElement).style.paddingInlineEnd = `${px}px`), spare);
    const options = page.getByTestId("dock-options");
    const modes = options.getByRole("radiogroup").first().getByRole("radio");
    // Where the row is too narrow for the track the same choice is a list (Split below 1280): its choices are walked too.
    const list = options.locator("select:visible").first();
    const listed = (await modes.count()) ? 0 : await list.locator("option").count();
    for (let i = 0; i < Math.max(1, await modes.count(), listed); i++) {
      if (await modes.count()) await modes.nth(i).click();
      else if (listed) await list.selectOption({ index: i });
      const at = `${slug} at ${width}${spare ? ` less ${spare}` : ""}, mode ${i + 1}`;
      // 1: a half pixel of a tab's width, rounded up by scrollWidth.
      expect(await options.evaluate((d) => d.scrollWidth - d.clientWidth), `${at}: the options fit their box`).toBeLessThanOrEqual(1);
      // What follows the options (More options, or the status and the main button) starts after their last control ends.
      const end = await options.evaluate((d) => Math.max(...[...d.querySelectorAll("button, input, select")].filter((el) => el.getClientRects().length).map((el) => el.getBoundingClientRect().right)));
      const next = await options.evaluate((d) => d.nextElementSibling!.getBoundingClientRect().left);
      expect(end, `${at}: nothing is drawn over what follows`).toBeLessThanOrEqual(next);
      expect(await row.evaluate((d) => d.scrollWidth - d.clientWidth), `${at}: the row`).toBeLessThanOrEqual(0);
      const covered = await row.evaluate((d) =>
        [...d.querySelectorAll<HTMLElement>("button, input, select")]
          .filter((el) => el.getClientRects().length)
          .filter((el) => {
            const b = el.getBoundingClientRect();
            const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
            return !!top && !el.contains(top) && !top.contains(el);
          })
          .map((el) => el.getAttribute("aria-label") ?? el.textContent ?? el.id),
      );
      expect(covered, `${at}: controls with something drawn over their centre`).toEqual([]);
    }
  }
  const TRACKS = ["rotate-pdf", "extract-pdf-pages", "delete-pdf-pages", "split-pdf", "n-up-pdf", "crop-pdf"];

  for (const width of [1024, 1280, 1366, 1440]) {
    test(`AC-2020: at ${width} the track pushes nothing out of the options' box or under another control, in any mode of the six tools`, async ({ page }, info) => {
      test.skip(!isDesktop(info.project.name), "the top row is the desktop layout");
      test.setTimeout(120_000);
      for (const slug of TRACKS) await fits(page, slug, width);
    });
  }

  test("AC-2020: the four rows that moved to the track keep 12 px to spare at 1024 and 1280, for text that runs wider on another machine", async ({ page }, info) => {
    test.skip(!isDesktop(info.project.name), "the top row is the desktop layout");
    test.setTimeout(120_000);
    for (const width of [1024, 1280]) for (const slug of TRACKS.slice(0, 4)) await fits(page, slug, width, 12);
  });

  test("AC-2020: Extract's and Delete's choices and list sit in one line at 1024 and 1280, and wrap nothing", async ({ page }, info) => {
    test.skip(!isDesktop(info.project.name), "the top row is the desktop layout");
    for (const width of [1024, 1280]) {
      await page.setViewportSize({ width, height: 700 });
      for (const slug of ["extract-pdf-pages", "delete-pdf-pages"]) {
        await open(page, slug);
        const row = page.locator("[data-ip-dock=row]");
        const tabs = await row.getByRole("radio").evaluateAll((all) => all.map((r) => r.getBoundingClientRect()).map((b) => [Math.round(b.top), Math.round(b.left), Math.round(b.right)]));
        expect(new Set(tabs.map((t) => t[0])).size, `${slug} at ${width}: one line`).toBe(1);
        const field = (await row.getByRole("textbox").first().boundingBox())!;
        expect(field.x, `${slug} at ${width}: the list after the choices`).toBeGreaterThanOrEqual(tabs[tabs.length - 1][2]);
        expect(field.width, `${slug} at ${width}: the list keeps a usable width`).toBeGreaterThanOrEqual(110);
        expect(await row.evaluate((d) => d.scrollWidth - d.clientWidth), `${slug} at ${width}: no sideways scroll`).toBeLessThanOrEqual(0);
      }
    }
  });
});

test.describe("U3: Rotate's status line", () => {
  test("AC-2021: one line that says what will change: No changes yet, then how many pages are turned", async ({ page }) => {
    await open(page, "rotate-pdf", "twelve.pdf");
    await expect(status(page)).toHaveText("No changes yet");
    await rotateRight(page).click();
    await expect(status(page)).toHaveText("12 pages turned");
    // A full turn is no change: four quarter turns bring the count back.
    for (let i = 0; i < 3; i++) await rotateRight(page).click();
    await expect(status(page)).toHaveText("No changes yet");
    await page.getByRole("radio", { name: /^Odd/ }).click();
    await rotateRight(page).click();
    await expect(status(page)).toHaveText("6 pages turned");
    // One line, at every width the projects run at.
    expect(await status(page).evaluate((el) => el.getClientRects().length === 1 && el.getBoundingClientRect().height <= 20)).toBe(true);
    await page.getByRole("button", { name: "Reset rotation" }).click();
    await expect(status(page)).toHaveText("No changes yet");
  });

  test("AC-2021: a removed file's pages are not counted", async ({ page }) => {
    await open(page, "rotate-pdf", "twelve.pdf", "three-pages.pdf");
    // Only the first file turned, then removed: nothing is left to do, and Reset is off.
    await page.getByRole("button", { name: "Rotate page 1 right" }).first().click();
    await expect(status(page)).toHaveText("1 page turned");
    await page.getByRole("button", { name: "Remove twelve.pdf" }).click();
    await expect(status(page)).toHaveText("No changes yet");
    await expect(page.getByRole("button", { name: "Reset rotation" })).toBeDisabled();
  });

  test("AC-2021: with every page turned, removing a file leaves the count of the pages that stay", async ({ page }) => {
    await open(page, "rotate-pdf", "twelve.pdf", "three-pages.pdf");
    await rotateRight(page).click();
    await expect(status(page)).toHaveText("15 pages turned");
    await page.getByRole("button", { name: "Remove twelve.pdf" }).click();
    await expect(status(page)).toHaveText("3 pages turned");
  });

  test("AC-2021: one page turned is said in the singular", async ({ page }) => {
    await open(page, "rotate-pdf", "twelve.pdf");
    await page.getByRole("button", { name: "Rotate page 2 right" }).click();
    await expect(status(page)).toHaveText("1 page turned");
  });
});

test.describe("U3: one More options", () => {
  const MOVED = ["merge-pdf", "combine-reorder-pdf", "jpg-to-pdf", "html-to-pdf"];
  for (const slug of MOVED) {
    test(`AC-2022: ${slug} opens its options from the shared More options`, async ({ page }, info) => {
      await open(page, slug);
      await expect(more(page)).toHaveAccessibleName("More options");
      await expect(page.getByRole("button", { name: /^Options/ })).toHaveCount(0);
      await openMore(page);
      await expect(surface(page)).toBeVisible();
      // The one footer: Reset options, off while nothing is changed, and a filled Done. No second main button.
      await expect(reset(page)).toBeDisabled();
      await expect(done(page)).toBeVisible();
      await expect(surface(page).getByRole("button", { name: /^(Merge|Combine|Convert)/ })).toHaveCount(0);
      // The popover from 1024 px; below it a titled sheet or dialog.
      if (isDesktop(info.project.name)) await expect(page.getByTestId("options-popover")).toBeVisible();
      else await expect(surface(page).getByRole("heading", { name: "More options" })).toBeVisible();
      await expectNoSeriousAxeViolations(page, `${slug}: More options open`);
      await done(page).click();
      await expect(surface(page)).toHaveCount(0);
      await expect(more(page)).toBeFocused();
    });
  }

  test("AC-2023: the count on More options is how many options are changed, and its name says so", async ({ page }) => {
    await open(page, "merge-pdf", "twelve.pdf", "three-pages.pdf");
    await expect(count(page)).toHaveCount(0);
    await openMore(page);
    await surface(page).getByRole("switch", { name: "Pad for double-sided printing" }).check();
    await surface(page).getByLabel("Bookmarks").selectOption("remove");
    await expect(reset(page)).toBeEnabled();
    await done(page).click();
    await expect(count(page)).toHaveAttribute("data-count", "2");
    await expect(more(page)).toHaveAccessibleName("More options, 2 changed");
    // The words on the button stay "More options": the count is drawn beside them, not written into them.
    expect((await more(page).innerText()).replace(/\s+/g, " ").trim()).toMatch(/^(More options)?$/);
  });

  test("AC-2024: on a phone the bar reads More options, Undo and Redo, then the main button", async ({ page }, info) => {
    test.skip(isDesktop(info.project.name), "the bottom bar is the phone layout");
    for (const slug of ["merge-pdf", "jpg-to-pdf"]) {
      for (const width of [412, 390, 360, 320]) {
        await page.setViewportSize({ width, height: 720 });
        await open(page, slug, ...(slug === "merge-pdf" ? ["twelve.pdf", "three-pages.pdf"] : []));
        const [m, undo, main] = [await box(page, "[data-testid=more-options]"), await box(page, "[data-testid=undo]"), await box(page, "[data-testid=primary-action]")];
        expect(m.right, `${slug} at ${width}: More options before Undo`).toBeLessThanOrEqual(undo.x);
        expect(m.right - m.x, `${slug} at ${width}: a 44 px target`).toBeGreaterThanOrEqual(44);
        // From 390 px all of them share one line; narrower, the main button has the line under them.
        if (width >= 390) expect(main.x, `${slug} at ${width}: the main button after Redo`).toBeGreaterThanOrEqual(undo.right);
        else expect(main.y, `${slug} at ${width}: the main button under them`).toBeGreaterThanOrEqual(m.bottom);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${slug} at ${width}: no sideways scroll`).toBe(true);
      }
    }
  });

  test("AC-2020: on a 320 px phone every control of Rotate's bar is on the screen", async ({ page }, info) => {
    test.skip(isDesktop(info.project.name), "the bottom bar is the phone layout");
    for (const width of [360, 320]) {
      await page.setViewportSize({ width, height: 640 });
      await open(page, "rotate-pdf", "three-pages.pdf");
      const out = await page.locator("[data-ip-dock] [data-testid=dock-options]").first().evaluate((box) =>
        [...box.querySelectorAll<HTMLElement>("button, [role=radio]")]
          .filter((el) => el.getClientRects().length)
          .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5 || el.getBoundingClientRect().left < -0.5)
          .map((el) => `${el.getAttribute("aria-label") ?? el.textContent} ends at ${Math.round(el.getBoundingClientRect().right)}`),
      );
      expect(out, `at ${width}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `at ${width}: no sideways scroll`).toBe(true);
    }
  });
});

test.describe("U3: one page setup", () => {
  const NAMES = ["Page size", "Orientation", "Margin"];
  for (const slug of ["jpg-to-pdf", "html-to-pdf"]) {
    test(`AC-2025: ${slug} asks for the page's size, orientation and margin, in that order`, async ({ page }, info) => {
      await open(page, slug);
      if (isDesktop(info.project.name)) {
        // In the row from 1280 px: "Page" in front says what the three bare values are.
        const setup = page.getByTestId("dock-row-options").getByRole("group", { name: "Page" });
        await expect(setup).toBeVisible();
        await expect(setup.getByText("Page", { exact: true })).toBeVisible();
        // One by one, and waited for: HTML to PDF's margin field is drawn again when the part behind More options arrives.
        await expect(setup.getByRole("combobox")).toHaveCount(3);
        for (const [i, name] of NAMES.entries()) await expect(setup.getByRole("combobox").nth(i)).toHaveAccessibleName(name);
        // Polled for the same reason: a field measured while it is being drawn again has no place yet.
        await expect
          .poll(async () => {
            const xs = await setup.getByRole("combobox").evaluateAll((all) => all.map((el) => el.getBoundingClientRect().left));
            return xs.length === 3 && xs.every((x, i) => x > 0 && (i === 0 || x > xs[i - 1]));
          }, { message: "the three lists stand left to right" })
          .toBe(true);
        expect(await page.locator("[data-ip-dock=row]").evaluate((d) => d.scrollWidth - d.clientWidth), "the row does not scroll sideways").toBeLessThanOrEqual(0);
        // Nothing in the row is drawn over anything else.
        const edges = [await box(page, "[data-testid=dock-row-options]"), await box(page, "[data-testid=dock-more]"), await box(page, "[data-testid=action-slot]")];
        for (let i = 1; i < edges.length; i++) expect(edges[i].x, `part ${i + 1} starts after part ${i}`).toBeGreaterThanOrEqual(edges[i - 1].right);
      }
      // Behind More options: the same three, each under its name, first, in the same order.
      await openMore(page);
      const fields = body(page).getByRole("combobox");
      expect((await fields.evaluateAll((all) => all.map((el) => (el as HTMLSelectElement).labels?.[0]?.textContent))).slice(0, 3)).toEqual(NAMES);
      for (const name of NAMES) await expect(body(page).getByText(name, { exact: true })).toBeVisible();
    });
  }

  test("AC-2025: a page that fits its image has no orientation to choose: the field reads Auto and is off, and nothing moves", async ({ page }, info) => {
    test.skip(!isDesktop(info.project.name), "the row is the desktop layout");
    await open(page, "jpg-to-pdf");
    const orientation = page.locator("#i2p-row-orientation");
    await orientation.selectOption("landscape");
    const before = await box(page, "#i2p-row-margin");
    await page.locator("#i2p-row-size").selectOption("fit");
    await expect(orientation).toBeDisabled();
    await expect(orientation).toHaveValue("auto");
    expect(await box(page, "#i2p-row-margin")).toEqual(before);
    // The choice made before is kept for a size that has one.
    await page.locator("#i2p-row-size").selectOption("a4");
    await expect(orientation).toBeEnabled();
    await expect(orientation).toHaveValue("landscape");
  });

  for (const slug of ["jpg-to-pdf", "html-to-pdf"]) {
    test(`AC-2027: ${slug}: beside the page setup, More options stays an icon with its tooltip up to 1440 px, so the three fields keep their width`, async ({ page }, info) => {
      test.skip(!isDesktop(info.project.name), "the row is the desktop layout");
      for (const [width, words] of [[1280, false], [1366, false], [1439, false], [1440, true]] as const) {
        await page.setViewportSize({ width, height: 700 });
        await open(page, slug);
        expect(await more(page).locator(".ip-more-label").isVisible(), `words at ${width}`).toBe(words);
        await expect(more(page), `name at ${width}`).toHaveAccessibleName("More options");
        const m = await box(page, "[data-testid=more-options]");
        const fields = await box(page, "[data-testid=dock-row-options]");
        expect(m.x, `at ${width}: More options starts after the fields`).toBeGreaterThanOrEqual(fields.right);
        // The three are one width: the row's 164 px, or 160 in JPG to PDF below 1440, whose row also holds Undo and Redo.
        // Read until it holds: HTML to PDF draws its margin field again when the part behind More options arrives.
        const widths = () => page.getByTestId("page-setup").getByRole("combobox").evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().width)));
        await expect.poll(widths, `fields at ${width}`).toEqual(Array(3).fill(slug === "jpg-to-pdf" && !words ? 160 : 164));
        if (!words) {
          expect(m.right - m.x, `at ${width}: a 44 px icon`).toBe(44);
          await more(page).hover();
          await expect(more(page).locator(".ip-tooltip"), `tooltip at ${width}`).toBeVisible();
          await page.mouse.move(0, 0);
        }
      }
    });
  }

  test("AC-2027: at 1280 the sides of a page of the maker's own show whole in JPG to PDF's narrower fields", async ({ page }, info) => {
    test.skip(!isDesktop(info.project.name), "the row is the desktop layout");
    await open(page, "jpg-to-pdf");
    await page.locator("#i2p-row-size").selectOption("custom");
    for (const side of ["#i2p-row-customW", "#i2p-row-customH"]) {
      await page.locator(side).fill("5080");
      await page.evaluate(() => document.fonts.ready);
      const spare = await page.locator(side).evaluate((el) => {
        const field = el as HTMLInputElement;
        const style = getComputedStyle(field);
        const pen = document.createElement("canvas").getContext("2d")!;
        pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        return field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - pen.measureText(field.value).width;
      });
      expect(spare, `${side}: 5080 is not cut off`).toBeGreaterThanOrEqual(0);
    }
  });
});

/**
 * Every tool that has More options, and what is changed in it before Reset options is pressed. "auto":
 * the first switch or chip, else the first list, else the first text field of the tool's own options.
 */
const WITH_MORE: [slug: string, change: "auto" | "pages"][] = [
  ["merge-pdf", "auto"],
  ["combine-reorder-pdf", "auto"],
  ["jpg-to-pdf", "auto"],
  ["html-to-pdf", "auto"],
  ["split-pdf", "auto"],
  ["split-pdf-by-bookmarks", "auto"],
  ["split-pdf-by-text", "auto"],
  ["extract-pdf-pages", "auto"],
  ["delete-pdf-pages", "auto"],
  ["crop-pdf", "auto"],
  ["n-up-pdf", "auto"],
  ["protect-pdf", "auto"],
  ["compress-pdf", "auto"],
  ["grayscale-pdf", "auto"],
  ["ocr-pdf", "auto"],
  ["rename-pdf", "auto"],
  ["pdf-to-excel", "auto"],
  ["split-pdf-in-half", "auto"],
  ["watermark-pdf", "auto"],
  ["add-page-numbers", "auto"],
  ["pdf-header-footer", "auto"],
  ["bates-numbering", "auto"],
  ["remove-pdf-annotations", "auto"],
  ["pdf-to-jpg", "auto"],
  ["deskew-pdf", "pages"],
  ["flip-pdf", "pages"],
  ["resize-pdf", "pages"],
  ["extract-images", "pages"],
];

test.describe("U3: Reset options", () => {
  for (const [slug, change] of WITH_MORE) {
    test(`AC-2026: ${slug}: Reset options puts More options back to its defaults`, async ({ page }, info) => {
      // What Reset does is the same at every width: every tool on the desktop project, three on the phone.
      test.skip(!isDesktop(info.project.name) && !["merge-pdf", "split-pdf", "watermark-pdf"].includes(slug), "three tools stand for all on the phone");
      await open(page, slug);
      await openMore(page);
      await expect(reset(page), "off while nothing is changed").toBeDisabled();
      await expect(count(page)).toHaveCount(0);
      // What the dialog holds as it opens: every list, switch and text field, by value.
      const snapshot = () =>
        body(page)
          .locator("select, input, [role=radio], button[aria-pressed]")
          .evaluateAll((all) => all.map((el) => (el instanceof HTMLInputElement ? (el.type === "checkbox" ? String(el.checked) : el.value) : el instanceof HTMLSelectElement ? el.value : `${el.getAttribute("aria-checked") ?? el.getAttribute("aria-pressed")}`)));
      const before = await snapshot();
      const pages = body(page).getByRole("radiogroup", { name: "Pages" });
      const own = body(page).locator(":scope > :not(section[aria-labelledby$=-pages])");
      const first = { toggle: own.locator("[role=switch], button[aria-pressed]").first(), list: own.locator("select").first(), text: own.locator("input[type=text], input:not([type])").first() };
      if (change === "pages") await pages.getByRole("radio", { name: "Odd", exact: true }).click();
      else if (await first.toggle.count()) await first.toggle.click();
      else if (await first.list.count()) await first.list.selectOption({ index: (await first.list.evaluate((el: HTMLSelectElement) => el.selectedIndex)) === 0 ? 1 : 0 });
      else await first.text.fill("berry");
      expect(await snapshot(), "something in the dialog changed").not.toEqual(before);
      await expect(count(page), "the button counts the change").toHaveAttribute("data-count", /^[1-9]/);
      await expect(reset(page)).toBeEnabled();
      // Reset: said once, focus on Done (Reset turns itself off), everything as it opened, the count gone.
      await reset(page).click();
      await expect(surface(page).getByRole("status")).toHaveText("Options reset");
      await expect(done(page)).toBeFocused();
      await expect(reset(page)).toBeDisabled();
      await expect(count(page)).toHaveCount(0);
      await expect.poll(snapshot).toEqual(before);
      await expect(more(page)).toHaveAccessibleName("More options");
      // Changed and reset a second time without closing: the line empties with the change, so it is said again.
      if (change === "pages") await pages.getByRole("radio", { name: "Odd", exact: true }).click();
      else if (await first.toggle.count()) await first.toggle.click();
      else if (await first.list.count()) await first.list.selectOption({ index: (await first.list.evaluate((el: HTMLSelectElement) => el.selectedIndex)) === 0 ? 1 : 0 });
      else await first.text.fill("berry");
      await expect(surface(page).getByRole("status")).toHaveText("");
      await reset(page).click();
      await expect(surface(page).getByRole("status")).toHaveText("Options reset");
      await expect(count(page)).toHaveCount(0);
    });
  }

  test("AC-2026: Reset options leaves the top row's own choices alone", async ({ page }, info) => {
    test.skip(!isDesktop(info.project.name), "the top row's choices: the desktop project");
    // Compress: the quality is the row's; the extras are More options'.
    await open(page, "compress-pdf");
    const quality = page.locator("[data-ip-dock=row] [data-testid=dock-options] select").first();
    const chosen = await quality.evaluate((el: HTMLSelectElement) => (el.selectedIndex = el.selectedIndex === 0 ? 1 : 0, el.dispatchEvent(new Event("change", { bubbles: true })), el.value));
    await openMore(page);
    await body(page).locator("[role=switch]").first().click();
    await reset(page).click();
    await expect(count(page)).toHaveCount(0);
    await expect(quality).toHaveValue(chosen);
    await done(page).click();
    // Page numbers: the position is the row's; the look is More options'.
    await open(page, "add-page-numbers");
    const place = page.locator("#numbers-place-bar");
    await place.selectOption({ index: 0 });
    const at = await place.inputValue();
    await openMore(page);
    await body(page).locator("select").first().selectOption({ index: 1 });
    await reset(page).click();
    await expect(count(page)).toHaveCount(0);
    await expect(place).toHaveValue(at);
    await done(page).click();
    // Header and footer: the header's middle line is the row's own field. The other five lines are in More
    // options only, so they are counted and reset with the look.
    await open(page, "pdf-header-footer");
    const line = page.locator("#hf-top-center-bar");
    await line.fill("Confidential");
    await expect(count(page), "the row's line is not counted").toHaveCount(0);
    await openMore(page);
    await expect(reset(page), "nor does it turn Reset on").toBeDisabled();
    const footer = body(page).locator("#hf-bottom-right-more");
    await footer.fill("Page {n}");
    await expect(count(page), "a line that is only here is counted").toHaveAttribute("data-count", "1");
    const margin = body(page).locator("#hf-margin-more");
    const edge = await margin.inputValue();
    await margin.selectOption({ index: (await margin.evaluate((el: HTMLSelectElement) => el.selectedIndex)) === 0 ? 1 : 0 });
    await expect(count(page)).toHaveAttribute("data-count", "2");
    await reset(page).click();
    await expect(count(page)).toHaveCount(0);
    await expect(margin).toHaveValue(edge);
    await expect(footer).toHaveValue("");
    await expect(line).toHaveValue("Confidential");
    await expect(body(page).locator("#hf-top-center-more"), "the dialog shows the row's line, kept").toHaveValue("Confidential");
    await expect(primary(page)).toBeEnabled();
  });

  test("AC-2026: what the row repeats is one value with More options: Merge's Contents page is counted, shown and reset in both", async ({ page }, info) => {
    test.skip(!isDesktop(info.project.name), "the row's repeat is from 1280 px");
    await page.setViewportSize({ width: 1280, height: 700 });
    await open(page, "merge-pdf", "twelve.pdf", "three-pages.pdf");
    const inRow = page.getByTestId("dock-row-options").getByRole("radiogroup", { name: "Contents page" });
    await inRow.getByRole("radio", { name: "Names" }).click();
    await expect(count(page)).toHaveAttribute("data-count", "1");
    await openMore(page);
    // The dialog shows what its count counts.
    const inDialog = body(page).getByRole("radiogroup", { name: "Contents page" });
    await expect(inDialog.getByRole("radio", { name: "Names" })).toBeChecked();
    await reset(page).click();
    await expect(count(page)).toHaveCount(0);
    await expect(inDialog.getByRole("radio", { name: "None" })).toBeChecked();
    await expect(inRow.getByRole("radio", { name: "None" })).toBeChecked();
  });

  test("AC-2026: a part renamed in Split, then reset, starts again from the name as it is", async ({ page }) => {
    await open(page, "split-pdf", "three-pages.pdf");
    await openMore(page);
    const part = body(page).getByTestId("part-row").first();
    const name = await part.getByRole("button").innerText();
    await part.getByRole("button").click();
    await part.getByRole("textbox").fill("Intro");
    await part.getByRole("textbox").press("Enter");
    await expect(part.getByRole("button")).toHaveText("Intro");
    await expect(count(page)).toHaveAttribute("data-count", "1");
    await reset(page).click();
    await expect(part.getByRole("button")).toHaveText(name);
    // Opened again, the field holds the name as it is, and leaving it saves nothing.
    await part.getByRole("button").click();
    await expect(part.getByRole("textbox")).toHaveValue(name);
    await part.getByRole("textbox").press("Tab");
    await expect(part.getByRole("button")).toHaveText(name);
    await expect(count(page)).toHaveCount(0);
    await expect(reset(page)).toBeDisabled();
  });

  test("AC-2026: Split by bookmarks' title filter is counted and reset where it is behind More options (a phone), and is the row's own from 640 px", async ({ page }, info) => {
    await open(page, "split-pdf-by-bookmarks");
    if (isDesktop(info.project.name)) {
      const filter = page.locator("[data-ip-dock=row]").getByRole("textbox", { name: "Title contains" });
      await filter.fill("zz");
      await expect(count(page)).toHaveCount(0);
      await openMore(page);
      await expect(reset(page)).toBeDisabled();
      await body(page).getByRole("switch", { name: "Overlap one page between files" }).click();
      await reset(page).click();
      await expect(filter).toHaveValue("zz");
      return;
    }
    await openMore(page);
    const filter = body(page).getByRole("textbox", { name: "Title contains" });
    await filter.fill("zz");
    await expect(count(page)).toHaveAttribute("data-count", "1");
    await expect(reset(page)).toBeEnabled();
    await body(page).getByRole("switch", { name: "Overlap one page between files" }).click();
    await expect(count(page)).toHaveAttribute("data-count", "2");
    await reset(page).click();
    await expect(filter).toHaveValue("");
    await expect(count(page)).toHaveCount(0);
    await expect(reset(page)).toBeDisabled();
  });
});
