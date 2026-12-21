/**
 * Spec U6b (docs/specs/u6b-option-rows.md): short option fields side by side behind More options are one
 * layout in every tool, two or three to a row, with one gap each.
 */
import { expect, test, type Page } from "@playwright/test";
import { flow, isDesktop, pick } from "../support/flow";

const dialog = (page: Page) => page.getByTestId("more-options-dialog");

async function openMore(page: Page, slug: string) {
  await page.goto(`/${slug}`);
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  await pick(page, "three-pages.pdf");
  await expect(flow(page)).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  await page.getByTestId("more-options").locator("visible=true").first().click();
  await expect(dialog(page)).toBeVisible();
}

/**
 * Every group of short fields in More options: its kind and, line by line (a group of two columns may hold
 * more than two fields, and one that takes the whole line), how many fields a line has, the gaps between
 * them, whether they end on one line, and any list whose chosen words are cut.
 */
const rows = (page: Page) =>
  dialog(page)
    .locator(".ip-opt-pair, .ip-opt-trio")
    .evaluateAll((els) =>
      els.map((el) => {
        const lines = new Map<number, Element[]>();
        for (const k of el.children) {
          const top = Math.round(k.getBoundingClientRect().top);
          lines.set(top, [...(lines.get(top) ?? []), k]);
        }
        const field = (k: Element) => k.querySelector("select, input") ?? k;
        const cut = [...el.querySelectorAll("select")].filter((s) => {
          const cs = getComputedStyle(s);
          const ctx = document.createElement("canvas").getContext("2d")!;
          ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
          return ctx.measureText(s.selectedOptions[0]?.textContent ?? "").width > s.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 0.5;
        });
        return {
          kind: el.classList.contains("ip-opt-trio") ? "trio" : "pair",
          lines: [...lines.values()].map((kids) => {
            const boxes = kids.map((k) => k.getBoundingClientRect());
            return {
              fields: kids.length,
              gaps: boxes.slice(1).map((k, i) => Math.round(k.left - boxes[i].right)),
              bottoms: new Set(kids.map((k) => Math.round(field(k).getBoundingClientRect().bottom))).size,
            };
          }),
          cut: cut.map((s) => s.id),
        };
      }),
    );

const CASES: { slug: string; name: string; set?: (page: Page) => Promise<void>; want: string[] }[] = [
  { slug: "bates-numbering", name: "as it opens", want: ["pair", "pair", "trio"] },
  { slug: "bates-numbering", name: "with a file number", set: (page) => dialog(page).getByLabel("Line").selectOption("exhibit").then(() => {}), want: ["pair", "trio", "trio"] },
  { slug: "bates-numbering", name: "with a line of your own", set: (page) => dialog(page).getByLabel("Line").selectOption("custom").then(() => {}), want: ["trio", "trio"] },
  { slug: "pdf-header-footer", name: "as it opens", want: ["trio", "trio", "pair"] },
  { slug: "add-page-numbers", name: "as it opens", want: ["pair", "pair"] },
  { slug: "watermark-pdf", name: "as it opens", want: ["pair", "pair"] },
];

test.describe("U6b: one layout for short option fields side by side", () => {
  for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 844 }])
    for (const c of CASES)
      test(`AC-2046: ${c.slug} ${c.name} at ${size.width} px: fields in a row share a line and the row's one gap, and no chosen words are cut`, async ({ page }, info) => {
        test.skip(isDesktop(info.project.name) !== size.width >= 1024, "each width in its own project");
        await page.setViewportSize(size);
        await openMore(page, c.slug);
        await c.set?.(page);
        const found = await rows(page);
        expect(found.map((r) => r.kind), "the rows, top to bottom").toEqual(c.want);
        for (const r of found) {
          const most = r.kind === "trio" ? 3 : 2;
          for (const line of r.lines) {
            expect(line.fields, `${r.kind}: at most ${most} to a line`).toBeLessThanOrEqual(most);
            expect(line.gaps, `${r.kind}: its one gap`).toEqual(line.gaps.map(() => (r.kind === "trio" ? 8 : 10)));
            expect(line.bottoms, `${r.kind}: the fields end on one line`).toBe(1);
          }
          if (r.kind === "trio") expect(r.lines.map((l) => l.fields), "three on one line").toEqual([3]);
          expect(r.cut, "chosen words shown whole").toEqual([]);
        }
        // No field's row is laid out by hand beside these.
        await expect(dialog(page).locator('[class*="grid-cols-"]')).toHaveCount(0);
      });
});
