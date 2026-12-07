/**
 * What HTML to PDF's e2e specs share (e2e/f14/html-to-pdf.spec.ts, html-to-pdf-flow.spec.ts): the page
 * opened against the mocked job API, the two dialogs, and the words the page says.
 */
import { expect, type Page } from "@playwright/test";
import { flow, fx } from "./flow";
import { BUCKET_UPLOAD, mockJobs, mockServerTools, type MockJobOpts } from "./jobs";

export const notice = (page: Page) => page.getByTestId("notice");
export const DEFAULTS = { size: "a4", orientation: "portrait", margin: "small" };

export async function open(page: Page, job: MockJobOpts = {}) {
  await mockServerTools(page, { available: true });
  const calls = await mockJobs(page, { queue: [2, 1], uploadUrl: BUCKET_UPLOAD, name: "page.pdf", ...job });
  await page.goto("/html-to-pdf");
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  return calls;
}

export async function pickPage(page: Page) {
  await page.getByTestId("file-input").setInputFiles(fx("page.html"));
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
}

export const pasteButton = (page: Page) => page.getByRole("button", { name: "Paste HTML" });
export const pasteBox = (page: Page) => page.getByRole("dialog", { name: "Paste HTML" });

/** Spec §3.4 and §3.5: the words, as the page says them. */
export const WORDS = {
  hint: "Our server loads the page, so it must be public. Pages behind a sign-in won't work.",
  // Section 4.4: the one privacy sentence (AC-1899 holds it to the constant, the FAQ and /privacy).
  privacy: "The address is sent to our server when you select Convert to PDF and deleted when the task ends; the PDF and its name are deleted within 2 hours, or at once if you cancel.",
  ourFault: "The conversion failed on our side and the address was deleted. Try again.",
  empty: "Type or paste a web address first.",
  invalid: "That isn't a web address. Try one like https://example.com/page.",
  refused: "Only public web pages can be converted, not private networks or this site.",
  unreachable: "We couldn't load a web page from that address. Check that it opens in your browser without signing in, or change the address.",
  timeout: "This page took too long to load and convert. Try again in a moment.",
  tooLarge: "This page is too large to convert: it loads more than 60 MB or makes a PDF over 50 MB.",
};
export const ADDRESS = "https://www.example.com/docs/pricing?x=1";
export const RENDER_WAKE = { method: "POST", body: JSON.stringify({ target: "render" }), key: "", postsBefore: 0 };
export const addressButton = (page: Page) => page.getByRole("button", { name: "Web address" });
export const addressBox = (page: Page) => page.getByRole("dialog", { name: "Web address" });
export const addressField = (page: Page) => addressBox(page).getByRole("textbox", { name: "Web address" });

/** The address typed into the dialog and added: the tool is loaded with its one tile. */
export async function addAddress(page: Page, text = ADDRESS) {
  await addressButton(page).click();
  await addressField(page).fill(text);
  await addressBox(page).getByRole("button", { name: "Add address" }).click();
  await expect(addressBox(page)).toBeHidden();
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
}
