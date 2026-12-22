/**
 * U7h (docs/specs/u7-editor-kit.md section 8): the forms mode's field panel is made of the kit's dense
 * panel fields (components/ui/PanelFields).
 * AC-2092: a text box of the panel is the kit's field in its dense size: 30 px (40 px for a finger), the
 *          field's line, and the field's own focus look (the brand's edge and a ring), not an outline.
 * AC-2093: what is typed is taken when the focus leaves the box and on Enter, as before.
 * AC-2094: an on-off is the kit's switch in its dense size (34 × 20): it says on or off to assistive
 *          tech, the track takes the brand's color when on, the whole row is its hit area, Space turns
 *          it, and one that cannot be used is dimmed and cannot be turned.
 * AC-2095: a color is the kit's field as a well (30 px wide) that shows the color as a dot; with no color
 *          the dot is hatched; "None" takes the color away.
 * AC-2096: a name that cannot be used marks its box as invalid, in the danger color, with the reason
 *          as its description.
 * AC-2097: nothing in the panel is a field of the forms mode's own any more, and the panel is no wider
 *          than the screen.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

const corpus = (name: string) => `../../tests/parity/editor/${name}`;
const wide = (page: Page) => page.viewportSize()!.width >= 1024;
const TOUCH = () => matchMedia("(pointer: coarse)").matches;

/** The form tool is on, Detect has run and every proposed field was added; the page has come to rest. */
async function fields(page: Page) {
  await page.goto("/edit-pdf");
  await page.getByTestId("editor-input").setInputFiles(corpus("report-form-3p.pdf"));
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  if (wide(page)) {
    await page.getByTestId("canvas").focus();
    await page.keyboard.press("f");
  } else {
    await page.getByTestId("dock-more").click();
    await page.getByRole("button", { name: /^Form/ }).click();
  }
  await page.getByRole("button", { name: "Detect fields" }).click();
  await expect(page.locator(".bf-proposal").first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Add all", exact: true }).click();
  await expect(page.locator(".bf-field")).toHaveCount(7);
  await expect(page.locator(".bf-pill")).toHaveCount(0);
  const canvas = page.getByTestId("canvas");
  await expect
    .poll(async () => {
      const at = await canvas.evaluate((c) => c.scrollTop);
      await page.waitForTimeout(200);
      return (await canvas.evaluate((c) => c.scrollTop)) === at;
    })
    .toBe(true);
}

/** The panel of the first field of a kind, with More open and at rest. */
async function panelOf(page: Page, kind: string) {
  await page.locator(`.bf-field[data-kind="${kind}"]`).first().click();
  const panel = page.locator(".bf-props");
  await expect(panel).toBeVisible();
  const more = panel.getByRole("button", { name: "More", exact: true });
  if ((await more.getAttribute("aria-expanded")) !== "true") await more.click();
  await expect(panel.locator(".bf-props-more")).toBeVisible();
  await expect.poll(() => page.locator(".bf-popover").evaluate((el) => el.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);
  return panel;
}

/** A token's color as the browser writes it (a style tag is blocked by the CSP). */
const token = (page: Page, name: string) =>
  page.evaluate((n) => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = `var(${n})`;
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  }, name);

const look = (l: Locator) =>
  l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { cls: el.className, w: Math.round(r.width), h: Math.round(r.height), line: cs.borderTopColor, outline: cs.outlineColor, ring: cs.boxShadow !== "none", bg: cs.backgroundColor, moving: el.getAnimations().filter((a) => a.playState === "running").length };
  });

/** The classes the panel's fields had while they were the forms mode's own. */
const OWN = ".bf-text, .bf-color, .bf-toggle, .bf-prop-label, .bf-prop";

test.describe("U7h: the forms mode's field panel is made of the kit's dense fields", () => {
  test("AC-2092 AC-2093 AC-2097: a text box is the kit's dense field, with the field's focus look, and takes what is typed on blur and on Enter", async ({ page }) => {
    await fields(page);
    const panel = await panelOf(page, "text");
    const high = (await page.evaluate(TOUCH)) ? 40 : 30;
    const line = await token(page, "--ip-field-line");
    for (const name of ["Name", "Tooltip", "Default value", "Max length"]) {
      const box = panel.getByLabel(name, { exact: true });
      await page.mouse.move(2, 2);
      await expect.poll(() => look(box), name).toMatchObject({ h: high, line, moving: 0 });
      expect((await look(box)).cls, name).toBe("ip-field ip-field--xs");
    }
    // The field's own focus: the brand's edge and a ring round it; the outline is kept clear for forced colors.
    const tip = panel.getByLabel("Tooltip", { exact: true });
    await tip.focus();
    await expect.poll(() => look(tip)).toMatchObject({ line: await token(page, "--brand"), ring: true, outline: "rgba(0, 0, 0, 0)", moving: 0 });
    // Typed, then the focus leaves: taken.
    await tip.fill("Your full name");
    await panel.getByLabel("Max length", { exact: true }).focus();
    // The last thing done, as Undo names it, is the tooltip's change.
    const undo = page.locator('[data-tip^="Undo"]').first();
    await expect(undo).toHaveAttribute("data-tip", "Undo change tooltip");
    // Typed, then Enter: taken, and the panel is named after the field's new name.
    const name = panel.getByLabel("Name", { exact: true });
    await name.fill("applicant");
    await name.press("Enter");
    await expect(panel).toHaveAccessibleName("Text field applicant");
    await expect(undo).toHaveAttribute("data-tip", "Undo rename field");
    expect(await page.locator(OWN).count()).toBe(0);
    const p = (await panel.boundingBox())!;
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x + p.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });

  test("AC-2094 AC-2097: an on-off is the kit's dense switch; the row turns it, Space turns it, and one that cannot be used is dimmed", async ({ page }) => {
    await fields(page);
    const panel = await panelOf(page, "text");
    const required = panel.getByRole("switch", { name: "Required", exact: true });
    const track = (sw: Locator) => sw.locator("xpath=following-sibling::span[1]");
    await expect(required).not.toBeChecked();
    expect(await look(track(required))).toMatchObject({ cls: expect.stringContaining("mp-switch-track mp-switch-track--xs"), w: 34, h: 20 });
    await expect.poll(async () => (await look(track(required))).bg).toBe(await token(page, "--ip-field-line"));
    // The row is the hit area: a press on its word turns it.
    await panel.getByText("Required", { exact: true }).click();
    await expect(required).toBeChecked();
    await expect.poll(async () => (await look(track(required))).bg).toBe(await token(page, "--brand"));
    await expect(page.locator('.bf-field[data-kind="text"]').first().locator("input, textarea")).toHaveAttribute("aria-required", "true");
    await required.focus();
    await page.keyboard.press("Space");
    await expect(required).not.toBeChecked();
    // Comb needs a max length first: it cannot be turned, and its row is dimmed.
    const comb = panel.getByRole("switch", { name: /^Comb/ });
    await expect(comb).toBeDisabled();
    expect(await comb.locator("xpath=..").evaluate((el) => getComputedStyle(el).opacity)).toBe("0.5");
    await panel.getByLabel("Max length", { exact: true }).fill("8");
    await panel.getByLabel("Max length", { exact: true }).press("Enter");
    await expect(panel.getByRole("switch", { name: "Comb (8 boxes)", exact: true })).toBeEnabled();
    expect(await panel.getByRole("switch").evaluateAll((els) => els.every((el) => el.nextElementSibling?.classList.contains("mp-switch-track--xs")))).toBe(true);
    expect(await page.locator(OWN).count()).toBe(0);
  });

  test("AC-2095: a color is the kit's field as a well with the color as a dot, hatched when there is none", async ({ page }) => {
    await fields(page);
    const panel = await panelOf(page, "text");
    const well = (label: string) => panel.getByLabel(label, { exact: true }).locator("xpath=..");
    const dot = (label: string) => well(label).locator("span").first();
    const high = (await page.evaluate(TOUCH)) ? 40 : 30;
    for (const label of ["Color", "Border", "Fill"]) expect(await look(well(label)), label).toMatchObject({ cls: expect.stringContaining("ip-field ip-field--xs"), w: 30, h: high, line: await token(page, "--ip-field-line") });
    await expect(dot("Color")).toHaveCSS("background-color", "rgb(0, 0, 0)");
    await expect(dot("Border")).toHaveAttribute("data-none", "true");
    expect(await dot("Border").evaluate((el) => getComputedStyle(el).backgroundImage)).toContain("repeating-linear-gradient");
    await panel.getByLabel("Border", { exact: true }).fill("#3147b8");
    await expect(dot("Border")).toHaveCSS("background-color", "rgb(49, 71, 184)");
    await expect(dot("Border")).not.toHaveAttribute("data-none", "true");
    expect(await dot("Border").evaluate((el) => getComputedStyle(el).backgroundImage)).toBe("none");
    await panel.getByRole("button", { name: "None", exact: true }).click();
    await expect(dot("Border")).toHaveAttribute("data-none", "true");
    await expect(panel.getByRole("button", { name: "None", exact: true })).toHaveCount(0);
  });

  test("AC-2096: a name that cannot be used marks its box invalid, in the danger color, with the reason as its description", async ({ page }) => {
    await fields(page);
    const panel = await panelOf(page, "text");
    const name = panel.getByLabel("Name", { exact: true });
    await name.fill("");
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(name).toHaveAccessibleDescription(/A name is needed\./);
    await page.mouse.move(2, 2);
    await panel.getByLabel("Tooltip", { exact: true }).focus();
    await expect.poll(() => look(name)).toMatchObject({ line: await token(page, "--danger"), moving: 0 });
    // Not taken: the panel keeps the field's name.
    await expect(panel).toHaveAccessibleName("Text field full_name");
    await panel.getByRole("button", { name: /^Use / }).click();
    await expect(name).not.toHaveAttribute("aria-invalid", "true");
  });
});
