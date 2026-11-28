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
