/** Forced colors (Windows High Contrast): focus and selection stay visible. Design system: docs/design/berrypdf.md */
import { expect, test, type Locator } from "@playwright/test";
import { catalogueSearch, openHydrated } from "../f2/support";
import { dialog, openRotate, passwordField, pick, pickReady, scope, tabTo } from "../support/flow";

const outline = (el: Locator) =>
  el.evaluate((e) => {
    const s = getComputedStyle(e);
    return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
  });

const borderStyle = (el: Locator) => el.evaluate((e) => getComputedStyle(e).borderTopStyle);

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
});

test("forced colors: the focused catalogue search keeps a visible outline", async ({ page }) => {
  await openHydrated(page);
  await catalogueSearch(page).focus();
  const o = await outline(catalogueSearch(page));
  expect(o.style).not.toBe("none");
  expect(o.width).toBeGreaterThanOrEqual(2);
});

test("forced colors: the focused password field keeps a visible outline", async ({ page }) => {
  await openRotate(page);
  await pick(page, "user-pw.pdf");
  await expect(dialog(page)).toBeVisible();
  await passwordField(page).focus();
  const o = await outline(passwordField(page));
  expect(o.style).not.toBe("none");
  expect(o.width).toBeGreaterThanOrEqual(2);
});

const border = (el: Locator) =>
  el.evaluate((e) => {
    const s = getComputedStyle(e);
    // Resolve the Highlight system color the same way the page does, for comparison.
    const probe = document.createElement("span");
    probe.style.color = "Highlight";
    document.body.append(probe);
    const highlight = getComputedStyle(probe).color;
    probe.remove();
    return { style: s.borderTopStyle, width: parseFloat(s.borderTopWidth), color: s.borderTopColor, highlight };
  });

test("forced colors: the selected segment has a Highlight border (not told apart by weight alone) and shadow-edged controls get a real border", async ({ page }) => {
  await openRotate(page);
  // F25 AC-600: the options exist once a file is in (the empty state is the picker card alone).
  await pickReady(page, "three-pages.pdf");
  const checked = scope(page, "All");
  const unchecked = scope(page, "Odd");
  await expect(checked).toHaveAttribute("aria-checked", "true");
  const b = await border(checked);
  expect(b.style).toBe("solid");
  expect(b.width).toBe(2);
  expect(b.color).toBe(b.highlight);
  // Preflight gives every element `border: 0 solid`, so "no border" means zero width.
  expect((await border(unchecked)).width).toBe(0);
  // Secondary buttons draw their edge with a shadow ring, which forced colors removes.
  expect(await borderStyle(page.getByRole("button", { name: "Rotate right", exact: true }))).toBe("solid");
});

test("forced colors: Tab focus on the checked segment still shows the focus ring", async ({ page }) => {
  await openRotate(page);
  // Options are enabled once a file is loaded; the checked radio is the group's only tab stop.
  await pickReady(page, "three-pages.pdf");
  const checked = scope(page, "All");
  await expect(checked).toHaveAttribute("aria-checked", "true");
  await tabTo(page, checked);
  await expect(checked).toBeFocused();
  const o = await checked.evaluate((e) => {
    const s = getComputedStyle(e);
    return { style: s.outlineStyle, width: parseFloat(s.outlineWidth), offset: parseFloat(s.outlineOffset) };
  });
  expect(o.style).toBe("solid");
  expect(o.width).toBeGreaterThanOrEqual(2);
  // BerryPDF: buttons and choice tiles show the 3px blueberry ring 3px away.
  expect(o.offset).toBe(3);
});

test("forced colors: the password dialog's apply-to-all checkbox shows its checked state", async ({ page }) => {
  await openRotate(page);
  await pick(page, "user-pw.pdf", "user-pw-2.pdf");
  await expect(dialog(page)).toBeVisible();
  const box = dialog(page).getByRole("checkbox");
  await expect(box).not.toBeChecked();
  // The system checkbox (not our drawn one) is used, so the system draws the tick.
  expect(await box.evaluate((e) => getComputedStyle(e).appearance)).toBe("auto");
  const before = await box.screenshot({ animations: "disabled" });
  await box.check();
  await expect(box).toBeChecked();
  const after = await box.screenshot({ animations: "disabled" });
  expect(after.equals(before), "checked and unchecked must look different").toBe(false);
});

test("forced colors: a switched-on icon button has a Highlight border, and one that is off has none (the editor's Bold and Italic, spec U7)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the same rule at every width");
  await page.goto("/edit-pdf");
  await page.getByTestId("editor-input").setInputFiles("../../tests/parity/editor/report-form-3p.pdf");
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("t");
  const p1 = (await page.getByTestId("page-1").boundingBox())!;
  await page.mouse.click(p1.x + p1.width * 0.3, p1.y + 160);
  await expect(page.getByTestId("text-input")).toBeFocused();
  await page.keyboard.type("Hello");
  await page.getByTestId("text-input").press("Escape");
  const bold = page.getByRole("button", { name: "Bold", exact: true });
  await bold.click();
  await expect(bold).toHaveAttribute("aria-pressed", "true");
  const b = await border(bold);
  expect({ style: b.style, width: b.width, color: b.color }).toEqual({ style: "solid", width: 2, color: b.highlight });
  expect((await border(page.getByRole("button", { name: "Italic", exact: true }))).width).toBe(0);
  // The same for an icon button that is a radio (spec U7 section 6): the chosen one has the border.
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("p");
  const pen = page.getByRole("radio", { name: "Pen", exact: true });
  await expect(pen).toHaveAttribute("aria-checked", "true");
  const chosen = await border(pen);
  expect({ style: chosen.style, width: chosen.width, color: chosen.color }).toEqual({ style: "solid", width: 2, color: chosen.highlight });
  expect((await border(page.getByRole("radio", { name: "Marker", exact: true }))).width).toBe(0);
});

test("forced colors: a tool button that is on has a Highlight border, and one that is off keeps its plain edge (the tab order's sorts, spec U7 section 6)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the same rule at every width");
  await page.goto("/edit-pdf");
  await page.getByTestId("editor-input").setInputFiles("../../tests/parity/editor/report-form-3p.pdf");
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("f");
  // The panel lists fields: Detect finds this form's seven.
  await page.getByRole("button", { name: "Detect fields" }).click();
  await expect(page.locator(".bf-proposal").first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Add all", exact: true }).click();
  await expect(page.locator(".bf-field")).toHaveCount(7);
  await page.getByRole("button", { name: "Tab order", exact: true }).click();
  const sorts = page.locator(".bf-taborder").getByRole("group", { name: "Sort fields", exact: true });
  const on = sorts.getByRole("button", { name: "Original", exact: true });
  await expect(on).toHaveAttribute("aria-pressed", "true");
  const b = await border(on);
  expect({ style: b.style, width: b.width, color: b.color }).toEqual({ style: "solid", width: 2, color: b.highlight });
  const off = await border(sorts.getByRole("button", { name: "Rows", exact: true }));
  expect(off.width).toBe(1);
  expect(off.color).not.toBe(off.highlight);
});

test("forced colors: a field's color well still shows the color, and the hatch for none (the user's color is not the theme's, spec U7 section 8)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the same rule at every width");
  await page.goto("/edit-pdf");
  await page.getByTestId("editor-input").setInputFiles("../../tests/parity/editor/report-form-3p.pdf");
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("f");
  await page.getByRole("button", { name: "Detect fields" }).click();
  await expect(page.locator(".bf-proposal").first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Add all", exact: true }).click();
  await expect(page.locator(".bf-field")).toHaveCount(7);
  await page.locator('.bf-field[data-kind="text"]').first().click();
  const panel = page.locator(".bf-props");
  await panel.getByRole("button", { name: "More", exact: true }).click();
  const dot = (label: string) => panel.getByLabel(label, { exact: true }).locator("xpath=preceding-sibling::span[1]");
  await panel.getByLabel("Border", { exact: true }).fill("#d92b4b");
  await expect(dot("Border")).toHaveCSS("background-color", "rgb(217, 43, 75)");
  await expect(dot("Fill")).toHaveAttribute("data-none", "true");
  expect(await dot("Fill").evaluate((el) => getComputedStyle(el).backgroundImage)).toContain("repeating-linear-gradient");
});

test("forced colors: the Sign tool's word in force has a Highlight border, the other its plain edge (the kit's tool button, spec U7 section 7)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the same rule at every width");
  await page.goto("/edit-pdf");
  await page.getByTestId("editor-input").setInputFiles("../../tests/parity/editor/report-form-3p.pdf");
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("s");
  const dialog = page.getByRole("dialog", { name: "Add your signature", exact: true });
  await dialog.getByPlaceholder("Your name").fill("Asha Rao");
  await dialog.getByRole("button", { name: "Place", exact: true }).click();
  const group = page.getByRole("group", { name: "Sign", exact: true });
  const on = await border(group.getByRole("button", { name: "Signature", exact: true }));
  expect({ style: on.style, width: on.width, color: on.color }).toEqual({ style: "solid", width: 2, color: on.highlight });
  const off = await border(group.getByRole("button", { name: "Initials", exact: true }));
  expect(off.width).toBe(1);
  expect(off.color).not.toBe(off.highlight);
});
