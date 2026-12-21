/**
 * U7b (docs/specs/u7-editor-kit.md §2): the editor's messages are the shared `Notice`.
 * AC-2050: a message with an action ("Page 1 deleted", Undo) is the shared alert with the shared button
 *          and the shared Dismiss, announced by one live region, and its action and Dismiss work.
 * AC-2051: an error about a line being edited is the shared danger alert (an `alert`), its action is the
 *          shared button, and a press on the message leaves the caret in the line.
 * AC-2052: a one-row message sits bottom centre over the view pill, and one row under the shared stack's
 *          notice (a second file that would not open) when both show.
 * AC-2053: a message waits while the pointer is on it or focus is in it, and leaves once its time is up;
 *          a line's font pick drawn into the message counts as the message.
 * AC-2054: on a phone (390 and 320 px) a message with a long action keeps the row for its words, with the
 *          action under them and Dismiss on screen.
 * AC-2055: a message closes only itself: one that arrives as an older one's time runs out is still shown.
 * AC-2056: the shared stack's own notice (Organize, "Removed 3 pages." with Undo) runs on the same clock.
 */
import { expect, test, type Page } from "@playwright/test";
import { open as openTool, organizeMenu, pickF5 } from "../f5/support";

const fixture = (name: string) => `tests/fixtures/${name}`;
const corpus = (name: string) => `../../tests/parity/editor/${name}`;

async function open(page: Page, file: string) {
  await page.goto("/edit-pdf");
  await page.getByTestId("editor-input").setInputFiles(corpus(file));
  await expect(page.getByTestId("editor")).toHaveAttribute("data-state", "open");
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
}

/** Deletes page 1 from its header, which raises "Page 1 deleted" with Undo. */
async function deletePageOne(page: Page) {
  const p1 = (await page.getByTestId("page-1").boundingBox())!;
  await page.mouse.move(p1.x + p1.width - 120, p1.y + 20);
  await page.getByRole("button", { name: "Delete page, page 1", exact: true }).click();
  await page.mouse.move(10, 300);
}

const message = (page: Page) => page.getByTestId("editor-notice");

/** What the message is made of: the shared alert, and every live region from it up to the document. */
const parts = (page: Page) =>
  message(page).evaluate((el) => {
    const alert = el.querySelector(".mp-alert");
    const regions: string[] = [];
    for (let n: Element | null = alert; n; n = n.parentElement) {
      const role = n.getAttribute("role");
      if (role === "status" || role === "alert" || n.hasAttribute("aria-live")) regions.push(role ?? `aria-live=${n.getAttribute("aria-live")}`);
    }
    return {
      alerts: el.querySelectorAll(".mp-alert").length,
      tone: alert?.classList.contains("mp-alert--danger") ? "danger" : alert?.classList.contains("mp-alert--info") ? "info" : "success",
      regions,
      glass: el.classList.contains("ed-glass") || !!el.querySelector(".ed-glass"),
      buttons: [...el.querySelectorAll("button")].map((b) => ({ name: b.getAttribute("aria-label") ?? b.textContent?.trim(), shared: b.classList.contains("mp-btn") || b.classList.contains("mp-iconbtn") })),
      slotInside: !!alert?.querySelector('[data-line-hint-slot="toast"]'),
    };
  });

test.describe("U7b: the editor's messages are the shared notice", () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "the width is set here");
    await page.setViewportSize({ width: 1280, height: 720 });
  });

  test("AC-2050: 'Page 1 deleted' is the shared alert with the shared Undo and Dismiss, in one live region; both buttons work", async ({ page }) => {
    await open(page, "report-form-3p.pdf");
    await expect(page.getByTestId("page-3")).toHaveCount(1);
    await deletePageOne(page);
    await expect(message(page)).toContainText("Page 1 deleted");
    expect(await parts(page)).toEqual({
      alerts: 1,
      tone: "info",
      regions: ["status"],
      glass: false,
      buttons: [
        { name: "Undo", shared: true },
        { name: "Dismiss", shared: true },
      ],
      slotInside: true,
    });
    // The action does its work and closes the message.
    await expect(page.getByTestId("page-3")).toHaveCount(0);
    await message(page).getByRole("button", { name: "Undo" }).click();
    await expect(page.getByTestId("page-3")).toHaveCount(1);
    await expect(message(page)).toHaveCount(0);
    // Dismiss closes it and leaves the page deleted.
    await deletePageOne(page);
    await message(page).getByRole("button", { name: "Dismiss" }).click();
    await expect(message(page)).toHaveCount(0);
    await expect(page.getByTestId("page-3")).toHaveCount(0);
  });

  test("AC-2051: an error about the line being edited is the shared danger alert, and a press on it leaves the caret in the line", async ({ page }) => {
    await open(page, "latex-type1c.pdf");
    await expect(page.getByTestId("editor-shell")).toHaveAttribute("data-engine", "ready", { timeout: 30_000 });
    await page.locator('[data-testid="line"][data-text^="1.2"]').first().click();
    const input = page.getByTestId("line-input");
    await expect(input).toBeFocused();
    await expect(input).not.toHaveAttribute("data-faces", /pending/);
    await page.keyboard.press("End");
    await page.keyboard.type(" and more");
    await page.keyboard.press("Enter");
    await expect(message(page)).toContainText("Your text is still in the box.", { timeout: 30_000 });
    expect(await parts(page)).toEqual({
      alerts: 1,
      tone: "danger",
      regions: ["alert"],
      glass: false,
      buttons: [
        { name: "Replace with new text", shared: true },
        { name: "Dismiss", shared: true },
      ],
      slotInside: true,
    });
    // A press on the message's words, and on its Dismiss, never takes the caret out of the line.
    const words = (await message(page).locator(".mp-alert > div").first().boundingBox())!;
    await page.mouse.click(words.x + 12, words.y + 12);
    await expect(input).toBeFocused();
    await message(page).getByRole("button", { name: "Dismiss" }).click();
    await expect(message(page)).toHaveCount(0);
    await expect(input).toBeFocused();
  });

  test("AC-2053: a message waits while the pointer is on it or focus is in it, and leaves once its time is up", async ({ page }) => {
    // The page's clock is the test's: time passes when the test says so.
    await page.clock.install();
    await open(page, "report-form-3p.pdf");
    /** Its 8 s and more pass; a timer set just after the jump is caught by the next one. */
    const gone = () =>
      expect(async () => {
        await page.clock.fastForward(9_000);
        await expect(message(page)).toHaveCount(0, { timeout: 500 });
      }).toPass({ timeout: 10_000 });
    await deletePageOne(page);
    await expect(message(page)).toContainText("Page 1 deleted");
    await message(page).hover();
    await page.clock.fastForward(30_000);
    await expect(message(page)).toHaveCount(1);
    await page.mouse.move(10, 300);
    await gone();
    // The same with focus in it, the pointer away.
    await deletePageOne(page);
    await expect(message(page)).toContainText("Page 1 deleted");
    await message(page).getByRole("button", { name: "Undo" }).focus();
    await page.clock.fastForward(30_000);
    await expect(message(page)).toHaveCount(1);
    await page.getByTestId("canvas").focus();
    await gone();
  });

  test("AC-2053: a line's font pick inside the message holds its time like the message's own parts", async ({ page }) => {
    // The narrow layout with a mouse: the line's hint is docked, and moves into a message while one shows.
    await page.setViewportSize({ width: 800, height: 720 });
    await page.clock.install();
    await open(page, "chrome-justified-mixed.pdf");
    await expect(page.getByTestId("editor-shell")).toHaveAttribute("data-engine", "ready", { timeout: 30_000 });
    await page.locator('[data-testid="line"][data-text*="in full."]').first().click();
    const input = page.getByTestId("line-input");
    await expect(input).toBeFocused();
    await expect(input).not.toHaveAttribute("data-faces", /pending/);
    await page.keyboard.press("End");
    // A private-use code point: no font here has it, so the hint offers "Use your own font".
    await page.keyboard.type(" \uE123");
    await expect(page.getByTestId("line-missing-own")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(message(page)).toContainText("Your text is still in the box.", { timeout: 30_000 });
    const pick = message(page).getByRole("button", { name: "Use your own font" });
    await expect(pick).toBeVisible();
    await pick.hover();
    await page.clock.fastForward(30_000);
    await expect(message(page)).toHaveCount(1);
    await page.mouse.move(10, 300);
    await pick.focus();
    await page.clock.fastForward(30_000);
    await expect(message(page)).toHaveCount(1);
    await expect(pick).toBeFocused();
  });

  test("AC-2055: a message that arrives as an older one's time runs out is shown, not closed with it", async ({ page }) => {
    // An image read that fails when the test says so: it stands for any slow step that ends in a message.
    await page.addInitScript(() => {
      const w = window as unknown as { hold?: boolean; fail?: (e: Error) => void };
      const real = Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer = function (this: Blob) {
        if (!w.hold) return real.call(this);
        return new Promise<ArrayBuffer>((_, reject) => (w.fail = reject));
      };
    });
    await open(page, "report-form-3p.pdf");
    await page.evaluate(() => ((window as unknown as { hold: boolean }).hold = true));
    await page.getByTestId("image-input").setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("not an image") });
    await page.waitForFunction(() => !!(window as unknown as { fail?: unknown }).fail);
    await page.evaluate(() => ((window as unknown as { hold: boolean }).hold = false));
    await deletePageOne(page);
    await expect(message(page)).toContainText("Page 1 deleted");
    // The page is busy from just before the first message's 8 s are up until just after; the read fails in between,
    // so the older message's timer and the newer message are both waiting when the page is free again.
    await page.evaluate(async () => {
      const w = window as unknown as { fail: (e: Error) => void };
      await new Promise((r) => setTimeout(r, 7_000));
      const ch = new MessageChannel();
      ch.port1.onmessage = () => w.fail(new Error("unreadable"));
      ch.port2.postMessage(0);
      const until = performance.now() + 2_000;
      while (performance.now() < until);
    });
    await expect(message(page)).toContainText("couldn’t be read");
  });

  test("AC-2052: a one-row message sits bottom centre over the view pill, one row under the shared stack's notice", async ({ page }) => {
    await open(page, "report-form-3p.pdf");
    // A second file that will not open is said by the shared stack, over the open document.
    await page.getByTestId("open-input").setInputFiles(fixture("corrupt.pdf"));
    const stack = page.getByTestId("notice");
    await expect(stack).toContainText("corrupt.pdf couldn't be opened");
    await deletePageOne(page);
    await expect(message(page)).toContainText("Page 1 deleted");
    // Both have risen into place before they are measured.
    for (const l of [message(page), stack]) await expect.poll(() => l.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length)).toBe(0);
    const m = (await message(page).boundingBox())!;
    const s = (await stack.boundingBox())!;
    const pill = (await page.locator(".ed-viewpill").boundingBox())!;
    const canvas = (await page.locator(".ed-toasts").boundingBox())!;
    expect(Math.abs(m.x + m.width / 2 - (canvas.x + canvas.width / 2))).toBeLessThanOrEqual(1);
    expect(m.y + m.height).toBeLessThanOrEqual(pill.y);
    expect(s.y + s.height).toBeLessThanOrEqual(m.y - 8);
  });
});

test("AC-2056: the shared stack's notice waits under the pointer, and leaves once the pointer has left", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "a pointer that rests on the notice");
  await page.clock.install();
  await openTool(page, "organize-pdf");
  await pickF5(page, "twelve.pdf", "three-pages.pdf");
  await organizeMenu(page, "Remove", "Keep only twelve.pdf");
  const notice = page.getByTestId("notice").filter({ hasText: "Removed 3 pages." });
  await expect(notice).toHaveCount(1);
  await notice.hover();
  await page.clock.fastForward(30_000);
  await expect(notice).toHaveCount(1);
  await notice.getByRole("button", { name: "Undo" }).focus();
  await page.mouse.move(10, 300);
  // The pointer left after the focus came, and the last thing to happen decides: the clock runs again.
  await expect(async () => {
    await page.clock.fastForward(11_000);
    await expect(notice).toHaveCount(0, { timeout: 500 });
  }).toPass({ timeout: 10_000 });
});

test.describe("U7b: the editor's messages on a phone", () => {
  for (const width of [390, 320]) {
    test(`AC-2054: at ${width} px a message with a long action keeps the row for its words, the action under them, Dismiss on screen`, async ({ page }, info) => {
      test.skip(info.project.name !== "mobile", "the phone layout");
      await page.setViewportSize({ width, height: 664 });
      await open(page, "latex-type1c.pdf");
      await expect(page.getByTestId("editor-shell")).toHaveAttribute("data-engine", "ready", { timeout: 30_000 });
      await page.locator('[data-testid="line"][data-text^="1.2"]').first().click();
      const input = page.getByTestId("line-input");
      await expect(input).toBeFocused();
      await expect(input).not.toHaveAttribute("data-faces", /pending/);
      await page.keyboard.press("End");
      await page.keyboard.type(" and more");
      await page.keyboard.press("Enter");
      await expect(message(page)).toContainText("Your text is still in the box.", { timeout: 30_000 });
      await expect.poll(() => message(page).evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length)).toBe(0);
      const m = (await message(page).boundingBox())!;
      const words = (await message(page).locator(".mp-alert > div").first().boundingBox())!;
      const action = (await message(page).getByRole("button", { name: "Replace with new text" }).boundingBox())!;
      const close = (await message(page).getByRole("button", { name: "Dismiss" }).boundingBox())!;
      // The words have the row but for the icon and the close; the action starts under them, at their left edge.
      expect(words.width).toBeGreaterThanOrEqual(m.width - 110);
      expect(action.y).toBeGreaterThanOrEqual(words.y + words.height);
      expect(Math.abs(action.x - words.x)).toBeLessThanOrEqual(1);
      // All of it on screen, the close at the top right.
      expect(m.x).toBeGreaterThanOrEqual(0);
      expect(m.x + m.width).toBeLessThanOrEqual(width);
      expect(m.y).toBeGreaterThanOrEqual(0);
      expect(m.y + m.height).toBeLessThanOrEqual(664);
      expect(close.y).toBeLessThan(words.y + 30);
      expect(close.x).toBeGreaterThan(words.x + words.width);
      expect(close.x + close.width).toBeLessThanOrEqual(width);
    });
  }
});

