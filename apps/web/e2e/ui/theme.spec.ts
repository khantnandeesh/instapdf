/**
 * The two themes (spec U8, docs/specs/u8-dark-mode.md; docs/design/berrypdf.md "Dark mode").
 *
 * Dark is the default for everyone, whatever the OS says. One switch at the right end of the top bar
 * turns the light theme on; the choice is kept on the device. The theme is set before the first paint
 * by an inline script in <head>, so a visitor who chose light never sees a dark frame. Paper (a PDF
 * page, a thumbnail) is white in both themes.
 */
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { THEME_GROUND, THEME_KEY } from "../../src/lib/theme/theme";
import { fx, run } from "../support/flow";
import { paintedTheme, THEME_COLOURS, themeSwitch, useLightTheme } from "../support/theme";

const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), THEME_KEY);
/** The colour the browser's own bar takes: the first `theme-color` meta in the tree is the one a browser reads. */
const themeColor = (page: Page) => page.locator('meta[name="theme-color"]').first().getAttribute("content");
const themeColorCount = (page: Page) => page.locator('meta[name="theme-color"]').count();
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/**
 * Records the theme at the moment <body> first exists: nothing can be painted before that, and the
 * pre-paint script sits in <head>, so the value here is what the first frame is drawn with.
 */
async function recordThemeAtBody(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __themeAtBody?: string[] };
    w.__themeAtBody = [];
    const note = () => {
      if (document.body && !w.__themeAtBody!.length) w.__themeAtBody!.push(document.documentElement.dataset.theme ?? "(none)");
    };
    new MutationObserver(note).observe(document, { childList: true, subtree: true });
  });
}
const themeAtBody = (page: Page) => page.evaluate(() => (window as unknown as { __themeAtBody?: string[] }).__themeAtBody?.[0]);

for (const os of ["light", "dark", "no-preference"] as const) {
  test.describe(`with the OS set to ${os}`, () => {
    test.use({ colorScheme: os });

    test(`AC-2092: a first visit is dark: the attribute, the ground, the ink, color-scheme and theme-color (OS ${os})`, async ({ page, request }) => {
      // The server sends dark: no script has to run for the default.
      const html = await (await request.get("/")).text();
      expect(html).toMatch(/<html[^>]* data-theme="dark"/);
      expect(html).toContain(`<meta name="theme-color" content="${THEME_GROUND.dark}"`);

      await recordThemeAtBody(page);
      await page.goto("/");
      expect(await stored(page)).toBeNull();
      expect(await themeAtBody(page)).toBe("dark");
      expect(await paintedTheme(page)).toEqual({ theme: "dark", ...THEME_COLOURS.dark });
      expect(await themeColor(page)).toBe(THEME_GROUND.dark);
      await expect(themeSwitch(page)).toHaveAttribute("aria-pressed", "false");
    });
  });
}

test("AC-2093, AC-2094: the switch turns light on at once, and the choice holds across a reload, a link and a new page, with no dark frame first", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await recordThemeAtBody(page);
  await page.goto("/");
  const sw = themeSwitch(page);
  await expect(sw).toBeVisible();

  // The click is handled by the inline script: it works before the page's own code has loaded.
  await sw.click();
  expect(await paintedTheme(page)).toEqual({ theme: "light", ...THEME_COLOURS.light });
  expect(await stored(page)).toBe("light");
  await expect(sw).toHaveAttribute("aria-pressed", "true");
  expect(await themeColor(page)).toBe(THEME_GROUND.light);

  await page.reload();
  expect(await themeAtBody(page), "light before the first paint").toBe("light");
  expect(await paintedTheme(page)).toEqual({ theme: "light", ...THEME_COLOURS.light });
  await expect(themeSwitch(page)).toHaveAttribute("aria-pressed", "true");
  expect(await themeColor(page)).toBe(THEME_GROUND.light);

  // A link inside the app (no new document): the theme, the switch's state and theme-color stay.
  await page.locator('[data-testid=catalogue] a[href="/rotate-pdf"]').first().click();
  await expect(page).toHaveURL(/\/rotate-pdf$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Rotate PDF");
  expect(await paintedTheme(page)).toEqual({ theme: "light", ...THEME_COLOURS.light });
  await expect(themeSwitch(page)).toHaveAttribute("aria-pressed", "true");
  expect(await themeColor(page)).toBe(THEME_GROUND.light);

  // A new document.
  await page.goto("/privacy");
  expect(await themeAtBody(page)).toBe("light");
  expect((await paintedTheme(page)).ground).toBe(THEME_COLOURS.light.ground);

  // Back to dark: the stored choice goes, because dark is what "no choice" means.
  await themeSwitch(page).click();
  expect(await paintedTheme(page)).toEqual({ theme: "dark", ...THEME_COLOURS.dark });
  expect(await stored(page)).toBeNull();
  await expect(themeSwitch(page)).toHaveAttribute("aria-pressed", "false");
  expect(await themeColor(page)).toBe(THEME_GROUND.dark);
  // The light meta is the script's own and is gone again: the page's one meta is left.
  expect(await themeColorCount(page)).toBe(1);
  await page.reload();
  expect(await themeAtBody(page)).toBe("dark");
  // Nothing the script did upset React: no hydration or other error on any of these pages.
  expect(errors).toEqual([]);
});

test("AC-2106: another open page follows the choice, and a page shown again from the browser's history takes the stored theme", async ({ page, context }) => {
  await page.goto("/");
  const other = await context.newPage();
  await other.goto("/privacy");
  expect(await paintedTheme(other)).toEqual({ theme: "dark", ...THEME_COLOURS.dark });
  // Light is chosen on the first page: the second follows without a reload, its switch and browser bar too.
  await themeSwitch(page).click();
  await expect.poll(() => paintedTheme(other)).toEqual({ theme: "light", ...THEME_COLOURS.light });
  await expect(themeSwitch(other)).toHaveAttribute("aria-pressed", "true");
  expect(await themeColor(other)).toBe(THEME_GROUND.light);
  // And back, from the second page.
  await themeSwitch(other).click();
  await expect.poll(() => paintedTheme(page)).toEqual({ theme: "dark", ...THEME_COLOURS.dark });
  await expect(themeSwitch(page)).toHaveAttribute("aria-pressed", "false");
  expect(await themeColorCount(page)).toBe(1);
  // A page the browser kept and shows again (back or forward) reads the choice when it is shown: the
  // choice changed while it was away, and no storage event reaches a page that was not live.
  await page.evaluate((k) => {
    localStorage.setItem(k, "light");
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  }, THEME_KEY);
  expect(await paintedTheme(page)).toEqual({ theme: "light", ...THEME_COLOURS.light });
  await expect(themeSwitch(page)).toHaveAttribute("aria-pressed", "true");
  // Where the browser can read but not write (storage full), a choice lives for the visit only: another
  // tab's write of some other key must not undo it.
  await themeSwitch(other).click();
  await expect.poll(() => paintedTheme(page)).toEqual({ theme: "dark", ...THEME_COLOURS.dark });
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await themeSwitch(page).click();
  expect(await stored(page)).toBeNull();
  expect((await paintedTheme(page)).theme).toBe("light");
  await other.evaluate(() => localStorage.setItem("some-other-key", "1"));
  await page.waitForTimeout(250);
  expect(await paintedTheme(page)).toEqual({ theme: "light", ...THEME_COLOURS.light });
});

test("AC-2107: a print-out is ink on white: the dark values are for screens only", async ({ page }) => {
  await page.goto("/privacy");
  const link = page.getByRole("main").getByRole("link").first();
  await expect(link).toBeAttached();
  const linkColour = () => link.evaluate((el) => getComputedStyle(el).color);
  expect(await paintedTheme(page)).toEqual({ theme: "dark", ...THEME_COLOURS.dark });
  const onDark = await linkColour();
  await page.emulateMedia({ media: "print" });
  expect(await paintedTheme(page)).toEqual({ theme: "dark", ...THEME_COLOURS.light });
  const printed = await linkColour();
  await page.emulateMedia({ media: "screen" });
  expect(await paintedTheme(page)).toEqual({ theme: "dark", ...THEME_COLOURS.dark });
  // A link too: printed, it is the light theme's colour, not dark's pale one, which would not read on white paper.
  await themeSwitch(page).click();
  expect(printed).toBe(await linkColour());
  expect(printed).not.toBe(onDark);
});

test("AC-2094: a stored value that is not a theme is ignored: the page is dark", async ({ page }) => {
  await page.addInitScript((k) => localStorage.setItem(k, "sepia"), THEME_KEY);
  await page.goto("/");
  expect(await paintedTheme(page)).toEqual({ theme: "dark", ...THEME_COLOURS.dark });
  await expect(themeSwitch(page)).toHaveAttribute("aria-pressed", "false");
});

test("AC-2094: with storage blocked the page is dark, and the switch still works for the visit", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    });
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/privacy");
  expect(await paintedTheme(page)).toEqual({ theme: "dark", ...THEME_COLOURS.dark });
  await themeSwitch(page).click();
  expect(await paintedTheme(page)).toEqual({ theme: "light", ...THEME_COLOURS.light });
  await expect(themeSwitch(page)).toHaveAttribute("aria-pressed", "true");
  expect(errors.filter((e) => /theme|blocked/i.test(e))).toEqual([]);
});

test("AC-2095: the switch is a named button with a state, 40px with a 44px hit area, and works from the keyboard", async ({ page }) => {
  await page.goto("/");
  const sw = themeSwitch(page);
  // A real <button> named for what it turns on; `aria-pressed` carries the state.
  expect(await sw.evaluate((el) => el.tagName)).toBe("BUTTON");
  await expect(sw).toHaveAccessibleName("Light theme");
  await expect(sw).toHaveAttribute("aria-pressed", "false");

  const box = (await sw.boundingBox())!;
  expect(Math.round(box.width)).toBe(40);
  expect(Math.round(box.height)).toBe(40);
  // The kit widens the hit area to 44px with a pseudo-element: a press 21px from the centre still lands.
  const hit = await sw.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const at = (x: number, y: number) => el.contains(document.elementFromPoint(x, y));
    return at(r.left - 1.5, r.top + r.height / 2) && at(r.left + r.width / 2, r.bottom + 1.5);
  });
  expect(hit, "44px hit area").toBe(true);

  await sw.focus();
  await page.keyboard.press("Enter");
  expect((await paintedTheme(page)).theme).toBe("light");
  await expect(sw).toHaveAttribute("aria-pressed", "true");
  await expect(sw).toBeFocused();
  await page.keyboard.press("Space");
  expect((await paintedTheme(page)).theme).toBe("dark");
  await expect(sw).toHaveAttribute("aria-pressed", "false");
  // The focus ring is the house ring: 3px, in the dark theme's `link`.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(sw).toBeFocused();
  const ring = await sw.evaluate((el) => {
    const s = getComputedStyle(el);
    return { width: s.outlineWidth, style: s.outlineStyle, colour: s.outlineColor };
  });
  expect(ring).toEqual({ width: "3px", style: "solid", colour: "rgb(147, 165, 255)" });
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("AC-2095: with scripts off the page is dark and the switch, which could do nothing, is not shown", async ({ page }) => {
    await page.goto("/");
    expect(await page.locator("html").getAttribute("data-theme")).toBe("dark");
    await expect(page.locator("[data-theme-switch]")).toBeHidden();
  });
});

test("AC-2096: light is as it was: the ground, the ink and the tokens the dark theme re-values keep their light values", async ({ page }) => {
  await useLightTheme(page);
  await page.goto("/");
  expect(await paintedTheme(page)).toEqual({ theme: "light", ...THEME_COLOURS.light });
  const read = (names: string[]) => page.evaluate((names) => Object.fromEntries(names.map((n) => [n, getComputedStyle(document.documentElement).getPropertyValue(n).trim()])), names);
  // The values on `main` before the dark theme (docs/design/berrypdf.md "Colour").
  const light = {
    "--brand": "#d92b4b",
    "--brand-strong": "#b01e3c",
    "--brand-tint": "#fdeef1",
    "--ink": "#3a2a2e",
    "--ink-black": "#2a1c20",
    "--muted": "#7a6468",
    "--surface": "#fff",
    "--band": "#fff1f3",
    "--sand": "#fbe4e1",
    "--link": "#4a63d9",
    "--danger": "#9f1d14",
    "--leaf": "#287a3c",
    "--cream": "#fff8f3",
    "--milk": "#ffeef0",
    "--canvas": "#f4eef0",
    "--mp-grid-ground": "#fffdfb",
  };
  expect(await read(Object.keys(light))).toEqual(light);
  // Roles split out for the dark theme resolve, in light, to the colour that was written there before:
  // the chosen tab's pill was white, the lip under the berry button the deep berry.
  const resolved = (names: string[]) =>
    page.evaluate((names) => {
      const probe = document.body.appendChild(document.createElement("i"));
      const out = names.map((n) => ((probe.style.color = `var(${n})`), getComputedStyle(probe).color));
      probe.remove();
      return out;
    }, names);
  expect(await resolved(["--ip-tab-on", "--ip-primary-lip", "--ip-on-primary", "--ip-paper"])).toEqual(["rgb(255, 255, 255)", "rgb(176, 30, 60)", "rgb(255, 255, 255)", "rgb(255, 255, 255)"]);
  // A card and the berry button, as painted.
  const card = page.locator("[data-testid=catalogue] [data-testid=category] a[href]").first();
  expect(await card.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(255, 255, 255)");
  const cta = page.locator(".mp-btn").first();
  expect(await cta.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color])).toEqual(["rgb(217, 43, 75)", "rgb(255, 255, 255)"]);
  // The header's glass and hairline are the light ones.
  const bar = await page.getByRole("banner").evaluate((el) => {
    const s = getComputedStyle(el, "::before");
    return { glass: s.backgroundColor, line: s.borderBottomColor };
  });
  expect(bar.line).toBe("rgb(251, 228, 225)");
  expect(bar.glass).toMatch(/^(rgba\(255, 255, 255, 0\.82\)|color\(srgb 1 1 1 \/ 0\.82\))$/);
});

test("AC-2097: paper stays paper: in the dark theme a page thumbnail and the result's page are white", async ({ page }) => {
  await page.goto("/rotate-pdf");
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  await page.getByTestId("file-input").setInputFiles(fx("three-pages.pdf"));
  await expect(page.getByTestId("tool-flow")).toHaveAttribute("data-state", "ready");
  expect((await paintedTheme(page)).theme).toBe("dark");
  const sheet = page.getByTestId("page-visual").first();
  await expect(sheet).toBeVisible();
  expect(await sheet.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(255, 255, 255)");
  // The pixels too: the thumbnail's middle is the fixture's white page, not a dark or inverted one.
  await expect(sheet.locator("img, canvas").first()).toBeVisible();
  const shot = await sheet.screenshot();
  const middle = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    return [...g.getImageData(Math.floor(img.width / 2), Math.floor(img.height / 2), 1, 1).data].slice(0, 3);
  }, shot.toString("base64"));
  expect(middle).toEqual([255, 255, 255]);
  // The stage around it is dark.
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(THEME_COLOURS.dark.ground);
});

test("AC-2097: a mark on a page keeps paper's colours, the same mark under the page takes the surface, and a form field on a page is drawn for white paper", async ({ page }) => {
  const surface = () =>
    page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement("i"));
      probe.style.color = "var(--surface)";
      const c = getComputedStyle(probe).color;
      probe.remove();
      return c;
    });
  await page.goto("/organize-pdf");
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  await page.getByTestId("file-input").setInputFiles(fx("three-pages.pdf"));
  await expect(page.getByTestId("tool-flow")).toHaveAttribute("data-state", "ready");
  expect((await paintedTheme(page)).theme).toBe("dark");
  const bg = (el: Element) => getComputedStyle(el).backgroundColor;
  // The empty pick ring: in the row under the page (narrow screens) it is a piece of the dark surface;
  // on the page's corner (wide screens) it is paper-white, so it reads as a ring on the white page.
  const inRow = page.getByTestId("tile-select").first().locator("span");
  const onPage = page.locator("[data-tile-box] > span[aria-hidden=true][data-no-drag] > span").first();
  if (await inRow.count()) {
    expect(await inRow.evaluate(bg)).toBe(await surface());
    expect(await inRow.evaluate(bg)).not.toBe("rgb(255, 255, 255)");
  } else {
    await expect(onPage).toBeAttached();
    expect(await onPage.evaluate(bg)).toBe("rgb(255, 255, 255)");
  }
  // A form field sits on the page: its native list, tick and placeholder take the light scheme.
  const doc = await PDFDocument.create();
  const form = doc.getForm();
  const sheet = doc.addPage([612, 792]);
  form.createTextField("full_name").addToPage(sheet, { x: 150, y: 682, width: 300, height: 22 });
  const list = form.createDropdown("country");
  list.addOptions(["India", "Kenya"]);
  list.addToPage(sheet, { x: 150, y: 642, width: 300, height: 22 });
  await page.goto("/edit-pdf");
  await page.getByTestId("editor-input").setInputFiles({ name: "fields.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  const scheme = (el: Element) => getComputedStyle(el).colorScheme;
  for (const field of [page.getByRole("textbox", { name: "full_name" }), page.locator(".bf-layer select").first()]) {
    await expect(field).toBeAttached({ timeout: 15_000 });
    expect(await field.evaluate(scheme)).toBe("light");
  }
  expect(await page.locator("html").evaluate(scheme)).toBe("dark");
});

test("AC-2097: words on a sheet of paper are paper's ink: a text preview and its closing line read on white in the dark theme", async ({ page }) => {
  // A text longer than the preview shows (300 kB): the sheet ends with the line "The preview ends here".
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const line = "The quick brown fox jumps over the lazy dog and runs on to the end of the line. ";
  for (let n = 0; n < 80; n++) {
    const sheet = doc.addPage([612, 792]);
    for (let row = 0; row < 60; row++) sheet.drawText(`${n + 1}.${row + 1} ${line}`, { x: 36, y: 756 - row * 12, size: 9, font });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/pdf-to-text");
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  await page.getByTestId("file-input").setInputFiles({ name: "long.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await expect(page.getByTestId("tool-flow")).toHaveAttribute("data-state", "ready");
  await run(page);
  expect((await paintedTheme(page)).theme).toBe("dark");
  const sheet = page.locator("pre[data-testid=result-preview]");
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(".ip-viewer__more")).toHaveText(/The preview ends here/);
  const words = await sheet.evaluate((el) => {
    const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const lum = (c: string) => {
      const [r, g, b] = rgb(c).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const paper = getComputedStyle(el).backgroundColor;
    return [el, ...el.querySelectorAll("*")].map((n) => {
      const ink = getComputedStyle(n).color;
      const [hi, lo] = [lum(ink), lum(paper)].sort((a, b) => b - a);
      return { paper, ink, ratio: (hi + 0.05) / (lo + 0.05) };
    });
  });
  expect(words.length).toBeGreaterThanOrEqual(2);
  expect(words[0].paper).toBe("rgb(255, 255, 255)");
  // The sheet's own words are paper's ink, the closing line paper's muted ink; both read on white (4.5:1).
  expect(words[0].ink).toBe("rgb(58, 42, 46)");
  expect(words.at(-1)!.ink).toBe("rgb(122, 100, 104)");
  for (const w of words) expect(w.ratio, `${w.ink} on paper`).toBeGreaterThanOrEqual(4.5);
});

test("AC-2097: a control on a page has the paper mark as its keyboard ring, and one beside the page keeps the theme's ring", async ({ page }) => {
  // From 1024 px the corner Enlarge and a file tile's remove sit on the page itself.
  await page.setViewportSize({ width: 1280, height: 800 });
  const PAPER_MARK = "solid rgb(74, 99, 217)"; // --ip-paper-mark: 5.15:1 on white paper
  const THEME_RING = "solid rgb(147, 165, 255)"; // --link in dark: 2.32:1 on paper, so not for a control on it
  const load = async (path: string, ...files: string[]) => {
    await page.goto(path);
    await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
    await page.getByTestId("file-input").setInputFiles(files.map(fx));
    await expect(page.getByTestId("tool-flow")).toHaveAttribute("data-state", "ready");
    await page.keyboard.press("Tab"); // rings are for the keyboard
  };
  const ring = async (name: string) => {
    const control = page.getByRole("button", { name, exact: true }).first();
    await control.focus();
    return control.evaluate((el) => {
      const s = getComputedStyle(el);
      return el.matches(":focus-visible") ? `${s.outlineStyle} ${s.outlineColor}` : "no ring";
    });
  };
  await load("/delete-pdf-pages", "three-pages.pdf");
  expect((await paintedTheme(page)).theme).toBe("dark");
  expect(await ring("Enlarge page 1")).toBe(PAPER_MARK);
  await load("/merge-pdf", "three-pages.pdf", "alpha.pdf");
  expect(await ring("Remove three-pages.pdf")).toBe(PAPER_MARK);
  // In the actions pill, a piece of the dark surface, the ring is the theme's.
  expect(await ring("Rotate three-pages.pdf left")).toBe(THEME_RING);
});

for (const [width, height] of [
  [1024, 700],
  [768, 700],
  [390, 664],
  [320, 568],
] as const) {
  test.describe(`at ${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    test(`AC-2098: the top bar fits at ${width}px with the switch at its right end and no sideways scroll`, async ({ page }) => {
      for (const path of ["/", "/rotate-pdf"]) {
        await page.goto(path);
        const sw = themeSwitch(page);
        await expect(sw).toBeVisible();
        expect(await noSidewaysScroll(page), `${path}: no sideways scroll`).toBe(true);
        const layout = await page.getByRole("banner").evaluate((bar) => {
          const sw = bar.querySelector("[data-theme-switch]")!.getBoundingClientRect();
          const others = [...bar.querySelectorAll("a[href], button")]
            .filter((el) => !el.hasAttribute("data-theme-switch") && (el as HTMLElement).offsetParent !== null)
            .map((el) => el.getBoundingClientRect())
            .filter((r) => r.width > 0);
          const row = bar.querySelector("[data-theme-switch]")!.parentElement!;
          const gutter = row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight);
          return { left: sw.left, right: sw.right, gutter, lastOther: Math.max(...others.map((r) => r.right)), view: document.documentElement.clientWidth };
        });
        // Inside the screen, with the page's gutter to its right, and clear of the control before it.
        expect(layout.right, `${path}: inside the screen`).toBeLessThanOrEqual(layout.view - 8);
        // The row holds it: the bar's own gutter is whole, nothing before the switch has pushed it out.
        expect(layout.right, `${path}: inside the row's gutter`).toBeLessThanOrEqual(layout.gutter + 0.5);
        expect(layout.left, `${path}: after everything else in the bar`).toBeGreaterThanOrEqual(layout.lastOther + 4);
        // Spare room where the shortcuts show: text is a few px wider on another machine (CI put the switch
        // 1 px past the gutter at 768 px), so the row must still hold everything with 12 px taken from it.
        if (width >= 768) {
          const tight = await page.getByRole("banner").evaluate((bar) => {
            const sw = bar.querySelector("[data-theme-switch]")!;
            const row = sw.parentElement!;
            row.style.paddingInlineEnd = `${parseFloat(getComputedStyle(row).paddingRight) + 12}px`;
            return { right: sw.getBoundingClientRect().right, gutter: row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight) };
          });
          expect(tight.right, `${path}: fits with 12px less room`).toBeLessThanOrEqual(tight.gutter + 0.5);
        }
      }
    });
  });
}

test("AC-2099: the installed app opens on the dark ground: the manifest's colours are the dark theme's", async ({ request }) => {
  const manifest = (await (await request.get("/manifest.webmanifest")).json()) as { background_color: string; theme_color: string };
  expect(manifest.background_color).toBe(THEME_GROUND.dark);
  expect(manifest.theme_color).toBe(THEME_GROUND.dark);
});

test("AC-2100: the top bar in dark is dark glass with a hairline that shows on it", async ({ page }) => {
  await page.goto("/");
  const bar = await page.getByRole("banner").evaluate((el) => {
    const s = getComputedStyle(el, "::before");
    return { glass: s.backgroundColor, line: s.borderBottomColor, blur: s.backdropFilter || (s as unknown as { webkitBackdropFilter: string }).webkitBackdropFilter };
  });
  // Translucent (the page shows through, blurred) and not the light bar's white.
  const alpha = Number(bar.glass.match(/[\d.]+(?=\)$)/)?.[0] ?? 1);
  expect(alpha).toBeGreaterThan(0.6);
  expect(alpha).toBeLessThan(0.9);
  expect(bar.glass).not.toContain("255, 255, 255");
  expect(bar.blur).toContain("blur(");
  // A light hairline: a sand line would vanish on the dark ground.
  expect(bar.line).toMatch(/^rgba\(255, 240, 244, 0\.09\d*\)$/);
});
