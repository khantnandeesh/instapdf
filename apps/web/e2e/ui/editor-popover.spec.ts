/**
 * U7c (docs/specs/u7-editor-kit.md §3): the editor's popover is the kit's `PopoverButton`, and its font
 * notice the shared `Notice`.
 * AC-2057: an open popover of the editor has the surface and the motion of an open menu (one rule, `.mp-menu`
 *          and `.mp-pop`).
 * AC-2058: a popover opens centred under its trigger, 6 px away and at least 8 px inside the screen, above the
 *          trigger when there is no room below; Escape closes it and gives focus back, a press outside closes it.
 * AC-2059: the font notice is the shared alert with the kit's small buttons and its Dismiss: one row of 56 px
 *          at 1280, the action under the words at 390, all of it on screen. Its font list is no part of its
 *          live region, and a font file that cannot be read turns it into an error.
 * (AC-2060, how a panel is placed by its trigger, is a unit test: src/components/ui/anchor.test.ts.)
 * AC-2061: on a phone the shared stack's notice sits clear above the font notice.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

const corpus = (name: string) => `../../tests/parity/editor/${name}`;

async function open(page: Page, file = "report-form-3p.pdf") {
  await page.goto("/edit-pdf");
  await page.getByTestId("editor-input").setInputFiles(corpus(file));
  await expect(page.getByTestId("editor")).toHaveAttribute("data-state", "open");
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
}

/** A rectangle on page 1, left selected: the panel (the strip on a phone) shows its Fill. */
async function selectedShape(page: Page) {
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("r");
  const b = (await page.getByTestId("page-1").boundingBox())!;
  await page.mouse.click(b.x + b.width * 0.5, b.y + 220);
  await expect(page.locator('[data-kind="shape"]')).toHaveCount(1);
  return page.locator("[data-testid=editor-props], [data-testid=context-strip]").getByRole("button", { name: /^Fill/ }).first();
}

/** A line of the file's own text gets letters its font lacks: the font notice names the stand-in. */
async function fontNotice(page: Page) {
  await open(page, "font-coverage-1p.pdf");
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("e");
  const line = page.getByTestId("line").nth(1);
  await expect(line).toBeVisible({ timeout: 30_000 });
  const before = (await line.getAttribute("data-text"))!;
  await line.click();
  await page.getByTestId("line-input").fill(`${before} QXZ`);
  await page.keyboard.press("Enter");
  const notice = page.getByTestId("font-notice");
  await expect(notice).toContainText("Using Tinos.", { timeout: 30_000 });
  return notice;
}

const surface = (l: Locator) =>
  l.evaluate((el) => {
    const c = getComputedStyle(el);
    return { border: `${c.borderTopWidth} ${c.borderTopStyle} ${c.borderTopColor}`, radius: c.borderTopLeftRadius, bg: c.backgroundColor, shadow: c.boxShadow, position: c.position, enter: c.transitionDuration, ease: c.transitionTimingFunction };
  });
const rect = (l: Locator) => l.evaluate((el) => (({ x, y, width, height }) => ({ x, y, width, height }))(el.getBoundingClientRect()));
const openPop = (page: Page) => page.locator(".mp-pop:popover-open");
/** The panel has stopped moving (it fades and grows in over 200 ms). */
const settled = (l: Locator) => expect.poll(() => l.evaluate((el) => el.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);

test.describe("U7c: the editor's popover is the kit's", () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "the widths are set here");
    await page.setViewportSize({ width: 1280, height: 720 });
  });

  test("AC-2057: an open popover has an open menu's surface and motion", async ({ page }) => {
    await open(page);
    // The menu: the file's own, in the bar.
    await page.getByTestId("file-menu").click();
    const menu = page.locator(".mp-menu:popover-open");
    await expect(menu).toBeVisible();
    await settled(menu);
    const want = await surface(menu);
    expect(want.position).toBe("fixed");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    // Two popovers: a color's, and Save as beside Download.
    const fill = await selectedShape(page);
    for (const [name, trigger] of [["Fill", fill], ["Save as", page.getByRole("button", { name: "Save as", exact: true })]] as const) {
      await trigger.click();
      const pop = openPop(page);
      await expect(pop, name).toBeVisible();
      await expect(pop, name).toHaveAttribute("role", "dialog");
      await settled(pop);
      expect(await surface(pop), name).toEqual(want);
      await page.keyboard.press("Escape");
      await expect(pop, name).toHaveCount(0);
    }
    // Nothing of the editor's own popover is left.
    expect(await page.locator(".ed-pop").count()).toBe(0);
  });

  test("AC-2058: a popover opens centred under its trigger and on screen; Escape gives focus back, a press outside closes it", async ({ page }) => {
    await open(page);
    const fill = await selectedShape(page);
    await fill.click();
    const pop = openPop(page);
    await expect(pop).toBeVisible();
    await settled(pop);
    const [t, p] = [await rect(fill), await rect(pop)];
    // 6 px under the trigger; centred on it unless that would come closer than 8 px to the screen's edge.
    expect(Math.abs(p.y - (t.y + t.height + 6))).toBeLessThanOrEqual(1);
    const centred = t.x + t.width / 2 - p.width / 2;
    expect(Math.abs(p.x - Math.max(8, Math.min(1280 - p.width - 8, centred)))).toBeLessThanOrEqual(1);
    expect(p.x).toBeGreaterThanOrEqual(8);
    expect(p.x + p.width).toBeLessThanOrEqual(1280 - 8);
    // Escape: closed, and the trigger has the focus again.
    await page.keyboard.press("Escape");
    await expect(pop).toHaveCount(0);
    await expect(fill).toBeFocused();
    await expect(fill).toHaveAttribute("aria-expanded", "false");
    // A press outside closes it too (the browser's light dismiss).
    await fill.click();
    await expect(pop).toBeVisible();
    await expect(fill).toHaveAttribute("aria-expanded", "true");
    await page.mouse.click(300, 400);
    await expect(pop).toHaveCount(0);
  });

  test("AC-2058: with no room below, a popover opens above its trigger", async ({ page }) => {
    const notice = await fontNotice(page);
    const change = notice.getByTestId("font-change");
    await change.click();
    const pop = openPop(page);
    await expect(pop).toBeVisible();
    await expect(page.getByTestId("font-menu")).toBeVisible();
    await settled(pop);
    // The list grows as fonts arrive, and the panel is placed again each time: poll to its place, 6 px over
    // the trigger. Within 2 px: the panel is placed by its whole-pixel height, and by where the trigger is
    // at that moment, and a kit button is still rising from its press then (under a pixel).
    await expect
      .poll(async () => {
        const [t, p] = [await rect(change), await rect(pop)];
        return Math.abs(t.y - (p.y + p.height) - 6);
      })
      .toBeLessThan(2);
    expect((await rect(pop)).y + (await rect(pop)).height).toBeLessThanOrEqual((await rect(change)).y);
    expect((await rect(pop)).y).toBeGreaterThanOrEqual(8);
  });

  test("AC-2059: the font notice is the shared alert, with the kit's small buttons and Dismiss, one row high", async ({ page }) => {
    const notice = await fontNotice(page);
    const alert = notice.locator(".mp-alert");
    await expect(alert).toHaveCount(1);
    await expect(alert).toHaveAttribute("role", "status");
    await expect(notice.locator("[role=status], [role=alert]")).toHaveCount(1);
    const change = notice.getByTestId("font-change");
    const own = notice.getByRole("button", { name: "Use your own font" });
    for (const b of [change, own]) await expect(b).toHaveClass(/\bmp-btn\b.*\bmp-btn--outline\b.*\bmp-btn--sm\b/);
    const dismiss = notice.getByRole("button", { name: "Dismiss" });
    await expect(dismiss).toHaveClass(/\bmp-iconbtn\b/);
    // One row: the words, the two actions and Dismiss, as high as any one-row notice.
    await settled(alert);
    const [a, w, c, o] = [await rect(alert), await rect(alert.locator(".ed-toast__row > span").first()), await rect(change), await rect(own)];
    expect(Math.round(a.height)).toBe(56);
    expect(c.x).toBeGreaterThan(w.x + w.width);
    expect(o.x).toBeGreaterThan(c.x + c.width);
    expect(Math.round(c.y)).toBe(Math.round(o.y));
    // The actions still work from here: Change opens the font list.
    await change.click();
    await expect(page.getByTestId("font-menu")).toBeVisible();
    // The list is drawn inside the notice's box, and must not be said by its live region each time a
    // font arrives or a letter is typed in the search: the panel is its own, switched-off region.
    const pop = openPop(page);
    expect(await pop.evaluate((el) => ({ inNotice: !!el.closest("[role=status]"), live: el.closest("[aria-live]") === el ? el.getAttribute("aria-live") : null }))).toEqual({ inNotice: true, live: "off" });
    await page.keyboard.press("Escape");
    await expect(change).toBeFocused();
    // A file that is not a font: the notice says so as an error (the danger alert, an `alert`).
    await notice.getByTestId("font-own-file").setInputFiles({ name: "not-a-font.ttf", mimeType: "font/ttf", buffer: Buffer.from("this is not a font") });
    await expect(notice.locator(".mp-alert--danger")).toHaveAttribute("role", "alert");
    await expect(notice).not.toContainText("Using Tinos.");
    await expect(change).toBeVisible();
    // Dismiss takes the notice away.
    await dismiss.click();
    await expect(notice).toHaveCount(0);
  });
});

test.describe("U7c: the font notice on a phone", () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== "mobile", "a phone's layout");
  });

  for (const width of [390, 320]) {
    test(`AC-2059 AC-2061: at ${width} px the words keep the row, Change is under them, Dismiss on screen, the stack's notice clear above`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await open(page, "font-coverage-1p.pdf");
      // On a phone the tool is in the dock's More.
      await page.getByTestId("dock-more").click();
      await page.getByRole("button", { name: /Edit text/ }).first().click();
      const line = page.getByTestId("line").nth(1);
      await expect(line).toBeVisible({ timeout: 30_000 });
      const before = (await line.getAttribute("data-text"))!;
      await line.click();
      await page.getByTestId("line-input").fill(`${before} QXZ`);
      await page.keyboard.press("Enter");
      const notice = page.getByTestId("font-notice");
      await expect(notice).toContainText("Using Tinos.", { timeout: 30_000 });
      const alert = notice.locator(".mp-alert");
      await settled(alert);
      const change = notice.getByTestId("font-change");
      const [a, w, c, d] = [await rect(alert), await rect(alert.locator(".ed-toast__row > span").first()), await rect(change), await rect(notice.getByRole("button", { name: "Dismiss" }))];
      // Under the words, from the words' left edge.
      expect(c.y).toBeGreaterThanOrEqual(w.y + w.height);
      expect(Math.abs(c.x - w.x)).toBeLessThanOrEqual(1);
      // All of it on screen and inside the notice; no second action on a phone (it is last in the font list).
      for (const r of [a, w, c, d]) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.width).toBeLessThanOrEqual(width);
      }
      expect(c.y + c.height).toBeLessThanOrEqual(a.y + a.height);
      await expect(notice.getByRole("button", { name: "Use your own font" })).toHaveCount(0);
      // AC-2061: a second file that will not open is said by the shared stack; it sits clear above the
      // font notice, which stays until it is dismissed.
      await page.getByTestId("open-input").setInputFiles("tests/fixtures/corrupt.pdf");
      // The line was changed, so the editor asks before it lets another file in.
      await page.getByRole("dialog").getByRole("button", { name: "Open", exact: true }).click();
      const stack = page.getByTestId("notice");
      await expect(stack).toContainText("couldn't be opened");
      await expect.poll(() => stack.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length)).toBe(0);
      await expect(notice).toContainText("Using Tinos.");
      const [s, n] = [await rect(stack), await rect(alert)];
      expect(s.y + s.height).toBeLessThanOrEqual(n.y - 8);
      expect(s.y).toBeGreaterThanOrEqual(0);
      // The font list opens on screen.
      await change.click();
      const pop = openPop(page);
      await expect(pop).toBeVisible();
      await settled(pop);
      const p = await rect(pop);
      expect(p.x).toBeGreaterThanOrEqual(8);
      expect(p.x + p.width).toBeLessThanOrEqual(width - 8);
      expect(p.y).toBeGreaterThanOrEqual(8);
    });
  }
});
