/**
 * Wheel glide guards (docs/design/motion.md §2 "Wheel glide", lib/motion/glide.ts):
 *
 * 1. With a mouse, a wheel turn eases the page to exactly where the browser would have put it.
 * 2. An instant scroll by the app, a key press and a click on an in-page link end a glide in flight: the
 *    page stays, or goes, where it was put.
 *    A long task mid-glide lands the page where the wheel was taking it.
 * 3. A locked page (the editor, the phone tool menu) does not move under the wheel, and neither does the
 *    page behind the open tool menu, whether the menu's content fits or scrolls.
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
/** SiteExtras (which decides whether to fetch the glide) has mounted: its progress bar is in the page. */
const extrasUp = (page: Page) => page.getByTestId("nav-progress").waitFor({ state: "attached" });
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
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "the glide is for a mouse or trackpad");
    // The glide steps aside after a long task, and a loaded CI machine has some of its own: these tests
    // are about the glide while it is on, so long tasks go unreported here (the long-task test reports its own).
    if (info.title.includes("long task")) return;
    await page.addInitScript(() => {
      const observe = PerformanceObserver.prototype.observe;
      PerformanceObserver.prototype.observe = function (o?: PerformanceObserverInit) {
        if (o?.type !== "longtask") observe.call(this, o);
      };
    });
  });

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

  test("a long task mid-glide does not cut the scroll short", async ({ page }) => {
    await page.goto("/");
    await glideOn(page);
    await page.mouse.move(640, 360);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 100);
    await expect.poll(() => scrollY(page)).toBeGreaterThan(40);
    await page.evaluate(() => {
      setTimeout(() => {
        const t = performance.now();
        while (performance.now() - t < 150);
      });
    });
    await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("lenis"))).toBe(false);
    expect(await scrollY(page)).toBe(600);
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

  test("a click on an in-page link mid-glide goes where the link points", async ({ page }) => {
    await page.goto("/");
    await glideOn(page);
    // A click with no press before it, as assistive tech makes one.
    const jump = () => page.evaluate(() => [...document.querySelectorAll<HTMLAnchorElement>('a[href^="#cat-"]')].at(-1)!.click());
    const settled = async () => {
      let last = -1;
      await expect.poll(async () => { const y = await scrollY(page); const same = y === last; last = y; return same; }, { intervals: [300] }).toBe(true);
      return last;
    };
    await jump();
    const target = await settled();
    expect(target).toBeGreaterThan(0);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.mouse.move(640, 360);
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 100);
    await expect.poll(() => scrollY(page)).toBeGreaterThan(40);
    await jump();
    expect(Math.abs((await settled()) - target)).toBeLessThanOrEqual(2);
  });

  for (const height of [720, 360]) {
    test(`the page stays put behind the open tool menu (${height}px tall)`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height });
      await page.goto("/");
      await glideOn(page);
      await page.getByRole("banner").getByRole("button", { name: "All tools" }).click();
      const menu = page.getByTestId("tool-menu");
      await expect(menu).toBeVisible();
      const box = (await menu.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      const scrolls = await menu.evaluate((el) => el.scrollHeight > el.clientHeight + 1);
      expect(scrolls, "the menu scrolls only when it is taller than the window").toBe(height === 360);
      for (let i = 0; i < 8; i++) await page.mouse.wheel(0, 100);
      await page.waitForTimeout(600);
      expect(await scrollY(page)).toBe(0);
      if (scrolls) expect(await menu.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    });
  }

  test("reduced motion never downloads the glide", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const urls = watchGlide(page);
    await page.goto("/");
    await page.mouse.move(640, 360);
    await extrasUp(page);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(1500);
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
  await extrasUp(page);
  await page.waitForTimeout(1500);
  expect(urls).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.classList.contains("lenis"))).toBe(false);
});
