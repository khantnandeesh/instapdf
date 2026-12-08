/**
 * F14 PDF to Word, AC-1927 (spec docs/specs/f14-pdf-to-office.md §1 "Fonts"): Hindi and Arabic text
 * converts in the browser, with the converter the page ships (the engine's default build in the
 * office worker; the shaping build is for editing such text and is never loaded here).
 *
 * The fixture is the editor's own scripts page (tests/parity/editor/scripts.html, printed by
 * LibreOffice): three Hindi lines, one English, four Arabic. Each must stand in `word/document.xml`
 * whole and in reading order: an Arabic line as it is read, right to left, not as its glyphs lie.
 */
import { expect, test, type Page } from "@playwright/test";
import { downloadResult, flow, pick, run, startOver, unzip } from "../support/flow";

const TOOL = "/pdf-to-word";
/** Outside `tests/fixtures`: a path with a "/" is taken as it is (the run's folder is apps/web). */
const SCRIPTS = "../../tests/parity/editor/scripts-libreoffice.pdf";

const HINDI = ["कुल राशि का भुगतान समय पर किया गया।", "प्रधानमंत्री ने आज स्वास्थ्य क्षेत्र के लिए ₹ 5,000 करोड़ की योजना की घोषणा की।", "हिंदी में पूर्ण विराम और अर्धविराम का प्रयोग।"];
const ENGLISH = "Invoice 2041 — total due on Friday";
const ARABIC = ["مرحبا بالعالم، هذا نص تجريبي.", "المبلغ الإجمالي 2500 ريال للفاتورة رقم 77.", "اتفاقية الخدمة PDF بين المزود والعميل.", "قال مُحَمَّدٌ: السلام عليكم «تجربة»."];

/** The paragraphs of a .docx's main part, text only. The copies of text boxes for readers without them are left out. */
function paragraphsOf(docx: Uint8Array): string[] {
  const xml = new TextDecoder().decode(unzip(docx)["word/document.xml"]).replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "");
  const unescape = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  return xml
    .split("</w:p>")
    .map((p) => unescape([...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("")))
    .filter((t) => t.trim());
}

async function convert(page: Page, layout: "Same as the PDF" | "Flowing text") {
  await pick(page, SCRIPTS);
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
  await page.locator("[data-ip-dock]").getByRole("radiogroup", { name: "Layout" }).getByRole("radio", { name: layout, exact: true }).click();
  await run(page);
  const out = await downloadResult(page);
  expect(out.name).toBe("scripts-libreoffice.docx");
  return out.bytes;
}

test.describe("PDF to Word, Hindi and Arabic", () => {
  test("AC-1927: Hindi and Arabic lines are in the .docx whole and in reading order, in both layouts, with the default engine build", async ({ page }) => {
    const engineFiles: string[] = [];
    page.on("request", (r) => {
      if (/\/engine\/.*\.wasm/.test(r.url())) engineFiles.push(new URL(r.url()).pathname.split("/").pop()!);
    });
    await page.addInitScript(() => localStorage.removeItem("berrypdf:pdf-to-word-options"));
    await page.goto(TOOL);
    await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();

    for (const layout of ["Same as the PDF", "Flowing text"] as const) {
      const docx = await convert(page, layout);
      const paragraphs = paragraphsOf(docx);
      // Each line of the PDF is a paragraph's text (flowing text) or a line of a text box (same as the PDF): whole, nothing between its words.
      for (const line of [...HINDI, ENGLISH, ...ARABIC]) expect(paragraphs.filter((p) => p.includes(line)), `${layout}: ${line}`).toHaveLength(1);
      // And the lines follow one another as on the page.
      const all = paragraphs.join("\n");
      const places = [...HINDI, ENGLISH, ...ARABIC].map((line) => all.indexOf(line));
      expect([...places].sort((a, b) => a - b), `${layout}: order of the lines`).toEqual(places);
      // Word is told what they are: complex-script runs for Hindi, right-to-left runs and paragraphs for Arabic.
      const xml = new TextDecoder().decode(unzip(docx)["word/document.xml"]);
      expect(xml).toContain("<w:cs/>");
      expect(xml).toContain("<w:rtl/>");
      expect(xml).toContain("<w:bidi/>");
      await startOver(page);
    }
    // The default build read them: the shaping build was not fetched.
    expect(engineFiles.length).toBeGreaterThan(0);
    expect(engineFiles.filter((f) => /shaping/.test(f))).toEqual([]);
  });
});
