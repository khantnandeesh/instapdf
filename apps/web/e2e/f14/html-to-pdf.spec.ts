/**
 * F14 HTML to PDF (docs/specs/f14-html-to-pdf.md, AC-1850…1853): the page against a mocked job API
 * (`e2e/support/jobs.ts`). The flow, the queue, Cancel, the gate and the one-document rules are the
 * shared parts Word to PDF's spec walks through (word-to-pdf.spec.ts); here is what this tool adds:
 * its file, its words and its three options. Nothing reaches a real worker: AC-1854 is the staging check.
 * AC-1855…1857 (key checks run 1, G-2 and G-3): pasted code as the file, and the options added then
 * (a custom margin, print or screen styles, one long page).
 */
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { downloadResult, flow, fx, isDesktop, primary } from "../support/flow";
import { BUCKET_UPLOAD, mockJobs, mockServerTools, type MockJobOpts } from "../support/jobs";

const notice = (page: Page) => page.getByTestId("notice");
const DEFAULTS = { size: "a4", orientation: "portrait", margin: "small" };

async function open(page: Page, job: MockJobOpts = {}) {
  await mockServerTools(page, { available: true });
  const calls = await mockJobs(page, { queue: [2, 1], uploadUrl: BUCKET_UPLOAD, name: "page.pdf", ...job });
  await page.goto("/html-to-pdf");
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  return calls;
}

async function pickPage(page: Page) {
  await page.getByTestId("file-input").setInputFiles(fx("page.html"));
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
}

/** The option's select: in the row on a wide screen, behind Options below 1280 px. */
async function choose(page: Page, wide: boolean, key: string, label: string) {
  if (!wide) await page.getByTestId("options-button").click();
  await page.locator(`#${wide ? "h2p-row" : "h2p"}-${key}`).selectOption({ label });
  if (!wide) await page.keyboard.press("Escape");
}

/** Every option, labelled: behind the Options button at every width (the sheet on a phone, More options beside the row from 1024 px). */
async function inOptions(page: Page, change: () => Promise<void>) {
  await page.getByTestId("options-button").click();
  await expect(page.locator("#h2p-size")).toBeVisible();
  await change();
  await page.keyboard.press("Escape");
  await expect(page.locator("#h2p-size")).toBeHidden();
}

const PASTED = "<!doctype html>\n<title>Order 1042</title>\n<h1>Order 1042</h1>\n<p>Thanks for your order.</p>\n";
const pasteButton = (page: Page) => page.getByRole("button", { name: "Paste HTML" });
const pasteBox = (page: Page) => page.getByRole("dialog", { name: "Paste HTML" });

test.describe("HTML to PDF", () => {
  test("AC-1850: an .html file is uploaded with the default page options, converted and comes back as <name>.pdf", async ({ page }) => {
    const job = await open(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("HTML to PDF");
    await expect(page.getByTestId("drop-card").getByRole("button").first()).toHaveAccessibleName("Choose HTML file");
    await expect(page.getByTestId("limits")).toContainText("One HTML file, up to 10 MB");
    await pickPage(page);
    await expect(page.getByTestId("file-card")).toHaveCount(1);
    await expect(page.getByTestId("file-card")).toContainText("page.html");
    await expect(page.getByTestId("file-sheet")).toContainText("HTML");
    await expect(page.getByTestId("page-tile")).toHaveCount(0);
    await expect(primary(page)).toHaveText("Convert to PDF");
    // This tool has options to choose first, so it waits for Convert (Word to PDF, with none, starts on the file).
    await page.waitForTimeout(800);
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    expect(job.calls.post, "nothing is sent before Convert").toBe(0);

    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(job.calls.created).toMatchObject({ tool: "html-to-pdf", options: DEFAULTS, files: [{ name: "page.html" }] });
    expect([job.calls.post, job.calls.put, job.calls.start, job.calls.del]).toEqual([1, 1, 1, 0]);
    await expect(page.getByTestId("result-name")).toHaveText("page.pdf");
    expect((await downloadResult(page)).name).toBe("page.pdf");
    // A server tool's result offers no in-memory hand-over to a browser tool (AC-1808).
    await expect(page.getByTestId("result").getByTestId("continue-more")).toHaveCount(0);
  });

  test("AC-1851: the page size, orientation and margin chosen are sent with the job and remembered", async ({ page }, info) => {
    const wide = isDesktop(info.project.name);
    const job = await open(page);
    await pickPage(page);
    await choose(page, wide, "size", "Letter");
    await choose(page, wide, "orientation", "Landscape");
    await choose(page, wide, "margin", "No margin");
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(job.calls.created).toMatchObject({ options: { size: "letter", orientation: "landscape", margin: "none" } });

    // A new visit starts from the same choices.
    const again = await open(page);
    await pickPage(page);
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(again.calls.created).toMatchObject({ options: { size: "letter", orientation: "landscape", margin: "none" } });
  });

  test("AC-1852: a file of another type and a file over 10 MB are refused before any upload", async ({ page }) => {
    const job = await open(page);
    await page.getByTestId("file-input").setInputFiles(fx("three-pages.pdf"));
    await expect(notice(page)).toContainText("three-pages.pdf isn't an HTML file, so it was skipped. This tool accepts .html and .htm files.");
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(10 * 1024 * 1024 + 1)], "site.html", { type: "text/html" }));
      for (const event of ["dragenter", "dragover", "drop"]) document.body.dispatchEvent(new DragEvent(event, { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
    await expect(notice(page).filter({ hasText: "site.html" })).toContainText("site.html is larger than 10 MB, the limit for this tool.");
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    expect([job.calls.post, job.calls.put]).toEqual([0, 0]);
    // The short extension is let in too.
    await page.getByTestId("file-input").first().setInputFiles({ name: "old.htm", mimeType: "", buffer: Buffer.from("<p>x</p>") });
    await expect(page.getByTestId("file-card")).toContainText("old.htm");
  });

  test("AC-1853: the page says the file is uploaded and deleted and what it will not load; no serious axe finding", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("privacy-intro")).toHaveText("Uploaded securely, deleted after 2 hours.");
    const guide = page.getByTestId("tool-guide");
    await expect(guide).toContainText("The HTML file you upload is deleted as soon as it has been converted.");
    await expect(guide).toContainText("It does not go to the internet for pictures, fonts or style sheets, and JavaScript in the file is not run.");
    const all = (await page.locator("main").innerText()).toLowerCase();
    for (const lie of ["nothing is uploaded", "never uploaded", "stay on this device", "stays on this device", "never leave your device"]) expect(all, lie).not.toContain(lie);
    await expectNoSeriousAxeViolations(page, "empty");
    await pickPage(page);
    await expectNoSeriousAxeViolations(page, "file picked");
  });

  test("AC-1865: a chosen file and pasted code each wake the worker, with nothing of the visitor's in the call, and no job call is made until Convert", async ({ page }) => {
    const job = await open(page);
    await page.waitForLoadState("networkidle");
    expect(job.calls.wakes).toEqual([]);
    await pickPage(page);
    await expect.poll(() => job.calls.wakes.length).toBe(1);
    expect(job.calls.wakes[0]).toEqual({ method: "POST", body: null, key: "", postsBefore: 0 });
    await page.waitForTimeout(500);
    expect([job.calls.post, job.calls.put, job.calls.keys.length], "nothing of the file is sent before Convert").toEqual([0, 0, 0]);

    // Pasted code opens no file chooser: the wake goes when the code is added. (A new page: one page wakes once a minute.)
    const second = await page.context().newPage();
    const pasted = await open(second, { name: "pasted.pdf" });
    await pasteButton(second).click();
    await pasteBox(second).getByRole("textbox", { name: "HTML code" }).fill(PASTED);
    await second.waitForTimeout(300);
    expect(pasted.calls.wakes, "typing in the box sends nothing").toEqual([]);
    await second.keyboard.press("Control+Enter");
    await expect(flow(second)).toHaveAttribute("data-state", "ready");
    await expect.poll(() => pasted.calls.wakes.length).toBe(1);
    expect(pasted.calls.wakes[0]).toEqual({ method: "POST", body: null, key: "", postsBefore: 0 });
    expect(pasted.calls.post).toBe(0);
    await second.close();
  });

  test("AC-1855: Paste HTML opens a text box; the code pasted there becomes pasted.html in the flow and is the job's one file", async ({ page }) => {
    const job = await open(page, { name: "pasted.pdf" });
    // Keyboard: the button opens the dialog on the text box; Escape closes it and focus is back on the button.
    await pasteButton(page).focus();
    await page.keyboard.press("Enter");
    const box = pasteBox(page).getByRole("textbox", { name: "HTML code" });
    await expect(box).toBeFocused();
    await expect(pasteBox(page)).toContainText("Added as pasted.html. Your code is not sent until you select Convert to PDF.");
    await page.keyboard.press("Escape");
    await expect(pasteBox(page)).toBeHidden();
    await expect(pasteButton(page)).toBeFocused();
    await expect(flow(page)).toHaveAttribute("data-state", "empty");

    await pasteButton(page).click();
    await box.fill(PASTED);
    // Enter is a new line in the box; Ctrl+Enter adds, as the Add HTML button does.
    await page.keyboard.press("Enter");
    await expect(pasteBox(page)).toBeVisible();
    await page.keyboard.press("Control+Enter");
    await expect(pasteBox(page)).toBeHidden();
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await expect(page.getByTestId("file-card")).toHaveCount(1);
    await expect(page.getByTestId("file-card")).toContainText("pasted.html");
    await expect(page.getByTestId("file-sheet")).toContainText("HTML");
    await expect(primary(page)).toHaveText("Convert to PDF");
    // Focus did not fall to the page: it is on a control of the loaded tool.
    expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
    expect(job.calls.post, "nothing is sent before Convert").toBe(0);

    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    // The same path as a picked file: one file, its size the code's bytes plus the new line typed, one upload.
    expect(job.calls.created).toMatchObject({ tool: "html-to-pdf", options: DEFAULTS, files: [{ name: "pasted.html", size: Buffer.byteLength(PASTED) + 1, type: "text/html" }] });
    expect((job.calls.created as { files: unknown[] }).files).toHaveLength(1);
    expect([job.calls.post, job.calls.put, job.calls.start, job.calls.del]).toEqual([1, 1, 1, 0]);
    await expect(page.getByTestId("result-name")).toHaveText("pasted.pdf");
    expect((await downloadResult(page)).name).toBe("pasted.pdf");
  });

  test("AC-1856: an empty box adds nothing, and pasted code over 10 MB is refused like a file that large", async ({ page }) => {
    const job = await open(page);
    await pasteButton(page).click();
    const box = pasteBox(page).getByRole("textbox", { name: "HTML code" });
    await pasteBox(page).getByRole("button", { name: "Add HTML" }).click();
    await expect(pasteBox(page)).toContainText("Paste or type some HTML first.");
    await expect(box).toHaveAttribute("aria-invalid", "true");
    await expect(box).toBeFocused();
    // Spaces and new lines are still an empty box.
    await box.fill("  \n\n ");
    await pasteBox(page).getByRole("button", { name: "Add HTML" }).click();
    await expect(pasteBox(page)).toBeVisible();
    await expectNoSeriousAxeViolations(page, "paste dialog");
    await pasteBox(page).getByRole("button", { name: "Cancel" }).click();
    await expect(pasteBox(page)).toBeHidden();
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    await expect(page.getByTestId("file-card")).toHaveCount(0);
    await expect(notice(page)).toHaveCount(0);

    // One byte over the limit: the box's value is set as a paste would set it (typing 10 MB is not a test of ours).
    await pasteButton(page).click();
    await box.evaluate((el, bytes) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, "<p>" + "x".repeat(bytes - 3));
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, 10 * 1024 * 1024 + 1);
    await pasteBox(page).getByRole("button", { name: "Add HTML" }).click();
    await expect(notice(page)).toContainText("pasted.html is larger than 10 MB, the limit for this tool.");
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    expect([job.calls.post, job.calls.put]).toEqual([0, 0]);
    // The code that was turned away is still in the box, to cut down and add again.
    await pasteButton(page).click();
    expect(await box.evaluate((el: HTMLTextAreaElement) => el.value.length)).toBe(10 * 1024 * 1024 + 1);
    await box.fill(PASTED);
    await pasteBox(page).getByRole("button", { name: "Add HTML" }).click();
    await expect(page.getByTestId("file-card")).toContainText("pasted.html");
  });

  test("AC-1857: styles, pages and a custom margin are sent as chosen and remembered; the millimetre field shows only with Custom and keeps to 0 to 50", async ({ page }, info) => {
    const wide = isDesktop(info.project.name);
    const job = await open(page);
    await pickPage(page);
    const mm = page.locator("#h2p-marginMm");
    await inOptions(page, async () => {
      await expect(mm).toHaveCount(0);
      await page.locator("#h2p-margin").selectOption({ label: "Custom" });
      await expect(mm).toHaveValue("10");
      await expect(mm).toHaveAccessibleName("Margin in millimetres");
      await expect(page.getByTestId("h2p-range")).toHaveText("A whole number from 0 to 50");
      // Past 50: marked, and Convert waits with the reason; nothing but digits is taken.
      await mm.fill("75");
      await expect(mm).toHaveAttribute("aria-invalid", "true");
      await mm.fill("7.5");
      await expect(mm).toHaveValue("75");
      await mm.fill("-7");
      await expect(mm).toHaveValue("75");
    });
    await expect(primary(page)).toBeDisabled();
    await expect(page.getByTestId("dock-status")).toHaveText("Margin from 0 to 50 mm");
    await inOptions(page, async () => {
      await mm.fill("");
      await expect(mm).toHaveAttribute("aria-invalid", "true");
      await mm.fill("07");
      await expect(mm).toHaveValue("7");
      await expect(mm).not.toHaveAttribute("aria-invalid", "true");
      await page.locator("#h2p-styles").selectOption({ label: "Screen" });
      await page.locator("#h2p-pages").selectOption({ label: "One long page" });
    });
    // From 1280 px the row shows the same margin and its millimetres.
    if (wide) await expect(page.locator("#h2p-row-marginMm")).toHaveValue("7");
    expect(job.calls.post).toBe(0);
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    const chosen = { size: "a4", orientation: "portrait", margin: "custom", marginMm: "7", styles: "screen", pages: "long" };
    expect(job.calls.created).toMatchObject({ options: chosen });

    // A new visit starts from the same choices; back on a named margin the field is gone again.
    const again = await open(page);
    await pickPage(page);
    await inOptions(page, async () => {
      await expect(mm).toHaveValue("7");
      await expect(page.locator("#h2p-styles")).toHaveValue("screen");
      await expect(page.locator("#h2p-pages")).toHaveValue("long");
    });
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(again.calls.created).toMatchObject({ options: chosen });

    const third = await open(page);
    await pickPage(page);
    await inOptions(page, async () => {
      await page.locator("#h2p-margin").selectOption({ label: "Large margin" });
      await expect(mm).toHaveCount(0);
    });
    if (wide) await expect(page.locator("#h2p-row-marginMm")).toHaveCount(0);
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(third.calls.created).toMatchObject({ options: { ...chosen, margin: "large" } });
  });

  // Left from the standards pass on the shared flow (docs/evals/f14-html-to-pdf.md), seen on this tool at both widths.
  test("the pill's second line is never cut mid-word, and a Cancelled notice is gone once the next run starts", async ({ page }) => {
    const job = await open(page, { queue: [1], eta: 20, hold: "queue" });
    await pickPage(page);
    await primary(page).click();
    await expect(page.getByTestId("queue-position")).toHaveText("#1");
    const pill = page.getByTestId("processing");
    // The whole line is in the page; a slot too narrow for it draws the estimate alone.
    await expect(pill).toContainText("About 20 sec. Keep this tab open.");
    const line = await pill.locator(".ip-pill__second").evaluate((el) => {
      const short = getComputedStyle(el, "::before").content;
      return { cut: el.scrollWidth > el.clientWidth, short, whole: getComputedStyle(el).fontSize !== "0px", room: el.parentElement!.clientWidth };
    });
    expect(line.cut, JSON.stringify(line)).toBe(false);
    if (line.whole) expect(line.short).toBe("none");
    else expect(line.short).toContain("About 20 sec.");
    expect(line.whole, `a ${line.room} px slot`).toBe(line.room > 196);

    await pill.getByRole("button", { name: "Cancel" }).click();
    const cancelled = notice(page).filter({ hasText: "Cancelled. Your upload was deleted." });
    await expect(cancelled).toHaveCount(1);
    await primary(page).click();
    await expect(page.getByTestId("queue-position")).toBeVisible();
    await expect(cancelled).toHaveCount(0);
    job.release();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    await expect(notice(page)).toHaveCount(0);
  });

  test("after a failure the same file would repeat, one Replace file button shows, and it replaces the file", async ({ page }) => {
    const message = "This file couldn't be read as a web page. Check that it opens in your browser, then try again.";
    const job = await open(page, { queue: [1], fail: message, failCode: "unreadable" });
    await pickPage(page);
    const replace = page.getByRole("button", { name: "Replace file" });
    await expect(replace).toHaveCount(1);
    const at = await replace.boundingBox();
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "error");
    await expect(notice(page)).toContainText(message);
    // The slot's main button is the one left; the toolbar's picker keeps its place, out of sight.
    await expect(replace).toHaveCount(1);
    await expect(replace).toBeFocused();
    await expect(page.getByTestId("process-error").getByRole("button")).toHaveText("Replace file");
    const chooser = page.waitForEvent("filechooser");
    await replace.click();
    await (await chooser).setFiles({ name: "other.html", mimeType: "text/html", buffer: Buffer.from("<p>x</p>") });
    await expect(page.getByTestId("file-card")).toContainText("other.html");
    await expect(page.getByTestId("file-card")).toHaveCount(1);
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    // Back at rest the toolbar's picker is where it was.
    await expect(replace).toHaveCount(1);
    expect(await replace.boundingBox()).toEqual(at);
    expect(job.calls.post).toBe(1);
  });
});
