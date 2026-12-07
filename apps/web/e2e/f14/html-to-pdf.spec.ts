/**
 * F14 HTML to PDF (docs/specs/f14-html-to-pdf.md, AC-1850…1853): the page against a mocked job API
 * (`e2e/support/jobs.ts`). The flow, the queue, Cancel, the gate and the one-document rules are the
 * shared parts Word to PDF's spec walks through (word-to-pdf.spec.ts); here is what this tool adds:
 * its file, its words and its three options. Nothing reaches a real worker: AC-1854 is the staging check.
 * AC-1855…1857 (key checks run 1, G-2 and G-3): pasted code as the file, and the options added then
 * (a custom margin, print or screen styles, one long page).
 * AC-1879…1883 (spec §3.5): a web address as the source, through the same shared dialog, with no upload.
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
/** The security page names the second service, the one that loads a web address, and what it can reach. */
async function expectSecurityPageNamesTheRenderer(page: Page) {
  const security = await (await page.request.get("/security")).text();
  expect(security).toContain("can also load a public web address you give it");
  expect(security).toContain("can reach");
}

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
    await expectSecurityPageNamesTheRenderer(page);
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

/** Spec §3.4 and §3.5: the words, as the page says them. */
const WORDS = {
  hint: "Our server loads the page, so it must be public. Pages behind a sign-in won't work.",
  privacy: "The address is sent when you select Convert to PDF and deleted when your PDF is ready.",
  empty: "Type or paste a web address first.",
  invalid: "That isn't a web address. Try one like https://example.com/page.",
  refused: "Only public web pages can be converted, not private networks or this site.",
  unreachable: "We couldn't load a web page from that address. Check that it opens in your browser without signing in, or change the address.",
  timeout: "This page took too long to load and convert. Try again in a moment.",
  tooLarge: "This page is too large to convert: it loads more than 60 MB or makes a PDF over 50 MB.",
};
const ADDRESS = "https://www.example.com/docs/pricing?x=1";
const RENDER_WAKE = { method: "POST", body: JSON.stringify({ target: "render" }), key: "", postsBefore: 0 };
const addressButton = (page: Page) => page.getByRole("button", { name: "Web address" });
const addressBox = (page: Page) => page.getByRole("dialog", { name: "Web address" });
const addressField = (page: Page) => addressBox(page).getByRole("textbox", { name: "Web address" });

/** The address typed into the dialog and added: the tool is loaded with its one tile. */
async function addAddress(page: Page, text = ADDRESS) {
  await addressButton(page).click();
  await addressField(page).fill(text);
  await addressBox(page).getByRole("button", { name: "Add address" }).click();
  await expect(addressBox(page)).toBeHidden();
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
}

test.describe("HTML to PDF: a web address as the source", () => {
  test("AC-1879: Web address opens the shared dialog with a one-line field; a good address becomes a tile named after the site, and nothing is sent before Convert", async ({ page }) => {
    const job = await open(page, { name: "example.com-pricing.pdf" });
    // The third way in, beside the picker and Paste HTML, on the empty card.
    await expect(page.getByTestId("drop-card").getByRole("button")).toHaveText(["Choose HTML file", "Paste HTML", "Web address"]);
    await expect(page.getByTestId("limits")).toContainText("One HTML file, up to 10 MB, or a public web address");
    await page.waitForLoadState("networkidle");
    expect(job.calls.wakes).toEqual([]);

    // Keyboard: the button opens the dialog on its one line; Escape closes it and focus is back on the button.
    await addressButton(page).focus();
    await page.keyboard.press("Enter");
    const field = addressField(page);
    await expect(field).toBeFocused();
    expect(await field.evaluate((el) => [el.tagName, el.getAttribute("type"), el.getAttribute("inputmode"), el.getAttribute("autocomplete"), el.getAttribute("spellcheck")])).toEqual(["INPUT", "url", "url", "off", "false"]);
    await expect(addressBox(page).getByRole("textbox")).toHaveCount(1);
    await expect(addressBox(page)).toContainText(WORDS.hint);
    await expect(addressBox(page)).toContainText(WORDS.privacy);
    // The field is read with the hint and with where the address goes.
    await expect(field).toHaveAccessibleDescription(`${WORDS.hint} ${WORDS.privacy}`);
    // Opening the dialog starts the service that loads a page. Nothing of the visitor's goes with it: no address is typed yet.
    await expect.poll(() => job.calls.wakes).toEqual([RENDER_WAKE]);
    await page.keyboard.press("Escape");
    await expect(addressBox(page)).toBeHidden();
    await expect(addressButton(page)).toBeFocused();
    await expect(flow(page)).toHaveAttribute("data-state", "empty");

    // An address typed without a scheme gets https://. Enter adds it, as the Add address button does.
    await addressButton(page).click();
    await field.fill("  www.example.com/docs/pricing?x=1 ");
    await page.waitForTimeout(300);
    expect(job.calls.wakes, "typing an address sends nothing").toEqual([RENDER_WAKE]);
    await page.keyboard.press("Enter");
    await expect(addressBox(page)).toBeHidden();
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await expect(page.getByTestId("file-card")).toHaveCount(1);
    await expect(page.getByTestId("file-card")).toContainText("example.com-pricing");
    await expect(page.getByTestId("page-tile")).toHaveCount(0);
    await expect(primary(page)).toHaveText("Convert to PDF");
    // Focus did not fall to the page: it is on a control of the loaded tool.
    expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
    await expectNoSeriousAxeViolations(page, "address added");
    // The tool waits for Convert: the worker is woken as for a file, and no job call carries the address before the press.
    await expect.poll(() => job.calls.wakes.length).toBe(2);
    expect(job.calls.wakes[1]).toEqual({ method: "POST", body: null, key: "", postsBefore: 0 });
    await page.waitForTimeout(500);
    expect([job.calls.post, job.calls.put, job.calls.keys.length], "nothing is sent before Convert").toEqual([0, 0, 0]);
  });

  test("AC-1880: Convert creates the job with the address and the options and uploads nothing; the result is named after the site", async ({ page }) => {
    let letCreate = () => {};
    const job = await open(page, { name: "example.com-pricing.pdf", holdCreate: new Promise<void>((r) => (letCreate = r)) });
    const sent: string[] = [];
    page.on("request", (r) => sent.push(r.url()));
    await addAddress(page);
    await primary(page).click();
    // While the job is being made the pill says the tool's own verb: there is no upload to count.
    const pill = page.getByTestId("processing");
    await expect(pill).toContainText("Converting…");
    await expect(pill).not.toContainText("Uploading");
    letCreate();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    // Exactly the tool, the options and the address: no `files` beside it, and no name of the page's making.
    expect(job.calls.created).toEqual({ tool: "html-to-pdf", options: expect.objectContaining(DEFAULTS), address: ADDRESS });
    expect([job.calls.post, job.calls.put, job.calls.start, job.calls.del]).toEqual([1, 0, 1, 0]);
    // The address travels in that one body: it is in no URL the page asked for.
    expect(sent.filter((url) => url.includes("example.com"))).toEqual([]);
    await expect(page.getByTestId("result-name")).toHaveText("example.com-pricing.pdf");
    expect((await downloadResult(page)).name).toBe("example.com-pricing.pdf");
  });

  test("AC-1880: the chosen options go with an address as with a file", async ({ page }, info) => {
    const wide = isDesktop(info.project.name);
    const job = await open(page, { name: "example.com.pdf" });
    await addAddress(page, "example.com");
    await expect(page.getByTestId("file-card")).toContainText("example.com");
    await choose(page, wide, "size", "Letter");
    await choose(page, wide, "orientation", "Landscape");
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(job.calls.created).toMatchObject({ tool: "html-to-pdf", options: { size: "letter", orientation: "landscape" }, address: "https://example.com/" });
    expect(job.calls.put).toBe(0);
    await expect(page.getByTestId("result-name")).toHaveText("example.com.pdf");
  });

  test("AC-1881: an empty field, text that is no address and a refused address say why in the dialog and add nothing; Cancel keeps the text", async ({ page }) => {
    const job = await open(page);
    await addressButton(page).click();
    const box = addressBox(page);
    const field = addressField(page);
    const add = box.getByRole("button", { name: "Add address" });
    const problem = box.getByRole("alert");
    await expect(problem).toHaveCount(0);

    await add.click();
    await expect(problem).toHaveText(WORDS.empty);
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toBeFocused();
    await expect(field).toHaveAccessibleDescription(`${WORDS.empty} ${WORDS.privacy}`);
    // Spaces are still an empty field.
    await field.fill("   ");
    await expect(problem).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(problem).toHaveText(WORDS.empty);

    for (const text of ["not an address", "javascript:alert(1)", "file:///etc/passwd", "example"]) {
      await field.fill(text);
      // Typing takes the reason away until the next try.
      await expect(problem, text).toHaveCount(0);
      await expect(field).not.toHaveAttribute("aria-invalid", "true");
      await add.click();
      await expect(problem, text).toHaveText(WORDS.invalid);
    }
    await expectNoSeriousAxeViolations(page, "address dialog, not an address");

    for (const text of ["http://169.254.169.254/computeMetadata/v1/", "http://127.0.0.1:3000/", "localhost", "http://2130706433/", "https://printer.local/status", "https://user:secret@example.com/", "https://example.com:8443/", "http://[::1]/"]) {
      await field.fill(text);
      await page.keyboard.press("Enter");
      await expect(problem, text).toHaveText(WORDS.refused);
      await expect(field).toHaveAttribute("aria-invalid", "true");
      await expect(box).toBeVisible();
    }
    // This site's own pages are refused too.
    await field.fill(page.url());
    await add.click();
    await expect(problem).toHaveText(WORDS.refused);

    // Cancel keeps what was typed for the next opening, and says nothing about it until the next try.
    await field.fill("https://printer.local/status");
    await add.click();
    await box.getByRole("button", { name: "Cancel" }).click();
    await expect(box).toBeHidden();
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    await expect(page.getByTestId("file-card")).toHaveCount(0);
    await expect(notice(page)).toHaveCount(0);
    await addressButton(page).click();
    await expect(field).toHaveValue("https://printer.local/status");
    await expect(problem).toHaveCount(0);
    await expect(box).toContainText(WORDS.hint);
    // Code typed into the other dialog is its own: each source keeps its own text.
    await page.keyboard.press("Escape");
    await pasteButton(page).click();
    await expect(pasteBox(page).getByRole("textbox", { name: "HTML code" })).toHaveValue("");
    await page.keyboard.press("Escape");
    expect([job.calls.post, job.calls.put, job.calls.keys.length], "a refused address is no job").toEqual([0, 0, 0]);
  });

  test("AC-1882: an address the job API refuses shows its words with Change address, which opens the dialog on that address; the new address takes its place", async ({ page }) => {
    const job = await open(page, { refuse: { status: 400, body: { code: "address", message: WORDS.refused } } });
    await addAddress(page, "https://intranet.example.com/wiki");
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "error");
    await expect(notice(page)).toContainText(WORDS.refused);
    const change = page.getByTestId("process-error").getByRole("button");
    await expect(change).toHaveText("Change address");
    await expect(change).toBeFocused();
    await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
    expect([job.calls.post, job.calls.put, job.calls.start]).toEqual([1, 0, 0]);

    // The dialog, with the address still in it. Cancel leaves the failure as it was, focus back on the button.
    await change.click();
    const field = addressField(page);
    await expect(field).toHaveValue("https://intranet.example.com/wiki");
    await expect(field).toBeFocused();
    await expect(addressBox(page)).toContainText(WORDS.hint);
    await page.keyboard.press("Escape");
    await expect(addressBox(page)).toBeHidden();
    await expect(flow(page)).toHaveAttribute("data-state", "error");
    await expect(change).toBeFocused();

    // An address that is none is still told so here; a good one takes the failed one's place without a question.
    await change.click();
    await expect(field).toHaveValue("https://intranet.example.com/wiki");
    await field.fill("nope");
    await page.keyboard.press("Enter");
    await expect(addressBox(page).getByRole("alert")).toHaveText(WORDS.invalid);
    await field.fill("https://example.org/open/page.html");
    await page.keyboard.press("Enter");
    await expect(addressBox(page)).toBeHidden();
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(page.getByTestId("file-card")).toHaveCount(1);
    await expect(page.getByTestId("file-card")).toContainText("example.org-page");
    await expect(page.getByTestId("file-card")).not.toContainText("intranet");
    await expect(primary(page)).toHaveText("Convert to PDF");
    // The button that opened the dialog went with the failure: focus is on a control of the loaded tool, not lost to the page.
    expect(await page.evaluate(() => !!document.activeElement?.closest("[data-testid=tool-flow] button, [data-testid=tool-flow] label, [data-testid=tool-flow] input"))).toBe(true);
    expect(job.calls.post, "the new address waits for Convert").toBe(1);
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "error");
    expect(job.calls.created).toEqual({ tool: "html-to-pdf", options: expect.objectContaining(DEFAULTS), address: "https://example.org/open/page.html" });

    // A second failure, on another address: its button opens the dialog at the first press, on the address that failed now.
    await expect(change).toHaveText("Change address");
    await change.click();
    await expect(addressBox(page)).toBeVisible();
    await expect(field).toHaveValue("https://example.org/open/page.html");
    await expect(field).toBeFocused();
    await expect(page.locator("dialog[open]")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(addressBox(page)).toBeHidden();
    await expect(change).toBeFocused();
  });

  for (const [code, message] of [
    ["blocked", WORDS.refused],
    ["unreachable", WORDS.unreachable],
    ["too-large", WORDS.tooLarge],
  ] as const) {
    test(`AC-1882: a job that failed as ${code} shows its words with Change address`, async ({ page }) => {
      const job = await open(page, { queue: [1], fail: message, failCode: code });
      await addAddress(page);
      await primary(page).click();
      await expect(flow(page)).toHaveAttribute("data-state", "error");
      await expect(notice(page)).toContainText(message);
      const change = page.getByTestId("process-error").getByRole("button");
      await expect(change).toHaveText("Change address");
      await expectNoSeriousAxeViolations(page, `failed: ${code}`);
      await change.click();
      await expect(addressField(page)).toHaveValue(ADDRESS);
      // The same address again is the visitor's choice to make: it is sent as a new job.
      await page.keyboard.press("Enter");
      await expect(flow(page)).toHaveAttribute("data-state", "ready");
      await expect(page.getByTestId("file-card")).toHaveCount(1);
      await primary(page).click();
      await expect(flow(page)).toHaveAttribute("data-state", "error");
      expect([job.calls.post, job.calls.put]).toEqual([2, 0]);

      // The second failure's button, pressed once: the dialog again, and an address typed there is the one a third failure opens on.
      await change.click();
      await expect(addressBox(page)).toBeVisible();
      await expect(addressField(page)).toHaveValue(ADDRESS);
      await addressField(page).fill("https://example.org/other");
      await page.keyboard.press("Enter");
      await expect(flow(page)).toHaveAttribute("data-state", "ready");
      await primary(page).click();
      await expect(flow(page)).toHaveAttribute("data-state", "error");
      await change.click();
      await expect(addressBox(page)).toBeVisible();
      await expect(addressField(page)).toHaveValue("https://example.org/other");
      await expect(page.locator("dialog[open]")).toHaveCount(1);
    });
  }

  for (const [code, message] of [
    ["timeout", WORDS.timeout],
    ["internal", "Something went wrong on our side. Please try again."],
  ] as const) {
    test(`AC-1882: a job that failed as ${code} shows its words with Try again, which sends the same address again`, async ({ page }) => {
      const job = await open(page, { queue: [1], fail: message, failCode: code });
      await addAddress(page);
      await primary(page).click();
      await expect(flow(page)).toHaveAttribute("data-state", "error");
      await expect(notice(page)).toContainText(message);
      const again = page.getByTestId("process-error").getByRole("button");
      await expect(again).toHaveText("Try again");
      await expect(page.getByRole("button", { name: "Change address" })).toHaveCount(0);
      await again.click();
      await expect(flow(page)).toHaveAttribute("data-state", "error");
      expect([job.calls.post, job.calls.put]).toEqual([2, 0]);
      expect(job.calls.created).toMatchObject({ address: ADDRESS });
      await expect(page.locator("dialog[open]")).toHaveCount(0);
    });
  }

  test("AC-1882: Cancel on an address job deletes it; Remove takes the address out and the three ways in are back", async ({ page }) => {
    const job = await open(page, { queue: [1], hold: "queue" });
    await addAddress(page);
    await primary(page).click();
    await expect(page.getByTestId("queue-position")).toHaveText("#1");
    await page.getByTestId("processing").getByRole("button", { name: "Cancel" }).click();
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await expect.poll(() => job.calls.del).toBe(1);
    // The job is deleted, and the address with it. Nothing was uploaded, so the words speak of the address and of no upload.
    await expect(notice(page)).toHaveText(/Cancelled\. The address was deleted\./);
    await expect(notice(page)).not.toContainText("upload");
    expect(job.calls.put).toBe(0);
    await expect(page.getByTestId("file-card")).toContainText("example.com-pricing");
    await page.getByTestId("file-card").getByRole("button", { name: /Remove/ }).click();
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    await expect(page.getByTestId("drop-card").getByRole("button")).toHaveText(["Choose HTML file", "Paste HTML", "Web address"]);
    // A new start: the field is empty again.
    await addressButton(page).click();
    await expect(addressField(page)).toHaveValue("");
  });

  test("AC-1882: the page says where an address goes, what runs and what is kept, and never that nothing is sent", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("limits")).toContainText("or a public web address");
    const guide = page.getByTestId("tool-guide");
    for (const words of [
      "This tool sends the address to our server, which loads the page from there.",
      "The site sees our server, not you",
      "A page behind a sign-in comes back as its sign-in page",
      "The address is deleted when your PDF is ready and the PDF within 2 hours.",
      "On a web address, yes. Most pages are drawn by their scripts, so they run",
      "In a file or pasted code, no.",
      "Convert only pages you have the right to save.",
      "a user agent that ends in BerryPDF/1",
    ])
      await expect(guide, words).toContainText(words);
    await expect(page).toHaveTitle("HTML to PDF: Convert a Web Page or HTML File Free | BerryPDF");
    expect(await page.locator('meta[name="description"]').getAttribute("content")).toContain("Convert a web page or an HTML file to PDF");
    await expectSecurityPageNamesTheRenderer(page);
    const all = (await page.locator("main").innerText()).toLowerCase();
    for (const lie of ["nothing is uploaded", "never uploaded", "stay on this device", "stays on this device", "never leave your device"]) expect(all, lie).not.toContain(lie);
  });

  test("AC-1879: the dialog fits the screen, its field as wide as its words, and keeps its height when the reason shows", async ({ page }) => {
    await open(page);
    await addressButton(page).click();
    const box = addressBox(page);
    await expect(addressField(page)).toBeFocused();
    await box.evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)));
    const view = page.viewportSize()!;
    const before = (await box.boundingBox())!;
    expect(before.x, "inside the screen").toBeGreaterThanOrEqual(0);
    expect(before.x + before.width).toBeLessThanOrEqual(view.width);
    expect(before.y).toBeGreaterThanOrEqual(0);
    expect(before.y + before.height).toBeLessThanOrEqual(view.height);
    expect(await box.evaluate((d) => d.scrollWidth <= d.clientWidth), "nothing is cut sideways").toBe(true);
    for (const text of ["", "nope", "http://10.0.0.1/"]) {
      await addressField(page).fill(text);
      await box.getByRole("button", { name: "Add address" }).click();
      await expect(box.getByRole("alert")).toBeVisible();
      const after = (await box.boundingBox())!;
      expect([after.y, after.height], `the dialog does not jump for "${text}"`).toEqual([before.y, before.height]);
    }
    // A long address stays on its one line and scrolls inside the field.
    await addressField(page).fill(`https://example.com/${"a-long-path/".repeat(40)}`);
    expect(await box.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
    expect(((await box.boundingBox())!).height).toBe(before.height);
  });

  test("AC-1883: the dialog's part is asked for only at the first press of either button, once for both", async ({ page }) => {
    // Each script the page loads that holds the address dialog's words.
    const withDialog: string[] = [];
    const reading: Promise<void>[] = [];
    page.on("response", (r) => {
      if (!/\/_next\/static\/.*\.js(\?|$)/.test(r.url())) return;
      reading.push(
        r.text().then(
          (text) => void (text.includes("Pages behind a sign-in") && withDialog.push(r.url())),
          () => undefined,
        ),
      );
    });
    const loaded = async () => {
      await page.waitForLoadState("networkidle");
      await Promise.all(reading);
      return withDialog.length;
    };
    await open(page);
    expect(await page.content(), "not in the page as served").not.toContain("Pages behind a sign-in");
    // Pointing at a button, or tabbing to it, fetches nothing of the dialog.
    await addressButton(page).hover();
    await pasteButton(page).focus();
    expect(await loaded(), "before any press").toBe(0);

    await pasteButton(page).click();
    await expect(pasteBox(page).getByRole("textbox", { name: "HTML code" })).toBeFocused();
    expect(await loaded(), "the first press loads it").toBe(1);
    await page.keyboard.press("Escape");
    await addressButton(page).click();
    await expect(addressField(page)).toBeFocused();
    await expect(addressBox(page)).toContainText(WORDS.hint);
    expect(await loaded(), "the other button uses the same part").toBe(1);
  });

  test("an internet shortcut picked or dropped from a desktop is no address: it is turned away as a wrong type, nothing is sent, and the dialog's own file still gets in", async ({ page }) => {
    const job = await open(page, { name: "example.com-a.pdf" });
    const wrong = (name: string) => `${name} isn't an HTML file, so it was skipped. This tool accepts .html and .htm files.`;
    // Whatever type the browser gives it: only a file the address dialog made stands for an address.
    for (const [name, mimeType] of [
      ["Example site.url", ""],
      ["ROUTER.URL", "application/x-mswinurl"],
      ["typed.url", "text/uri-list"],
    ]) {
      await page.getByTestId("file-input").setInputFiles({ name, mimeType, buffer: Buffer.from("[InternetShortcut]\r\nURL=http://192.168.1.1/\r\nIconIndex=0\r\n") });
      await expect(notice(page).filter({ hasText: wrong(name) })).toHaveCount(1);
      await expect(flow(page)).toHaveAttribute("data-state", "empty");
      await expect(page.getByTestId("file-card")).toHaveCount(0);
    }
    // The same for one that is dropped.
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(["[InternetShortcut]\r\nURL=https://example.com/a\r\n"], "dropped.url", { type: "" }));
      for (const event of ["dragenter", "dragover", "drop"]) document.body.dispatchEvent(new DragEvent(event, { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
    await expect(notice(page).filter({ hasText: wrong("dropped.url") })).toHaveCount(1);
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    // Nothing went anywhere: no job, no upload, no browser key. (Here the job client's part was there to take each
    // file out; the next test holds it back and presses Convert.)
    expect([job.calls.post, job.calls.put, job.calls.keys.length]).toEqual([0, 0, 0]);
    await expect(page.locator("dialog[open]")).toHaveCount(0);

    // The dialog's own `.url` file is taken as before, and is sent as its address.
    await addAddress(page, "example.com/a");
    await expect(page.getByTestId("file-card")).toContainText("example.com-a");
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(job.calls.created).toEqual({ tool: "html-to-pdf", options: expect.objectContaining(DEFAULTS), address: "https://example.com/a" });
    expect(job.calls.put).toBe(0);
  });

  test("a `.url` shortcut is never sent in any ordering: with the job client's part held back, Convert makes no call and says it is the wrong type", async ({ page }) => {
    // The part that takes such a file out (and that sends jobs) is held until the test lets it go.
    let letGo!: () => void;
    const held = new Promise<void>((done) => (letGo = done));
    let holding = 0;
    await page.route(/\/_next\/static\/chunks\/.*\.js(\?|$)/, async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      if (body.includes("Cancelled. The address was deleted.")) {
        holding++;
        await held;
      }
      await route.fulfill({ response, body });
    });
    const job = await open(page);
    const name = "Example site.url";
    await page.getByTestId("file-input").setInputFiles({ name, mimeType: "", buffer: Buffer.from("[InternetShortcut]\r\nURL=http://192.168.1.1/\r\n") });
    // Nothing has turned it away yet: it is in, and Convert can be pressed.
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await expect.poll(() => holding).toBeGreaterThan(0);
    await primary(page).click();
    await page.waitForTimeout(300);
    expect([job.calls.post, job.calls.put, job.calls.keys.length], "nothing while the part is held").toEqual([0, 0, 0]);
    letGo();
    // The run refuses it as a failed run does: the wrong-type words, once, the file still there with Replace file.
    await expect(flow(page)).toHaveAttribute("data-state", "error");
    await expect(notice(page).filter({ hasText: `${name} isn't an HTML file, so it was skipped. This tool accepts .html and .htm files.` })).toHaveCount(1);
    await expect(page.getByTestId("process-error").getByRole("button")).toHaveText("Replace file");
    await expect(page.getByTestId("file-card")).toContainText(name);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(300);
    await expect(page.getByTestId("file-card"), "not taken out from under the failure").toHaveCount(1);
    expect([job.calls.post, job.calls.put, job.calls.keys.length], "and nothing after").toEqual([0, 0, 0]);
    expect(job.calls.wakes, "nobody is woken for it").toEqual([]);
    // The page is usable: Start over, and the dialog's own address goes in and is sent.
    await notice(page).getByRole("button", { name: "Start over" }).click();
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    await addAddress(page, "example.com/a");
    await primary(page).click();
    await expect.poll(() => job.calls.post).toBe(1);
    expect(job.calls.created).toMatchObject({ address: "https://example.com/a" });
  });
});
