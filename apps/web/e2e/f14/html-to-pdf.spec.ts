/**
 * F14 HTML to PDF (docs/specs/f14-html-to-pdf.md, AC-1850…1853): the page against a mocked job API
 * (`e2e/support/jobs.ts`). The flow, the queue, Cancel, the gate and the one-document rules are the
 * shared parts Word to PDF's spec walks through (word-to-pdf.spec.ts); here is what this tool adds:
 * its file, its words and its three options. Nothing reaches a real worker: AC-1854 is the staging check.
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
});
