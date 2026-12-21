/**
 * U7e (docs/specs/u7-editor-kit.md §5): the editor has one tooltip, the kit's `TipLayer`.
 * AC-2068: a tool's tooltip is that one box, in the kit tooltip's look and after its wait: name, key and
 *          one line of help, centred 8 px under its button. Its button's description still says the same.
 * AC-2069: keyboard focus shows a control's tooltip and it stays while the focus does; Escape dismisses it,
 *          Enter uses the control and ends it; a click's focus does not show it.
 * AC-2070: nothing cuts it off or covers it: it is drawn over the properties panel and over an open
 *          panel's own controls, flips above a control at the bottom of the screen and stays on screen.
 * AC-2071: it goes on a press (and stays away until the pointer has left), when the page scrolls, and
 *          it is not shown for a control whose panel is open.
 * AC-2072: no control of the open editor keeps a browser tooltip (`title`), and every control that shows
 *          no words has the editor's tooltip.
 * AC-2073: a tap shows no tooltip.
 * AC-2074: in forms mode Detect's tooltip is its name with its help under it; a kind's is its name.
 * AC-2075: a tooltip the keyboard brought is not taken away by what the user did not do: the page
 *          scrolling to the focused control, a panel opening under a mouse at rest, the pointer crossing
 *          the page. A mouse moved onto another control takes over.
 * AC-2077: a mouse at rest never takes a keyboard tooltip, whether it last moved inside the editor or has not
 *          moved since before the file was opened: the page's scroll to the focused control brings another
 *          control under it, and the focused one keeps its tooltip.
 * AC-2076: what a tooltip says beyond its control's name is said to assistive tech too: the zoom's keys,
 *          Detect's help, the font's tooltip, the saved chip's and the whiteout warning's sentence.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

const corpus = (name: string) => `../../tests/parity/editor/${name}`;

async function open(page: Page) {
  await page.goto("/edit-pdf");
  await page.getByTestId("editor-input").setInputFiles(corpus("report-form-3p.pdf"));
  await expect(page.getByTestId("editor")).toHaveAttribute("data-state", "open");
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
}

/** A text box on page 1, left selected, so the properties panel shows a text's controls. */
async function selectedText(page: Page) {
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("t");
  const b = (await page.getByTestId("page-1").boundingBox())!;
  await page.mouse.click(b.x + b.width * 0.3, b.y + 160);
  await expect(page.getByTestId("text-input")).toBeFocused();
  await page.keyboard.type("Hello there");
  await page.getByTestId("text-input").press("Escape");
  await expect(page.getByTestId("text-input")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Bold" })).toBeVisible();
  // The editor gives the new object the focus a frame later: a test that then moves the focus itself
  // must not be overtaken by it.
  await expect(page.locator(".ed-obj--text").last()).toBeFocused();
}

const tipOf = (page: Page) => page.getByTestId("tip");
const rect = (l: Locator) =>
  l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, mid: r.x + r.width / 2, bottom: r.bottom, right: r.right };
  });

/** The tooltip shows for this control: open, saying `name`, and its fade done. */
async function shows(page: Page, name: string | RegExp) {
  const tip = tipOf(page);
  await expect(tip).toBeVisible();
  await expect(tip.locator("span").first()).toHaveText(name);
  await expect.poll(() => tip.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
}

/** Whether the tooltip is what is drawn at its own middle (it takes no pointer, so it is asked to for the check). */
const onTop = (page: Page) =>
  tipOf(page).evaluate((t) => {
    const r = t.getBoundingClientRect();
    t.style.pointerEvents = "auto";
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    t.style.pointerEvents = "";
    return !!hit && t.contains(hit);
  });

const onScreen = async (page: Page) => {
  const r = await rect(tipOf(page));
  const vw = page.viewportSize()!;
  return r.x >= 8 && r.y >= 8 && r.right <= vw.width - 8 && r.bottom <= vw.height - 8;
};

test.describe("U7e: the editor has one tooltip", () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "a tooltip is for a mouse or a keyboard; the tap case is below");
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page);
  });

  test("AC-2068: a tool's tooltip is the one box, in the kit tooltip's look and after its wait, centred under its button", async ({ page }) => {
    const mark = page.getByRole("button", { name: "Mark", exact: true });
    await mark.hover();
    await shows(page, "Mark");
    const tip = tipOf(page);
    await expect(tip.locator("kbd")).toHaveText("H");
    await expect(tip.locator(".ip-tip__hint")).toHaveText("Drag across words to mark them");
    await expect(tip).toHaveAttribute("aria-hidden", "true");
    await expect(mark).toHaveAccessibleDescription(/Mark H\s*Drag across words to mark them/);

    // The kit tooltip's surface: read from a kit tooltip put in the page for the comparison.
    const look = await tip.evaluate((t) => {
      const kit = document.createElement("span");
      kit.className = "ip-tooltip";
      document.body.append(kit);
      const keys = ["backgroundColor", "color", "fontFamily", "fontSize", "lineHeight", "borderTopLeftRadius", "paddingTop", "paddingLeft"] as const;
      const a = getComputedStyle(t);
      const b = getComputedStyle(kit);
      const out = keys.map((k) => [k, a[k], b[k]] as const);
      const wait = [a.animationName, a.animationDelay, a.animationDuration, b.animationName, b.animationDelay, b.animationDuration];
      kit.remove();
      return { out, wait };
    });
    for (const [k, mine, kit] of look.out) expect(mine, k).toBe(kit);
    expect(look.wait.slice(0, 3)).toEqual(look.wait.slice(3));
    expect(look.wait.slice(0, 3)).toEqual(["ip-fade-in", "0.3s", "0.12s"]);

    // Centred under the button, 8 px away.
    const t = await rect(tip);
    const b = await rect(mark);
    expect(Math.abs(t.mid - b.mid)).toBeLessThanOrEqual(1);
    expect(Math.abs(t.y - (b.bottom + 8))).toBeLessThanOrEqual(1);

    // One box for every control, and the editor's own tip is gone.
    await page.getByRole("button", { name: "Draw", exact: true }).hover();
    await shows(page, "Draw");
    await expect(page.locator('[data-testid="tip"]')).toHaveCount(1);
    await expect(page.locator('.ed-tip, [data-testid="editor"] [role="tooltip"]')).toHaveCount(0);

    // A shortcut reads as its keys: the view pill's zoom, and Undo with what it would undo.
    await page.getByRole("button", { name: "Zoom in" }).hover();
    await shows(page, "Zoom in");
    await expect(tip.locator("kbd")).toHaveText(/^(Ctrl\+|⌘)\+$/);
    await selectedText(page);
    await page.getByRole("button", { name: "Undo" }).hover();
    await shows(page, /^Undo \S/);
    await expect(tip.locator("kbd")).toHaveText(/^(Ctrl\+|⌘)Z$/);
    // Its words follow the control's while it shows: after the shortcut there is nothing left to redo.
    await page.keyboard.press("Control+z");
    const redo = page.getByRole("button", { name: "Redo" });
    await expect(redo).toBeEnabled();
    await redo.hover();
    await shows(page, /^Redo \S/);
    await page.keyboard.press("Control+y");
    await expect(redo).toBeDisabled();
    await expect(tip.locator("span").first()).toHaveText("Redo");
    await expect(tip).toBeVisible();
  });

  test("AC-2069: keyboard focus shows a control's tooltip and it stays while the focus does; Escape dismisses it, Enter ends it, and a click's focus does not show it", async ({ page }) => {
    const mark = page.getByRole("button", { name: "Mark", exact: true });
    await mark.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await expect(mark).toBeFocused();
    await shows(page, "Mark");
    // A key that is neither a dismissal nor a use leaves it (WCAG 1.4.13).
    await page.keyboard.press("Shift");
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(200);
    await shows(page, "Mark");
    await page.keyboard.press("Escape");
    await expect(tipOf(page)).toBeHidden();
    await expect(mark).toBeFocused();

    // Tab from the tools goes on to the next control, and its tooltip shows without a pointer.
    await page.mouse.move(640, 400);
    await selectedText(page);
    const bold = page.getByRole("button", { name: "Bold" });
    await bold.focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Italic" })).toBeFocused();
    await shows(page, "Italic");
    await expect(tipOf(page).locator("kbd")).toHaveText(/^(Ctrl\+|⌘)I$/);

    // Enter uses the control: its tooltip goes and stays away while the focus stays. Space does the same.
    await page.keyboard.press("Enter");
    await expect(tipOf(page)).toBeHidden();
    await expect(page.getByRole("button", { name: "Italic" })).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Shift+Tab");
    await expect(bold).toBeFocused();
    await shows(page, "Bold");
    await page.keyboard.press("Space");
    await expect(tipOf(page)).toBeHidden();
    await expect(bold).toHaveAttribute("aria-pressed", "true");

    // The focus leaving the page ends it.
    await page.keyboard.press("Tab");
    await shows(page, "Italic");
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await expect(tipOf(page)).toBeHidden();

    // A click focuses the button, and its tooltip stays away: the pointer already said what it wanted.
    const fit = page.getByRole("button", { name: "Fit width" });
    await fit.click();
    await expect(fit).toBeFocused();
    await page.mouse.move(640, 400);
    await page.waitForTimeout(500);
    await expect(tipOf(page)).toBeHidden();
    // So does a focus a script gives after a click (it shows no focus ring either).
    const zoom = page.getByRole("button", { name: "Zoom in" });
    await zoom.focus();
    await expect(zoom).toBeFocused();
    expect(await zoom.evaluate((el) => el.matches(":focus-visible"))).toBe(false);
    await page.waitForTimeout(500);
    await expect(tipOf(page)).toBeHidden();
  });

  test("AC-2070: nothing cuts the tooltip off or covers it: over the properties panel, over an open panel, above a control at the bottom", async ({ page }) => {
    await selectedText(page);
    const bold = page.getByRole("button", { name: "Bold" });
    await bold.hover();
    await shows(page, "Bold");
    expect(await onTop(page), "over the properties panel").toBe(true);
    expect(await onScreen(page)).toBe(true);

    // The view pill is at the bottom of the screen: its tooltip goes above it.
    const zoom = page.getByRole("button", { name: "Zoom in" });
    await zoom.hover();
    await shows(page, "Zoom in");
    const t = await rect(tipOf(page));
    const z = await rect(zoom);
    expect(Math.abs(t.bottom - (z.y - 8))).toBeLessThanOrEqual(1);
    expect(await onScreen(page)).toBe(true);

    // A control inside an open panel: the tooltip is drawn over the panel, which is in the top layer too.
    const color = page.getByTestId("editor").locator(".ed-props").getByRole("button", { name: /^Text color/ });
    await color.click();
    const green = page.locator(".mp-pop:popover-open").getByRole("radio", { name: "Green" });
    await green.hover();
    await shows(page, "Green");
    expect(await onTop(page), "over the open panel").toBe(true);
    // Closed and opened again with the keyboard: the swatch that takes the focus shows its tooltip.
    await page.keyboard.press("Escape");
    await expect(color).toHaveAttribute("aria-expanded", "false");
    await expect(color).toBeFocused();
    await page.mouse.move(640, 500);
    await page.keyboard.press("Enter");
    const first = page.locator(".mp-pop:popover-open").getByRole("radio").first();
    await expect(first).toBeFocused();
    await shows(page, await first.getAttribute("aria-label").then((s) => s!));
    expect(await onTop(page), "over the panel opened with the keyboard").toBe(true);

    // A panel that opens while a tooltip is showing (a shortcut would do that): the tooltip was in the top
    // layer first, and is still drawn over the panel for a control inside it.
    await page.keyboard.press("Escape");
    await expect(color).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(color).toBeFocused();
    await shows(page, /^Text color/);
    await color.evaluate((el) => (document.getElementById(el.getAttribute("aria-controls")!) as HTMLElement).showPopover());
    await expect(first).toBeFocused();
    await shows(page, await first.getAttribute("aria-label").then((s) => s!));
    expect(await onTop(page), "over a panel opened while the tooltip showed").toBe(true);
  });

  test("AC-2071: the tooltip goes on a press and stays away until the pointer has left, goes on a scroll, and is not shown while the control's panel is open", async ({ page }) => {
    const zoom = page.getByRole("button", { name: "Zoom in" });
    await zoom.hover();
    await shows(page, "Zoom in");
    await page.mouse.down();
    await expect(tipOf(page)).toBeHidden();
    await page.mouse.up();
    const z = await rect(zoom);
    await page.mouse.move(z.mid + 3, z.y + z.h / 2 + 3);
    await page.waitForTimeout(500);
    await expect(tipOf(page)).toBeHidden();
    // Away and back: it shows again.
    await page.mouse.move(640, 300);
    await zoom.hover();
    await shows(page, "Zoom in");

    await page.getByTestId("canvas").evaluate((el) => el.scrollBy(0, 120));
    await expect(tipOf(page)).toBeHidden();

    // A control with its panel open has no tooltip: the panel says what it is.
    await selectedText(page);
    const color = page.getByTestId("editor").locator(".ed-props").getByRole("button", { name: /^Text color/ });
    await color.hover();
    await shows(page, /^Text color/);
    await color.click();
    await expect(page.locator(".mp-pop:popover-open")).toHaveCount(1);
    await page.mouse.move(640, 600);
    await color.hover({ force: true });
    await page.waitForTimeout(500);
    await expect(tipOf(page)).toBeHidden();
  });

  test("AC-2075: a tooltip the keyboard brought stays through the page's scroll to its control, a panel opening under a mouse at rest and the pointer crossing the page", async ({ page }) => {
    // Tab from the last button of page 1's header goes into the page and then to page 2's header, which the
    // page scrolls to: the tooltip is there, under the button where it came to rest.
    await page.mouse.move(700, 400);
    const last = page.getByRole("button", { name: "Delete page, page 1" });
    await last.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(last).toBeFocused();
    await shows(page, "Delete page");
    const top0 = await page.getByTestId("canvas").evaluate((el) => el.scrollTop);
    const next = page.getByRole("button", { name: "Rotate left, page 2" });
    for (let i = 0; i < 4 && !(await next.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(next).toBeFocused();
    expect(await page.getByTestId("canvas").evaluate((el) => el.scrollTop), "the page scrolled to the button").toBeGreaterThan(top0);
    await shows(page, "Rotate left");
    await expect
      .poll(async () => {
        const t = await rect(tipOf(page));
        const b = await rect(next);
        return Math.abs(t.y - (b.bottom + 8)) <= 1 && Math.abs(t.mid - b.mid) <= 1;
      })
      .toBe(true);
    // The pointer crossing the page does not end it.
    await page.mouse.move(500, 300, { steps: 6 });
    await page.mouse.move(700, 420, { steps: 6 });
    await shows(page, "Rotate left");
    // A turn of the wheel moves the page, and the tooltip with its button.
    const before = await rect(next);
    await page.mouse.wheel(0, 60);
    await expect.poll(async () => (await rect(next)).y).toBeLessThan(before.y - 30);
    await shows(page, "Rotate left");
    await expect
      .poll(async () => {
        const t = await rect(tipOf(page));
        const b = await rect(next);
        return Math.abs(t.y - (b.bottom + 8)) <= 1 && Math.abs(t.mid - b.mid) <= 1;
      })
      .toBe(true);

    // A mouse at rest where a panel then opens: the swatch that takes the focus has the tooltip, not the
    // one that opened under the mouse.
    await page.keyboard.press("Escape");
    await page.getByTestId("canvas").evaluate((el) => el.scrollTo(0, 0));
    await selectedText(page);
    const color = page.getByTestId("editor").locator(".ed-props").getByRole("button", { name: /^Text color/ });
    await color.click();
    const panel = page.locator(".mp-pop:popover-open");
    const blue = (await panel.getByRole("radio", { name: "Blue" }).boundingBox())!;
    const red = (await panel.getByRole("radio", { name: "Red" }).boundingBox())!;
    await page.keyboard.press("Escape");
    await expect(color).toHaveAttribute("aria-expanded", "false");
    await expect(color).toBeFocused();
    await page.mouse.move(blue.x + blue.width / 2, blue.y + blue.height / 2, { steps: 4 });
    await page.keyboard.press("Enter");
    const first = panel.getByRole("radio").first();
    await expect(first).toBeFocused();
    await expect(first).toHaveAttribute("aria-label", "Black");
    await page.waitForTimeout(600);
    await shows(page, "Black");
    // Moved onto another swatch, the mouse takes over.
    await page.mouse.move(red.x + red.width / 2, red.y + red.height / 2, { steps: 4 });
    await shows(page, "Red");
  });

  test("AC-2077: a mouse at rest does not take a keyboard tooltip when the page's scroll brings another control under it, moved inside the editor or not", async ({ page }) => {
    const last = page.getByRole("button", { name: "Delete page, page 1" });
    const first = page.getByRole("button", { name: "Rotate left, page 2" });
    const second = page.getByRole("button", { name: "Rotate right, page 2" });
    /** With the keyboard alone: from page 1's last header button to page 2's first, which the page scrolls to. */
    const walk = async () => {
      await last.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expect(last).toBeFocused();
      for (let i = 0; i < 4 && !(await first.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
      await expect(first).toBeFocused();
    };
    const under = (x: number, y: number) => page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest<HTMLElement>("[data-tip]")?.dataset.tip ?? null, [x, y]);
    // Where page 2's second header button comes to rest after that walk.
    await page.mouse.move(700, 300);
    await walk();
    await shows(page, "Rotate left");
    const b = await rect(second);
    const at = { x: b.mid, y: b.y + b.h / 2 };

    // The mouse moved there inside the editor, then the keyboard alone.
    await open(page);
    await page.mouse.move(at.x - 40, at.y - 30);
    await page.mouse.move(at.x, at.y, { steps: 4 });
    await walk();
    expect(await under(at.x, at.y), "what the scroll brought under the mouse").toBe("Rotate right");
    await page.waitForTimeout(600);
    await shows(page, "Rotate left");

    // The mouse put there before the file was opened, and never moved since.
    await page.goto("/edit-pdf");
    await page.mouse.move(at.x, at.y);
    await page.getByTestId("editor-input").setInputFiles(corpus("report-form-3p.pdf"));
    await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
    await walk();
    expect(await under(at.x, at.y), "what the scroll brought under the mouse").toBe("Rotate right");
    await page.waitForTimeout(600);
    await shows(page, "Rotate left");
  });

  test("AC-2076: what a tooltip says beyond the name is said to assistive tech: the zoom's keys, Detect's help, the font's tooltip, the saved chip, the whiteout warning", async ({ page }) => {
    await expect(page.getByRole("button", { name: "Zoom in" })).toHaveAttribute("aria-keyshortcuts", "Control+Plus Meta+Plus");
    await expect(page.getByRole("button", { name: "Zoom out" })).toHaveAttribute("aria-keyshortcuts", "Control+- Meta+-");
    await selectedText(page);
    await expect(page.getByTestId("font-picker")).toHaveAccessibleDescription(/^Font: \S/);
    const chip = page.getByTestId("save-chip");
    await expect(chip).toBeVisible();
    await expect(chip).toHaveAccessibleName(await chip.getAttribute("data-tip").then((s) => s!));
    // The whiteout warning shows with the Whiteout tool: its sentence is in the page for a screen reader.
    await page.keyboard.press("Escape");
    await page.getByTestId("canvas").focus();
    await page.keyboard.press("w");
    const warn = page.locator(".ed-warn");
    await expect(warn).toBeVisible();
    await expect(warn).toContainText(await warn.getAttribute("data-tip").then((s) => s!));
    await expect(warn).toContainText("so don't use it to remove private information");
    await page.keyboard.press("f");
    await expect(page.getByTestId("form-tool-options").getByRole("button", { name: "Detect fields" })).toHaveAccessibleDescription("Find the blanks on every page and propose fields");
  });

  test("AC-2072: no control of the open editor keeps a browser tooltip, and every control that shows no words has the editor's", async ({ page }) => {
    const audit = () =>
      page.getByTestId("editor").evaluate((root) => {
        const seen = (el: Element) => el.getBoundingClientRect().width > 0;
        const titled = [...root.querySelectorAll("[title]")].filter(seen).map((el) => `${el.tagName.toLowerCase()} title="${el.getAttribute("title")}"`);
        const bare = [...root.querySelectorAll<HTMLElement>("button, [role=radio], [role=tab]")]
          .filter((el) => seen(el) && !(el.innerText ?? "").trim() && !el.closest("[data-tip]") && !el.closest("[data-page]"))
          .map((el) => el.getAttribute("aria-label") ?? el.className);
        return { titled, bare };
      });
    expect(await audit(), "just opened").toEqual({ titled: [], bare: [] });
    await selectedText(page);
    expect(await audit(), "a text selected").toEqual({ titled: [], bare: [] });
    await page.getByTestId("editor").locator(".ed-props").getByRole("button", { name: /^Text color/ }).click();
    await expect(page.locator(".mp-pop:popover-open")).toHaveCount(1);
    expect(await audit(), "the color panel open").toEqual({ titled: [], bare: [] });
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.getByTestId("canvas").focus();
    await page.keyboard.press("f");
    await expect(page.getByTestId("form-tool-options")).toBeVisible();
    expect(await audit(), "forms mode").toEqual({ titled: [], bare: [] });
  });

  test("AC-2074: in forms mode Detect's tooltip is its name with its help under it, and a kind's is its name", async ({ page }) => {
    await page.getByTestId("canvas").focus();
    await page.keyboard.press("f");
    const opts = page.getByTestId("form-tool-options");
    await opts.getByRole("button", { name: "Detect fields" }).hover();
    await shows(page, "Detect fields");
    await expect(tipOf(page).locator(".ip-tip__hint")).toHaveText("Find the blanks on every page and propose fields");
    const kind = opts.getByRole("radio").nth(1);
    await kind.hover();
    await shows(page, await kind.getAttribute("aria-label").then((s) => s!));
    await expect(tipOf(page).locator(".ip-tip__hint")).toHaveCount(0);
  });
});

test("AC-2073: a tap shows no tooltip", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "a touch screen");
  await open(page);
  const tool = page.getByTestId("dock").getByRole("button", { name: "Text", exact: true });
  await expect(tool).toHaveAttribute("data-tip", "Text");
  await tool.tap();
  await expect(tool).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(500);
  await expect(page.getByTestId("tip")).toBeHidden();
  await expect(page.getByTestId("tip")).toBeAttached();
});
