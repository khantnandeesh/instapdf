/**
 * U7f (docs/specs/u7-editor-kit.md section 6): the editor's choose-one controls are the kit's.
 * AC-2078: a tool's icon choices (Pen or marker, the pen's width, the shape) are the kit's small icon
 *          button as radios: 34 px, the chosen one in the switched-on pair, also under the pointer;
 *          a tooltip with the choice's name.
 * AC-2079: such a group is one tab stop; the arrows, Home and End move and choose, and the arrows wrap
 *          inside the group: the bar's own arrow keys do not move the focus a second time.
 * AC-2080: the forms mode's "Field to add" is the same part: seven icon radios, one tab stop, the keys
 *          choose, every one inside its panel or strip.
 * AC-2081: the field panel's Align and the border's Width are the kit's track, the one look of a choice
 *          of words, in its dense size (32 px, 40 px with a finger): one tab stop, the keys choose, and
 *          the field takes the choice.
 * AC-2082: the tab order's three sorts are the kit's tool button in its dense size, each inside the
 *          panel with its whole word (they wrap where the panel is narrow); the one in force is on.
 * AC-2083: none of these is a button of the editor's or the forms mode's own any more.
 * (AC-2084, the keys' arithmetic, is a unit test: src/components/ui/radio-key.test.ts.)
 * AC-2085: a field whose border has a width that is not one of the three (a file brought 4 pt, or
 *          0.5 pt) shows that width as a choice of its own, chosen: never "1 pt" for a width it does
 *          not have.
 * AC-2086: on a phone, a border's color and its width are inside the panel, clear of the cell beside
 *          them; on a 360 px phone the panel's More part keeps its one column when a border is set, for
 *          a checkbox and for a text field, and nothing in it is wider than it.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { PDFDocument, rgb } from "pdf-lib";

const corpus = (name: string) => `../../tests/parity/editor/${name}`;

async function open(page: Page) {
  await page.goto("/edit-pdf");
  await page.getByTestId("editor-input").setInputFiles(corpus("report-form-3p.pdf"));
  await expect(page.getByTestId("editor")).toHaveAttribute("data-state", "open");
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
}

const wide = (page: Page) => page.viewportSize()!.width >= 1024;

async function formTool(page: Page) {
  if (wide(page)) {
    await page.getByTestId("canvas").focus();
    await page.keyboard.press("f");
  } else {
    await page.getByTestId("dock-more").click();
    await page.getByRole("button", { name: /^Form/ }).click();
  }
  await expect(page.getByTestId("form-tool-options")).toBeVisible();
}

/** Detect has run and every proposed field was added; the page has come to rest. */
async function fields(page: Page) {
  await formTool(page);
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

const facts = (l: Locator) =>
  l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { cls: el.className, w: Math.round(r.width), h: Math.round(r.height), bg: cs.backgroundColor, color: cs.color, moving: el.getAnimations().filter((a) => a.playState === "running").length };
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

/** The radios of a group that take the Tab key. */
const stops = (group: Locator) => group.getByRole("radio").evaluateAll((els) => els.filter((el) => (el as HTMLElement).tabIndex === 0).map((el) => el.getAttribute("aria-label") ?? el.textContent));

const TOUCH = () => matchMedia("(pointer: coarse)").matches;

test.describe("U7f: the editor's choose-one controls are the kit's", () => {
  test("AC-2078 AC-2079 AC-2083: a tool's icon choices are the kit's icon button as radios, one tab stop a group, and the arrows choose without the bar moving the focus again", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "the properties panel's bar and a keyboard");
    await open(page);
    await page.getByTestId("canvas").focus();
    await page.keyboard.press("p");
    const props = page.getByTestId("editor-props");
    const kind = props.getByRole("radiogroup", { name: "Pen or marker", exact: true });
    const width = props.getByRole("radiogroup", { name: "Width", exact: true });
    const pen = kind.getByRole("radio", { name: "Pen", exact: true });
    const marker = kind.getByRole("radio", { name: "Marker", exact: true });
    await expect(pen).toHaveAttribute("aria-checked", "true");
    const [onBg, onInk, milk] = [await token(page, "--tool-active-bg"), await token(page, "--tool-active-ink"), await token(page, "--milk")];
    // The look: the kit's small icon button, the chosen one in the switched-on pair.
    for (const r of [pen, marker, ...(await width.getByRole("radio").all())]) {
      const f = await facts(r);
      expect(f.cls).toMatch(/\bmp-iconbtn\b/);
      expect(f.cls).not.toMatch(/\b(ed|bf)-/);
      expect({ w: f.w, h: f.h }).toEqual({ w: 34, h: 34 });
    }
    expect(await facts(pen)).toMatchObject({ bg: onBg, color: onInk });
    // Chosen outranks hover; one that is not chosen shows the kit's hover.
    await pen.hover();
    await expect.poll(() => facts(pen)).toMatchObject({ bg: onBg, color: onInk, moving: 0 });
    await marker.hover();
    await expect.poll(() => facts(marker)).toMatchObject({ bg: milk, moving: 0 });
    // Its tooltip is the editor's one, with the choice's name, and the button's own is not drawn as well.
    await expect(page.getByTestId("tip")).toHaveText("Marker");
    expect(await props.locator("[role=radio] .ip-tooltip").count()).toBe(0);
    await page.mouse.move(5, 300);

    // One tab stop a group: the chosen one.
    expect(await stops(kind)).toEqual(["Pen"]);
    expect(await stops(width)).toEqual(["Medium"]);
    // The arrows move and choose, and wrap inside the group. Were the bar's own arrow keys to act as well,
    // the focus would end one control further on.
    const thin = width.getByRole("radio", { name: "Thin", exact: true });
    const medium = width.getByRole("radio", { name: "Medium", exact: true });
    const thick = width.getByRole("radio", { name: "Thick", exact: true });
    await medium.focus();
    await page.keyboard.press("ArrowRight");
    await expect(thick).toBeFocused();
    await expect(thick).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowRight");
    await expect(thin).toBeFocused();
    await expect(thin).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowLeft");
    await expect(thick).toBeFocused();
    await page.keyboard.press("Home");
    await expect(thin).toBeFocused();
    await page.keyboard.press("End");
    await expect(thick).toBeFocused();
    await expect(thick).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowUp");
    await expect(medium).toBeFocused();
    expect(await stops(width)).toEqual(["Medium"]);
    // From a control beside the group the bar's arrows still walk the bar, radios included.
    await props.getByRole("button", { name: /^Pen color/ }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(thin).toBeFocused();
    await expect(medium).toHaveAttribute("aria-checked", "true");
    // A choice still does its work: the marker has no width.
    await marker.click();
    await expect(marker).toHaveAttribute("aria-checked", "true");
    await expect(width).toHaveCount(0);

    // The shape's four are the same part.
    await page.getByTestId("canvas").focus();
    await page.keyboard.press("r");
    const shape = props.getByRole("radiogroup", { name: "Shape", exact: true });
    await expect(shape.getByRole("radio")).toHaveCount(4);
    expect(await shape.locator("button:not(.mp-iconbtn)").count()).toBe(0);
    expect(await stops(shape)).toEqual(["Rectangle"]);
    // AC-2083: no radio of the editor's own is left in the panel.
    expect(await props.locator("[role=radio].ed-ctl").count()).toBe(0);
  });

  test("AC-2080 AC-2083: the forms mode's Field to add is the same part, one tab stop, and every kind is inside its panel or strip", async ({ page }) => {
    await open(page);
    await formTool(page);
    const strip = page.getByTestId("form-tool-options");
    const group = strip.getByRole("radiogroup", { name: "Field to add", exact: true });
    const radios = group.getByRole("radio");
    await expect(radios).toHaveCount(7);
    expect(await group.locator("button:not(.mp-iconbtn)").count()).toBe(0);
    expect(await page.locator(".bf-kind, .bf-kinds").count()).toBe(0);
    const text = group.getByRole("radio", { name: "Text field", exact: true });
    await expect(text).toHaveAttribute("aria-checked", "true");
    expect(await facts(text)).toMatchObject({ w: 34, h: 34, bg: await token(page, "--tool-active-bg"), color: await token(page, "--tool-active-ink") });
    expect(await stops(group)).toEqual(["Text field"]);
    // Each keeps the kit's 44 px hit area, behind its neighbours' own boxes (the row is the kit's icon row).
    expect(await group.evaluate((el) => getComputedStyle(el).isolation)).toBe("isolate");
    expect(await group.locator(".ip-tooltip").count()).toBe(0);
    // Every kind is whole inside what holds the options: the properties panel on a wide screen (280 px:
    // the seven wrap), the strip on a phone.
    const box = await (wide(page) ? page.getByTestId("editor-props") : strip).evaluate((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const [left, right] = [parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth)];
      return { x: r.x + left, width: r.width - left - right };
    });
    for (const r of await radios.all()) {
      const b = (await r.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(box.x - 0.5);
      expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
    }
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    // The keys choose.
    await text.focus();
    await page.keyboard.press("ArrowRight");
    const multi = group.getByRole("radio", { name: "Multi-line text", exact: true });
    await expect(multi).toBeFocused();
    await expect(multi).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("End");
    await expect(group.getByRole("radio", { name: "Signature field", exact: true })).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowRight");
    await expect(text).toBeFocused();
    await expect(text).toHaveAttribute("aria-checked", "true");
    expect(await stops(group)).toEqual(["Text field"]);
    // A click chooses too.
    await group.getByRole("radio", { name: "Checkbox", exact: true }).click();
    await expect(group.getByRole("radio", { name: "Checkbox", exact: true })).toHaveAttribute("aria-checked", "true");
  });

  test("AC-2081 AC-2083: the field panel's Align and the border's Width are the kit's track in its dense size", async ({ page }) => {
    await open(page);
    await fields(page);
    const panel = page.locator(".bf-props");
    await page.locator('.bf-field[data-kind="text"]').first().click();
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAccessibleName("Text field full_name");
    await expect(page.locator(".bf-field")).toHaveCount(7);
    await panel.getByRole("button", { name: "More", exact: true }).click();
    const align = panel.getByRole("radiogroup", { name: "Align text", exact: true });
    await expect(align).toBeVisible();
    await expect.poll(() => page.evaluate(() => [...document.querySelectorAll(".bf-popover")].flatMap((el) => el.getAnimations({ subtree: true })).filter((a) => a.playState === "running").length)).toBe(0);
    const high = (await page.evaluate(TOUCH)) ? 40 : 32;
    const [left, center, right] = ["Left", "Center", "Right"].map((name) => align.getByRole("radio", { name, exact: true }));
    // The one look of a choice of words, the track (spec U3), in its dense size: as high as the dense buttons beside it.
    expect(await align.evaluate((el) => el.className)).toMatch(/\bmp-tabs\b.*\bmp-tabs--xs\b/);
    expect((await facts(align)).h).toBe(high);
    for (const r of [left, center, right]) {
      const f = await facts(r);
      expect(f.cls).toMatch(/\bmp-tab\b/);
      expect(f.cls).not.toMatch(/\b(bf|ed)-/);
      expect(f.h).toBe(high - 4);
    }
    expect(await left.evaluate((el) => getComputedStyle(el).fontSize)).toBe("13px");
    await expect(left).toHaveAttribute("aria-checked", "true");
    // Chosen: the track's pill (`--ip-tab-on`: white in light, theme.spec.ts AC-2096) with berry words.
    await expect.poll(async () => facts(left)).toMatchObject({ bg: await token(page, "--ip-tab-on"), color: await token(page, "--brand-strong"), moving: 0 });
    expect((await facts(center)).bg).toBe("rgba(0, 0, 0, 0)");
    // One tab stop; the keys choose, and the field takes the choice (the group shows the field's own value).
    expect(await stops(align)).toEqual(["Left"]);
    await left.focus();
    await page.keyboard.press("ArrowRight");
    await expect(center).toBeFocused();
    await expect(center).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("End");
    await expect(right).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowRight");
    await expect(left).toBeFocused();
    await expect(left).toHaveAttribute("aria-checked", "true");
    await center.click();
    await expect(center).toHaveAttribute("aria-checked", "true");
    expect(await stops(align)).toEqual(["Center"]);

    // The border's width shows once there is a border.
    await expect(panel.getByRole("radiogroup", { name: "Border width", exact: true })).toHaveCount(0);
    // Without a border its cell is one column, like Fill's; with one, color and width take two.
    await expect(panel.locator(".bf-propgroup.bf-prop--wide")).toHaveCount(0);
    await panel.getByLabel("Border", { exact: true }).fill("#3147b8");
    await expect(panel.locator(".bf-propgroup.bf-prop--wide")).toHaveCount(1);
    const bw = panel.getByRole("radiogroup", { name: "Border width", exact: true });
    await expect(bw).toBeVisible();
    await expect(bw.getByRole("radio")).toHaveText(["1 pt", "2 pt", "3 pt"]);
    await expect(bw.getByRole("radio", { name: "1 pt", exact: true })).toHaveAttribute("aria-checked", "true");
    expect((await facts(bw)).h).toBe(high);
    await bw.getByRole("radio", { name: "3 pt", exact: true }).click();
    await expect(bw.getByRole("radio", { name: "3 pt", exact: true })).toHaveAttribute("aria-checked", "true");
    expect(await stops(bw)).toEqual(["3 pt"]);
    // The group is inside the panel, and (AC-2086) the border's row ends before the cell beside it begins.
    const p = (await panel.boundingBox())!;
    const g = (await bw.boundingBox())!;
    expect(g.x + g.width).toBeLessThanOrEqual(p.x + p.width);
    const fill = (await panel.locator(".bf-props-more > div", { has: page.getByLabel("Fill", { exact: true }) }).boundingBox())!;
    const overlap = g.x < fill.x + fill.width && fill.x < g.x + g.width && g.y < fill.y + fill.height && fill.y < g.y + g.height;
    expect(overlap, "the width's track and the Fill cell").toBe(false);
    // AC-2083: no radio of the forms mode's own is left.
    expect(await panel.locator("[role=radio]:not(.mp-tab)").count()).toBe(0);
    expect(await page.locator(".bf-seg").count()).toBe(0);
  });

  test("AC-2082 AC-2083: the tab order's three sorts are the kit's tool button in its dense size, each whole inside the panel, the one in force on", async ({ page }) => {
    await open(page);
    await fields(page);
    await page.getByRole("button", { name: "Tab order", exact: true }).click();
    const panel = page.locator(".bf-taborder");
    await expect(panel).toBeVisible();
    const sorts = panel.getByRole("group", { name: "Sort fields", exact: true });
    const high = (await page.evaluate(TOUCH)) ? 40 : 32;
    const box = (await panel.boundingBox())!;
    for (const name of ["Rows", "Columns", "Original"]) {
      const b = sorts.getByRole("button", { name, exact: true });
      const f = await facts(b);
      expect(f.cls, name).toMatch(/\bmp-btn--tool\b.*\bmp-btn--xs\b/);
      expect(f.cls, name).not.toMatch(/\b(bf|ed)-/);
      expect(f.h, name).toBe(high);
      // Inside the panel, and its word inside it (before, the third ran out of the narrow rail).
      const r = (await b.boundingBox())!;
      expect(r.x, name).toBeGreaterThanOrEqual(box.x - 0.5);
      expect(r.x + r.width, name).toBeLessThanOrEqual(box.x + box.width + 0.5);
      expect(await b.evaluate((el) => el.scrollWidth <= el.clientWidth), name).toBe(true);
    }
    const pressed = () => sorts.getByRole("button").evaluateAll((els) => els.filter((el) => el.getAttribute("aria-pressed") === "true").map((el) => el.textContent));
    expect(await pressed()).toEqual(["Original"]);
    const rows = sorts.getByRole("button", { name: "Rows", exact: true });
    await rows.click();
    expect(await pressed()).toEqual(["Rows"]);
    await page.mouse.move(5, 5);
    await expect.poll(() => facts(rows)).toMatchObject({ bg: await token(page, "--tool-active-bg"), color: await token(page, "--tool-active-ink"), moving: 0 });
    expect(await page.locator(".bf-sortbar").count()).toBe(0);
  });

  test("AC-2085: a border width a file brought (4 pt, 0.5 pt) is a choice of its own, chosen, and the three stay", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "the same list at every width");
    const doc = await PDFDocument.create();
    const sheet = doc.addPage([400, 440]);
    const form = doc.getForm();
    const add = (name: string, y: number, borderWidth: number) => form.createTextField(name).addToPage(sheet, { x: 40, y, width: 200, height: 30, borderWidth, borderColor: rgb(0, 0, 0.6) });
    add("thick_border", 360, 4);
    add("hairline", 290, 0.5);
    add("two_pt", 220, 2);
    add("a_third", 150, 1 / 3);
    add("nearly_one", 80, 1.004);
    await page.goto("/edit-pdf");
    await page.getByTestId("editor-input").setInputFiles({ name: "borders.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
    await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
    await formTool(page);
    await expect(page.locator(".bf-field")).toHaveCount(5);
    const panel = page.locator(".bf-props");
    const bw = panel.getByRole("radiogroup", { name: "Border width", exact: true });
    const widths = () => bw.getByRole("radio").evaluateAll((els) => els.map((el) => `${el.textContent}${el.getAttribute("aria-checked") === "true" ? " (chosen)" : ""}`));
    const undo = page.getByRole("button", { name: "Undo", exact: true });
    for (const [name, want] of [
      ["hairline", ["0.5 pt (chosen)", "1 pt", "2 pt", "3 pt"]],
      ["two_pt", ["1 pt", "2 pt (chosen)", "3 pt"]],
      // A width is named to a hundredth of a point, and one that reads as one of the three is that one.
      ["a_third", ["0.33 pt (chosen)", "1 pt", "2 pt", "3 pt"]],
      ["nearly_one", ["1 pt (chosen)", "2 pt", "3 pt"]],
      ["thick_border", ["1 pt", "2 pt", "3 pt", "4 pt (chosen)"]],
    ] as const) {
      await page.locator(".bf-field", { hasText: name }).click();
      await expect(panel).toHaveAccessibleName(`Text field ${name}`);
      const more = panel.getByRole("button", { name: "More", exact: true });
      if ((await more.getAttribute("aria-expanded")) !== "true") await more.click();
      await expect(bw).toBeVisible();
      expect(await widths(), name).toEqual(want);
      expect(await stops(bw), name).toEqual([want.find((w) => w.endsWith("(chosen)"))!.replace(" (chosen)", "")]);
      if (name === "a_third") {
        // The chosen one chosen again changes nothing: the file's own number is not rewritten as the rounded one.
        await bw.getByRole("radio", { name: "0.33 pt", exact: true }).click();
        expect(await widths()).toEqual(want);
        await expect(undo).toBeDisabled();
      }
      if (name === "thick_border") {
        await expect(undo).toBeDisabled();
        // One of the three chosen: the field's old width is no longer offered.
        await bw.getByRole("radio", { name: "2 pt", exact: true }).click();
        expect(await widths()).toEqual(["1 pt", "2 pt (chosen)", "3 pt"]);
        await expect(undo).toBeEnabled();
      }
      await page.keyboard.press("Escape");
      await expect(panel).toHaveCount(0);
    }
  });

  test("AC-2086: on a 360 px phone the panel's More part keeps one column when a border is set, and nothing in it is wider than it", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "a narrow phone's panel");
    await page.setViewportSize({ width: 360, height: 780 });
    await open(page);
    await fields(page);
    const panel = page.locator(".bf-props");
    const more = panel.locator(".bf-props-more");
    const grid = () => more.evaluate((el) => ({ columns: getComputedStyle(el).gridTemplateColumns.split(" ").length, fits: el.scrollWidth <= el.clientWidth }));
    for (const kind of ["checkbox", "text"]) {
      await page.locator(`.bf-field[data-kind="${kind}"]`).first().click();
      await expect(panel).toBeVisible();
      await expect(page.locator(".bf-field")).toHaveCount(7);
      const open = panel.getByRole("button", { name: "More", exact: true });
      if ((await open.getAttribute("aria-expanded")) !== "true") await open.click();
      await expect(more).toBeVisible();
      expect(await grid(), `${kind}, no border`).toEqual({ columns: 1, fits: true });
      await panel.getByLabel("Border", { exact: true }).fill("#3147b8");
      const bw = panel.getByRole("radiogroup", { name: "Border width", exact: true });
      await expect(bw).toBeVisible();
      expect(await grid(), `${kind}, with a border`).toEqual({ columns: 1, fits: true });
      const [p, g] = [(await panel.boundingBox())!, (await bw.boundingBox())!];
      expect(g.x + g.width, kind).toBeLessThanOrEqual(p.x + p.width);
      expect((await facts(bw)).h, kind).toBe(40);
      await page.keyboard.press("Escape");
      await expect(panel).toHaveCount(0);
    }
  });
});
