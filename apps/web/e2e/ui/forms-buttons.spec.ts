/**
 * U7d (docs/specs/u7-editor-kit.md section 4): the forms mode's action buttons and links are the kit's.
 * AC-2062: the review pill's arrows are the shared `IconButton` (34 px), Discard and Add all the shared
 *          `Button` in its dense size (30 px with a mouse, 40 px with a finger).
 * AC-2063: the field panel's actions (More, Delete, Repeat on all pages, Duplicate) are the shared soft
 *          button in the dense size, as tall as the panel's fields; More holds the soft button's hover
 *          tint while its part is open; Auto and None are the shared link.
 * AC-2064: on a narrow phone (390, 360, 320 px) the review pill stays inside the page and every one of
 *          its buttons stays inside the pill: the count takes more lines instead.
 * AC-2065: nothing in the pill or the panel is a button of the forms mode's own any more, but for the
 *          parts the spec leaves for later slices (the choose-one radios and the size stepper).
 * AC-2066: the kit rule behind More: any soft button that has opened something holds its hover tint (the
 *          result card's More tools while its menu is open); the page tools' More options, bare at rest,
 *          keeps its own open look.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { makeRunnable } from "../support/flow";
import { loadTool } from "../support/jobs";

const corpus = (name: string) => `../../tests/parity/editor/${name}`;

async function open(page: Page) {
  await page.goto("/edit-pdf");
  await page.getByTestId("editor-input").setInputFiles(corpus("report-form-3p.pdf"));
  await expect(page.getByTestId("editor")).toHaveAttribute("data-state", "open");
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
}

async function formTool(page: Page) {
  if (page.viewportSize()!.width >= 1024) {
    await page.getByTestId("canvas").focus();
    await page.keyboard.press("f");
  } else {
    await page.getByTestId("dock-more").click();
    await page.getByRole("button", { name: /^Form/ }).click();
  }
  await expect(page.getByTestId("form-tool-options")).toBeVisible();
}

/** Detect has run and its proposals wait in the review pill. */
async function review(page: Page) {
  await formTool(page);
  await page.getByRole("button", { name: "Detect fields" }).click();
  await expect(page.locator(".bf-proposal").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Add all" })).toBeVisible();
}

const facts = (l: Locator) =>
  l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { cls: el.className, w: Math.round(r.width), h: Math.round(r.height), bg: cs.backgroundColor, color: cs.color, line: cs.textDecorationLine };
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

/** A background once nothing on the element is moving (a fade's first frames still show the old color). */
const settled = (l: Locator) => l.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, moving: el.getAnimations().filter((a) => a.playState === "running").length }));

test.describe("U7d: the forms mode's buttons are the kit's", () => {
  test("AC-2062 AC-2065: the review pill's arrows are the shared icon button, Discard and Add all the shared button in its dense size", async ({ page }) => {
    await open(page);
    await review(page);
    const pill = page.locator(".bf-pill");
    const touch = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
    for (const name of ["Previous field", "Next field"]) {
      const f = await facts(pill.getByRole("button", { name, exact: true }));
      expect(f.cls, name).toMatch(/\bmp-iconbtn\b/);
      expect({ w: f.w, h: f.h }, name).toEqual({ w: 34, h: 34 });
    }
    const discard = await facts(pill.getByRole("button", { name: "Discard", exact: true }));
    const add = await facts(pill.getByRole("button", { name: "Add all", exact: true }));
    expect(discard.cls).toMatch(/\bmp-btn--soft\b.*\bmp-btn--xs\b/);
    expect(add.cls).toMatch(/\bmp-btn\b.*\bmp-btn--xs\b/);
    expect(add.cls).not.toMatch(/mp-btn--(soft|outline|ghost|line|tool|plain)/);
    expect([discard.h, add.h]).toEqual(touch ? [40, 40] : [30, 30]);
    expect(add.bg).toBe(await token(page, "--brand"));
    expect(discard).toMatchObject({ bg: await token(page, "--brand-tint"), color: await token(page, "--brand-strong") });
    // AC-2065: every button in the pill is the kit's.
    expect(await pill.locator("button:not(.mp-btn, .mp-iconbtn)").count()).toBe(0);
    // The pill still does its work.
    await pill.getByRole("button", { name: "Add all", exact: true }).click();
    await expect(page.locator(".bf-proposal")).toHaveCount(0);
    await expect(page.locator(".bf-field")).toHaveCount(7);
  });

  test("AC-2063 AC-2065: the field panel's actions are the shared soft button, as tall as its fields; More holds its hover tint while open; Auto and None are the shared link", async ({ page }) => {
    await open(page);
    await review(page);
    await page.getByRole("button", { name: "Add all", exact: true }).click();
    await expect(page.locator(".bf-field")).toHaveCount(7);
    await expect(page.locator(".bf-pill")).toHaveCount(0);
    const panel = page.locator(".bf-props");
    // The fields are still settling for a moment after Add all: a click that lands too early selects nothing.
    await expect(async () => {
      if (!(await panel.isVisible())) await page.locator(".bf-field").first().click({ force: true });
      await expect(panel).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    const touch = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
    const high = touch ? 40 : 30;
    const [tint, hover, ink] = [await token(page, "--brand-tint"), await token(page, "--mp-pink-hover"), await token(page, "--brand-strong")];
    const more = panel.getByRole("button", { name: "More", exact: true });
    const del = panel.getByRole("button", { name: "Delete", exact: true });
    const name = panel.getByRole("textbox", { name: /Name/ });
    expect(Math.round((await name.boundingBox())!.height), "a field of the panel").toBe(high);
    for (const [n, l] of [["More", more], ["Delete", del]] as const) {
      const f = await facts(l);
      expect(f.cls, n).toMatch(/\bmp-btn--soft\b.*\bmp-btn--xs\b/);
      expect({ h: f.h, color: f.color }, n).toEqual({ h: high, color: ink });
    }
    // Closed, with the pointer away: the soft tint. Open: the hover tint, held, with nothing still fading.
    await page.mouse.move(4, 300);
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await expect.poll(() => settled(more), "More, closed").toEqual({ bg: tint, moving: 0 });
    await more.focus();
    await page.keyboard.press("Enter");
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await expect.poll(() => more.evaluate((el) => el.matches(":hover"))).toBe(false);
    await expect.poll(() => settled(more), "More, open").toEqual({ bg: hover, moving: 0 });
    await expect.poll(() => settled(del), "Delete beside it").toEqual({ bg: tint, moving: 0 });
    for (const n of ["Repeat on all pages", "Duplicate"]) {
      const f = await facts(panel.getByRole("button", { name: n, exact: true }));
      expect(f.cls, n).toMatch(/\bmp-btn--soft\b.*\bmp-btn--xs\b/);
      expect(f.h, n).toBe(high);
    }
    // The links: Auto shows once a size is set.
    await panel.getByRole("button", { name: "Larger text", exact: true }).click();
    const auto = panel.getByRole("button", { name: "Auto", exact: true });
    await expect(auto).toBeVisible();
    const link = await facts(auto);
    expect(link.cls).not.toMatch(/\bbf-/);
    expect({ line: link.line, color: link.color }).toEqual({ line: "underline", color: ink });
    await auto.click();
    await expect(auto).toHaveCount(0);
    // AC-2065: what is left of the panel's own buttons is the choose-one radios and the stepper's two.
    expect(await panel.locator("button:not(.mp-btn, .bf-seg, .ip-stepper__btn)").evaluateAll((els) => els.filter((el) => !/\bunderline\b/.test(el.className)).length)).toBe(0);
    // Delete still deletes.
    await del.click();
    await expect(page.locator(".bf-field")).toHaveCount(6);
  });

  test("AC-2064: on a narrow phone the review pill stays inside the page and its buttons inside the pill", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "a phone's pill");
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 780 });
      await open(page);
      await review(page);
      const pill = page.locator(".bf-pill");
      const p = (await pill.boundingBox())!;
      expect(p.x, `${width}: the pill's left edge`).toBeGreaterThanOrEqual(8);
      expect(p.x + p.width, `${width}: the pill's right edge`).toBeLessThanOrEqual(width - 8);
      for (const el of await pill.locator("button, .bf-pill-text").all()) {
        const b = (await el.boundingBox())!;
        const what = `${width}: ${((await el.textContent()) || (await el.getAttribute("aria-label")) || "").trim()}`;
        expect(b.x, what).toBeGreaterThanOrEqual(p.x);
        expect(b.x + b.width, what).toBeLessThanOrEqual(p.x + p.width + 0.5);
        expect(b.y, what).toBeGreaterThanOrEqual(p.y - 0.5);
        expect(b.y + b.height, what).toBeLessThanOrEqual(p.y + p.height + 0.5);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}: no sideways scroll`).toBeLessThanOrEqual(width);
    }
  });

  test("AC-2066: a soft button that has opened a menu holds its hover tint; More options keeps its own open look", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "one desktop run is enough");
    await page.setViewportSize({ width: 1366, height: 720 });
    await page.goto("/rotate-pdf");
    await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
    await loadTool(page, "rotate-pdf");
    await expect(page.getByTestId("tool-flow")).toHaveAttribute("data-state", "ready");
    const [tint, hover] = [await token(page, "--brand-tint"), await token(page, "--mp-pink-hover")];
    await makeRunnable(page);
    await page.getByTestId("primary-action").click();
    await expect(page.getByTestId("tool-flow")).toHaveAttribute("data-state", "done", { timeout: 30_000 });
    const tools = page.getByTestId("continue-more");
    await expect(tools).toHaveClass(/\bmp-btn--soft\b/);
    await page.mouse.move(4, 4);
    await expect.poll(() => settled(tools), "More tools, closed").toEqual({ bg: tint, moving: 0 });
    await tools.focus();
    await page.keyboard.press("Enter");
    await expect(tools).toHaveAttribute("aria-expanded", "true");
    expect(await tools.evaluate((el) => el.matches(":hover"))).toBe(false);
    await expect.poll(() => settled(tools), "More tools, open").toEqual({ bg: hover, moving: 0 });
    await page.keyboard.press("Escape");
    await expect(tools).toHaveAttribute("aria-expanded", "false");

    await page.goto("/resize-pdf");
    await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
    await loadTool(page, "resize-pdf");
    await expect(page.getByTestId("tool-flow")).toHaveAttribute("data-state", "ready");
    const options = page.getByTestId("more-options");
    await expect(options).toHaveClass(/\bmp-btn--soft\b.*\bip-more-trigger\b/);
    await options.focus();
    await page.keyboard.press("Enter");
    await expect(options).toHaveAttribute("aria-expanded", "true");
    await page.mouse.move(4, 4);
    await expect.poll(() => settled(options), "More options, open").toEqual({ bg: tint, moving: 0 });
  });
});
