/**
 * What the PDF to PowerPoint and PDF to Excel specs share (spec docs/specs/f14-pdf-to-office.md §5 and §6
 * "The page"): both pages are the one `OfficeTool` with a `kind` of their own, so what `OfficeTool` does for
 * every kind (the scan notice and its hand-over, the password, the turned-away files, the result card, the
 * fit) is tested by the same tests, registered per tool with `sharedOfficeTests`. Each spec adds what is its
 * tool's own: what the downloaded file holds, and its options.
 *
 * As in pdf-to-word.spec.ts, two pages are under test: the tool itself with the converter of `lib/office`,
 * and `/test-fixtures/<slug>`, the same page component and options with a stand-in converter
 * (src/tools/test-fixture/OfficeFixture.tsx) that writes what it was asked for into the file.
 */
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { FIXTURES_OFF, fixturesServed } from "../support/fixtures";
import { dialog, downloadResult, flow, passwordField, pick, primary, run, startOver, unzip } from "../support/flow";

export type OfficePage = {
  slug: string;
  /** The page heading. */
  title: string;
  /** The main button at rest. */
  action: string;
  extension: string;
  /** The part of the stand-in's file that holds its words. */
  part: string;
  /** The result's heading for one file. */
  heading: string;
  /** Several files: the ZIP's name and what its lead counts. */
  zip: string;
  noun: string;
  /** The stand-in's words for the options a first visit starts on ("" for a tool with none). */
  firstOptions: string;
  /** A PDF from tests/fixtures or lib/office/fixtures that the real converter turns into a file. */
  plain: string;
  /** The ACs of the shared tests: the scan, password and turned-away files; the fit; the result card. */
  ac: { files: string; fit: string; result: string };
};

export const OFFICE_FIXTURE = (name: string) => `src/lib/office/fixtures/${name}`;
export const SCAN_WORDS = "This PDF is a scan. Run OCR first to get text you can edit.";
export const toolPath = (o: OfficePage) => `/${o.slug}`;
export const standInPath = (o: OfficePage) => `/test-fixtures/${o.slug}`;

export async function open(page: Page, o: Pick<OfficePage, "slug">, path: string, ...names: string[]) {
  // Each test starts on the first options; a test that reloads to check what is remembered sets `office-keep`.
  await page.addInitScript((key) => {
    if (!sessionStorage.getItem("office-keep")) localStorage.removeItem(key);
  }, `berrypdf:${o.slug}-options`);
  await page.goto(path);
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  if (!names.length) return;
  await pick(page, ...names);
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
}
/** Picks a file locked with the password "test" and opens it at the one prompt. */
export async function unlock(page: Page, name: string) {
  await pick(page, name);
  await expect(dialog(page)).toContainText(name);
  await passwordField(page).fill("test");
  await dialog(page).getByRole("button", { name: "Unlock" }).click();
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
}
export const notice = (page: Page, words: string) => page.getByTestId("notice").filter({ hasText: words });
/** Everything a page sends that is not a GET to this site (blob: and data: URLs never leave the tab). */
export function watchSent(page: Page, baseURL: string) {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (/^(blob|data):/.test(r.url())) return;
    if (r.method() !== "GET" || new URL(r.url()).origin !== new URL(baseURL).origin) sent.push(`${r.method()} ${r.url()}`);
  });
  return sent;
}
/** The words of one XML part of a package, with the tags taken out. */
export const wordsOf = (pkg: Uint8Array, part: string) => new TextDecoder().decode(unzip(pkg)[part]).replace(/<[^>]+>/g, "");
export const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
/** The strict policy of a browser tool's page: connections to this site only. */
export async function expectBrowserTool(page: Page, o: OfficePage) {
  const response = await page.goto(toolPath(o));
  const csp = response!.headers()["content-security-policy"];
  expect(csp.split(";").map((d) => d.trim()), "the strict policy: this site only").toContain("connect-src 'self'");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(o.title);
  await expect(page.getByTestId("privacy-intro")).toHaveText("Your files stay on this device.");
  await expect(page.getByTestId("coming-soon")).toHaveCount(0);
}
/** The element is whole on the first screen, and the page has no sideways scroll. */
export async function fitsFirstScreen(page: Page, what: string, el = primary(page)) {
  const { width, height } = page.viewportSize()!;
  await expect(el, `${what} at ${width}`).toBeVisible();
  // Measured where it comes to rest: a sheet or popover it sits in has finished sliding in (motion that never ends is not waited for).
  await el.evaluate((e) => Promise.all((e.closest("dialog, [role=dialog]") ?? e).getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => undefined))));
  const box = (await el.boundingBox())!;
  expect(box.y, `${what} at ${width}: below the top`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${what} at ${width}: above the fold`).toBeLessThanOrEqual(height);
  expect(box.x, `${what} at ${width}: inside the left edge`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${what} at ${width}: inside the right edge`).toBeLessThanOrEqual(width);
  expect(await noSidewaysScroll(page), `${what} at ${width}: no sideways scroll`).toBe(true);
}
export const SCREENS = [
  [1366, 657],
  [390, 664],
] as const;
/** The stand-in's words for a file: what the page asked the converter for. */
const asked = (o: OfficePage, name: string, pages: string, password: "given" | "none", options = o.firstOptions) => [name, `${pages} pages`, ...(options ? [options] : []), `password=${password}`].join("|");
export const askedFor = (o: OfficePage, name: string, pages: number, options?: string) => asked(o, name, String(pages), "none", options);

/** The tests of what `OfficeTool` gives every kind. `loaded`: more to check on the loaded screen (the tool's options). */
export function sharedOfficeTests(o: OfficePage, loaded?: (page: Page, width: number) => Promise<void>) {
  test.describe(`${o.title}, the tool: what every PDF to Office page does`, () => {
    test(`${o.ac.files}: a scanned PDF is named as one before converting, with the way to OCR`, async ({ page }) => {
      await open(page, o, toolPath(o), "scanned.pdf");
      await expect(notice(page, SCAN_WORDS)).toBeVisible();
      await expect(notice(page, SCAN_WORDS).getByRole("button", { name: "OCR PDF", exact: true })).toBeVisible();
      // Converting anyway is still allowed.
      await expect(primary(page)).toBeEnabled();
      // A PDF with text gets no such notice: the check has run by the time the converter it loads with is in.
      await open(page, o, toolPath(o), o.plain);
      await expect(page.getByTestId("page-tile").first()).toBeVisible();
      await run(page);
      await expect(notice(page, "is a scan")).toHaveCount(0);
    });

    test(`${o.ac.files}: a damaged PDF and a wrong type are turned away in the shared words`, async ({ page }) => {
      await open(page, o, toolPath(o));
      await pick(page, "notes.txt");
      await expect(page.getByRole("alert").filter({ hasText: "notes.txt isn't a PDF, so it was skipped. This tool accepts PDF files." })).toBeVisible();
      await expect(flow(page)).toHaveAttribute("data-state", "empty");
      await pick(page, "corrupt.pdf");
      const damaged = page.getByRole("alert").filter({ hasText: "corrupt.pdf couldn't be opened. It may be damaged or not really a PDF." });
      await expect(damaged).toBeVisible();
      // The shared hand-over: the tool that may mend it.
      await expect(damaged.getByRole("button", { name: "Repair PDF", exact: true })).toBeVisible();
      await expect(flow(page)).toHaveAttribute("data-state", "empty");
    });

    test(`${o.ac.fit}: the empty and loaded screens fit a laptop and a phone, with no serious axe finding`, async ({ page }) => {
      for (const [width, height] of SCREENS) {
        await page.setViewportSize({ width, height });
        await open(page, o, toolPath(o));
        await fitsFirstScreen(page, "the title", page.getByRole("heading", { level: 1 }));
        await fitsFirstScreen(page, "the picker", page.getByTestId("drop-card").getByRole("button").first());
        await fitsFirstScreen(page, "the privacy line", page.getByTestId("privacy-intro"));
        await expectNoSeriousAxeViolations(page, `${o.title}, empty, ${width}`);
        await pick(page, "sixty-pages.pdf");
        await expect(flow(page)).toHaveAttribute("data-state", "ready");
        await expect(primary(page)).toHaveText(o.action);
        await fitsFirstScreen(page, o.action);
        await loaded?.(page, width);
        await expectNoSeriousAxeViolations(page, `${o.title}, loaded, ${width}`);
      }
    });
  });

  test.describe(`${o.title}, the page around a stand-in converter`, () => {
    test.skip(!fixturesServed, FIXTURES_OFF);

    test(`${o.ac.result}: the result card names the file with its page count and size and shows the PDF's first page`, async ({ page, baseURL }) => {
      const sent = watchSent(page, baseURL!);
      await open(page, o, standInPath(o), "three-pages.pdf");
      await run(page);
      const result = page.getByTestId("result");
      await expect(result.getByRole("heading", { level: 2 })).toHaveText(o.heading);
      await expect(page.getByTestId("result-name")).toHaveText(`three-pages${o.extension}`);
      await expect(result.locator("#ip-result-summary")).toHaveText(/^3 pages, [\d.,]+ (B|KB)\.$/);
      await expect(page.getByTestId("privacy-result")).toHaveText("Done on this device. Never uploaded.");
      // The Office file is not drawn here: the picture is the first page of the PDF, drawn whole.
      const picture = result.locator("img[data-testid=result-preview]");
      await expect(picture).toBeVisible();
      await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(300);
      const out = await downloadResult(page);
      expect(out.name).toBe(`three-pages${o.extension}`);
      expect(wordsOf(out.bytes, o.part)).toBe(askedFor(o, "three-pages.pdf", 3));
      expect(sent, "only GET requests to this site").toEqual([]);
    });

    test(`${o.ac.result}: two PDFs come back as one ZIP of two files, each listed on the result`, async ({ page }) => {
      await open(page, o, standInPath(o), "alpha.pdf", "bravo.pdf");
      await run(page);
      const result = page.getByTestId("result");
      await expect(result.getByRole("heading", { level: 2 })).toHaveText("Your files are ready");
      await expect(page.getByTestId("result-name")).toHaveText(o.zip);
      await expect(result.locator("#ip-result-summary")).toHaveText(new RegExp(`^2 ${o.noun}, `));
      await expect(result).toContainText(`alpha${o.extension}`);
      await expect(result).toContainText(`bravo${o.extension}`);
      const inside = unzip((await downloadResult(page)).bytes);
      expect(Object.keys(inside)).toEqual([`alpha${o.extension}`, `bravo${o.extension}`]);
      expect(wordsOf(inside[`bravo${o.extension}`], o.part)).toContain("bravo.pdf|");
    });

    test(`${o.ac.files}: a scan is named before converting, hands the file to OCR in one press, and can still be converted`, async ({ page }) => {
      await open(page, o, standInPath(o), "scanned.pdf");
      await expect(notice(page, SCAN_WORDS)).toBeVisible();
      await expect(flow(page)).toHaveAttribute("data-state", "ready");
      // Converting anyway is allowed, and answers the notice: it never lies over the result.
      await run(page);
      await expect(page.getByTestId("result-name")).toHaveText(`scanned${o.extension}`);
      await expect(notice(page, "is a scan")).toHaveCount(0);
      await startOver(page);
      await expect(notice(page, "is a scan")).toHaveCount(0);

      // With several files in, the notice names the scan; a file that is not one gets none.
      await pick(page, "alpha.pdf", "scanned.pdf");
      await expect(flow(page)).toHaveAttribute("data-state", "ready");
      await expect(notice(page, "scanned.pdf is a scan. Run OCR first to get text you can edit.")).toBeVisible();
      await expect(notice(page, "is a scan")).toHaveCount(1);

      // The hand-over: OCR opens with the same file loaded.
      await open(page, o, standInPath(o), "scanned.pdf");
      await notice(page, SCAN_WORDS).getByRole("button", { name: "OCR PDF", exact: true }).click();
      await expect(page).toHaveURL(/\/ocr-pdf$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("OCR PDF");
      await expect(flow(page)).toHaveAttribute("data-state", "ready");
      await expect(page.getByTestId("page-tile")).toHaveCount(2);
    });

    test(`${o.ac.files}: a password-protected PDF asks once, and the converter is given the password`, async ({ page }) => {
      await open(page, o, standInPath(o));
      await unlock(page, "aes-128.pdf");
      await run(page);
      await expect(dialog(page)).toHaveCount(0);
      const words = wordsOf((await downloadResult(page)).bytes, o.part);
      expect(words).toMatch(/^aes-128\.pdf\|\d+ pages\|/);
      expect(words.replace(/\|\d+ pages\|/, "|n pages|")).toBe(asked(o, "aes-128.pdf", "n", "given"));
    });

    test(`${o.ac.files}: a file whose owner has switched off copying waits for its owner password, as for PDF to text`, async ({ page }) => {
      await open(page, o, standInPath(o));
      // Opened with its user password, this file still denies copying.
      await unlock(page, "user-pw.pdf");
      await expect(page.getByRole("alert").filter({ hasText: "user-pw.pdf has limited permissions" }).getByRole("button", { name: "Enter owner password" })).toBeVisible();
      await expect(primary(page)).toBeDisabled();
    });

    test(`${o.ac.fit}: the result fits a laptop and a phone with Download in view, and has no serious axe finding`, async ({ page }) => {
      for (const [width, height] of SCREENS) {
        await page.setViewportSize({ width, height });
        await open(page, o, standInPath(o), "sixty-pages.pdf");
        await run(page);
        await fitsFirstScreen(page, "Download", page.getByRole("link", { name: "Download" }));
        await expect(page.getByTestId("result-name")).toHaveText(`sixty-pages${o.extension}`);
        await expectNoSeriousAxeViolations(page, `${o.title}, result, ${width}`);
      }
    });
  });
}
