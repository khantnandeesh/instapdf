/** F17 Fill & sign (/sign-pdf): the editor with the tools for filling a form and signing it. */
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { expectNoSeriousAxeViolations } from "../support/axe";

/** One page with a name field and a line to sign on. */
async function form() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  page.drawText("Consent form", { x: 50, y: 740, size: 20, font });
  const name = doc.getForm().createTextField("full_name");
  // Tall enough to be a fair touch target on a phone, where the page is shown at about 0.6 of its size.
  name.addToPage(page, { x: 150, y: 670, width: 300, height: 44 });
  page.drawText("Signature: ______________________", { x: 50, y: 300, size: 12, font });
  return { name: "consent.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}
async function open(page: Page, path = "/sign-pdf") {
  await page.goto(path);
  await page.getByTestId("editor-input").setInputFiles(await form());
  await expect(page.getByTestId("editor")).toHaveAttribute("data-state", "open");
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
}
async function at(page: Page, n: number, fx: number, fy: number) {
  const el = page.getByTestId(`page-${n}`);
  await el.scrollIntoViewIfNeeded();
  let b = (await el.boundingBox())!;
  const vh = page.viewportSize()!.height;
  const y = b.y + b.height * fy;
  if (y < 90 || y > vh - 160) {
    // Bring the point to the middle of the canvas (pages can be taller than the screen).
    await page.getByTestId("canvas").evaluate((c, d) => c.scrollBy(0, d), y - vh / 2);
    await page.waitForTimeout(150);
    b = (await el.boundingBox())!;
  }
  return { x: b.x + b.width * fx, y: b.y + b.height * fy };
}

const wide = (page: Page) => page.viewportSize()!.width >= 1024;
const toolsOf = (page: Page) => page.getByTestId(wide(page) ? "editor-tools" : "dock").locator("[data-tool]").evaluateAll((els) => els.map((e) => e.getAttribute("data-tool")));

test("AC-660: Fill & sign is the editor with Select, Text and Sign only; Edit PDF keeps every tool", async ({ page }) => {
  await page.goto("/sign-pdf");
  await expect(page.getByRole("heading", { level: 1, name: "Fill & sign" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start with a blank page" })).toHaveCount(0);
  await expectNoSeriousAxeViolations(page, "Fill & sign, picker");
  await open(page);
  await expect(page.getByRole("heading", { level: 1, name: "Fill & sign" })).toBeVisible();
  expect((await toolsOf(page)).sort()).toEqual(["select", "sign", "text"]);
  await expect(page.getByTestId("dock-more")).toHaveCount(0);
  await expectNoSeriousAxeViolations(page, "Fill & sign, open");
  // A shortcut for a tool this page does not offer does nothing.
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("h");
  await expect(page.locator('[data-tool][aria-pressed="true"]')).toHaveAttribute("data-tool", "select");

  // Words already on the page are not opened for editing here, and the File menu offers no blank page.
  const title = await at(page, 1, 0.2, 0.065);
  await page.mouse.click(title.x, title.y);
  await page.waitForTimeout(400);
  await expect(page.getByTestId("line-input")).toHaveCount(0);
  await page.getByTestId("file-menu").click();
  await expect(page.getByRole("menuitem", { name: "Open another PDF" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Blank page" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await open(page, "/edit-pdf");
  await expect(page.getByRole("heading", { level: 1, name: "Edit PDF" })).toBeVisible();
  if (wide(page)) expect(await toolsOf(page)).toHaveLength(10);
});

test("AC-661: fill the form's field, sign by typing, download: both are in the file, and nothing was sent", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && r.method() !== "HEAD") sent.push(`${r.method()} ${r.url()}`);
  });
  await open(page);
  await page.locator('.bf-field[data-kind="text"] input').first().fill("Ada Lovelace");
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("s");
  await expect(page.getByTestId("sign-dialog")).toBeVisible();
  await page.getByTestId("sign-text").fill("Ada L");
  await page.getByTestId("sign-place").click();
  const p = await at(page, 1, 0.4, 0.6);
  await page.mouse.click(p.x, p.y);
  await expect(page.locator('[data-kind="signature"]')).toHaveCount(1);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download PDF" }).click()]);
  const out = await PDFDocument.load(new Uint8Array(await readFile((await dl.path())!)));
  expect(out.getForm().getTextField("full_name").getText()).toBe("Ada Lovelace");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: await out.save(), verbosity: 0 });
  const text = (await (await (await task.promise).getPage(1)).getTextContent()).items.map((it) => ("str" in it ? it.str : "")).join(" ");
  await task.destroy();
  expect(text).toContain("Ada L");
  expect(sent).toEqual([]);
});

test("AC-662: after a download, Fill & sign offers Edit PDF, and the file opens there", async ({ page }) => {
  await open(page);
  await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download PDF" }).click()]);
  const card = page.getByTestId("download-card");
  await expect(card.getByRole("button", { name: "Fill & sign" })).toHaveCount(0);
  await card.getByRole("button", { name: "Edit PDF" }).click();
  await expect(page).toHaveURL(/\/edit-pdf$/);
  await expect(page.getByTestId("editor")).toHaveAttribute("data-state", "open");
  await expect(page.getByRole("heading", { level: 1, name: "Edit PDF" })).toBeVisible();
});

test("AC-1297: on a phone a tap just beside a tick box ticks that box, never its neighbour; a tap far from every field changes nothing", async ({ page }) => {
  test.skip(wide(page), "touch only: with a mouse a click beside a box is a click on the page");
  await page.goto("/sign-pdf");
  await page.getByTestId("editor-input").setInputFiles("tests/fixtures/forms/form-basic.pdf");
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  const boxes = page.locator('.bf-field[data-kind="checkbox"] input, .bf-field[data-kind="radio"] input');
  await expect(boxes.first()).toBeVisible();
  const state = () => boxes.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).checked));
  const before = await state();
  const tick = page.locator('.bf-field[data-kind="checkbox"] input').first();
  const index = await tick.evaluate((el, all) => all.indexOf(el), await boxes.elementHandles());
  const b = (await tick.locator("xpath=ancestor::*[contains(@class,'bf-field')]").boundingBox())!;

  // Right and below, as in the key check, then each other side: each tap is outside the box.
  const sides = [
    [b.width / 2 + 5, b.height / 2 + 3],
    [-b.width / 2 - 5, 0],
    [0, -b.height / 2 - 5],
    [b.width / 2 + 6, 0],
  ];
  let want = before[index];
  for (const [dx, dy] of sides) {
    await page.touchscreen.tap(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy);
    want = !want;
    await expect.poll(async () => (await state())[index]).toBe(want);
    const now = await state();
    expect(now.filter((v, i) => i !== index && v !== before[i])).toEqual([]);
  }

  // Far from every field (40 px to the right of the box, on the page): nothing changes.
  const settled = await state();
  await page.touchscreen.tap(b.x + b.width + 40, b.y + b.height / 2);
  await page.waitForTimeout(300);
  const hit = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest(".bf-field"), [b.x + b.width + 40, b.y + b.height / 2]);
  if (!hit) expect(await state()).toEqual(settled);
});

/** A sheet of grey paper, darker to one side, with a dark stroke across it, drawn in the page. */
const PAPER = `(() => {
  const c = document.createElement("canvas");
  c.width = 640; c.height = 360;
  const g = c.getContext("2d");
  const shade = g.createLinearGradient(0, 0, 640, 0);
  shade.addColorStop(0, "#d6d6d0"); shade.addColorStop(1, "#8a8a86");
  g.fillStyle = shade; g.fillRect(0, 0, 640, 360);
  g.strokeStyle = "#141c6e"; g.lineWidth = 6; g.lineCap = "round";
  g.beginPath(); g.moveTo(200, 200); g.bezierCurveTo(260, 120, 320, 260, 440, 170); g.stroke();
  return c;
})()`;

/** The placed photo: its size, and how see-through its corners and its middle stroke are. */
async function shotStats(page: Page) {
  const img = page.getByTestId("sign-dialog").getByRole("img", { name: "Photographed signature" });
  await expect(img).toBeVisible();
  return img.evaluate(async (el) => {
    const i = el as HTMLImageElement;
    await i.decode();
    const c = document.createElement("canvas");
    c.width = i.naturalWidth;
    c.height = i.naturalHeight;
    const g = c.getContext("2d")!;
    g.drawImage(i, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let ink = 0;
    for (let k = 3; k < d.length; k += 4) if (d[k] > 200) ink++;
    const a = (x: number, y: number) => d[(y * c.width + x) * 4 + 3];
    return { w: c.width, h: c.height, corners: [a(0, 0), a(c.width - 1, 0), a(0, c.height - 1), a(c.width - 1, c.height - 1)], ink };
  });
}

test("AC-1298: a signature can be photographed: the paper goes, the ink stays, the camera stops, and nothing is sent", async ({ page, request }) => {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && r.method() !== "HEAD") sent.push(`${r.method()} ${r.url()}`);
  });
  // Only this site's own pages may ask for the camera; the microphone stays off.
  const policy = (await request.get("/sign-pdf")).headers()["permissions-policy"];
  expect(policy).toContain("camera=(self)");
  expect(policy).toContain("microphone=()");

  await page.addInitScript(`(() => {
    window.__cam = { asked: 0, tracks: [] };
    if (!navigator.mediaDevices) return;
    navigator.mediaDevices.getUserMedia = async (want) => {
      window.__cam.asked++;
      window.__cam.audio = !!want.audio;
      const s = ${PAPER}.captureStream(10);
      window.__cam.tracks.push(...s.getTracks());
      return s;
    };
  })()`);
  await open(page);
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("s");
  const dialog = page.getByTestId("sign-dialog");
  await dialog.getByRole("radio", { name: "Upload" }).click();
  const use = dialog.getByTestId("sign-camera");
  await expect(use).toBeVisible();

  if (wide(page)) {
    await use.click();
    await expect(dialog.getByTestId("sign-live")).toBeVisible();
    await expect(dialog.getByTestId("sign-shot")).toBeEnabled();
    await dialog.getByTestId("sign-shot").click();
    const cam = await page.evaluate(() => {
      const c = (window as unknown as { __cam: { asked: number; audio: boolean; tracks: MediaStreamTrack[] } }).__cam;
      return { asked: c.asked, audio: c.audio, live: c.tracks.filter((t) => t.readyState === "live").length };
    });
    expect(cam).toEqual({ asked: 1, audio: false, live: 0 });
  } else {
    // A phone opens its own camera through a file input; the photo comes back as a file.
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), use.tap()]);
    expect(await chooser.element().getAttribute("capture")).toBe("environment");
    const jpeg = await page.evaluate(`new Promise((done) => ${PAPER}.toBlob(async (b) => done([...new Uint8Array(await b.arrayBuffer())]), "image/jpeg", 0.9))`);
    await chooser.setFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: Buffer.from(jpeg as number[]) });
  }

  const s = await shotStats(page);
  // Cut down to the stroke (the sheet was 640 x 360), clear at every corner, ink kept.
  expect(s.w).toBeLessThan(320);
  expect(s.h).toBeLessThan(180);
  expect(s.corners).toEqual([0, 0, 0, 0]);
  expect(s.ink).toBeGreaterThan(400);

  await page.getByTestId("sign-place").click();
  const p = await at(page, 1, 0.4, 0.6);
  if (wide(page)) await page.mouse.click(p.x, p.y);
  else await page.touchscreen.tap(p.x, p.y);
  await expect(page.locator('[data-kind="signature"]')).toHaveCount(1);
  expect(sent).toEqual([]);
});

test("AC-1298: a blocked camera says so and leaves the dialog usable; closing the dialog turns the camera off", async ({ page }) => {
  test.skip(!wide(page), "the live view is for computers; a phone uses its own camera app");
  await page.addInitScript(`(() => {
    window.__cam = { tracks: [], block: true };
    navigator.mediaDevices.getUserMedia = async () => {
      if (window.__cam.block) throw new DOMException("no", "NotAllowedError");
      const s = ${PAPER}.captureStream(10);
      window.__cam.tracks.push(...s.getTracks());
      return s;
    };
  })()`);
  await open(page);
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("s");
  const dialog = page.getByTestId("sign-dialog");
  await dialog.getByRole("radio", { name: "Upload" }).click();
  await dialog.getByTestId("sign-camera").click();
  await expect(dialog.getByRole("alert")).toContainText("camera is blocked");
  await expect(dialog.getByRole("button", { name: "Choose image" })).toBeVisible();

  await page.evaluate(() => ((window as unknown as { __cam: { block: boolean } }).__cam.block = false));
  await dialog.getByTestId("sign-camera").click();
  await expect(dialog.getByTestId("sign-shot")).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __cam: { tracks: MediaStreamTrack[] } }).__cam.tracks.filter((t) => t.readyState === "live").length)).toBe(0);
});

test("AC-1299: fourteen typed styles, and a long name shows in full in every one", async ({ page }) => {
  await open(page);
  await page.getByTestId("canvas").focus();
  await page.keyboard.press("s");
  const dialog = page.getByTestId("sign-dialog");
  await dialog.getByTestId("sign-text").fill("Ada Evaluator Lovelace");
  const faces = dialog.getByRole("radiogroup", { name: "Style" }).getByRole("radio");
  await expect(faces).toHaveCount(14);
  await expect(dialog.locator(".ed-faces")).toHaveAttribute("data-ready", /\d/);
  await expect
    .poll(() => faces.evaluateAll((els) => els.filter((b) => { const s = b.firstElementChild as HTMLElement; return s.scrollWidth > s.clientWidth + 1 || s.getBoundingClientRect().height > b.clientHeight; }).map((b) => b.getAttribute("aria-label"))))
    .toEqual([]);
  // Each style is its own face, loaded from this site.
  const families = await faces.evaluateAll((els) => els.map((b) => getComputedStyle(b).fontFamily.split(",")[0]));
  expect(new Set(families).size).toBe(14);
  for (const f of families) expect(await page.evaluate((fam) => document.fonts.check(`28px ${fam}`), f)).toBe(true);
  await faces.nth(13).click();
  await expect(faces.nth(13)).toHaveAttribute("aria-checked", "true");
  await expectNoSeriousAxeViolations(page, "Fill & sign, fourteen styles");
});

test("AC-1297: a touch that lands on the page beside a tick box goes to it with Select, and to the page with Text armed", async ({ page }) => {
  test.skip(wide(page), "touch only");
  await page.goto("/sign-pdf");
  await page.getByTestId("editor-input").setInputFiles("tests/fixtures/forms/form-basic.pdf");
  await expect(page.getByTestId("page-1")).toHaveAttribute("data-drawn", "true", { timeout: 15_000 });
  const tick = page.locator('.bf-field[data-kind="checkbox"] input').first();
  await expect(tick).toBeVisible();
  // The touch as the page gets it when the browser does not move it onto the box itself: on the page's
  // picture, 6 px to the right of the box. Says whether the page's own handlers still got the press.
  const touchBeside = () =>
    tick.evaluate((input) => {
      const r = input.closest(".bf-field")!.getBoundingClientRect();
      const [x, y] = [r.right + 6, r.top + r.height / 2];
      const on = input.closest(".ed-pagewrap")!.querySelector("canvas")!;
      let reached = false;
      const seen = () => (reached = true);
      on.parentElement!.addEventListener("pointerdown", seen, { once: true });
      const init = { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 7, pointerType: "touch", isPrimary: true, button: 0 };
      on.dispatchEvent(new PointerEvent("pointerdown", init));
      on.dispatchEvent(new PointerEvent("pointerup", init));
      on.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: x, clientY: y }));
      on.parentElement!.removeEventListener("pointerdown", seen);
      return reached;
    });
  const was = await tick.isChecked();
  expect(await touchBeside()).toBe(false);
  await expect(tick).toBeChecked({ checked: !was });
  // With Text armed the press is the page's: nothing is ticked.
  await page.getByTestId("dock").locator('[data-tool="text"]').tap();
  expect(await touchBeside()).toBe(true);
  await page.waitForTimeout(200);
  await expect(tick).toBeChecked({ checked: !was });
});
