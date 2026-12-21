/**
 * The editor's landing (/edit-pdf, /sign-pdf) says why a file was turned away with the shared floating
 * notice, in the place every tool page uses: bottom centre, inside the first screen, with a Dismiss and,
 * for a file that would not open, the way to Repair PDF. (UI audit 20 Dec 2026, finding 1: its own pill
 * under the card fell below the fold at 1280x632 and 390x664.)
 */
import { expect, test, type Page } from "@playwright/test";

const fixture = (name: string) => `tests/fixtures/${name}`;
const corpus = (name: string) => `../../tests/parity/editor/${name}`;

/** The laptop and phone screens of micro-check M12; each project checks its own. */
async function land(page: Page, mobile: boolean, path = "/edit-pdf") {
  await page.setViewportSize(mobile ? { width: 390, height: 664 } : { width: 1280, height: 632 });
  await page.goto(path);
  await expect(page.getByTestId("editor")).toHaveAttribute("data-hydrated", "true");
}

const notice = (page: Page) => page.getByTestId("notice");

for (const path of ["/edit-pdf", "/sign-pdf"]) {
  test(`${path}: a file that is not a PDF is named in a notice on the first screen, clear of the picker`, async ({ page, isMobile }) => {
    await land(page, isMobile, path);
    await page.getByTestId("editor-input").setInputFiles(fixture("notes.txt"));
    const alert = notice(page).getByRole("alert");
    await expect(alert).toContainText("notes.txt isn't a PDF");
    await expect(notice(page)).toBeInViewport({ ratio: 1 });
    // Bottom centre, as on a tool page: under the card, never over the button that takes the next file.
    const box = (await notice(page).boundingBox())!;
    const view = page.viewportSize()!;
    expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThanOrEqual(1);
    expect(view.height - (box.y + box.height)).toBeLessThanOrEqual(24);
    const card = (await page.locator(".mp-dropcard").boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(card.y + card.height);
    // The editor did not open.
    await expect(page.getByTestId("editor")).toHaveAttribute("data-state", "empty");
    // It goes away when asked to.
    await notice(page).getByRole("button", { name: /^Dismiss/ }).click();
    await expect(notice(page)).toHaveCount(0);
  });
}

test("a file that will not open offers Repair PDF, which takes the file there", async ({ page, isMobile }) => {
  await land(page, isMobile);
  await page.getByTestId("editor-input").setInputFiles(fixture("corrupt.pdf"));
  await expect(notice(page)).toContainText("corrupt.pdf couldn't be opened");
  await expect(notice(page)).toBeInViewport({ ratio: 1 });
  // The picker went away while the file was tried: back on the landing, it has focus for the next file.
  await expect(page.getByTestId("editor")).toHaveAttribute("data-state", "empty");
  await expect(page.getByRole("button", { name: "Choose PDF" })).toBeFocused();
  await notice(page).getByRole("button", { name: "Repair PDF" }).click();
  await expect(page).toHaveURL(/\/repair-pdf$/);
  await expect(page.getByTestId("tool-flow")).toContainText("corrupt.pdf");
});

test("an empty file and a wrong type offer no repair", async ({ page, isMobile }) => {
  await land(page, isMobile);
  // A damaged file first: the offer comes from a part fetched on demand, and from here on it is loaded,
  // so an offer that was coming would be there by the time the next notice is read.
  await page.getByTestId("editor-input").setInputFiles(fixture("corrupt.pdf"));
  await expect(notice(page).getByRole("button", { name: "Repair PDF" })).toBeVisible();
  await page.getByTestId("editor-input").setInputFiles({ name: "nothing.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(0) });
  await expect(notice(page)).toHaveCount(1);
  await expect(notice(page)).toContainText("nothing.pdf couldn't be opened");
  await expect(notice(page).getByRole("button", { name: "Repair PDF" })).toHaveCount(0);
  // The next file's notice takes the last one's place: one notice, never a pile.
  await page.getByTestId("editor-input").setInputFiles(fixture("notes.txt"));
  await expect(notice(page)).toHaveCount(1);
  await expect(notice(page)).toContainText("notes.txt isn't a PDF");
  await expect(notice(page).getByRole("button", { name: "Repair PDF" })).toHaveCount(0);
});

test("a good file after a refused one opens the editor, and the notice is gone for good", async ({ page, isMobile }) => {
  await land(page, isMobile);
  await page.getByTestId("editor-input").setInputFiles(fixture("corrupt.pdf"));
  await expect(notice(page).getByRole("button", { name: "Repair PDF" })).toBeVisible();
  await page.getByTestId("editor-input").setInputFiles(corpus("report-form-3p.pdf"));
  await expect(page.getByTestId("editor")).toHaveAttribute("data-state", "open");
  await expect(notice(page)).toHaveCount(0);
});

test("over an open document, a file that will not open says so above the editor's own messages, with no way out past its edits", async ({ page, isMobile }) => {
  await land(page, isMobile);
  // The landing's offer first, so the part it comes from is loaded before the same file is tried again.
  await page.getByTestId("editor-input").setInputFiles(fixture("corrupt.pdf"));
  await expect(notice(page).getByRole("button", { name: "Repair PDF" })).toBeVisible();
  await page.getByTestId("editor-input").setInputFiles(corpus("report-form-3p.pdf"));
  await expect(page.getByTestId("editor")).toHaveAttribute("data-state", "open");
  await page.getByTestId("open-input").setInputFiles(fixture("corrupt.pdf"));
  await expect(notice(page)).toContainText("corrupt.pdf couldn't be opened");
  // The document that was open stays open, and the notice can be read and closed: all of it on screen.
  await expect(page.getByTestId("editor")).toHaveAttribute("data-state", "open");
  await expect(notice(page)).toBeInViewport({ ratio: 1 });
  // Repair PDF would leave the page without the editor's "close without downloading?" question: not offered here.
  await expect(notice(page).getByRole("button", { name: "Repair PDF" })).toHaveCount(0);
  const place = await notice(page).evaluate((el) => {
    const box = el.getBoundingClientRect();
    const toasts = document.querySelector(".ed-toasts")!.getBoundingClientRect();
    return { centre: box.left + box.width / 2, bottom: box.bottom, top: box.top, toasts: toasts.bottom, header: document.querySelector("header")!.getBoundingClientRect().bottom, width: innerWidth };
  });
  // Bottom centre, a message row above where the editor's own messages start (so one never covers the
  // other), and nowhere near the site header where the title and Download are.
  expect(Math.abs(place.centre - place.width / 2)).toBeLessThanOrEqual(1);
  expect(place.bottom).toBeLessThanOrEqual(place.toasts - 56);
  expect(place.top).toBeGreaterThan(place.header + 100);
  await notice(page).getByRole("button", { name: /^Dismiss/ }).click();
  await expect(notice(page)).toHaveCount(0);
});
