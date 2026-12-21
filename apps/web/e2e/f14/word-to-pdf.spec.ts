/**
 * F14 Word to PDF (docs/specs/f14-word-to-pdf.md, AC-1820…1825, 1827…1829): the page against a mocked job API
 * (`e2e/support/jobs.ts`). The upload goes to the bucket's own address, which this page's CSP allows
 * and no other page's does. Nothing here reaches a real worker: AC-1826 is the staging check.
 */
import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { downloadResult, flow, fx, isDesktop, pageCountOf, primary } from "../support/flow";
import { BUCKET_UPLOAD, mockJobs, mockServerTools, type MockJobOpts } from "../support/jobs";

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const notice = (page: Page) => page.getByTestId("notice");
const pill = (page: Page) => page.getByTestId("processing");

async function open(page: Page, job: MockJobOpts = {}, gate: Parameters<typeof mockServerTools>[1] = { available: true }) {
  const tools = await mockServerTools(page, gate);
  const calls = await mockJobs(page, { queue: [3, 1], uploadUrl: BUCKET_UPLOAD, name: "letter.pdf", ...job });
  await page.goto("/word-to-pdf");
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  return { ...calls, tools };
}

/** Adds the fixture document. The tool has no options, so the conversion starts on the file, with no Convert press (AC-1827). */
async function pickLetter(page: Page) {
  await page.getByTestId("file-input").setInputFiles(fx("letter.docx"));
  await expect(page.getByTestId("file-card")).toHaveCount(1);
}

/** Cancel in the pill: the tool is at rest with the file still in and Convert to PDF waiting to be pressed. */
async function cancelRun(page: Page) {
  await pill(page).getByRole("button", { name: "Cancel" }).click();
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
}

/** What the page's live regions say now (the flow's status line and the notices). */
const said = (page: Page) => page.locator("main :is([aria-live], [role=status], [role=alert])").evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()).filter(Boolean));

/** Records each phase the pill goes through and each place in line it shows. */
async function watchPill(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __job: { phases: string[]; places: string[] } };
    w.__job = { phases: [], places: [] };
    new MutationObserver(() => {
      const phase = document.querySelector("[data-testid=processing]")?.getAttribute("data-progress");
      if (phase && w.__job.phases.at(-1) !== phase) w.__job.phases.push(phase);
      const place = document.querySelector("[data-testid=queue-position]")?.textContent;
      if (place && w.__job.places.at(-1) !== place) w.__job.places.push(place);
    }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true, attributeFilter: ["data-progress"] });
  });
}
const pillLog = (page: Page) => page.evaluate(() => (window as unknown as { __job: { phases: string[]; places: string[] } }).__job);

test.describe("Word to PDF", () => {
  test("AC-1820, AC-1827: a .docx starts converting as soon as it is chosen, waits in line (#3, #1) and comes back as <name>.pdf in the result card", async ({ page }) => {
    let sendOn!: () => void;
    const job = await open(page, { holdUpload: new Promise<void>((resolve) => (sendOn = resolve)) });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Word to PDF");
    await expect(page.getByTestId("drop-card").getByRole("button").first()).toHaveAccessibleName("Choose document");
    await expect(page.getByTestId("limits")).toContainText("One DOCX, DOC, ODT or RTF, up to 100 MB");
    expect(job.calls.post, "nothing is sent before a file is chosen").toBe(0);

    await watchPill(page);
    await pickLetter(page);
    // Two actions in all, choose and download (key checks M5): the pill is there on the file, with no Convert to press.
    await expect(pill(page)).toHaveAttribute("data-progress", "upload");
    await expect(primary(page)).toHaveCount(0);
    // One file tile: the document is not opened here, so it shows a sheet with its format and its size.
    await expect(page.getByTestId("file-card")).toContainText("letter.docx");
    await expect(page.getByTestId("file-sheet")).toContainText("DOCX");
    await expect(page.getByTestId("file-meta")).toHaveText(/^\d+ (bytes|B|KB)$/i);
    await expect(page.getByTestId("page-tile")).toHaveCount(0);
    sendOn();
    await expect(page.getByTestId("queue-position")).toHaveText("#3");
    await expect(pill(page)).toContainText("Keep this tab open.");
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    const log = await pillLog(page);
    expect(log.phases).toEqual(["upload", "queue", "work", "done"]);
    expect(log.places).toEqual(["#3", "#1"]);

    // The job as the spec's API takes it: created with the file's name, size and type, the bytes put to the bucket, then started. Once.
    expect(job.calls.created).toEqual({ tool: "word-to-pdf", options: {}, files: [{ name: "letter.docx", size: 941, type: DOCX }] });
    expect([job.calls.post, job.calls.put, job.calls.putType, job.calls.start, job.calls.del]).toEqual([1, 1, "application/octet-stream", 1, 0]);

    await expect(page.getByTestId("result")).toBeVisible();
    await expect(page.getByTestId("result").getByRole("heading", { level: 2 })).toHaveText("Your PDF is ready");
    await expect(page.getByTestId("result-name")).toHaveText("letter.pdf");
    await expect(page.locator("#ip-result-summary")).toContainText("3 pages");
    await expect(page.getByTestId("result-preview")).toBeVisible();
    const { name, bytes } = await downloadResult(page);
    expect(name).toBe("letter.pdf");
    expect(await pageCountOf(bytes)).toBe(3);
  });

  test("AC-1827: only a new file starts a conversion: Back to file and Start over start none, and Convert to PDF is there to press", async ({ page }) => {
    const job = await open(page, { queue: [1] });
    await pickLetter(page);
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(job.calls.post).toBe(1);

    // Nothing to edit in this tool, so the way back names the file (spec U4, AC-2033).
    await page.getByRole("button", { name: "Back to file", exact: true }).click();
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await expect(page.getByTestId("file-card")).toContainText("letter.docx");
    await expect(primary(page)).toHaveText("Convert to PDF");
    await expect(primary(page)).toBeEnabled();
    await page.waitForTimeout(1200);
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    expect(job.calls.post, "Back to file does not send the file again").toBe(1);

    // The button is how the same file is converted again.
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(job.calls.post).toBe(2);

    await page.getByRole("button", { name: "Start over" }).click();
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    await page.waitForTimeout(1200);
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    expect(job.calls.post, "Start over sends nothing").toBe(2);

    // A new file is a new conversion.
    await pickLetter(page);
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(job.calls.post).toBe(3);
  });

  test("AC-1865: opening the file chooser wakes the worker before any file is chosen, once, with nothing of the visitor's in the call", async ({ page }) => {
    const job = await open(page);
    await page.waitForLoadState("networkidle");
    expect(job.calls.wakes, "nothing is sent for opening the page").toEqual([]);
    // A click elsewhere on the page is not a sign of a file.
    await page.getByRole("heading", { level: 1 }).click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("drop-card").getByRole("button", { name: "Choose document" }).click();
    const picker = await chooser;
    await expect.poll(() => job.calls.wakes.length).toBe(1);
    // No file, no name, no options, no browser key: a POST with no body, ahead of any job call.
    expect(job.calls.wakes[0]).toEqual({ method: "POST", body: null, key: "", postsBefore: 0 });
    expect(job.calls.post).toBe(0);
    // The file chosen moments later asks again for nothing: one wake a minute for a page.
    await picker.setFiles(fx("letter.docx"));
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(job.calls.wakes).toHaveLength(1);
    expect(job.calls.post).toBe(1);
  });

  test("AC-1865: a file that arrives without the chooser wakes the worker as it is accepted, before the job is made", async ({ page }) => {
    const job = await open(page);
    await pickLetter(page);
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect(job.calls.wakes).toEqual([{ method: "POST", body: null, key: "", postsBefore: 0 }]);
    // The wake is not a job call: it carries no key, and the job calls all carry the one key as before.
    expect(new Set(job.calls.keys).size).toBe(1);
    expect(job.calls.keys[0]).toMatch(/^[0-9a-f]{32}$/);
  });

  for (const [name, wake] of [
    ["is refused (503)", 503],
    ["is told too many (429)", 429],
    ["fails on our side (500)", 500],
    ["never arrives (the connection fails)", "drop"],
  ] as const) {
    test(`AC-1865: a wake that ${name} changes nothing for the visitor: the same run, the same result, no notice`, async ({ page }) => {
      const job = await open(page, { wake });
      await watchPill(page);
      await pickLetter(page);
      await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
      expect(job.calls.wakes).toHaveLength(1);
      expect((await pillLog(page)).phases).toEqual(["upload", "queue", "work", "done"]);
      await expect(notice(page)).toHaveCount(0);
      await expect(page.getByTestId("result")).toContainText("letter.pdf");
      expect([job.calls.post, job.calls.put, job.calls.start]).toEqual([1, 1, 1]);
    });
  }

  test("AC-1865: a refused file and a paused gate wake nothing", async ({ page }) => {
    const job = await open(page, {}, { available: false, reason: "paused" });
    await expect(notice(page)).toContainText("Server tools are paused for now.");
    await pickLetter(page);
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await page.waitForTimeout(500);
    expect(job.calls.wakes).toEqual([]);

    const open2 = await page.context().newPage();
    const other = await open(open2);
    await open2.getByTestId("file-input").setInputFiles(fx("three-pages.pdf"));
    await expect(open2.getByTestId("notice")).toContainText("isn't a Word document");
    await open2.waitForTimeout(500);
    expect(other.calls.wakes).toEqual([]);
    await open2.close();
  });

  test("Q3 AC-1722: the browser's key is made only when a job starts, goes with every job call and nowhere else", async ({ page }) => {
    // What marks the fingerprint library's chunk: the names of two of its sources, kept in the built code.
    const isKeyChunk = (js: string) => js.includes("fontPreferences") && js.includes("audioBaseLatency");
    const scripts: { url: string; body: Promise<string> }[] = [];
    const requested: URL[] = [];
    const blocked: string[] = [];
    page.on("response", (r) => {
      if (r.request().resourceType() === "script") scripts.push({ url: r.url(), body: r.text().catch(() => "") });
    });
    page.on("request", (r) => {
      requested.push(new URL(r.url()));
    });
    page.on("console", (m) => {
      if (/content security policy/i.test(m.text())) blocked.push(m.text());
    });
    // Every write to `document.cookie` is recorded: our pages say they set no cookies, not even for an instant.
    await page.addInitScript(() => {
      const w = window as unknown as { __cookieWrites: string[] };
      w.__cookieWrites = [];
      const own = Object.getOwnPropertyDescriptor(Document.prototype, "cookie")!;
      Object.defineProperty(document, "cookie", { configurable: true, get: () => own.get!.call(document), set: (value: string) => (w.__cookieWrites.push(value), own.set!.call(document, value)) });
    });
    const job = await open(page);
    await page.waitForLoadState("networkidle");
    const before = await Promise.all(scripts.map((s) => s.body));
    expect(before.some(isKeyChunk), "the library is not fetched before a job starts").toBe(false);

    // What the device holds, but for the pick's own note of its source (written by the picker on the build with cloud sources, F23 U-12).
    const stored = () => page.evaluate(() => [document.cookie, Object.keys(localStorage).filter((key) => key !== "berrypdf:cloud-last").sort(), Object.keys(sessionStorage).sort()]);
    const storedBefore = await stored();
    // The job starts on the file.
    await pickLetter(page);
    await expect(pill(page)).toBeVisible();
    await expect.poll(() => job.calls.post).toBe(1);
    expect(await stored(), "the key is not stored on the device").toEqual(storedBefore);
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    expect((await Promise.all(scripts.map((s) => s.body))).filter(isKeyChunk)).toHaveLength(1);
    // One key, the same on the create, the start, every status call and the result; the upload carries none.
    expect(job.calls.keys.length).toBeGreaterThanOrEqual(4);
    expect(job.calls.keys[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(new Set(job.calls.keys).size).toBe(1);
    expect(job.calls.putKey).toBe("");
    const ours = [new URL(page.url()).origin, new URL(BUCKET_UPLOAD).origin];
    expect(requested.filter((url) => /^https?:$/.test(url.protocol) && !ours.includes(url.origin)).map(String), "nothing is sent to any other origin").toEqual([]);
    expect(blocked, "the library runs within the page's policy").toEqual([]);
    expect(await page.evaluate(() => (window as unknown as { __cookieWrites: string[] }).__cookieWrites), "no cookie is written, even a passing one").toEqual([]);
    expect(JSON.stringify(await stored()), "the key is not stored on the device").not.toContain(job.calls.keys[0]);
  });

  test("AC-1821: Cancel in the queue sends one DELETE, says the upload was deleted and stops asking", async ({ page }) => {
    const job = await open(page, { hold: "queue", eta: 60 });
    await pickLetter(page);
    await expect(page.getByTestId("queue-position")).toHaveText("#3");
    await expect(pill(page)).toContainText("About 1 min. Keep this tab open.");
    await cancelRun(page);
    await expect(notice(page)).toContainText("Canceled. Your upload was deleted.");
    // The file is still in, and the button to convert it is back, with the focus.
    await expect(page.getByTestId("file-card")).toContainText("letter.docx");
    await expect(primary(page)).toHaveText("Convert to PDF");
    await expect(primary(page)).toBeFocused();
    expect(job.calls.del).toBe(1);
    const asked = job.calls.get;
    await page.waitForTimeout(1800);
    expect(job.calls.get, "no status call after Cancel").toBe(asked);
    expect(job.calls.del).toBe(1);
    expect(job.calls.post, "Cancel does not start the file again").toBe(1);
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
  });

  test("AC-1828: first in line, the pill shows the wait the job API estimates, in seconds under a minute", async ({ page }) => {
    await open(page, { hold: "queue", queue: [1], eta: 20 });
    await pickLetter(page);
    await expect(page.getByTestId("queue-position")).toHaveText("#1");
    await expect(pill(page)).toContainText("About 20 sec. Keep this tab open.");
    await expect(pill(page)).not.toContainText(" min");
    await expect(pill(page).getByRole("progressbar")).toHaveAttribute("aria-valuetext", "1st in line, about 20 seconds");
  });

  test("AC-1829: a password-protected document says so once, and the main button replaces the file instead of sending it again", async ({ page }) => {
    const message = "This document is password-protected. Remove the password in Word, then try again.";
    const job = await open(page, { queue: [1], fail: message, failCode: "password" });
    await pickLetter(page);
    await expect(flow(page)).toHaveAttribute("data-state", "error");
    await expect(notice(page)).toContainText(message);
    // The failure is said once, and no "1st in line" or "Converting" is left behind.
    await expect(page.getByText(message)).toHaveCount(1);
    for (const line of await said(page)) expect(line).not.toMatch(/in line|Converting|Uploading/);
    const main = page.getByTestId("process-error").getByRole("button");
    await expect(main).toHaveText("Replace file");
    await expect(main).toBeFocused();
    await page.waitForTimeout(800);
    expect(job.calls.post, "the same file is not sent again").toBe(1);

    // The button opens the file chooser (the toolbar's Replace file); the file chosen takes the failed one's place and is converted.
    const chooser = page.waitForEvent("filechooser");
    await main.click();
    await (await chooser).setFiles({ name: "open.docx", mimeType: DOCX, buffer: Buffer.from("x") });
    await expect(page.getByTestId("file-card")).toContainText("open.docx");
    await expect(page.getByTestId("file-card")).toHaveCount(1);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => job.calls.post).toBe(2);
    expect(job.calls.created).toMatchObject({ files: [{ name: "open.docx" }] });
  });

  test("AC-1829: a failure on our side keeps Try again, which sends the same file once more", async ({ page }) => {
    const message = "The conversion failed on our side and your file was deleted. Please try again.";
    const job = await open(page, { queue: [1], fail: message, failCode: "internal" });
    await pickLetter(page);
    await expect(flow(page)).toHaveAttribute("data-state", "error");
    await expect(notice(page)).toContainText(message);
    await expect(page.getByText(message)).toHaveCount(1);
    const main = page.getByTestId("process-error").getByRole("button");
    await expect(main).toHaveText("Try again");
    expect(job.calls.post).toBe(1);
    await main.click();
    await expect.poll(() => job.calls.post).toBe(2);
    expect(job.calls.created).toMatchObject({ files: [{ name: "letter.docx" }] });
  });

  test("AC-1822: a paused gate says so when the page opens, keeps Convert waiting and uploads nothing", async ({ page }) => {
    const job = await open(page, {}, { available: false, reason: "budget", resumesAt: "2027-01-01T00:00:00.000Z" });
    await expect(notice(page)).toContainText("Server tools are paused until 1 January: this month's free server budget is used up. Tools that run in your browser still work.");
    expect(job.tools.get, "asked once").toBe(1);
    await pickLetter(page);
    // Nothing starts on the file during a pause. The notice outlasts the pick, and the button says why it waits.
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await expect(notice(page)).toContainText("Server tools are paused until 1 January");
    await expect(primary(page)).toBeDisabled();
    await expect(page.getByTestId("dock-status")).toContainText("Server tools are paused");
    await expect(primary(page)).toHaveAccessibleDescription(/Server tools are paused/);
    await page.waitForTimeout(800);
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    expect([job.calls.post, job.calls.put]).toEqual([0, 0]);
    expect(job.tools.get).toBe(1);
  });

  test("AC-1822: a pause with no day, and a limit the gate reports when the job is made, are said in the gate's own words with no upload", async ({ page }, info) => {
    test.skip(!isDesktop(info.project.name), "one run is enough");
    await open(page, {}, { available: false, reason: "paused" });
    await expect(notice(page)).toContainText("Server tools are paused for now. Tools that run in your browser still work.");

    const message = "You've used your 6 free server jobs for this hour. Try again after 14:05.";
    const job = await open(page, { refuse: { status: 429, body: { code: "visitor-hour", message, retryAt: "2026-12-04T14:05:00.000Z" } } });
    await pickLetter(page);
    await expect(flow(page)).toHaveAttribute("data-state", "error");
    await expect(notice(page)).toContainText(message);
    // Refused once, and not asked again behind the visitor's back.
    await page.waitForTimeout(800);
    expect([job.calls.post, job.calls.put, job.calls.start, job.calls.del]).toEqual([1, 0, 0, 0]);
  });

  test("AC-1823: a file of another type and a file over 100 MB are refused before any upload, and start nothing", async ({ page }) => {
    const job = await open(page, { hold: "queue" });
    await page.getByTestId("file-input").setInputFiles(fx("three-pages.pdf"));
    await expect(notice(page)).toContainText("three-pages.pdf isn't a Word document, so it was skipped. This tool accepts DOCX, DOC, ODT and RTF files.");
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    // Over the limit by one byte (dropped: a file this large cannot be handed to the input from a test).
    await page.evaluate((type) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(100 * 1024 * 1024 + 1)], "thesis.docx", { type }));
      for (const event of ["dragenter", "dragover", "drop"]) document.body.dispatchEvent(new DragEvent(event, { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, DOCX);
    await expect(notice(page).filter({ hasText: "thesis.docx" })).toContainText("thesis.docx is larger than 100 MB, the limit for this tool.");
    await expect(flow(page)).toHaveAttribute("data-state", "empty");
    await expect(primary(page)).toHaveCount(0);
    expect([job.calls.post, job.calls.put]).toEqual([0, 0]);
    // The other formats it takes are let in by their extension, and each starts its own conversion.
    for (const [i, name] of ["old.doc", "notes.odt", "memo.rtf"].entries()) {
      await page.getByTestId("file-input").first().setInputFiles({ name, mimeType: "", buffer: Buffer.from("x") });
      // (From the second on, the file before it is still in, its run cancelled: the toolbar's picker replaces it.)
      await expect(page.getByTestId("file-card")).toContainText(name);
      await expect(page.getByTestId("queue-position")).toHaveText("#3");
      expect(job.calls.post).toBe(i + 1);
      await cancelRun(page);
    }
  });

  test("AC-1827: a file that takes another's place in the same moment as Cancel is the one shown and converted", async ({ page }) => {
    const job = await open(page, { hold: "queue" });
    await pickLetter(page);
    await expect(page.getByTestId("queue-position")).toHaveText("#3");
    // Cancel and the new pick in one task: the pages are still held from the cancelled run when the file arrives.
    await page.evaluate((type) => {
      document.querySelector<HTMLButtonElement>("[data-testid=cancel]")!.click();
      const input = document.querySelector<HTMLInputElement>("[data-testid=file-input]")!;
      const dt = new DataTransfer();
      dt.items.add(new File(["x"], "second.docx", { type }));
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, DOCX);
    await expect(page.getByTestId("queue-position")).toHaveText("#3");
    await expect(page.getByTestId("file-card")).toHaveCount(1);
    await expect(page.getByTestId("file-card")).toContainText("second.docx");
    await expect.poll(() => job.calls.post).toBe(2);
    expect(job.calls.created).toMatchObject({ files: [{ name: "second.docx" }] });
  });

  test("AC-1824: the privacy lines say the file is uploaded and deleted, never that nothing is uploaded; no serious axe finding in any state", async ({ page }) => {
    const job = await open(page, { hold: "queue" });
    await expect(page.getByTestId("privacy-intro")).toHaveText("Uploaded securely, deleted after 2 hours.");
    await expect(page.getByTestId("tool-guide")).toContainText("The document you upload is deleted as soon as it has been converted.");
    const all = (await page.locator("main").innerText()).toLowerCase();
    for (const lie of ["nothing is uploaded", "never uploaded", "stay on this device", "stays on this device", "never leave your device"]) expect(all, lie).not.toContain(lie);
    await expectNoSeriousAxeViolations(page, "empty");
    await pickLetter(page);
    await expect(page.getByTestId("queue-position")).toHaveText("#3");
    await expectNoSeriousAxeViolations(page, "in the queue");
    // At rest with the file in (after Cancel), then converted by the button.
    await cancelRun(page);
    await expectNoSeriousAxeViolations(page, "file picked");
    await primary(page).click();
    await expect(page.getByTestId("queue-position")).toHaveText("#3");
    job.release();
    await expect(page.getByTestId("result")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("privacy-result")).toHaveText("Deleted from our server in 2 hours.");
    await expectNoSeriousAxeViolations(page, "result");
  });

  // The F25 guards (e2e/ui/viewport-fit, tool-layout, scroll-rules, result-scroll) run this tool from the
  // registry at every size; this is the same promise at the two sizes the brief names, state by state.
  for (const [width, height] of [
    [1366, 657],
    [1280, 720],
    [390, 664],
  ] as const) {
    test(`AC-1825: at ${width}x${height} the picker, the file with Convert, the queue and Download each fit the first screen`, async ({ page }, info) => {
      test.skip(info.project.name !== (width >= 1024 ? "desktop" : "mobile"), "desktop sizes on desktop, the phone on mobile");
      await page.setViewportSize({ width, height });
      const job = await open(page, { hold: "queue", eta: 60 });
      const shots = process.env.F14_SHOTS;
      if (shots) await mkdir(shots, { recursive: true });
      const fits = async (what: string, el = primary(page)) => {
        await expect(el, what).toBeVisible();
        const box = (await el.boundingBox())!;
        expect(box.y, `${what}: top`).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height, `${what}: above the fold`).toBeLessThanOrEqual(height);
        expect(await page.evaluate(() => [window.scrollY, document.documentElement.scrollWidth - document.documentElement.clientWidth]), `${what}: no scroll needed, none sideways`).toEqual([0, 0]);
        if (shots) await page.screenshot({ path: `${shots}/${what.replace(/ /g, "-")}-${width}.png` });
      };
      await fits("empty", page.getByTestId("drop-card").getByRole("button").first());
      await fits("empty", page.getByTestId("privacy-intro"));
      // The conversion starts on the file: the queue comes first, and Cancel shows the file at rest with Convert.
      await pickLetter(page);
      await expect(page.getByTestId("queue-position")).toHaveText("#3");
      await expect(page.locator("[data-ip-dock]")).toHaveAttribute("data-ip-dock", width >= 1024 ? "row" : "bar");
      await fits("queue", pill(page));
      const working = (await page.getByTestId("action-slot").boundingBox())!;
      await cancelRun(page);
      await fits("file picked", page.getByTestId("file-card"));
      await fits("file picked");
      const slot = (await page.getByTestId("action-slot").boundingBox())!;
      for (const k of ["x", "y", "width", "height"] as const) expect(Math.abs(working[k] - slot[k]), `the pill takes the button's box (${k})`).toBeLessThanOrEqual(0.5);
      await primary(page).click();
      await expect(page.getByTestId("queue-position")).toHaveText("#3");
      job.release();
      await expect(page.getByTestId("result")).toBeVisible({ timeout: 15_000 });
      await page.getByTestId("result").evaluate((r) => Promise.all(r.getAnimations({ subtree: true }).map((a) => a.finished)));
      await expect(page.getByTestId("result-preview")).toBeVisible();
      await fits("result", page.getByRole("link", { name: "Download" }));
    });
  }

  // A Content Security Policy is fixed when a document loads, so this page must always be its own
  // document: reached by a link inside the site it would keep the other page's stricter policy and
  // the upload would be blocked; left by one, a browser tool would run under this page's wider one.
  const violates = (page: Page) =>
    page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          document.addEventListener("securitypolicyviolation", (e) => resolve(e.violatedDirective), { once: true });
          void fetch("https://storage.googleapis.com/upload/storage/v1/b/test/o?probe=1", { method: "PUT", body: "x" }).then(
            () => resolve("allowed"),
            () => setTimeout(() => resolve("failed without a violation"), 500),
          );
        }),
    );
  async function convert(page: Page) {
    await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
    await pickLetter(page);
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
  }

  test("AC-1808: from the home page by its card, the page loads as its own document and the upload goes out", async ({ page }) => {
    await mockServerTools(page, { available: true });
    const job = await mockJobs(page, { queue: [1], uploadUrl: BUCKET_UPLOAD, name: "letter.pdf" });
    await page.goto("/");
    expect(await violates(page), "the home page may not reach the upload storage").toBe("connect-src");
    await page.locator('main a[href="/word-to-pdf"]').first().click();
    await page.waitForURL("**/word-to-pdf");
    await convert(page);
    expect([job.calls.post, job.calls.put, job.calls.start]).toEqual([1, 1, 1]);
  });

  test("AC-1808: reached by an in-site transition all the same, the page loads itself again before anything is uploaded", async ({ page }) => {
    await mockServerTools(page, { available: true });
    const job = await mockJobs(page, { queue: [1], uploadUrl: BUCKET_UPLOAD, name: "letter.pdf" });
    await page.goto("/rotate-pdf");
    await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
    await page.evaluate(() => void (window as unknown as { next: { router: { push(path: string): void } } }).next.router.push("/word-to-pdf"));
    await page.waitForURL("**/word-to-pdf");
    // The document that carried Rotate's policy is replaced by one loaded for this page.
    await expect.poll(() => page.evaluate(() => performance.getEntriesByType("navigation")[0].name).catch(() => ""), { timeout: 15_000 }).toMatch(/\/word-to-pdf$/);
    await convert(page);
    expect(job.calls.put).toBe(1);
  });

  test("AC-1808: leaving by a link, or by Back, the next page is a new document under the strict policy", async ({ page }) => {
    await mockServerTools(page, { available: true });
    const job = await mockJobs(page, { queue: [1], uploadUrl: BUCKET_UPLOAD, name: "letter.pdf" });
    const loadedFor = () => page.evaluate(() => new URL(performance.getEntriesByType("navigation")[0].name).pathname).catch(() => "loading");
    await page.goto("/rotate-pdf");
    await page.goto("/word-to-pdf");
    await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
    // By a link (the logo): the home page arrives as its own document.
    await page.locator("header").getByRole("link", { name: "BerryPDF home" }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/");
    await expect.poll(loadedFor, { timeout: 15_000 }).toBe("/");
    expect(await violates(page), "the home page reached from Word to PDF").toBe("connect-src");

    // Back to the tool: again its own document, so the upload still goes out.
    await page.goBack();
    await expect.poll(loadedFor, { timeout: 15_000 }).toBe("/word-to-pdf");
    await convert(page);
    expect(job.calls.put).toBe(1);

    // Back again, to a browser tool: loaded whole, under the strict policy.
    await page.goBack();
    await expect.poll(loadedFor, { timeout: 15_000 }).toBe("/rotate-pdf");
    await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
    expect(await violates(page), "a browser tool reached by Back from Word to PDF").toBe("connect-src");
  });

  test("AC-1808: with a file picked, Leave in the \"Leave this tool?\" dialog is a full load too, and a link within the page keeps the file", async ({ page }) => {
    await open(page, { hold: "queue" });
    await pickLetter(page);
    await cancelRun(page);
    // A link within the page (the skip link's target): no reload, the file is still there.
    await page.evaluate(() => {
      const a = Object.assign(document.createElement("a"), { href: "#main", textContent: "to main" });
      document.body.append(a);
      a.click();
    });
    await expect.poll(() => new URL(page.url()).hash).toBe("#main");
    await expect(page.getByTestId("file-card")).toHaveCount(1);
    await expect(flow(page)).toHaveAttribute("data-state", "ready");

    // The visitor answers once, in our dialog: the browser's own "Leave site?" prompt does not follow.
    const prompts: string[] = [];
    page.on("dialog", (dialog) => {
      prompts.push(dialog.type());
      void dialog.accept();
    });
    await page.locator("header").getByRole("link", { name: "BerryPDF home" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Leave" }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/");
    await expect.poll(() => page.evaluate(() => new URL(performance.getEntriesByType("navigation")[0].name).pathname).catch(() => "loading"), { timeout: 15_000 }).toBe("/");
    expect(await violates(page), "the home page reached through the Leave dialog").toBe("connect-src");
    expect(prompts).toEqual([]);
  });

  test("AC-1808: taken down by the router from code, the page that follows is loaded whole all the same", async ({ page }) => {
    await open(page);
    await page.evaluate(() => void (window as unknown as { next: { router: { push(path: string): void } } }).next.router.push("/rotate-pdf"));
    await expect.poll(() => page.evaluate(() => new URL(performance.getEntriesByType("navigation")[0].name).pathname).catch(() => "loading"), { timeout: 15_000 }).toBe("/rotate-pdf");
    await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
    expect(await violates(page), "a browser tool reached by a router push from Word to PDF").toBe("connect-src");
  });

  test("AC-1808: the result offers no hand-over to a browser tool, which would open it under this page's policy", async ({ page }) => {
    await open(page, { queue: [1] });
    await convert(page);
    await expect(page.getByTestId("result")).toBeVisible();
    await expect(page.getByTestId("result").getByTestId("continue-more")).toHaveCount(0);
    await expect(page.getByTestId("result").getByRole("button", { name: /^(Merge|Compress|Protect)/ })).toHaveCount(0);
  });
});
