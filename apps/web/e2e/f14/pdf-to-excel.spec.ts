/**
 * F14 PDF to Excel, the page: spec docs/specs/f14-pdf-to-office.md §6 "The page", AC-1975 to AC-1978.
 * What every PDF to Office page does is in office-pages.ts; here is what is Excel's own: the workbook and
 * the CSV the real converter hands out, a run that finds nothing, and the three choices (Content in the
 * options row, Sheets and Format behind More options).
 */
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { FIXTURES_OFF, fixturesServed } from "../support/fixtures";
import { backToOptions, dialog, downloadResult, flow, pick, primary, run, startOver, unzip } from "../support/flow";
import { isDesktop, menuLinks, openHydrated, openMenu } from "../f2/support";
import { askedFor, expectBrowserTool, fitsFirstScreen, noSidewaysScroll, notice, OFFICE_FIXTURE, open, SCREENS, sharedOfficeTests, standInPath, toolPath, unlock, watchSent, wordsOf, type OfficePage } from "./office-pages";

const EXCEL: OfficePage = {
  slug: "pdf-to-excel",
  title: "PDF to Excel",
  action: "Convert to Excel",
  extension: ".xlsx",
  part: "xl/worksheets/sheet1.xml",
  heading: "Your Excel file is ready",
  zip: "berrypdf-excel.zip",
  noun: "workbooks",
  firstOptions: "content=tables|sheets=per-table|format=xlsx",
  plain: OFFICE_FIXTURE("ledger.pdf"),
  ac: { files: "AC-1976", fit: "AC-1977", result: "AC-1977" },
};
const TOOL = toolPath(EXCEL);
const STAND_IN = standInPath(EXCEL);
const NOTHING = "No tables were found. Try Whole page.";

const content = (page: Page) => page.locator("[data-ip-dock]").getByRole("radiogroup", { name: "Content" });
const contentChoice = (page: Page, name: "Tables only" | "Whole page") => content(page).getByRole("radio", { name, exact: true });
const more = (page: Page) => page.getByTestId("more-options");
/** The open More options: a popover from 1024 px, a dialog or bottom sheet below it. */
const moreBody = (page: Page) => page.getByTestId("more-options-dialog");
const sheets = (page: Page) => moreBody(page).getByLabel("Sheets", { exact: true });
const format = (page: Page) => moreBody(page).getByLabel("Format", { exact: true });
async function openMore(page: Page) {
  await more(page).click();
  await expect(moreBody(page)).toBeVisible();
}
const closeMore = async (page: Page) => {
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(moreBody(page)).toHaveCount(0);
};
/** One choice behind More options, set and the options closed again. */
async function choose(page: Page, field: (page: Page) => ReturnType<typeof sheets>, value: string) {
  await openMore(page);
  await field(page).selectOption(value);
  await closeMore(page);
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
/** A sheet's rows, each a map from its cells' columns to the cell as written: its type (`t`, absent for a number or a date) and its value. */
function rowsOf(xlsx: Uint8Array, sheet = "xl/worksheets/sheet1.xml") {
  return [...text(unzip(xlsx)[sheet]).matchAll(/<row\b[^>]*>(.*?)<\/row>/g)].map(
    (row) => new Map([...row[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|><v>([^<]*)<\/v><\/c>)/g)].map((c) => [c[1], { type: c[2].match(/\bt="(\w+)"/)?.[1], value: c[3] }])),
  );
}
const stringsOf = (xlsx: Uint8Array) => [...text(unzip(xlsx)["xl/sharedStrings.xml"]).matchAll(/<si><t[^>]*>([^<]*)<\/t><\/si>/g)].map((m) => m[1]);
const sheetNames = (xlsx: Uint8Array) => [...text(unzip(xlsx)["xl/workbook.xml"]).matchAll(/<sheet name="([^"]*)"/g)].map((m) => m[1]);

test.describe("PDF to Excel, the tool", () => {
  test("AC-1975: Convert to Excel gives <name>.xlsx, a workbook whose cells are values: an amount a number, a date a date, a long reference text", async ({ page, baseURL }) => {
    const sent = watchSent(page, baseURL!);
    await expectBrowserTool(page, EXCEL);
    await open(page, EXCEL, TOOL, OFFICE_FIXTURE("statement.pdf"));
    await expect(primary(page)).toHaveText("Convert to Excel");
    await run(page);
    const result = page.getByTestId("result");
    await expect(result.getByRole("heading", { level: 2 })).toHaveText("Your Excel file is ready");
    await expect(page.getByTestId("result-name")).toHaveText("statement.xlsx");
    // The result says what was found.
    await expect(result.locator("#ip-result-summary")).toHaveText(/^1 table, 71 rows, [\d.,]+ KB\.$/);
    const out = await downloadResult(page);
    expect(out.name).toBe("statement.xlsx");
    expect(Object.keys(unzip(out.bytes))).toEqual(expect.arrayContaining(["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/styles.xml", "xl/sharedStrings.xml", "xl/worksheets/sheet1.xml"]));
    // The statement runs over three pages: one table on one sheet, its header kept once.
    expect(sheetNames(out.bytes)).toEqual(["Table 1"]);
    const rows = rowsOf(out.bytes);
    const strings = stringsOf(out.bytes);
    expect(rows).toHaveLength(71);
    const shown = (cell?: { type?: string; value?: string }) => (cell?.type === "s" ? strings[Number(cell.value)] : cell?.value);
    expect(["A", "B", "C", "D", "E", "F"].map((column) => shown(rows[0].get(column)))).toEqual(["Date", "Particulars", "Reference", "Withdrawal", "Deposit", "Balance"]);
    const first = rows[1];
    // A date is a day number (2 April 2025), an amount a number that sums, with no string type on either.
    expect(first.get("A")).toEqual({ type: undefined, value: "45749" });
    expect(first.get("D")).toEqual({ type: undefined, value: "350.75" });
    expect(first.get("F")).toEqual({ type: undefined, value: "1244959.8" });
    // A reference of 12 digits stays text, every digit kept.
    expect(first.get("C")?.type).toBe("s");
    expect(shown(first.get("C"))).toBe("993908258176");
    expect(shown(first.get("B"))).toBe("UPI/Asha Stores/groceries");
    expect(sent, "only GET requests to this site").toEqual([]);
  });

  test("AC-1975: with CSV chosen the button reads Convert to CSV and the file is <name>.csv; two PDFs give a ZIP with a workbook each", async ({ page, baseURL }) => {
    const sent = watchSent(page, baseURL!);
    await open(page, EXCEL, TOOL, OFFICE_FIXTURE("statement.pdf"));
    await choose(page, format, "csv");
    await expect(primary(page)).toHaveText("Convert to CSV");
    await run(page);
    await expect(page.getByTestId("result").getByRole("heading", { level: 2 })).toHaveText("Your CSV file is ready");
    await expect(page.getByTestId("result-name")).toHaveText("statement.csv");
    const csv = await downloadResult(page);
    expect(csv.name).toBe("statement.csv");
    expect([...csv.bytes.slice(0, 3)], "the byte order mark").toEqual([0xef, 0xbb, 0xbf]);
    const lines = text(csv.bytes.slice(3)).split("\r\n").filter(Boolean);
    expect(lines).toHaveLength(71);
    expect(lines[0]).toBe("Date,Particulars,Reference,Withdrawal,Deposit,Balance");
    // Plain numbers with the decimals as written and a year-month-day date; the reference keeps its digits.
    expect(lines[1]).toBe("2025-04-02,UPI/Asha Stores/groceries,993908258176,350.75,,1244959.80");

    await startOver(page);
    await pick(page, OFFICE_FIXTURE("ledger.pdf"), OFFICE_FIXTURE("statement.pdf"));
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await choose(page, format, "xlsx");
    await expect(primary(page)).toHaveText("Convert to Excel");
    await run(page);
    await expect(page.getByTestId("result").locator("#ip-result-summary")).toHaveText(/^2 workbooks, 78 rows, /);
    const two = await downloadResult(page);
    expect(two.name).toBe("berrypdf-excel.zip");
    const inside = unzip(two.bytes);
    expect(Object.keys(inside).sort()).toEqual(["ledger.xlsx", "statement.xlsx"]);
    expect(rowsOf(inside["ledger.xlsx"])).toHaveLength(7);
    expect(rowsOf(inside["statement.xlsx"])).toHaveLength(71);
    expect(sent, "only GET requests to this site").toEqual([]);
  });

  test("AC-1976: a PDF without a table ends in the shared note with the tool at rest; Whole page then gives its workbook; a file without a table among others is named on the result", async ({ page }) => {
    await open(page, EXCEL, TOOL, OFFICE_FIXTURE("article.pdf"));
    await primary(page).click();
    // Not a failure: a note, and the tool back at rest with the file still in and nothing to try again.
    await expect(notice(page, NOTHING)).toBeVisible();
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await expect(page.getByTestId("result")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
    await expect(primary(page)).toBeEnabled();
    await expect(primary(page)).toHaveText("Convert to Excel");
    // The note's way on is in the options row.
    await contentChoice(page, "Whole page").click();
    await run(page);
    await expect(page.getByTestId("result-name")).toHaveText("article.xlsx");
    await expect(page.getByTestId("result").locator("#ip-result-summary")).toHaveText(/^\d+ pages?, \d+ rows, /);
    const whole = await downloadResult(page);
    expect(stringsOf(whole.bytes).length).toBeGreaterThan(10);

    // Tables only, two files: the one with a table gets its workbook, the other is named in the result's warnings.
    await startOver(page);
    await pick(page, OFFICE_FIXTURE("ledger.pdf"), OFFICE_FIXTURE("article.pdf"));
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await contentChoice(page, "Tables only").click();
    await run(page);
    await expect(page.getByTestId("result-name")).toHaveText("ledger.xlsx");
    await expect(page.getByTestId("result").getByRole("alert").filter({ hasText: "article.pdf: no tables were found, so it has no workbook." })).toBeVisible();
  });

  test("AC-1976: converting a scan anyway says it is a scan and points at OCR, never at Whole page", async ({ page }) => {
    await open(page, EXCEL, TOOL, "scanned.pdf");
    await primary(page).click();
    await expect(notice(page, "This PDF is a scan: its pages are pictures, with no text to read. Run OCR first.")).toBeVisible();
    await expect(notice(page, NOTHING)).toHaveCount(0);
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
  });

  test("AC-1976: a password-protected PDF asks once and converts", async ({ page }) => {
    await open(page, EXCEL, TOOL);
    await unlock(page, "aes-128.pdf");
    await contentChoice(page, "Whole page").click();
    await run(page);
    await expect(dialog(page)).toHaveCount(0);
    const out = await downloadResult(page);
    expect(out.name).toBe("aes-128.xlsx");
    expect(Object.keys(unzip(out.bytes))).toContain("xl/worksheets/sheet1.xml");
  });

  test("AC-1977: Content is the shared segmented control in the row; Sheets and Format are the shared lists behind More options, counted and remembered", async ({ page }) => {
    await open(page, EXCEL, TOOL, "three-pages.pdf");
    // The row: one set of tabs, a radio group moved with the arrow keys.
    await expect(page.locator("[data-ip-dock]").getByRole("radiogroup")).toHaveCount(1);
    await expect(content(page)).toHaveClass(/mp-tabs/);
    await expect(content(page).getByRole("radio")).toHaveText(["Tables only", "Whole page"]);
    await expect(contentChoice(page, "Tables only")).toBeChecked();
    await contentChoice(page, "Tables only").focus();
    await page.keyboard.press("ArrowRight");
    await expect(contentChoice(page, "Whole page")).toBeChecked();
    await expect(contentChoice(page, "Whole page")).toBeFocused();

    // One press away: the shared More options button, with nothing counted yet.
    await expect(more(page)).toHaveAccessibleName("More options");
    await expect(page.getByTestId("more-options-count")).toHaveCount(0);
    await openMore(page);
    // Two lists, each under its name, in the shared field look.
    await expect(moreBody(page).locator("select")).toHaveCount(2);
    await expect(sheets(page)).toHaveClass(/ip-field/);
    await expect(sheets(page).locator("option")).toHaveText(["One per table", "One per page", "One sheet"]);
    await expect(format(page).locator("option")).toHaveText(["Excel", "CSV"]);
    await expect(sheets(page)).toHaveValue("per-table");
    await expect(format(page)).toHaveValue("xlsx");
    await sheets(page).selectOption("one");
    await format(page).selectOption("csv");
    await closeMore(page);
    // The button counts what was changed there, and the main button names the format.
    await expect(page.getByTestId("more-options-count")).toHaveAttribute("data-count", "2");
    await expect(more(page)).toHaveAccessibleName("More options, 2 changed");
    await expect(primary(page)).toHaveText("Convert to CSV");

    // Every choice is remembered for the next visit.
    await page.evaluate(() => sessionStorage.setItem("office-keep", "1"));
    await page.reload();
    await pick(page, "three-pages.pdf");
    await expect(contentChoice(page, "Whole page")).toBeChecked();
    await expect(primary(page)).toHaveText("Convert to CSV");
    await expect(page.getByTestId("more-options-count")).toHaveAttribute("data-count", "2");
    await openMore(page);
    await expect(sheets(page)).toHaveValue("one");
    await expect(format(page)).toHaveValue("csv");
  });

  test("AC-1977: the open options fit a laptop and a phone with no serious axe finding", async ({ page }) => {
    for (const [width, height] of SCREENS) {
      await page.setViewportSize({ width, height });
      await open(page, EXCEL, TOOL, "sixty-pages.pdf");
      await openMore(page);
      // A popover under the button from 1024 px; a bottom sheet on a phone.
      await expect(page.getByTestId("options-popover")).toHaveCount(width >= 1024 ? 1 : 0);
      for (const [what, el] of [
        ["Sheets", sheets(page)],
        ["Format", format(page)],
        ["Done", page.getByRole("button", { name: "Done", exact: true })],
      ] as const)
        await fitsFirstScreen(page, `${what} in the open options`, el);
      await expectNoSeriousAxeViolations(page, `PDF to Excel, options open, ${width}`);
    }
  });
});

sharedOfficeTests(EXCEL, async (page, width) => {
  // AC-1977: the row's one choice and the More options button are whole on the first screen, and no name is cut.
  await fitsFirstScreen(page, "Content", content(page));
  await fitsFirstScreen(page, "More options", more(page));
  for (const tab of await content(page).getByRole("radio").all()) expect(await tab.evaluate((el) => el.scrollWidth <= el.clientWidth), `a content name at ${width}`).toBe(true);
  expect(await noSidewaysScroll(page)).toBe(true);
});

test.describe("PDF to Excel, the page around a stand-in converter: its options", () => {
  test.skip(!fixturesServed, FIXTURES_OFF);

  test("AC-1977: the three choices reach the converter, and a CSV is named and headed as one", async ({ page }) => {
    await open(page, EXCEL, STAND_IN, "three-pages.pdf");
    await run(page);
    expect(wordsOf((await downloadResult(page)).bytes, EXCEL.part)).toBe(askedFor(EXCEL, "three-pages.pdf", 3));

    await backToOptions(page);
    await contentChoice(page, "Whole page").click();
    await choose(page, sheets, "per-page");
    await run(page);
    expect(wordsOf((await downloadResult(page)).bytes, EXCEL.part)).toBe(askedFor(EXCEL, "three-pages.pdf", 3, "content=page|sheets=per-page|format=xlsx"));

    await backToOptions(page);
    await choose(page, format, "csv");
    await expect(primary(page)).toHaveText("Convert to CSV");
    await run(page);
    await expect(page.getByTestId("result").getByRole("heading", { level: 2 })).toHaveText("Your CSV file is ready");
    const csv = await downloadResult(page);
    expect(csv.name).toBe("three-pages.csv");
    expect(text(csv.bytes)).toBe(askedFor(EXCEL, "three-pages.pdf", 3, "content=page|sheets=per-page|format=csv"));
  });
});

test.describe("The PDF to Office tools are listed as Beta (owner, 8 Dec)", () => {
  const OFFICE = [
    ["pdf-to-word", "PDF to Word"],
    ["pdf-to-ppt", "PDF to PowerPoint"],
    ["pdf-to-excel", "PDF to Excel"],
  ] as const;

  test("AC-1978: each of the three shows the Beta mark on its catalogue card, never Soon", async ({ page }) => {
    await page.goto("/");
    for (const [slug, name] of OFFICE) {
      const card = page.locator(`[data-testid=category] a[href="/${slug}"]`);
      await expect(card.getByText("Beta", { exact: true }), slug).toBeVisible();
      await expect(card.getByText("Soon", { exact: true }), slug).toHaveCount(0);
      await expect(card, slug).toHaveAccessibleName(new RegExp(`^${name}\\b.*\\bBeta\\b.*Runs in your browser$`));
    }
    // PDF to Word is in the Popular row too, with the same mark.
    await expect(page.getByTestId("popular").locator('a[href="/pdf-to-word"]').getByText("Beta", { exact: true })).toBeVisible();
  });

  test("AC-1978: each of the three says Beta in the All tools menu", async ({ page }, info) => {
    test.skip(!isDesktop(info.project.name), "the desktop menu; the phone's lists the same entries");
    await page.setViewportSize({ width: 1366, height: 900 });
    await openHydrated(page);
    await openMenu(page);
    for (const [slug, name] of OFFICE) {
      const entry = menuLinks(page).and(page.locator(`[href="/${slug}"]`));
      await expect(entry, slug).toHaveAccessibleName(new RegExp(`^${name}\\s*,\\s*Beta\\s*,\\s*Runs in your browser$`));
      await expect(entry.getByText("Beta", { exact: true }), slug).toBeVisible();
    }
  });
});
