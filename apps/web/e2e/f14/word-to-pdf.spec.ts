/**
 * F14 Word to PDF (docs/specs/f14-word-to-pdf.md, AC-1820…1825): the page against a mocked job API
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

async function pickLetter(page: Page) {
  await page.getByTestId("file-input").setInputFiles(fx("letter.docx"));
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
}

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
  test("AC-1820: a .docx is uploaded, waits in line (#3, #1), is converted and comes back as <name>.pdf in the result card", async ({ page }) => {
    const job = await open(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Word to PDF");
    await expect(page.getByTestId("drop-card").getByRole("button").first()).toHaveAccessibleName("Choose document");
    await expect(page.getByTestId("limits")).toContainText("One DOCX, DOC, ODT or RTF, up to 100 MB");
    await pickLetter(page);
    // One file tile: the document is not opened here, so it shows a sheet with its format and its size.
    await expect(page.getByTestId("file-card")).toHaveCount(1);
    await expect(page.getByTestId("file-card")).toContainText("letter.docx");
    await expect(page.getByTestId("file-sheet")).toContainText("DOCX");
    await expect(page.getByTestId("file-meta")).toHaveText(/^\d+ (bytes|B|KB)$/i);
    await expect(page.getByTestId("page-tile")).toHaveCount(0);
    await expect(primary(page)).toHaveText("Convert to PDF");
    await expect(primary(page)).toBeEnabled();
    expect(job.calls.post, "nothing is sent before Convert").toBe(0);

    await watchPill(page);
    await primary(page).click();
    await expect(page.getByTestId("queue-position")).toHaveText("#3");
    await expect(pill(page)).toContainText("Keep this tab open.");
    await expect(flow(page)).toHaveAttribute("data-state", "done", { timeout: 15_000 });
    const log = await pillLog(page);
    expect(log.phases).toEqual(["upload", "queue", "work", "done"]);
    expect(log.places).toEqual(["#3", "#1"]);

    // The job as the spec's API takes it: created with the file's name, size and type, the bytes put to the bucket, then started.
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
    await pickLetter(page);
    await page.waitForLoadState("networkidle");
    const before = await Promise.all(scripts.map((s) => s.body));
    expect(before.some(isKeyChunk), "the library is not fetched before a job starts").toBe(false);

    const stored = () => page.evaluate(() => [document.cookie, Object.keys(localStorage).sort(), Object.keys(sessionStorage).sort()]);
    const storedBefore = await stored();
    await primary(page).click();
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
    await primary(page).click();
    await expect(page.getByTestId("queue-position")).toHaveText("#3");
    await expect(pill(page)).toContainText("About 1 min. Keep this tab open.");
    await pill(page).getByRole("button", { name: "Cancel" }).click();
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await expect(notice(page)).toContainText("Cancelled. Your upload was deleted.");
    await expect(primary(page)).toBeFocused();
    expect(job.calls.del).toBe(1);
    const asked = job.calls.get;
    await page.waitForTimeout(1800);
    expect(job.calls.get, "no status call after Cancel").toBe(asked);
    expect(job.calls.del).toBe(1);
  });

  test("AC-1822: a paused gate says so when the page opens, keeps Convert waiting and uploads nothing", async ({ page }) => {
    const job = await open(page, {}, { available: false, reason: "budget", resumesAt: "2027-01-01T00:00:00.000Z" });
    await expect(notice(page)).toContainText("Server tools are paused until 1 January: this month's free server budget is used up. Tools that run in your browser still work.");
    expect(job.tools.get, "asked once").toBe(1);
    await pickLetter(page);
    // The notice outlasts the pick, and the button says why it waits.
    await expect(notice(page)).toContainText("Server tools are paused until 1 January");
    await expect(primary(page)).toBeDisabled();
    await expect(page.getByTestId("dock-status")).toContainText("Server tools are paused");
    await expect(primary(page)).toHaveAccessibleDescription(/Server tools are paused/);
    expect([job.calls.post, job.calls.put]).toEqual([0, 0]);
    expect(job.tools.get).toBe(1);
  });

  test("AC-1822: a pause with no day, and a limit the gate reports at Convert, are said in the gate's own words with no upload", async ({ page }, info) => {
    test.skip(!isDesktop(info.project.name), "one run is enough");
    await open(page, {}, { available: false, reason: "paused" });
    await expect(notice(page)).toContainText("Server tools are paused for now. Tools that run in your browser still work.");

    const message = "You've used your 6 free server jobs for this hour. Try again after 14:05.";
    const job = await open(page, { refuse: { status: 429, body: { code: "visitor-hour", message, retryAt: "2026-12-04T14:05:00.000Z" } } });
    await pickLetter(page);
    await primary(page).click();
    await expect(flow(page)).toHaveAttribute("data-state", "error");
    await expect(notice(page)).toContainText(message);
    expect([job.calls.post, job.calls.put, job.calls.start, job.calls.del]).toEqual([1, 0, 0, 0]);
  });

  test("AC-1823: a file of another type and a file over 100 MB are refused before any upload", async ({ page }) => {
    const job = await open(page);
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
    // The other formats it takes are let in by their extension.
    for (const name of ["old.doc", "notes.odt", "memo.rtf"]) {
      await page.getByTestId("file-input").first().setInputFiles({ name, mimeType: "", buffer: Buffer.from("x") });
      if (await page.getByRole("dialog", { name: /^Replace / }).isVisible()) await page.getByRole("dialog").getByRole("button", { name: "Replace", exact: true }).click();
      await expect(page.getByTestId("file-card")).toContainText(name);
    }
  });

  test("AC-1824: the privacy lines say the file is uploaded and deleted, never that nothing is uploaded; no serious axe finding in any state", async ({ page }) => {
    const job = await open(page, { hold: "queue" });
    await expect(page.getByTestId("privacy-intro")).toHaveText("Uploaded securely, deleted after 2 hours.");
    await expect(page.getByTestId("tool-guide")).toContainText("The document you upload is deleted as soon as it has been converted.");
    const all = (await page.locator("main").innerText()).toLowerCase();
    for (const lie of ["nothing is uploaded", "never uploaded", "stay on this device", "stays on this device", "never leave your device"]) expect(all, lie).not.toContain(lie);
    await expectNoSeriousAxeViolations(page, "empty");
    await pickLetter(page);
    await expectNoSeriousAxeViolations(page, "file picked");
    await primary(page).click();
    await expect(page.getByTestId("queue-position")).toHaveText("#3");
    await expectNoSeriousAxeViolations(page, "in the queue");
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
      await pickLetter(page);
      await expect(page.locator("[data-ip-dock]")).toHaveAttribute("data-ip-dock", width >= 1024 ? "row" : "bar");
      await fits("file picked", page.getByTestId("file-card"));
      await fits("file picked");
      const slot = (await page.getByTestId("action-slot").boundingBox())!;
      await primary(page).click();
      await expect(page.getByTestId("queue-position")).toHaveText("#3");
      await fits("queue", pill(page));
      const working = (await page.getByTestId("action-slot").boundingBox())!;
      for (const k of ["x", "y", "width", "height"] as const) expect(Math.abs(working[k] - slot[k]), `the pill takes the button's box (${k})`).toBeLessThanOrEqual(0.5);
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
    await primary(page).click();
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
    await open(page);
    await pickLetter(page);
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
