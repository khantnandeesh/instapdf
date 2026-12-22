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
 * AC-2098: reached by keyboard, a switch's track and a color's well have the kit's focus ring.
 * AC-2099: a list's options are the kit's dense field over several lines, as wide as the panel; what is
 *          typed is taken when the focus leaves, and also when the panel closes with the focus in it;
 *          the same text typed again after an Undo is taken again.
 * AC-2100: text typed in a one-line box is taken when the panel closes (Escape) with the focus in it,
 *          and again when typed again after an Undo; a name too.
 * AC-2101: on a wide screen a text field with a size set keeps More and Delete on the panel's first row.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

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

/** The form tool is on over a one-page form made here: a dropdown with three options. */
async function withDropdown(page: Page) {
  const doc = await PDFDocument.create();
  const country = doc.getForm().createDropdown("country");
  country.addOptions(["India", "Germany", "Japan"]);
  country.addToPage(doc.addPage([612, 792]), { x: 150, y: 602, width: 160, height: 22 });
  await page.goto("/edit-pdf");
  await page.getByTestId("editor-input").setInputFiles({ name: "dropdown.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  if (wide(page)) {
    await page.getByTestId("canvas").focus();
    await page.keyboard.press("f");
  } else {
    await page.getByTestId("dock-more").click();
    await page.getByRole("button", { name: /^Form/ }).click();
  }
  await expect(page.locator(".bf-field")).toHaveCount(1);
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
    // How wide: 9.5 em in the first row; under More a box fills its cell beside its label.
    expect(await panel.getByLabel("Name", { exact: true }).evaluate((el) => Math.round(el.getBoundingClientRect().width) === Math.round(9.5 * parseFloat(getComputedStyle(el).fontSize)))).toBe(true);
    for (const name of ["Tooltip", "Default value", "Max length"])
      expect(await panel.getByLabel(name, { exact: true }).evaluate((el) => Math.abs(el.getBoundingClientRect().right - el.parentElement!.getBoundingClientRect().right) < 1 && el.getBoundingClientRect().width >= 48), name).toBe(true);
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

  test("AC-2098: by keyboard, a switch's track and a color's well have the kit's focus ring", async ({ page }) => {
    await fields(page);
    const panel = await panelOf(page, "text");
    const ring = (l: Locator) => l.evaluate((el) => ({ style: getComputedStyle(el).outlineStyle, width: getComputedStyle(el).outlineWidth, color: getComputedStyle(el).outlineColor }));
    const kit = { style: "solid", width: "3px", color: await token(page, "--ip-focus-ring") };
    const name = panel.getByLabel("Name", { exact: true });
    const required = panel.getByRole("switch", { name: "Required", exact: true });
    const track = required.locator("xpath=following-sibling::span[1]");
    expect((await ring(track)).style).toBe("none");
    await name.focus();
    await page.keyboard.press("Tab");
    await expect(required).toBeFocused();
    await expect.poll(() => ring(track)).toEqual(kit);
    const color = panel.getByLabel("Color", { exact: true });
    const well = color.locator("xpath=..");
    expect((await ring(well)).style).toBe("none");
    // The size stepper's two buttons are between the switch and the color.
    for (let i = 0; i < 4 && !(await color.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(color).toBeFocused();
    await expect.poll(() => ring(well)).toEqual(kit);
    expect((await ring(track)).style).toBe("none");
  });

  test("AC-2099: a list's options are the kit's dense field over several lines, taken on blur and when the panel closes", async ({ page }) => {
    await withDropdown(page);
    const panel = await panelOf(page, "dropdown");
    const options = panel.getByLabel("Options, one per line", { exact: true });
    await expect(options).toHaveValue("India\nGermany\nJapan");
    const box = await options.evaluate((el) => {
      const cs = getComputedStyle(el);
      const row = el.parentElement!.getBoundingClientRect();
      const more = el.closest(".bf-props")!.querySelector(".bf-props-more")!.getBoundingClientRect();
      return { tag: el.tagName, cls: el.className, wide: Math.round(el.getBoundingClientRect().width) === Math.round(row.width), row: Math.round(row.width) === Math.round(more.width), rows: (el as HTMLTextAreaElement).rows, high: el.getBoundingClientRect().height > 60, pad: cs.paddingTop, resize: cs.resize };
    });
    expect(box).toEqual({ tag: "TEXTAREA", cls: "ip-field ip-field--xs", wide: true, row: true, rows: 3, high: true, pad: "6px", resize: "vertical" });
    expect(await look(options)).toMatchObject({ line: await token(page, "--ip-field-line") });
    const select = page.locator('.bf-field[data-kind="dropdown"] select');
    const listed = () => select.evaluate((el: HTMLSelectElement) => [...el.options].map((o) => o.value).filter(Boolean));
    const undo = page.locator('[data-tip^="Undo"]').first();
    // Typed, then the focus leaves: taken, once.
    await options.fill("India\nGermany\nJapan\nKenya");
    await panel.getByLabel("Name", { exact: true }).focus();
    await expect.poll(listed).toEqual(["India", "Germany", "Japan", "Kenya"]);
    await expect(undo).toHaveAttribute("data-tip", "Undo change options");
    // Typed, then Escape closes the panel with the focus still in the box: taken too.
    await options.fill("India\nGermany\nJapan\nKenya\nPeru");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect.poll(listed).toEqual(["India", "Germany", "Japan", "Kenya", "Peru"]);
    // Changes to one property of one field in a row are one step: Undo brings the three back.
    await undo.click();
    await expect.poll(listed).toEqual(["India", "Germany", "Japan"]);
    // The same text typed again after an Undo is taken again (what was taken is not remembered past it).
    const back = await panelOf(page, "dropdown");
    const retyped = back.getByLabel("Options, one per line", { exact: true });
    await expect(retyped).toHaveValue("India\nGermany\nJapan");
    await retyped.fill("India\nGermany\nJapan\nKenya");
    await back.getByLabel("Name", { exact: true }).focus();
    await expect.poll(listed).toEqual(["India", "Germany", "Japan", "Kenya"]);
    await undo.click();
    await expect.poll(listed).toEqual(["India", "Germany", "Japan"]);
    await expect(retyped).toHaveValue("India\nGermany\nJapan");
    await retyped.fill("India\nGermany\nJapan\nKenya");
    await back.getByLabel("Name", { exact: true }).focus();
    await expect.poll(listed).toEqual(["India", "Germany", "Japan", "Kenya"]);
  });

  test("AC-2100: text typed in a one-line box is taken when Escape closes the panel", async ({ page }) => {
    await fields(page);
    const panel = await panelOf(page, "text");
    await panel.getByLabel("Tooltip", { exact: true }).fill("Your full name");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(page.locator('[data-tip^="Undo"]').first()).toHaveAttribute("data-tip", "Undo change tooltip");
    const again = await panelOf(page, "text");
    const tip = again.getByLabel("Tooltip", { exact: true });
    await expect(tip).toHaveValue("Your full name");
    // Undone, then typed again: taken again.
    const undo = page.locator('[data-tip^="Undo"]').first();
    await undo.click();
    await expect(tip).toHaveValue("Full name");
    await tip.fill("Your full name");
    await again.getByLabel("Max length", { exact: true }).focus();
    await expect(undo).toHaveAttribute("data-tip", "Undo change tooltip");
    // The name box too: taken on Enter, undone, typed again and the panel closed with Escape.
    const name = again.getByLabel("Name", { exact: true });
    await name.fill("gamma");
    await name.press("Enter");
    await expect(again).toHaveAccessibleName("Text field gamma");
    await undo.click();
    await expect(again).toHaveAccessibleName("Text field full_name");
    await name.fill("gamma");
    await page.keyboard.press("Escape");
    await expect(again).toHaveCount(0);
    await expect(undo).toHaveAttribute("data-tip", "Undo rename field");
    await expect(await panelOf(page, "text")).toHaveAccessibleName("Text field gamma");
  });

  test("AC-2101: on a wide screen a text field with a size set keeps More and Delete on the first row", async ({ page }) => {
    test.skip(!wide(page), "a phone's panel is narrower than its first row at any size");
    await fields(page);
    await page.locator('.bf-field[data-kind="text"]').first().click();
    const panel = page.locator(".bf-props");
    await expect(panel).toBeVisible();
    const rows = () =>
      panel.evaluate((el) => {
        const top = (name: string) => Math.round([...el.querySelectorAll("button, input")].find((b) => b.getAttribute("aria-label") === name || b.textContent === name || (b as HTMLInputElement).labels?.[0]?.textContent === name)!.getBoundingClientRect().top);
        return { more: top("More") - top("Name"), del: top("Delete") - top("Name"), moving: el.closest(".bf-popover")!.getAnimations().filter((a) => a.playState === "running").length };
      });
    await expect.poll(async () => (await rows()).moving).toBe(0);
    const flat = await rows();
    await panel.getByRole("button", { name: "Larger text", exact: true }).click();
    await expect(panel.getByRole("button", { name: "Auto", exact: true })).toBeVisible();
    // The row grew by the "Auto" link and stayed one row: the buttons are where they were, top to top.
    expect(await rows()).toEqual(flat);
    expect(Math.abs(flat.more)).toBeLessThan(8);
  });

  test("AC-2097: on a 360 px phone the panel is inside the screen and a box under More fills its row", async ({ page }) => {
    test.skip(wide(page), "the narrow phone's one column");
    await page.setViewportSize({ width: 360, height: 740 });
    await fields(page);
    const panel = await panelOf(page, "text");
    const p = (await panel.boundingBox())!;
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x + p.width).toBeLessThanOrEqual(360);
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    // One column: each box runs from its label to the row's end, whatever a box's own width would be.
    for (const name of ["Tooltip", "Default value", "Max length"])
      expect(
        await panel.getByLabel(name, { exact: true }).evaluate((el) => {
          const more = el.closest(".bf-props-more")!.getBoundingClientRect();
          const row = el.parentElement!.getBoundingClientRect();
          return Math.abs(row.width - more.width) < 1 && Math.abs(el.getBoundingClientRect().right - row.right) < 1;
        }),
        name,
      ).toBe(true);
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
