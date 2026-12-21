/**
 * U7a (docs/specs/u7-editor-kit.md): the editor's icon buttons are the shared `IconButton`.
 * AC-2047: the plain icon buttons of the bar, the view pill, a page's header and the properties panel are
 *          the shared button, with its size and its round shape.
 * AC-2048: what the editor still draws itself beside them (a popover's or a menu's trigger) measures the same,
 *          and a button that is switched on takes the shared pressed pair, under the pointer too.
 * AC-2049: in the view pill the page field and the zoom list, and in the properties toolbar the color's trigger
 *          and the size stepper, are not covered by a neighbour's 44 px hit area.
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
}

const box = (l: Locator) =>
  l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { shared: el.classList.contains("mp-iconbtn"), w: Math.round(r.width), h: Math.round(r.height), round: parseFloat(cs.borderTopLeftRadius) >= r.width / 2, bg: cs.backgroundColor, color: cs.color };
  });

test.describe("U7a: the editor's icon buttons are the shared one", () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "the widths are set here");
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page);
  });

  test("AC-2047: the bar's, the view pill's, a page's and the properties panel's icon buttons are the shared button, round, 40 px in the bar and 34 px in a group", async ({ page }) => {
    await selectedText(page);
    for (const name of ["Undo", "Redo"]) {
      const b = await box(page.getByRole("button", { name, exact: true }));
      expect(b, name).toMatchObject({ shared: true, w: 40, h: 40, round: true });
    }
    for (const name of ["Previous page", "Next page", "Zoom out", "Zoom in", "Fit width", "Hide annotations", "Bold", "Italic", "Delete"]) {
      const b = await box(page.getByRole("button", { name, exact: true }));
      expect(b, name).toMatchObject({ shared: true, w: 34, h: 34, round: true });
    }
    // A page's header shows while the pointer is in the page's top band.
    await page.keyboard.press("Escape");
    const p1 = (await page.getByTestId("page-1").boundingBox())!;
    await page.mouse.move(p1.x + p1.width - 120, p1.y + 20);
    for (const name of ["Rotate left, page 1", "Rotate right, page 1", "Duplicate page, page 1", "Insert blank page after, page 1", "Delete page, page 1"]) {
      const l = page.getByRole("button", { name, exact: true });
      await expect(l).toBeVisible();
      expect(await box(l), name).toMatchObject({ shared: true, w: 34, h: 34, round: true });
    }
  });

  test("AC-2048: a popover's and a menu's trigger beside them measure the same, and a switched-on button takes the shared pressed pair", async ({ page }) => {
    await selectedText(page);
    const bold = page.getByRole("button", { name: "Bold", exact: true });
    const more = page.getByRole("button", { name: "More", exact: true });
    const color = page.locator(".ed-ctl:has(.ed-dot)").first();
    const want = await box(bold);
    for (const [name, l] of [["More", more], ["the color", color]] as const) {
      const b = await box(l);
      expect({ w: b.w, h: b.h, round: b.round, color: b.color }, name).toEqual({ w: want.w, h: want.h, round: want.round, color: want.color });
    }
    // The tokens' colors as the browser writes them. A fade takes 120 ms, so each color is polled to its end value.
    const token = (name: string) =>
      page.evaluate((n) => {
        const probe = document.body.appendChild(document.createElement("i"));
        probe.style.color = `var(${n})`;
        const c = getComputedStyle(probe).color;
        probe.remove();
        return c;
      }, name);
    const [halo, haloInk, onBg, onInk] = [await token("--milk"), await token("--brand-strong"), await token("--tool-active-bg"), await token("--tool-active-ink")];
    const look = async (l: Locator) => (({ bg, color }) => ({ bg, color }))(await box(l));
    // A held-down button's colors once nothing on it is moving: a rule that lost to the press tint would
    // still show the switched-on pair for the first frames of its 120 ms fade, so the fade must be over.
    const held = (l: Locator) => l.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color, moving: el.getAnimations().filter((a) => a.playState === "running").length }));
    // Hover: the same halo and ink on the shared button and on the editor's own trigger.
    await bold.hover();
    await expect.poll(() => look(bold), "Bold, hovered").toEqual({ bg: halo, color: haloInk });
    await more.hover();
    await expect.poll(() => look(more), "More, hovered").toEqual({ bg: halo, color: haloInk });
    // Pressed: Bold in the panel and Hide annotations in the view pill are the same pair.
    await bold.click();
    await expect(bold).toHaveAttribute("aria-pressed", "true");
    // Switched on outranks hover: the pointer is still on Bold.
    await expect.poll(() => look(bold), "Bold, on and hovered").toEqual({ bg: onBg, color: onInk });
    const hide = page.getByTestId("hide-annots");
    await hide.click();
    await expect(hide).toHaveAttribute("aria-pressed", "true");
    await page.mouse.move(10, 400);
    await expect.poll(() => look(bold), "Bold, on").toEqual({ bg: onBg, color: onInk });
    await expect.poll(() => look(hide), "Hide annotations, on").toEqual({ bg: onBg, color: onInk });
    // Switched on outranks a press too: Space held down on it, the pointer away.
    await hide.focus();
    await page.keyboard.down("Space");
    await expect.poll(() => hide.evaluate((el) => el.matches(":active:not(:hover)"))).toBe(true);
    await expect.poll(() => held(hide), "Hide annotations, on and held down").toEqual({ bg: onBg, color: onInk, moving: 0 });
    await page.keyboard.up("Space");
    await expect(hide).toHaveAttribute("aria-pressed", "false");
    // And on the chosen radio of a group (Pen, with the draw tool), held down: the kit's icon button too since U7f.
    await page.keyboard.press("Escape");
    await page.getByTestId("canvas").focus();
    await page.keyboard.press("p");
    const pen = page.getByRole("radio", { name: "Pen", exact: true });
    await expect(pen).toHaveAttribute("aria-checked", "true");
    await expect(pen).toHaveClass(/\bmp-iconbtn\b/);
    await pen.focus();
    await page.keyboard.down("Space");
    await expect.poll(() => pen.evaluate((el) => el.matches(":active:not(:hover)"))).toBe(true);
    await expect.poll(() => held(pen), "Pen, on and held down").toEqual({ bg: onBg, color: onInk, moving: 0 });
    await page.keyboard.up("Space");
  });

  test("AC-2049: a click at the edge of a field, a list or another button goes to it, not to the icon button beside it", async ({ page }) => {
    const owner = (x: number, y: number) => page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest("button, input")?.getAttribute("aria-label") ?? "", [x, y]);
    const pill = page.locator('[data-region="view"]');
    for (const [name, l, want] of [
      ["the page field", pill.getByLabel("Page number"), /^Page number$/],
      ["the zoom list", pill.getByRole("button", { name: /^Zoom \d+%$/ }), /^Zoom \d+%$/],
    ] as const) {
      const r = (await l.boundingBox())!;
      for (const x of [r.x + 1, r.x + r.width - 1]) expect(await owner(x, r.y + r.height / 2), `${name} at x ${Math.round(x)}`).toMatch(want);
    }
    // The properties toolbar: the color's trigger sits before Delete, the size stepper's Larger before Bold.
    await selectedText(page);
    await page.mouse.move(10, 400);
    const bar = page.getByRole("toolbar").filter({ has: page.getByRole("button", { name: "Bold", exact: true }) });
    for (const [name, l] of [
      ["the color", bar.locator(".ed-ctl:has(.ed-dot)")],
      ["Larger", bar.getByRole("button", { name: "Larger", exact: true })],
    ] as const) {
      const r = (await l.boundingBox())!;
      const mine = await l.getAttribute("aria-label");
      expect(await owner(r.x + r.width - 1, r.y + r.height / 2), `${name}, its right edge`).toBe(mine);
    }
  });
});
