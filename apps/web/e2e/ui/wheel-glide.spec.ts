/**
 * Wheel glide guards (docs/design/motion.md §2 "Wheel glide", lib/motion/glide.ts):
 *
 * 1. With a mouse, a wheel turn eases the page to exactly where the browser would have put it.
 * 2. An instant scroll by the app, and a key press, end a glide in flight: the page stays where it was put.
 * 3. A locked page (the editor, the phone tool menu) does not move under the wheel.
 * 4. A phone, and a visitor who asked for reduced motion, never download the glide.
 * 5. No securitypolicyviolation event fires.
 */
import { expect, test, type Page } from "@playwright/test";

/** Text only the glide chunk carries (the class Lenis sets on <html> while it scrolls). */
const GLIDE_MARK = "lenis-smooth";

/** URLs of the glide chunk's downloads. */
function watchGlide(page: Page) {
  const urls: string[] = [];
  page.on("response", async (r) => {
    if (!/\/_next\/static\/chunks\/.+\.js(\?|$)/.test(r.url())) return;
    if ((await r.text().catch(() => "")).includes(GLIDE_MARK)) urls.push(r.url());
  });
  return urls;
}

const glideOn = (page: Page) => page.waitForFunction(() => document.documentElement.classList.contains("lenis"));
const scrollY = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

/** Every distinct scroll position painted in the next `ms`. */
const positions = (page: Page, ms: number) =>
  page.evaluate(
    (ms) =>
      new Promise<number[]>((done) => {
        const seen = new Set<number>();
        const t0 = performance.now();
        const frame = (t: number) => {
          seen.add(Math.round(window.scrollY));
          if (t - t0 < ms) requestAnimationFrame(frame);
          else done([...seen]);
        };
        requestAnimationFrame(frame);
      }),
    ms,
  );

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { csp: string[] };
    w.csp = [];
    document.addEventListener("securitypolicyviolation", (e) => w.csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
});

test.afterEach(async ({ page }) => {
  // A skipped test never opened a page.
  expect(await page.evaluate(() => (window as unknown as { csp?: string[] }).csp ?? [])).toEqual([]);
});

test.describe("with a mouse", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "the glide is for a mouse or trackpad"));

  for (const path of ["/", "/merge-pdf"]) {
    test(`a wheel turn eases the page and lands where the browser would (${path})`, async ({ page }) => {
      await page.goto(path);
      await glideOn(page);
      await page.mouse.move(640, 360);
      const seen = positions(page, 2000);
      for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 100);
      expect((await seen).length, "positions on the way").toBeGreaterThan(12);
      await expect.poll(() => scrollY(page)).toBe(400);
    });
  }

  test("an instant scroll by the app ends a glide in flight", async ({ page }) => {
    await page.goto("/merge-pdf");
    await glideOn(page);
    await page.mouse.move(640, 360);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 100);
    await expect.poll(() => scrollY(page)).toBeGreaterThan(40);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(600);
    expect(await scrollY(page)).toBe(0);
  });

  test("a key press ends a glide in flight", async ({ page }) => {
    await page.goto("/merge-pdf");
    await glideOn(page);
    await page.mouse.move(640, 360);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 100);
    await expect.poll(() => scrollY(page)).toBeGreaterThan(40);
    await page.keyboard.press("Shift");
    const at = await scrollY(page);
    expect(at).toBeLessThan(600);
    await page.waitForTimeout(600);
    expect(await scrollY(page)).toBe(at);
  });

  test("a locked page does not move under the wheel", async ({ page }) => {
    await page.goto("/");
    await glideOn(page);
    // What the editor and the phone tool menu do while they are open.
    await page.evaluate(() => void (document.documentElement.style.overflow = "hidden"));
    await page.mouse.move(640, 360);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(500);
    expect(await scrollY(page)).toBe(0);
  });

  test("reduced motion never downloads the glide", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const urls = watchGlide(page);
    await page.goto("/");
    await page.mouse.move(640, 360);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(3000);
    expect(urls).toEqual([]);
    expect(await scrollY(page)).toBe(300);
  });

  test("the glide arrives as its own chunk after the page is up", async ({ page }) => {
    const urls = watchGlide(page);
    await page.goto("/");
    await glideOn(page);
    await expect.poll(() => urls.length).toBe(1);
  });
});

test("a phone never downloads the glide", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "phone only");
  const urls = watchGlide(page);
  await page.goto("/");
  await page.waitForTimeout(3000);
  expect(urls).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.classList.contains("lenis"))).toBe(false);
});
