/**
 * U7g (docs/specs/u7-editor-kit.md section 7): the editor's word toggles are the kit's tool button.
 * AC-2087: the Sign tool's Signature and Initials are the kit's tool button in its dense size (32 px,
 *          40 px with a finger); the one in force is on, in the switched-on pair, also under the
 *          pointer; choosing the other opens its dialog and it is the one on.
 * AC-2088: the forms mode's Detect and Tab order are the same button, each with its icon and its whole
 *          word inside the options strip; Detect keeps its name and its description; Tab order is on
 *          while its panel is open.
 * AC-2089: the whiteout color panel's "Page color" is the same button: on while the page's color is the
 *          fill, off once a color is picked.
 * AC-2090: none of these is a button of the editor's or the forms mode's own any more.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

const corpus = (name: string) => `../../tests/parity/editor/${name}`;

async function open(page: Page) {
  await page.goto("/edit-pdf");
  await page.getByTestId("editor-input").setInputFiles(corpus("report-form-3p.pdf"));
  await expect(page.getByTestId("editor")).toHaveAttribute("data-state", "open");
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
}

const wide = (page: Page) => page.viewportSize()!.width >= 1024;

/** A tool by its key on a wide screen, by its button in the dock (or under More) on a phone. */
async function tool(page: Page, key: string, name: RegExp) {
  if (wide(page)) {
    await page.getByTestId("canvas").focus();
    await page.keyboard.press(key);
    return;
  }
  const inDock = page.getByTestId("editor").getByRole("button", { name }).first();
  if (!(await inDock.isVisible())) await page.getByTestId("dock-more").click();
  await page.getByRole("button", { name }).first().click();
}

const facts = (l: Locator) =>
  l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { cls: el.className, h: Math.round(r.height), bg: cs.backgroundColor, color: cs.color, whole: el.scrollWidth <= el.clientWidth, moving: el.getAnimations().filter((a) => a.playState === "running").length };
  });

/** A token's color as the browser writes it (a style tag is blocked by the CSP). */
const token = (page: Page, name: string) =>
  page.evaluate((n) => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = `var(${n})`;
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  }, name);

const TOUCH = () => matchMedia("(pointer: coarse)").matches;
/** The classes these buttons had while they were the editor's own. */
const OWN = ".ed-ctl--text, .ed-ctl--on, .ed-seg, .bf-optbtn, .ed-chip--on";

async function kitToolButton(page: Page, b: Locator, name: string) {
  const f = await facts(b);
  expect(f.cls, name).toMatch(/\bmp-btn--tool\b.*\bmp-btn--xs\b/);
  expect(f.cls, name).not.toMatch(/\b(bf|ed)-/);
  expect(f.h, name).toBe((await page.evaluate(TOUCH)) ? 40 : 32);
  expect(f.whole, name).toBe(true);
}

const on = async (page: Page) => ({ bg: await token(page, "--tool-active-bg"), color: await token(page, "--tool-active-ink"), moving: 0 });

test.describe("U7g: the editor's word toggles are the kit's tool button", () => {
  test("AC-2087 AC-2090: Signature and Initials are the kit's tool button, the one in force on, also under the pointer", async ({ page }) => {
    await open(page);
    await tool(page, "s", /^Sign/);
    const dialog = page.getByRole("dialog", { name: "Add your signature", exact: true });
    await dialog.getByPlaceholder("Your name").fill("Asha Rao");
    await dialog.getByRole("button", { name: "Place", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const group = page.getByRole("group", { name: "Sign", exact: true });
    const signature = group.getByRole("button", { name: "Signature", exact: true });
    const initials = group.getByRole("button", { name: "Initials", exact: true });
    await kitToolButton(page, signature, "Signature");
    await kitToolButton(page, initials, "Initials");
    await expect(signature).toHaveAttribute("aria-pressed", "true");
    await expect(initials).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => facts(signature)).toMatchObject(await on(page));
    if (wide(page)) {
      // Switched on outranks the pointer over it, as on every kit button.
      await signature.hover();
      await expect.poll(() => facts(signature)).toMatchObject(await on(page));
      await initials.hover();
      await expect.poll(async () => (await facts(initials)).bg).toBe(await token(page, "--mp-tool-hover"));
    }
    await initials.click();
    const second = page.getByRole("dialog", { name: "Add your initials", exact: true });
    await expect(second).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(second).toHaveCount(0);
    // The signature is still waiting for its place, and the choice made is the one shown.
    await expect(initials).toHaveAttribute("aria-pressed", "true");
    await expect(signature).toHaveAttribute("aria-pressed", "false");
    expect(await page.locator(OWN).count()).toBe(0);
  });

  test("AC-2088 AC-2090: Detect and Tab order are the kit's tool button, whole inside the strip; Tab order is on while its panel is open", async ({ page }) => {
    await open(page);
    await tool(page, "f", /^Form/);
    const strip = page.getByTestId("form-tool-options");
    await expect(strip).toBeVisible();
    const detect = strip.getByRole("button", { name: "Detect fields", exact: true });
    const order = strip.getByRole("button", { name: "Tab order", exact: true });
    await expect(detect).toHaveAccessibleDescription("Find the blanks on every page and propose fields");
    await expect(detect).toHaveText("Detect");
    const box = (await strip.boundingBox())!;
    for (const [name, b] of [["Detect", detect], ["Tab order", order]] as const) {
      await kitToolButton(page, b, name);
      await expect(b.locator("svg"), name).toHaveCount(1);
      await expect(b, name).toHaveAttribute("aria-pressed", "false");
      const r = (await b.boundingBox())!;
      expect(r.x, name).toBeGreaterThanOrEqual(box.x - 0.5);
      expect(r.x + r.width, name).toBeLessThanOrEqual(box.x + box.width + 0.5);
    }
    // One row for the two, as before.
    expect(Math.round((await detect.boundingBox())!.y)).toBe(Math.round((await order.boundingBox())!.y));
    await detect.click();
    await expect(page.locator(".bf-proposal").first()).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Add all", exact: true }).click();
    await expect(page.locator(".bf-field")).toHaveCount(7);
    await expect(page.locator(".bf-pill")).toHaveCount(0);
    await order.click();
    await expect(page.locator(".bf-taborder")).toBeVisible();
    await expect(order).toHaveAttribute("aria-pressed", "true");
    await page.mouse.move(5, 5);
    await expect.poll(() => facts(order)).toMatchObject(await on(page));
    await expect(detect).toHaveAttribute("aria-pressed", "false");
    expect(await page.locator(OWN).count()).toBe(0);
  });

  test("AC-2089 AC-2090: the whiteout color panel's Page color is the kit's tool button, on until a color is picked", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "the same panel at every width");
    await open(page);
    await tool(page, "w", /^Whiteout/);
    const trigger = page.getByTestId("editor-props").getByRole("button", { name: "Whiteout color", exact: true });
    await trigger.click();
    const pageColor = page.getByRole("button", { name: "Page color", exact: true });
    // The panel scales in: sizes are read once it rests.
    await expect.poll(() => page.getByRole("dialog", { name: "Whiteout color", exact: true }).evaluate((el) => el.getAnimations().filter((x) => x.playState === "running").length)).toBe(0);
    await kitToolButton(page, pageColor, "Page color");
    await expect(pageColor).toHaveAttribute("aria-pressed", "true");
    await page.mouse.move(5, 5);
    await expect.poll(() => facts(pageColor)).toMatchObject(await on(page));
    expect(await page.locator(OWN).count()).toBe(0);
    await page.getByRole("radiogroup", { name: "Whiteout color", exact: true }).getByRole("radio").nth(1).click();
    if (!(await pageColor.isVisible())) await trigger.click();
    await expect(pageColor).toHaveAttribute("aria-pressed", "false");
    await pageColor.click();
    await trigger.click();
    await expect(pageColor).toHaveAttribute("aria-pressed", "true");
  });
});
