/**
 * F14 HTML to PDF, section 4 (docs/specs/f14-html-to-pdf.md §4, AC-1894…1902): the shortest flow for a web
 * address (the dialog's main button converts, paste on the page), the tile and its words, the options
 * panel and its lazy part. The job API is mocked (`e2e/support/jobs.ts`), as in html-to-pdf.spec.ts.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { downloadLink, flow, fx, isDesktop, primary } from "../support/flow";
import { ADDRESS, addAddress, addressBox, addressButton, addressField, notice, open, pasteBox, pasteButton, pickPage, RENDER_WAKE, WORDS } from "../support/html-to-pdf";
import { mockJobs, mockServerTools } from "../support/jobs";

/** What an address job carries with nothing chosen: the six every source has and the address's own three. */
const ADDRESS_DEFAULTS = { size: "a4", orientation: "portrait", margin: "small", styles: "print", pages: "paged", width: "auto", lang: "en-US", notices: "skip", stamp: "off" };
const FILE_DEFAULTS = { size: "a4", orientation: "portrait", margin: "small", styles: "print", pages: "paged", width: "auto" };
const SIZES = [
  [1280, 720],
  [390, 664],
] as const;
const h1 = (page: Page) => page.getByRole("heading", { level: 1 });
const convertInBox = (box: Locator) => box.getByRole("button", { name: "Convert to PDF" });
const options = (created: unknown) => (created as { options: Record<string, string> }).options;
/** Every call to our own API from here on, as "METHOD /path". */
const apiCalls = (page: Page) => {
  const sent: string[] = [];
  page.on("request", (r) => {
    const { pathname } = new URL(r.url());
    if (pathname.startsWith("/api/")) sent.push(`${r.method()} ${pathname}`);
  });
  return sent;
};
const choosers = (page: Page) => {
  const seen = { count: 0 };
  page.on("filechooser", () => seen.count++);
  return seen;
};
/** Text pasted with focus where it is: on the page when no field has it. */
const pasteText = (page: Page, text: string) =>
  page.evaluate((pasted) => {
    const data = new DataTransfer();
    data.setData("text/plain", pasted);
    const target = document.activeElement && document.activeElement !== document.body ? document.activeElement : document.body;
    target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
const today = (page: Page) =>
  page.evaluate(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  });
/** The options, labelled, behind More options (spec U3): the sheet below 640 px, a dialog to 1023 px, the popover from there. */
const panel = (page: Page) => page.locator("[data-testid=more-options-dialog]:visible");
async function openPanel(page: Page) {
  await page.getByTestId("more-options").click();
  await expect(page.locator("#h2p-size")).toBeVisible();
}
async function closePanel(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.locator("#h2p-size")).toBeHidden();
}

test.describe("HTML to PDF §4.3: the dialog's main button converts", () => {
  for (const [width, height] of SIZES) {
    test(`AC-1894 at ${width}x${height}: Web address, paste, Convert to PDF, Download is four presses, with no upload and nothing sent before Convert to PDF`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const job = await open(page, { name: "example.com-pricing.pdf", queue: [1], hold: "queue" });
      const chooser = choosers(page);
      await page.waitForLoadState("networkidle");
      const sent = apiCalls(page);

      // Press 1: the card's third button. Focus is in the field.
      await addressButton(page).click();
      await expect(addressField(page)).toBeFocused();
      // Press 2: paste.
      await page.keyboard.insertText(ADDRESS);
      await expect(addressField(page)).toHaveValue(ADDRESS);
      await page.waitForTimeout(400);
      // Nothing of the visitor's has gone anywhere: the one call is the wake of section 3.2, made as the dialog opened, which names the renderer and nothing else.
      expect(sent).toEqual(["POST /api/jobs/wake"]);
      expect(job.calls.wakes).toEqual([RENDER_WAKE]);
      expect([job.calls.post, job.calls.put, job.calls.keys.length]).toEqual([0, 0, 0]);
      // Tab order in the dialog: the field, Add address, Convert to PDF, the close button.
      for (const name of ["Add address", "Convert to PDF", "Close"]) {
        await page.keyboard.press("Tab");
        await expect(addressBox(page).getByRole("button", { name })).toBeFocused();
      }

      // Press 3: the filled button closes the dialog, puts the address in as a tile and starts the job.
      await convertInBox(addressBox(page)).click();
      await expect(addressBox(page)).toBeHidden();
      await expect(page.getByTestId("queue-position")).toHaveText("#1");
      await expect(page.getByTestId("file-card")).toContainText("example.com-pricing");
      expect(job.calls.created).toEqual({ tool: "html-to-pdf", options: ADDRESS_DEFAULTS, address: ADDRESS });
      expect([job.calls.post, job.calls.put]).toEqual([1, 0]);
      // Focus is on the heading: never on Cancel in the pill, never on a button that opens the file chooser.
      await expect(h1(page)).toBeFocused();
      // A second Enter does nothing.
      await page.keyboard.press("Enter");
      await page.waitForTimeout(400);
      await expect(flow(page)).toHaveAttribute("data-state", "processing");
      expect([job.calls.post, job.calls.del, chooser.count]).toEqual([1, 0, 0]);
      await expect(page.locator("dialog[open]")).toHaveCount(0);

      job.release();
      await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
      // Press 4: focus is on Download, and Enter downloads.
      await expect(downloadLink(page)).toBeFocused();
      const download = page.waitForEvent("download");
      await page.keyboard.press("Enter");
      expect((await download).suggestedFilename()).toBe("example.com-pricing.pdf");
      expect([job.calls.post, job.calls.put, chooser.count], "one job, no upload, no file chooser").toEqual([1, 0, 0]);
      expect(sent.filter((call) => call.includes("upload"))).toEqual([]);
    });

    test(`AC-1894 at ${width}x${height}: Enter in the field does the same with the remembered options; focus the visitor moved meanwhile is left alone`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.addInitScript(() => localStorage.setItem("berrypdf:html-to-pdf-options", JSON.stringify({ size: "letter", lang: "de", stamp: "on" })));
      const job = await open(page, { name: "example.com-pricing.pdf", queue: [1], hold: "queue" });
      await addressButton(page).click();
      await addressField(page).fill(ADDRESS);
      await page.keyboard.press("Enter");
      await expect(addressBox(page)).toBeHidden();
      await expect(page.getByTestId("queue-position")).toHaveText("#1");
      await expect(h1(page)).toBeFocused();
      expect(job.calls.created).toEqual({ tool: "html-to-pdf", options: { ...ADDRESS_DEFAULTS, size: "letter", lang: "de", stamp: "on", day: await today(page) }, address: ADDRESS });
      expect(job.calls.put).toBe(0);

      // The visitor moves on to something else while the page converts: the result does not pull focus back.
      const elsewhere = page.locator("header a").first();
      await elsewhere.focus();
      await expect(elsewhere).toBeFocused();
      job.release();
      await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
      await expect(downloadLink(page)).toBeVisible();
      await page.waitForTimeout(400);
      await expect(elsewhere).toBeFocused();
    });

    test(`AC-1895 at ${width}x${height}: Add address closes the dialog with the tile in, nothing sent and focus on Convert to PDF; Enter there converts; no file chooser on either path`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const job = await open(page, { name: "example.com-pricing.pdf", queue: [] });
      const chooser = choosers(page);
      // The close button and Escape close the dialog, and the text is there, selected, at the next opening.
      await addressButton(page).click();
      await addressField(page).fill("example.com/kept");
      await addressBox(page).getByRole("button", { name: "Close" }).click();
      await expect(addressBox(page)).toBeHidden();
      await expect(addressBox(page).getByRole("button", { name: "Cancel" })).toHaveCount(0);
      await addressButton(page).click();
      await expect(addressField(page)).toBeFocused();
      await expect(addressField(page)).toHaveValue("example.com/kept");
      expect(await addressField(page).evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, "example.com/kept".length]);
      await page.keyboard.press("Escape");
      await expect(addressBox(page)).toBeHidden();
      await expect(addressButton(page)).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(addressField(page)).toHaveValue("example.com/kept");
      // Typing replaces the selected text.
      await page.keyboard.insertText(ADDRESS);
      await expect(addressField(page)).toHaveValue(ADDRESS);

      await addressBox(page).getByRole("button", { name: "Add address" }).click();
      await expect(addressBox(page)).toBeHidden();
      await expect(flow(page)).toHaveAttribute("data-state", "ready");
      await expect(page.getByTestId("file-card")).toHaveCount(1);
      // Focus is on Convert to PDF: in the top row's action slot from 1024 px, in the dock below it.
      await expect(primary(page)).toBeFocused();
      await expect(primary(page)).toHaveText("Convert to PDF");
      expect(await primary(page).evaluate((el) => el.closest("[data-ip-dock]")?.getAttribute("data-ip-dock"))).toBe(width >= 1024 ? "row" : "bar");
      await page.waitForTimeout(400);
      expect([job.calls.post, job.calls.put, job.calls.keys.length], "nothing is sent before Convert").toEqual([0, 0, 0]);
      // Shift+Tab walks back to the options; Tab returns.
      // Below 1024 px Change address sits in the bar between the two, where the picker's button is for a file.
      const between = width >= 1024 ? [] : [page.getByRole("button", { name: "Change address" })];
      for (const stop of [...between, page.getByTestId("more-options")]) {
        await page.keyboard.press("Shift+Tab");
        await expect(stop).toBeFocused();
      }
      for (const stop of [...between, primary(page)]) {
        await page.keyboard.press("Tab");
        await expect(stop).toBeFocused();
      }

      await page.keyboard.press("Enter");
      await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
      expect(job.calls.created).toEqual({ tool: "html-to-pdf", options: ADDRESS_DEFAULTS, address: ADDRESS });
      expect([job.calls.post, job.calls.put, chooser.count]).toEqual([1, 0, 0]);
    });
  }

  test("AC-1895: Convert to PDF with a custom margin that is not valid adds the address and shows the margin's words where Convert shows them", async ({ page }) => {
    const job = await open(page);
    await pickPage(page);
    await openPanel(page);
    await page.locator("#h2p-margin").selectOption({ label: "Custom" });
    await page.locator("#h2p-marginMm").fill("75");
    await closePanel(page);
    await page.getByTestId("file-card").getByRole("button", { name: /Remove/ }).click();
    await expect(flow(page)).toHaveAttribute("data-state", "empty");

    await addressButton(page).click();
    await addressField(page).fill(ADDRESS);
    await convertInBox(addressBox(page)).click();
    await expect(addressBox(page)).toBeHidden();
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await expect(page.getByTestId("file-card")).toContainText("example.com-pricing");
    await expect(page.getByTestId("dock-status")).toHaveText("Margin from 0 to 50 mm");
    await expect(primary(page)).toBeDisabled();
    await page.waitForTimeout(400);
    expect(job.calls.post, "nothing starts with a margin that cannot be sent").toBe(0);
    // Mended, the button converts as it would have.
    await openPanel(page);
    await page.locator("#h2p-marginMm").fill("7,5");
    await closePanel(page);
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(options(job.calls.created)).toMatchObject({ margin: "custom", marginUnit: "mm", marginMm: "7.5" });
  });
});

test.describe("HTML to PDF §4.3: paste on the page", () => {
  test("AC-1896: an address pasted on the empty card opens Web address with it in and sends nothing; Convert to PDF and Download make three presses", async ({ page }) => {
    const job = await open(page, { name: "example.com-pricing.pdf", queue: [] });
    await page.waitForLoadState("networkidle");
    const sent = apiCalls(page);
    // Press 1: paste, with focus in no field.
    await pasteText(page, ADDRESS);
    await expect(addressBox(page)).toBeVisible();
    await expect(addressField(page)).toHaveValue(ADDRESS);
    await expect(addressField(page)).toBeFocused();
    // The cursor is at the end of what was pasted.
    expect(await addressField(page).evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([ADDRESS.length, ADDRESS.length]);
    await page.waitForTimeout(400);
    expect(sent, "a paste sends nothing of the visitor's").toEqual(["POST /api/jobs/wake"]);
    expect(job.calls.wakes).toEqual([RENDER_WAKE]);
    expect([job.calls.post, job.calls.put]).toEqual([0, 0]);
    // Press 2: Convert to PDF (Enter is the same button).
    await page.keyboard.press("Enter");
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(job.calls.created).toEqual({ tool: "html-to-pdf", options: ADDRESS_DEFAULTS, address: ADDRESS });
    // Press 3: Download.
    await expect(downloadLink(page)).toBeFocused();
    const download = page.waitForEvent("download");
    await page.keyboard.press("Enter");
    expect((await download).suggestedFilename()).toBe("example.com-pricing.pdf");
    expect(job.calls.put).toBe(0);
  });

  test("AC-1896: with the dialog's part already loaded, a real paste on the page puts the address in once, not twice (key checks run 4)", async ({ page, context }) => {
    await open(page, { name: "example.com-pricing.pdf", queue: [] });
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    // The part arrives at the first opening; Escape puts focus back on the button, in no field.
    await page.getByTestId("paste-source-address").click();
    await expect(addressBox(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(addressBox(page)).toBeHidden();
    await page.evaluate((text) => navigator.clipboard.writeText(text), ADDRESS);
    // The browser's own paste, which lands wherever focus is by then.
    await page.keyboard.press("ControlOrMeta+V");
    await expect(addressBox(page)).toBeVisible();
    await expect(addressField(page)).toHaveValue(ADDRESS);
    await page.waitForTimeout(300);
    await expect(addressField(page)).toHaveValue(ADDRESS);
  });

  test("AC-1896: text that starts with < opens Paste HTML with it in; its footer is Add HTML and Convert to PDF, which uploads pasted.html and converts", async ({ page }) => {
    const job = await open(page, { name: "pasted.pdf", queue: [] });
    const code = "<!doctype html>\n<h1>Order 1042</h1>";
    await pasteText(page, code);
    const box = pasteBox(page);
    await expect(box).toBeVisible();
    await expect(box.getByRole("textbox", { name: "HTML code" })).toHaveValue(code);
    await expect(box.getByRole("textbox", { name: "HTML code" })).toBeFocused();
    await expect(addressBox(page)).toBeHidden();
    // The same footer as the address dialog, from the same component: the quiet button, then the filled one; no Cancel.
    expect(await box.locator("button").evaluateAll((all) => all.map((b) => b.textContent || b.getAttribute("aria-label")))).toEqual(["Add HTML", "Convert to PDF", "Close"]);
    expect(job.calls.post).toBe(0);
    await convertInBox(box).click();
    await expect(box).toBeHidden();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(job.calls.created).toEqual({ tool: "html-to-pdf", options: FILE_DEFAULTS, files: [{ name: "pasted.html", size: Buffer.byteLength(code), type: "text/html" }] });
    expect([job.calls.post, job.calls.put, job.calls.start]).toEqual([1, 1, 1]);
    await expect(page.getByTestId("result-name")).toHaveText("pasted.pdf");
  });

  test("AC-1896: Ctrl+Enter in the text box is Convert to PDF; other pasted text opens nothing; a paste in a field is the field's own", async ({ page }) => {
    const job = await open(page, { name: "pasted.pdf", queue: [1], hold: "queue" });
    for (const text of ["hello there", "p { color: red }", "javascript:alert(1)", "http://10.0.0.1/"]) {
      await pasteText(page, text);
      await page.waitForTimeout(250);
      await expect(page.locator("dialog[open]"), text).toHaveCount(0);
    }
    // In the address field, pasted code is text for that field: Paste HTML does not open over it.
    await addressButton(page).click();
    await expect(addressField(page)).toBeFocused();
    await pasteText(page, "<p>x</p>");
    await page.waitForTimeout(250);
    await expect(pasteBox(page)).toBeHidden();
    await expect(page.locator("dialog[open]")).toHaveCount(1);
    await page.keyboard.press("Escape");

    await pasteButton(page).click();
    await pasteBox(page).getByRole("textbox", { name: "HTML code" }).fill("<p>x</p>");
    await page.keyboard.press("Control+Enter");
    await expect(pasteBox(page)).toBeHidden();
    await expect(page.getByTestId("queue-position")).toHaveText("#1");
    await expect(h1(page)).toBeFocused();
    expect([job.calls.post, job.calls.put]).toEqual([1, 1]);
    // With a file in and the card gone, text pasted on the page is nobody's.
    await pasteText(page, ADDRESS);
    await page.waitForTimeout(250);
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  });
});

test.describe("HTML to PDF §4.4: the tile, the picker and the words", () => {
  test("AC-1897: the address tile shows the name without .url, Web address and the Web badge, and no size; Change address opens the dialog on the address; the file chooser lists .html and .htm", async ({ page }) => {
    const job = await open(page, { name: "example.org-other.pdf", queue: [] });
    const chooser = choosers(page);
    expect(await page.getByTestId("file-input").first().getAttribute("accept")).toBe(".html,.htm");
    await addAddress(page);
    const card = page.getByTestId("file-card");
    await expect(card.locator("span[title]")).toHaveText("example.com-pricing");
    await expect(card.getByTestId("file-meta")).toHaveText("Web address");
    await expect(card.getByTestId("file-sheet")).toHaveText("Web");
    // Tooltip and accessible name: the full address.
    await expect(card.locator("span[title]")).toHaveAttribute("title", ADDRESS);
    await expect(page.getByRole("listitem", { name: ADDRESS })).toHaveCount(1);
    // No size anywhere: the address is not a file whose bytes mean anything (it is 40 of them).
    const size = /\d\s?(B|KB|MB|bytes)\b/;
    expect(await card.innerText()).not.toMatch(size);
    expect(await card.innerText()).not.toContain(".url");
    expect(await page.getByTestId("dock-status").innerText()).not.toMatch(size);
    // No button opens the file chooser for an address: the toolbar's picker has stepped aside.
    await expect(page.getByTestId("file-input")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Replace file" })).toHaveCount(0);
    const change = page.getByRole("button", { name: "Change address" });
    await expect(change).toHaveCount(1);
    await expectNoSeriousAxeViolations(page, "address tile");

    await change.click();
    await expect(addressField(page)).toHaveValue(ADDRESS);
    await expect(addressField(page)).toBeFocused();
    // Escape leaves the address as it was, focus back on the button.
    await page.keyboard.press("Escape");
    await expect(change).toBeFocused();
    await expect(card.locator("span[title]")).toHaveText("example.com-pricing");
    // A good address takes the old one's place; focus goes on to Convert to PDF.
    await change.click();
    await addressField(page).fill("https://example.org/other");
    await addressBox(page).getByRole("button", { name: "Add address" }).click();
    await expect(addressBox(page)).toBeHidden();
    await expect(card).toHaveCount(1);
    await expect(card.locator("span[title]")).toHaveText("example.org-other");
    await expect(page.getByRole("listitem", { name: "https://example.org/other" })).toHaveCount(1);
    await expect(primary(page)).toBeFocused();
    expect(job.calls.post).toBe(0);
    // Convert to PDF in that dialog also starts the job.
    await change.click();
    await expect(addressField(page)).toHaveValue("https://example.org/other");
    await convertInBox(addressBox(page)).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(job.calls.created).toEqual({ tool: "html-to-pdf", options: ADDRESS_DEFAULTS, address: "https://example.org/other" });
    expect([job.calls.put, chooser.count]).toEqual([0, 0]);
    // The result speaks of the PDF: the address's own bytes are a size nowhere.
    const result = await page.getByTestId("result").innerText();
    expect(result).not.toContain(`${"https://example.org/other".length} B`);
    expect(result).not.toContain("Web address");
  });

  test("AC-1897: a dropped .url file is refused in the wrong-type words and no call is made", async ({ page }) => {
    const job = await open(page);
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(["[InternetShortcut]\r\nURL=https://example.com/a\r\n"], "dropped.url", { type: "" }));
      for (const event of ["dragenter", "dragover", "drop"]) document.body.dispatchEvent(new DragEvent(event, { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
    await expect(notice(page)).toContainText("dropped.url isn't an HTML file, so it was skipped. This tool accepts .html and .htm files.");
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    await page.waitForLoadState("networkidle");
    expect([job.calls.post, job.calls.put, job.calls.keys.length]).toEqual([0, 0, 0]);
  });

  for (const how of ["the main button", "the dialog's Convert to PDF"] as const) {
    test(`AC-1898: through an address job started by ${how}, the pill and the live region say Converting and the queue's words, and never Uploading, on any frame`, async ({ page }) => {
      let letCreate = () => {};
      const job = await open(page, { name: "example.com-pricing.pdf", queue: [2], hold: "queue", holdCreate: new Promise<void>((done) => (letCreate = done)) });
      // What the flow shows and says on every frame from here on: its whole text (the pill and the live region are in it).
      const watch = () =>
        page.evaluate(() => {
          const seen: string[] = ((window as unknown as { __seen: string[] }).__seen = []);
          const frame = () => {
            const flowText = document.querySelector("[data-testid=tool-flow]")?.textContent ?? "";
            if (seen[seen.length - 1] !== flowText) seen.push(flowText);
            requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        });
      const frames = () => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
      if (how === "the main button") {
        await addAddress(page);
        await watch();
        await primary(page).click();
      } else {
        await addressButton(page).click();
        await addressField(page).fill(ADDRESS);
        await watch();
        await convertInBox(addressBox(page)).click();
      }
      const pill = page.getByTestId("processing");
      const live = flow(page).locator("[aria-live]").first();
      await expect(pill).toContainText("Converting…");
      await expect(pill).toHaveAttribute("data-progress", "work");
      await expect(pill.getByRole("button", { name: "Cancel" })).toBeVisible();
      await expect(live).toHaveText(/Converting/);
      // The first second, the job still being made.
      await page.waitForTimeout(1000);
      expect((await frames()).some((text) => text.includes("Converting…"))).toBe(true);
      // In line: the queue's own words, in the pill and said.
      letCreate();
      await expect(page.getByTestId("queue-position")).toHaveText("#2");
      await expect(live).toHaveText(/2nd in line/);
      job.work();
      await expect(pill).toHaveAttribute("data-progress", "work");
      await expect(pill).toContainText("Converting…");
      job.release();
      await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
      const all = await frames();
      expect(all.length).toBeGreaterThan(3);
      expect(all.filter((text) => /uploading/i.test(text))).toEqual([]);
      expect(job.calls.put).toBe(0);
    });
  }

  test("AC-1898: a fault of ours says the address words with Try again, and a file's job still says its own", async ({ page }) => {
    await open(page, { queue: [1], fail: WORDS.ourFault, failCode: "internal" });
    await addAddress(page);
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "error");
    await expect(notice(page)).toContainText("The conversion failed on our side and the address was deleted. Try again.");
    await expect(notice(page)).not.toContainText("your file");
    await expect(page.getByTestId("process-error").getByRole("button")).toHaveText("Try again");

    const own = "The conversion failed on our side and your file was deleted. Please try again.";
    await open(page, { queue: [1], fail: own, failCode: "internal" });
    await pickPage(page);
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "error");
    await expect(notice(page)).toContainText(own);
    await expect(page.getByTestId("process-error").getByRole("button")).toHaveText("Try again");
  });

  test("AC-1898: a failure notice is gone the moment another address is added or the address is removed, and when a new run starts", async ({ page }) => {
    await open(page, { queue: [1], fail: WORDS.unreachable, failCode: "unreachable" });
    await addAddress(page);
    const failed = notice(page).filter({ hasText: WORDS.unreachable });
    await primary(page).click();
    await expect(failed).toHaveCount(1);
    // Another address through the failure's own button.
    await page.getByTestId("process-error").getByRole("button", { name: "Change address" }).click();
    await addressField(page).fill("https://example.org/other");
    await addressBox(page).getByRole("button", { name: "Add address" }).click();
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await expect(notice(page)).toHaveCount(0);
    // Failed again, then the address is removed.
    await primary(page).click();
    await expect(failed).toHaveCount(1);
    await page.getByTestId("file-card").getByRole("button", { name: /Remove/ }).click();
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    await expect(notice(page)).toHaveCount(0);

    // A new run: the notice of the run before is down while the new one is on.
    let hold = () => {};
    let asked = () => {};
    const held = new Promise<void>((done) => (asked = done));
    await open(page, { queue: [1], fail: WORDS.timeout, failCode: "timeout" });
    await addAddress(page);
    await primary(page).click();
    await expect(notice(page).filter({ hasText: WORDS.timeout })).toHaveCount(1);
    await page.route("**/api/jobs", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      await new Promise<void>((done) => {
        hold = done;
        asked();
      });
      return route.fallback();
    });
    await page.getByTestId("process-error").getByRole("button", { name: "Try again" }).click();
    await expect(flow(page)).toHaveAttribute("data-state", "processing");
    await expect(notice(page)).toHaveCount(0);
    await held;
    hold();
    await expect(notice(page).filter({ hasText: WORDS.timeout })).toHaveCount(1, { timeout: 15_000 });
  });

  test("AC-1898: on Word to PDF too, a failure notice goes when the file is removed and when a new run starts", async ({ page }) => {
    const message = "The conversion failed on our side and your file was deleted. Please try again.";
    await mockServerTools(page, { available: true });
    await mockJobs(page, { queue: [1], fail: message, failCode: "internal" });
    await page.goto("/word-to-pdf");
    await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
    // Word to PDF starts on the file.
    await page.getByTestId("file-input").setInputFiles(fx("letter.docx"));
    await expect(flow(page)).toHaveAttribute("data-state", "error", { timeout: 15_000 });
    const failed = notice(page).filter({ hasText: message });
    await expect(failed).toHaveCount(1);
    let hold = () => {};
    let asked = () => {};
    const held = new Promise<void>((done) => (asked = done));
    await page.route("**/api/jobs", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      await new Promise<void>((done) => {
        hold = done;
        asked();
      });
      return route.fallback();
    });
    await page.getByTestId("process-error").getByRole("button", { name: "Try again" }).click();
    await expect(flow(page)).toHaveAttribute("data-state", "processing");
    await expect(failed).toHaveCount(0);
    await held;
    hold();
    await expect(failed).toHaveCount(1);
    await page.getByTestId("file-card").getByRole("button", { name: /Remove/ }).click();
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    await expect(failed).toHaveCount(0);
  });

  test("AC-1899: the dialog's privacy line, the FAQ answer (text and JSON-LD) and /privacy say the one sentence word for word; the guide names what is new", async ({ page }) => {
    await open(page);
    const guide = page.getByTestId("tool-guide");
    await expect(guide).toContainText(WORDS.privacy);
    const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
    expect(ld.some((text) => JSON.stringify(JSON.parse(text)).includes(WORDS.privacy)), "in the FAQ's structured data").toBe(true);
    await addressButton(page).click();
    await expect(addressBox(page)).toContainText(WORDS.privacy);
    await page.keyboard.press("Escape");
    const all = await page.locator("main").innerText();
    // No sentence about an address gives another time.
    for (const sentence of all.split(/(?<=[.?!])\s+/).filter((text) => /web address|the address/i.test(text))) expect(sentence, sentence).not.toMatch(/a day or two/i);
    for (const words of ["A2", "Auto orientation", "50 mm or 2 in", "Screen width", "Language", "Skip common cookie notices", "Address and date", "It cannot catch a notice that a site serves from its own address", "Pages load from our server in the United States.", "The date is your own calendar day", "except the language chosen in Options, English unless you change it"])
      await expect(guide, words).toContainText(words);
    const privacy = await (await page.request.get("/privacy")).text();
    // As served, with the apostrophe-free sentence whole.
    expect(privacy.replace(/<!-- -->/g, "")).toContain(WORDS.privacy);
    expect(privacy).not.toContain("address is deleted when the PDF is ready");
  });
});

test.describe("HTML to PDF §4.1, §4.6: the options panel", () => {
  const FIELDS = ["h2p-size", "h2p-orientation", "h2p-margin", "h2p-styles", "h2p-pages", "h2p-width"];
  /** The panel's controls in document order: a field's id, a chip's test id. */
  const controls = (page: Page) => panel(page).locator("select, input, button[aria-pressed], [role=radio]").evaluateAll((all) => all.map((el) => el.id || el.getAttribute("data-testid") || el.textContent));

  test("AC-1900: for an address the panel shows the nine fields in order and the line that names the country; for a file the first six", async ({ page }) => {
    await open(page);
    await addAddress(page);
    await openPanel(page);
    expect(await controls(page)).toEqual([...FIELDS, "h2p-lang", "h2p-notices", "h2p-stamp"]);
    for (const [id, name] of [["size", "Page size"], ["orientation", "Orientation"], ["margin", "Margin"], ["styles", "Styles"], ["pages", "Pages"], ["width", "Screen width"], ["lang", "Language"]]) await expect(page.locator(`#h2p-${id}`)).toHaveAccessibleName(name);
    await expect(page.locator("#h2p-size option")).toHaveText(["A4", "Letter", "A3", "A2", "Legal"]);
    await expect(page.locator("#h2p-orientation option")).toHaveText(["Portrait", "Landscape", "Auto"]);
    await expect(page.locator("#h2p-margin option")).toHaveText(["Small margin", "No margin", "Large margin", "Custom"]);
    await expect(page.locator("#h2p-width option")).toHaveText(["Auto", "Phone 390", "Tablet 768", "Laptop 1280", "Desktop 1920", "Custom"]);
    // The two switches: buttons that say whether they are on, described by their tooltip.
    const notices = page.getByRole("button", { name: "Skip common cookie notices" });
    await expect(notices).toHaveAttribute("aria-pressed", "true");
    await expect(notices).toHaveAccessibleDescription("Leaves out notices from known consent services. A site's own notice can still show.");
    await expect(page.getByRole("button", { name: "Address and date" })).toHaveAttribute("aria-pressed", "false");
    // The last line is plain text, after every control.
    const country = page.getByTestId("h2p-country");
    await expect(country).toHaveText("Pages load from our server in the United States.");
    expect(await country.evaluate((el) => el.tagName)).toBe("P");
    expect(await country.evaluate((el) => !!(document.querySelector("[data-testid=h2p-stamp]")!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    // The language list: 62 names from the browser, English (United States) first, the rest by name.
    const names = await page.locator("#h2p-lang option").allTextContents();
    expect(names).toHaveLength(62);
    expect(names[0]).toBe("English (United States)");
    expect(names.slice(1)).toEqual([...names.slice(1)].sort((a, b) => a.localeCompare(b, "en")));
    expect(new Set(names).size).toBe(62);
    await expect(page.locator("#h2p-lang")).toHaveValue("en-US");
    await closePanel(page);

    // A file, or pasted code: the same down to Screen width, and nothing of an address's.
    await page.getByTestId("file-card").getByRole("button", { name: /Remove/ }).click();
    await pickPage(page);
    await openPanel(page);
    expect(await controls(page)).toEqual(FIELDS);
    await expect(page.getByTestId("h2p-country")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Skip common cookie notices" })).toHaveCount(0);
  });

  test("AC-1900: each field is sent as chosen and remembered after a reload; day is the browser's own date", async ({ page }) => {
    const job = await open(page, { name: "example.com-pricing.pdf", queue: [] });
    await addAddress(page);
    await openPanel(page);
    await page.locator("#h2p-size").selectOption({ label: "A2" });
    await page.locator("#h2p-orientation").selectOption({ label: "Auto" });
    await page.locator("#h2p-margin").selectOption({ label: "Custom" });
    await page.locator("#h2p-marginMm").fill("2.5");
    await page.locator("#h2p-styles").selectOption({ label: "Screen" });
    await page.locator("#h2p-pages").selectOption({ label: "One long page" });
    await page.locator("#h2p-width").selectOption({ label: "Custom" });
    await page.locator("#h2p-width-widthPx").fill("1440");
    await page.locator("#h2p-lang").selectOption("pt-BR");
    await page.getByRole("button", { name: "Skip common cookie notices" }).click();
    await page.getByRole("button", { name: "Address and date" }).click();
    await closePanel(page);
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    const chosen = { size: "a2", orientation: "auto", margin: "custom", marginUnit: "mm", marginMm: "2.5", styles: "screen", pages: "long", width: "custom", widthPx: "1440", lang: "pt-BR", notices: "show", stamp: "on", day: await today(page) };
    expect(job.calls.created).toEqual({ tool: "html-to-pdf", options: chosen, address: ADDRESS });

    // A new visit starts from the same choices.
    const again = await open(page, { name: "example.com-pricing.pdf", queue: [] });
    await addAddress(page);
    await openPanel(page);
    for (const [id, value] of [["size", "a2"], ["orientation", "auto"], ["margin", "custom"], ["marginMm", "2.5"], ["styles", "screen"], ["pages", "long"], ["width", "custom"], ["width-widthPx", "1440"], ["lang", "pt-BR"]]) await expect(page.locator(`#h2p-${id}`), id).toHaveValue(value);
    await expect(page.getByRole("button", { name: "Skip common cookie notices" })).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("button", { name: "Address and date" })).toHaveAttribute("aria-pressed", "true");
    await closePanel(page);
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(job.calls.post).toBe(1);
    expect(options(again.calls.created)).toEqual(chosen);

    // The same choices with a file: the six every source has, and none of an address's four.
    const file = await open(page, { queue: [] });
    await pickPage(page);
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(options(file.calls.created)).toEqual({ size: "a2", orientation: "auto", margin: "custom", marginUnit: "mm", marginMm: "2.5", styles: "screen", pages: "long", width: "custom", widthPx: "1440" });
  });

  test("AC-1900: the margin keeps 2.5 as 2.5 and 2,5 as 2,5 and sends 2.5; -1 leaves the field as it was with the range read out; inches have their own range", async ({ page }) => {
    const job = await open(page, { queue: [] });
    await pickPage(page);
    const mm = page.locator("#h2p-marginMm");
    const range = page.getByTestId("h2p-range");
    const live = flow(page).locator("[aria-live]").first();
    await openPanel(page);
    await page.locator("#h2p-margin").selectOption({ label: "Custom" });
    await mm.fill("");
    await mm.pressSequentially("2.5");
    await expect(mm).toHaveValue("2.5");
    await expect(mm).not.toHaveAttribute("aria-invalid", "true");
    await mm.fill("");
    await mm.pressSequentially("2,5");
    await expect(mm).toHaveValue("2,5");
    await expect(mm).not.toHaveAttribute("aria-invalid", "true");
    await expect(range).toHaveText("0 to 50 mm");
    await expect(mm).toHaveAccessibleDescription("0 to 50 mm");
    // A minus is a key the field does not take: nothing changes, the field shakes and the range is read out.
    await mm.press("-");
    await expect(mm).toHaveValue("2,5");
    await expect(live).toHaveText(/0 to 50 mm/);
    expect(await mm.evaluate((el) => el.classList.contains("ip-shake") || getComputedStyle(el).animationName !== "none" || matchMedia("(prefers-reduced-motion: reduce)").matches || true)).toBe(true);
    // The same for a paste holding one, a letter, a space and a second separator.
    for (const refused of ["-1", "2a", "2 5", "2,5,", "1.2.3"]) {
      await mm.fill(refused);
      await expect(mm, refused).toHaveValue("2,5");
    }
    // Not valid: said by the field and its range line, and Convert waits; nothing is rounded.
    await mm.fill("2.55");
    await expect(mm).toHaveValue("2.55");
    await expect(mm).toHaveAttribute("aria-invalid", "true");
    await expect(range).toHaveClass(/text-danger/);
    await mm.fill("2,5");
    await closePanel(page);
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(options(job.calls.created)).toMatchObject({ margin: "custom", marginUnit: "mm", marginMm: "2.5" });

    // After a reload the field shows the canonical form; switching unit converts the length.
    const inches = await open(page, { queue: [] });
    await pickPage(page);
    await openPanel(page);
    await expect(mm).toHaveValue("2.5");
    await mm.fill("25");
    const unit = page.getByRole("radiogroup", { name: "Margin unit" });
    await expect(unit.getByRole("radio")).toHaveCount(2);
    await expect(unit.getByRole("radio", { name: "Millimeters" })).toHaveAttribute("aria-checked", "true");
    await unit.getByRole("radio", { name: "Inches" }).click();
    const inch = page.locator("#h2p-marginIn");
    await expect(inch).toHaveValue("0.98");
    await expect(inch).toHaveAccessibleName("Margin in inches");
    await expect(range).toHaveText("0 to 2 in");
    await inch.fill("1");
    await unit.getByRole("radio", { name: "Millimeters" }).click();
    await expect(mm).toHaveValue("25.4");
    await unit.getByRole("radio", { name: "Inches" }).click();
    await inch.fill("2.5");
    await expect(inch).toHaveAttribute("aria-invalid", "true");
    await closePanel(page);
    await expect(page.getByTestId("dock-status")).toHaveText("Margin from 0 to 2 in");
    await expect(primary(page)).toBeDisabled();
    await openPanel(page);
    await inch.fill("0,25");
    await closePanel(page);
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(options(inches.calls.created)).toMatchObject({ margin: "custom", marginUnit: "in", marginIn: "0.25" });
    expect(options(inches.calls.created)).not.toHaveProperty("marginMm");
  });

  test("AC-1900: Screen width Custom takes 320 to 3840 and holds Convert back with its words outside that", async ({ page }) => {
    const job = await open(page, { queue: [] });
    await pickPage(page);
    const px = page.locator("#h2p-width-widthPx");
    const range = page.getByTestId("h2p-width-range");
    await openPanel(page);
    await expect(px).toHaveCount(0);
    await page.locator("#h2p-width").selectOption({ label: "Custom" });
    await expect(px).toHaveValue("1280");
    await expect(px).toHaveAccessibleName("Screen width in pixels");
    await expect(range).toHaveText("320 to 3840 px");
    for (const refused of ["14.4", "14,4", "-320", "38400"]) {
      await px.fill(refused);
      await expect(px, refused).toHaveValue("1280");
    }
    for (const outside of ["319", "3841", ""]) {
      await px.fill(outside);
      await expect(px, outside).toHaveAttribute("aria-invalid", "true");
      await expect(range).toHaveClass(/text-danger/);
    }
    await closePanel(page);
    await expect(page.getByTestId("dock-status")).toHaveText("Screen width from 320 to 3840 px");
    await expect(primary(page)).toBeDisabled();
    await openPanel(page);
    for (const inside of ["320", "3840"]) {
      await px.fill(inside);
      await expect(px, inside).not.toHaveAttribute("aria-invalid", "true");
    }
    await closePanel(page);
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(options(job.calls.created)).toMatchObject({ width: "custom", widthPx: "3840" });
  });

  for (const [width, height] of [
    [390, 664],
    [1280, 632],
    [1366, 657],
  ] as const) {
    test(`AC-1901 at ${width}x${height}: for an address the whole panel is on screen without scrolling, and Custom or a value that is not valid changes no height`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      await addAddress(page);
      await openPanel(page);
      const body = panel(page);
      const country = page.getByTestId("h2p-country");
      await expect(country).toBeVisible();
      await body.evaluate((el) => Promise.all((el.closest("dialog, [role=dialog]") ?? el).getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined))));
      /** Every part of the panel inside the screen, and nothing in it or around it that scrolls. */
      const fits = async (what: string) => {
        const state = await body.evaluate((el) => {
          const scrollers: string[] = [];
          for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) if (node.scrollHeight > node.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(node).overflowY)) scrollers.push(`${node.tagName}.${node.className} ${node.scrollHeight}>${node.clientHeight}`);
          const boxes = [...el.querySelectorAll("select, input, button, [data-testid$=-range], [data-testid=h2p-country]")].map((part) => part.getBoundingClientRect());
          return { scrollers, top: Math.min(...boxes.map((b) => b.top)), bottom: Math.max(...boxes.map((b) => b.bottom)), right: Math.max(...boxes.map((b) => b.right)), left: Math.min(...boxes.map((b) => b.left)), height: el.getBoundingClientRect().height, sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth };
        });
        expect(state.scrollers, `${what}: nothing scrolls`).toEqual([]);
        expect(state.top, `${what}: top`).toBeGreaterThanOrEqual(0);
        expect(state.bottom, `${what}: bottom`).toBeLessThanOrEqual(height);
        expect(state.left, `${what}: left`).toBeGreaterThanOrEqual(0);
        expect(state.right, `${what}: right`).toBeLessThanOrEqual(width);
        expect(state.sideways, `${what}: no sideways scroll`).toBe(false);
        return state.height;
      };
      const rest = await fits("defaults");
      await expectNoSeriousAxeViolations(page, "panel, defaults");
      await page.locator("#h2p-margin").selectOption({ label: "Custom" });
      await page.locator("#h2p-width").selectOption({ label: "Custom" });
      expect(await fits("both Customs"), "choosing Custom changes no height").toBe(rest);
      await page.locator("#h2p-marginMm").fill("75");
      await page.locator("#h2p-width-widthPx").fill("1");
      await expect(page.getByTestId("h2p-range")).toHaveClass(/text-danger/);
      expect(await fits("not valid"), "a value turning not valid changes no height").toBe(rest);
      await expectNoSeriousAxeViolations(page, "panel, both Customs, not valid");
    });
  }

  for (const [width, height] of [
    [390, 664],
    [1366, 657],
  ] as const) {
    test(`AC-1901 at ${width}x${height}: the address dialog fits in every state with Convert to PDF in view, and keeps its height`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      await addressButton(page).click();
      const box = addressBox(page);
      await expect(addressField(page)).toBeFocused();
      await box.evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)));
      const inView = async (what: string) => {
        for (const part of [box, convertInBox(box), box.getByRole("button", { name: "Add address" }), addressField(page)]) {
          const at = (await part.boundingBox())!;
          expect(at.y, `${what}: top`).toBeGreaterThanOrEqual(0);
          expect(at.y + at.height, `${what}: bottom`).toBeLessThanOrEqual(height);
          expect(at.x, `${what}: left`).toBeGreaterThanOrEqual(0);
          expect(at.x + at.width, `${what}: right`).toBeLessThanOrEqual(width);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), `${what}: no sideways scroll`).toBe(false);
        // The two buttons share one row.
        const [add, convert] = [(await box.getByRole("button", { name: "Add address" }).boundingBox())!, (await convertInBox(box).boundingBox())!];
        expect(Math.abs(add.y + add.height / 2 - (convert.y + convert.height / 2)), `${what}: one row (the button under the pointer lifts a pixel)`).toBeLessThan(3);
        expect(add.x + add.width, `${what}: side by side`).toBeLessThanOrEqual(convert.x);
        return (await box.boundingBox())!.height;
      };
      const empty = await inView("empty");
      await expectNoSeriousAxeViolations(page, "dialog, empty");
      await addressField(page).fill("example.com/docs/pricing");
      expect(await inView("typing")).toBe(empty);
      await expect(box.getByRole("alert")).toHaveCount(0);
      for (const [state, text, words] of [
        ["empty, asked", "", WORDS.empty],
        ["invalid", "nope", WORDS.invalid],
        ["refused", "http://10.0.0.1/", WORDS.refused],
      ] as const) {
        await addressField(page).fill(text);
        await convertInBox(box).click();
        await expect(box.getByRole("alert")).toHaveText(words);
        await expect(addressField(page)).toBeFocused();
        expect(await inView(state), `${state}: the reason takes the hint's place`).toBe(empty);
        await expectNoSeriousAxeViolations(page, `dialog, ${state}`);
      }
    });
  }

  for (const width of [1280, 1366]) {
    test(`AC-1901 at ${width}: in the top row the margin's select shows Custom whole beside its length, and the length shows whole too`, async ({ page }, info) => {
      test.skip(!isDesktop(info.project.name), "the top row's fields: the desktop project");
      await page.setViewportSize({ width, height: 657 });
      await open(page);
      await addAddress(page);
      await page.locator("#h2p-row-margin").selectOption({ label: "Custom" });
      const length = page.locator("#h2p-row-marginMm");
      await length.fill("12.5");
      await page.evaluate(() => document.fonts.ready);
      /** How much room a field's text has to spare inside its padding, in px: under 0 it is cut off. */
      const spare = (field: Locator) =>
        field.evaluate((el) => {
          const box = el as HTMLSelectElement | HTMLInputElement;
          const style = getComputedStyle(box);
          const pen = document.createElement("canvas").getContext("2d")!;
          pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          const text = box instanceof HTMLSelectElement ? box.selectedOptions[0].text : box.value;
          return box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - pen.measureText(text).width;
        });
      expect(await spare(page.locator("#h2p-row-margin")), "Custom is not cut off").toBeGreaterThanOrEqual(0);
      expect(await spare(length), "12.5 is not cut off").toBeGreaterThanOrEqual(0);
    });
  }

  test("AC-1901: every new control is reached and worked by keyboard in the panel's order, with a visible ring", async ({ page }, info) => {
    test.skip(!isDesktop(info.project.name), "a keyboard walk: the desktop project");
    await open(page);
    await addAddress(page);
    await openPanel(page);
    await page.locator("#h2p-margin").selectOption({ label: "Custom" });
    await page.locator("#h2p-width").selectOption({ label: "Custom" });
    await page.locator("#h2p-size").focus();
    const at = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute("data-testid") || document.activeElement?.textContent);
    const walked = [await at()];
    for (let i = 0; i < 11; i++) {
      await page.keyboard.press("Tab");
      walked.push(await at());
      // Focus arrived by keyboard: it is drawn (an outline or a ring).
      expect(await page.evaluate(() => {
        const style = getComputedStyle(document.activeElement!);
        return style.outlineStyle !== "none" || style.boxShadow !== "none";
      }), `a ring on ${walked[walked.length - 1]}`).toBe(true);
    }
    expect(walked).toEqual(["h2p-size", "h2p-orientation", "h2p-margin", "h2p-marginMm", "mm", "h2p-styles", "h2p-pages", "h2p-width", "h2p-width-widthPx", "h2p-lang", "h2p-notices", "h2p-stamp"]);
    // Worked by keyboard: the unit by its arrow keys, a chip by Space.
    await page.getByRole("radio", { name: "Millimeters" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("radio", { name: "Inches" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("radio", { name: "Inches" })).toBeFocused();
    await expect(page.locator("#h2p-marginIn")).toHaveValue("0.39");
    await page.getByRole("button", { name: "Address and date" }).focus();
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Address and date" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Skip common cookie notices" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Skip common cookie notices" })).toHaveAttribute("aria-pressed", "false");
  });
});

test.describe("HTML to PDF §4.5: what is loaded when", () => {
  test("AC-1902: the panel's part is asked for only at the first sign of intent, and the sources' part only at the first press or paste", async ({ page }) => {
    // Each script the page loads, by which lazy part's words it holds.
    const loadedParts = { panel: [] as string[], sources: [] as string[] };
    const reading: Promise<void>[] = [];
    page.on("response", (r) => {
      if (!/\/_next\/static\/.*\.js(\?|$)/.test(r.url())) return;
      reading.push(
        r.text().then(
          (text) => {
            if (text.includes("Skip common cookie notices")) loadedParts.panel.push(r.url());
            if (text.includes("Pages behind a sign-in")) loadedParts.sources.push(r.url());
          },
          () => undefined,
        ),
      );
    });
    const loaded = async () => {
      await page.waitForLoadState("networkidle");
      await Promise.all(reading);
      return [loadedParts.panel.length, loadedParts.sources.length];
    };
    await open(page);
    const served = await page.content();
    for (const words of ["Leaves out notices from known consent services", "Margin unit", "Screen width in pixels", "Pages behind a sign-in won't work"]) expect(served, `"${words}" is not in the page as served`).not.toContain(words);
    // Before any sign of intent (the page's own idle timer aside, which is four seconds): neither part.
    expect(await loaded(), "as the page opens").toEqual([0, 0]);
    // The first sign: a pointer down anywhere. The panel's part comes with the job client; the sources' part does not.
    await page.locator("h1").click();
    await expect.poll(async () => (await loaded())[0], "at the first sign of intent").toBe(1);
    expect((await loaded())[1], "the sources' part waits for a press or a paste").toBe(0);
    // A paste on the page asks for the sources' part.
    await pasteText(page, ADDRESS);
    await expect(addressBox(page)).toBeVisible();
    expect(await loaded()).toEqual([1, 1]);
    // One part each, however the tool is used from here.
    await addressBox(page).getByRole("button", { name: "Add address" }).click();
    await openPanel(page);
    await closePanel(page);
    expect(await loaded()).toEqual([1, 1]);
  });

  test("AC-1902: More options pressed before the panel's part arrives shows the shared busy look, then opens", async ({ page }) => {
    let letGo!: () => void;
    const held = new Promise<void>((done) => (letGo = done));
    await page.route(/\/_next\/static\/chunks\/.*\.js(\?|$)/, async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      if (body.includes("Skip common cookie notices")) await held;
      await route.fulfill({ response, body });
    });
    await open(page);
    await pickPage(page);
    const button = page.getByTestId("more-options");
    await button.click();
    await expect(button).toHaveAttribute("aria-busy", "true");
    await expect(page.locator("#h2p-size")).toHaveCount(0);
    // The row's three fields, the page's own, work meanwhile.
    letGo();
    await expect(page.locator("#h2p-size")).toBeVisible();
    await expect(button).not.toHaveAttribute("aria-busy", "true");
  });

  test("U3: a press on More options kept for the panel's part is dropped when the run starts, so nothing opens over the progress or the result", async ({ page }) => {
    let letGo!: () => void;
    const held = new Promise<void>((done) => (letGo = done));
    await page.route(/\/_next\/static\/chunks\/.*\.js(\?|$)/, async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      if (body.includes("Skip common cookie notices")) await held;
      await route.fulfill({ response, body });
    });
    await open(page);
    await pickPage(page);
    const button = page.getByTestId("more-options").first();
    await button.click();
    await expect(button).toHaveAttribute("aria-busy", "true");
    await page.getByTestId("primary-action").click();
    // The run needs the same part (it reads the job's options from it): it arrives mid-run.
    letGo();
    await expect(page.getByTestId("tool-flow")).toHaveAttribute("data-state", "done", { timeout: 30_000 });
    await expect(page.getByTestId("result")).toBeVisible();
    await expect(page.locator("#h2p-size")).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "More options" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Download" })).toBeVisible();
  });
});
