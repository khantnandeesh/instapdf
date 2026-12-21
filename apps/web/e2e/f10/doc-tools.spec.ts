/** F10 document tools: spec docs/specs/f10-doc-tools.md, AC-1230 onwards. */
import { expect, test, type Page } from "@playwright/test";
import { PDFArray, PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { backToOptions, downloadResult, flow, pick, primary, run, tiles, unzip } from "../support/flow";

async function open(page: Page, slug: string, ...names: string[]) {
  await page.goto(`/${slug}`);
  await expect(page.locator("[data-testid=tool-flow][data-hydrated]")).toBeVisible();
  await pick(page, ...names);
  await expect(flow(page)).toHaveAttribute("data-state", "ready");
}
async function inOptions(page: Page, change: (where: "more") => Promise<void>) {
  await page.getByRole("button", { name: /More options/ }).click();
  await change("more");
  await page.getByRole("dialog").getByRole("button", { name: "Done", exact: true }).click();
}
/** A kind's chip, in More options. */
const kind = (page: Page, name: string) => page.getByRole("dialog").getByRole("button", { name, exact: true });
async function subtypes(bytes: Uint8Array, page: number) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const a = doc.getPage(page).node.lookupMaybe(PDFName.of("Annots"), PDFArray);
  return a ? Array.from({ length: a.size() }, (_, i) => String(a.lookup(i, PDFDict).lookup(PDFName.of("Subtype")))) : [];
}

test.describe("Remove annotations", () => {
  test("AC-1230: highlights, notes and drawings go; links and form fields stay", async ({ page }) => {
    await open(page, "remove-pdf-annotations", "annotated.pdf");
    await expect(primary(page)).toHaveText("Clear from 2 pages");
    await expectNoSeriousAxeViolations(page, "Remove annotations, loaded");
    await run(page);
    const out = await downloadResult(page);
    expect(await subtypes(out.bytes, 0)).toEqual(["/Widget", "/Link"]);
    expect(await subtypes(out.bytes, 1)).toEqual([]);
  });

  test("AC-1231: only the switched-on groups, only on the picked pages", async ({ page }) => {
    await open(page, "remove-pdf-annotations", "annotated.pdf");
    await inOptions(page, async () => {
      await kind(page, "Notes").click();
      await kind(page, "Text boxes").click();
      await kind(page, "Links").click();
      await expect(kind(page, "Notes")).toHaveAttribute("aria-pressed", "false");
      await expect(kind(page, "Links")).toHaveAttribute("aria-pressed", "true");
    });
    await tiles(page).first().getByRole("button", { name: /^Page 1/ }).click();
    await expect(primary(page)).toHaveText("Clear from 1 page");
    await run(page);
    const out = await downloadResult(page);
    expect(await subtypes(out.bytes, 0)).toEqual(["/Widget", "/Text", "/Popup", "/Text"]);
    expect(await subtypes(out.bytes, 1)).toEqual(["/Ink"]);
  });

  test("AC-1232: everything switched off keeps the button waiting; a file with nothing to remove says so", async ({ page }) => {
    await open(page, "remove-pdf-annotations", "three-pages.pdf");
    await inOptions(page, async () => {
      await page.getByRole("dialog").getByRole("button", { name: "None", exact: true }).click();
    });
    await expect(primary(page)).toBeDisabled();
    await expect(page.getByTestId("dock-status")).toHaveText("Choose something to remove");
    await inOptions(page, async () => kind(page, "Highlights").click());
    await primary(page).click();
    await expect(page.getByTestId("notice").getByText(/No annotations of the chosen kinds were found/)).toBeVisible();
    // Nothing to do is a note, not a failure: the tool is ready again, with nothing to try again.
    await expect(flow(page)).toHaveAttribute("data-state", "ready");
    await expect(page.getByTestId("process-error")).toHaveCount(0);
    await expect(primary(page)).toBeEnabled();
  });
});

test("AC-1233: one chip a kind: highlights go while notes, links and the rest stay; a chip never moves its neighbours", async ({ page }) => {
  await open(page, "remove-pdf-annotations", "annotated.pdf");
  await page.getByRole("button", { name: /More options/ }).click();
  const box = page.getByRole("dialog");
  await expect(box.getByRole("group", { name: "Kinds of annotation" }).getByRole("button")).toHaveCount(15);
  const still = async () => JSON.stringify(await box.locator(".mp-chip").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width)]; })));
  // The popover or sheet rises in first: measure once it rests.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
  const before = await still();
  await box.getByRole("button", { name: "None", exact: true }).click();
  await kind(page, "Highlights").click();
  expect(await still(), "chips keep their places and widths when switched").toBe(before);
  await box.getByRole("button", { name: "Done", exact: true }).click();
  await run(page);
  const out = await downloadResult(page);
  expect(await subtypes(out.bytes, 0)).toEqual(["/Widget", "/Text", "/Popup", "/Text", "/Link"]);
  expect(await subtypes(out.bytes, 1)).toEqual(["/Ink"]);
});

test.describe("Flatten", () => {
  test("AC-1240: fields and annotations become part of the page; links stay", async ({ page }) => {
    await open(page, "flatten-pdf", "annotated.pdf");
    await expectNoSeriousAxeViolations(page, "Flatten, loaded");
    await run(page);
    const out = await downloadResult(page);
    const doc = await PDFDocument.load(out.bytes, { updateMetadata: false });
    expect(doc.catalog.has(PDFName.of("AcroForm"))).toBe(false);
    // The notes and the drawing have no drawn form in this file: they stay, and the result says so.
    expect(await subtypes(out.bytes, 0)).toEqual(["/Text", "/Popup", "/Text", "/Link"]);
    await expect(page.getByText(/annotations have no drawn form/)).toBeVisible();
  });

  test("AC-1241: form fields only leaves annotations alone; several files come back as a ZIP", async ({ page }) => {
    await open(page, "flatten-pdf", "annotated.pdf", "form.pdf");
    const what = page.locator("#flatten-what-bar");
    await what.selectOption("fields");
    await run(page);
    const out = await downloadResult(page);
    const files = await unzip(out.bytes);
    expect(Object.keys(files).sort()).toEqual(["annotated.pdf", "form.pdf"]);
    expect(await subtypes(files["annotated.pdf"], 0)).toEqual(["/Highlight", "/Text", "/Popup", "/Text", "/Link"]);
  });
});

test.describe("Flatten to pictures", () => {
  test("AC-1242: whole pages become pictures: no text, no fields, no annotations, same page sizes", async ({ page }) => {
    await open(page, "flatten-pdf", "annotated.pdf");
    await expect(page.locator(`#flatten-dpi-bar`)).toBeDisabled();
    await page.locator(`#flatten-what-bar`).selectOption("pictures");
    await page.locator(`#flatten-dpi-bar`).selectOption("75");
    await run(page);
    const out = await downloadResult(page);
    const doc = await PDFDocument.load(out.bytes, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(2);
    expect(doc.catalog.has(PDFName.of("AcroForm"))).toBe(false);
    for (const p of doc.getPages()) {
      expect(p.node.lookupMaybe(PDFName.of("Annots"), PDFArray)?.size() ?? 0).toBe(0);
      expect(Math.round(p.getWidth())).toBe(600);
      expect(Math.round(p.getHeight())).toBe(800);
      const res = p.node.Resources();
      expect(res?.lookupMaybe(PDFName.of("Font"), PDFDict)?.keys().length ?? 0).toBe(0);
      expect(res?.lookup(PDFName.of("XObject"), PDFDict).keys().length).toBe(1);
    }
  });
  test("AC-1243: several files as pictures come back in a ZIP, each with its own pages", async ({ page }) => {
    await open(page, "flatten-pdf", "annotated.pdf", "three-pages.pdf");
    await page.locator(`#flatten-what-bar`).selectOption("pictures");
    await page.locator(`#flatten-dpi-bar`).selectOption("75");
    await run(page);
    const out = await downloadResult(page);
    const files = unzip(out.bytes);
    expect(Object.keys(files)).toEqual(["annotated.pdf", "three-pages.pdf"]);
    expect((await PDFDocument.load(files["three-pages.pdf"], { updateMetadata: false })).getPageCount()).toBe(3);
  });
});

test.describe("Rename by content", () => {
  test("AC-1270: files are named after the text in the box on their first page; a file with no text there keeps its name", async ({ page }) => {
    await open(page, "rename-pdf", "invoices.pdf", "scanned.pdf");
    await expect(primary(page)).toBeDisabled();
    await page.getByTestId(`rename-area-bar`).click();
    const box = page.getByRole("dialog");
    await expect(box.getByTestId("area-text")).toHaveText("Text here: Invoice 1001");
    await expectNoSeriousAxeViolations(page, "Rename, text area");
    await box.getByRole("button", { name: "Done", exact: true }).click();
    await inOptions(page, async () => {
      await expect(page.getByTestId("rename-preview")).toHaveText("First file becomes Invoice 1001.pdf");
    });
    await run(page);
    await expect(page.getByText("scanned.pdf has no text there, so it keeps its name.")).toBeVisible();
    const out = await downloadResult(page);
    expect(out.name).toBe("berrypdf-rename.zip");
    expect(Object.keys(unzip(out.bytes))).toEqual(["Invoice 1001.pdf", "scanned.pdf"]);
  });

  test("AC-1272: a second area on another page joins the name; the pattern follows the areas", async ({ page }) => {
    await open(page, "rename-pdf", "invoices.pdf");
    await page.getByTestId("rename-area-bar").click();
    const box = page.getByRole("dialog");
    await expect(box.getByTestId("area-text")).toHaveText("Text here: Invoice 1001");
    await box.getByTestId("rename-area-add").click();
    await expect(box.getByRole("radio", { name: "Area 2" })).toBeChecked();
    // Down to the line in the middle of the page, then on to page 2: the area goes with the page shown.
    const area = box.getByRole("group", { name: /^Text area/ }).or(box.getByLabel(/^Text area/)).first();
    await area.focus();
    for (let i = 0; i < 22; i++) await page.keyboard.press("ArrowDown");
    await expect(box.getByTestId("area-text")).toHaveText("Text here: Sheet 1");
    await box.getByRole("button", { name: "Next page" }).click();
    await expect(box.getByTestId("area-text")).toHaveText("Text here: Sheet 2");
    await box.getByRole("radio", { name: "Area 1" }).click();
    await expect(box.getByTestId("area-text")).toHaveText("Text here: Invoice 1001");
    await box.getByRole("button", { name: "Done", exact: true }).click();
    await inOptions(page, async (where) => {
      await expect(page.locator(`#rename-pattern-${where}`)).toHaveValue("{text} {text2}");
      await expect(page.getByTestId("rename-preview")).toHaveText("First file becomes Invoice 1001 Sheet 2.pdf");
    });
    await run(page);
    expect((await downloadResult(page)).name).toBe("Invoice 1001 Sheet 2.pdf");
  });

  test("AC-1273: from 1024 px the page fills a wide dialog so small text reads; one button shows the whole page", async ({ page }, info) => {
    await open(page, "rename-pdf", "invoices.pdf");
    await page.getByTestId("rename-area-bar").click();
    const box = page.getByRole("dialog");
    await expect(box.getByTestId("area-text")).toHaveText("Text here: Invoice 1001");
    const frame = box.getByTestId("page-frame");
    if (info.project.name === "mobile") {
      await expect(box.getByTestId("page-zoom")).toHaveCount(0);
      return;
    }
    await expect.poll(async () => (await frame.boundingBox())!.width).toBeGreaterThan(700);
    const view = (await box.getByTestId("page-view").boundingBox())!;
    const done = (await box.getByRole("button", { name: "Done", exact: true }).boundingBox())!;
    expect(view.y + view.height, "the page view ends above Done").toBeLessThanOrEqual(done.y);
    expect(done.y + done.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    await box.getByTestId("page-zoom").click();
    await expect(box.getByTestId("page-view")).toHaveCount(0);
    await expect.poll(async () => (await frame.boundingBox())!.width).toBeLessThan(500);
    await expect(box.getByTestId("area-text")).toHaveText("Text here: Invoice 1001");
  });

  test("AC-1271: the pattern shapes the name, and one file downloads under its new name, unchanged", async ({ page }) => {
    await open(page, "rename-pdf", "invoices.pdf");
    await page.getByTestId(`rename-area-bar`).click();
    await page.getByRole("dialog").getByRole("button", { name: "Done", exact: true }).click();
    await inOptions(page, async (where) => {
      await page.locator(`#rename-pattern-${where}`).fill("{n} {text} ({name})");
    });
    await run(page);
    const out = await downloadResult(page);
    expect(out.name).toBe("1 Invoice 1001 (invoices).pdf");
    expect((await PDFDocument.load(out.bytes, { updateMetadata: false })).getPageCount()).toBe(6);
  });
});

test.describe("Bookmarks", () => {
  const editor = async (page: Page) => {
    await page.getByTestId(`bm-edit-bar`).click();
    return page.getByRole("dialog");
  };
  async function outline(bytes: Uint8Array) {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    const pages = doc.getPages().map((p) => p.ref.toString());
    const walk = (first: unknown, level: number): string[] => {
      const out: string[] = [];
      let node = first ? doc.context.lookup(first as never, PDFDict) : undefined;
      while (node) {
        const dest = node.lookup(PDFName.of("Dest"), PDFArray);
        const title = node.lookup(PDFName.of("Title")) as unknown as { decodeText(): string };
        out.push(`${"-".repeat(level)}${title.decodeText()}@${pages.indexOf(String(dest.get(0))) + 1}`, ...walk(node.get(PDFName.of("First")), level + 1));
        const next = node.get(PDFName.of("Next"));
        node = next ? doc.context.lookup(next as never, PDFDict) : undefined;
      }
      return out;
    };
    const root = doc.catalog.lookupMaybe(PDFName.of("Outlines"), PDFDict);
    return root ? walk(root.get(PDFName.of("First")), 0) : [];
  }

  test("AC-1300: a file with no bookmarks gets two, one nested, and opens with them", async ({ page }) => {
    await open(page, "pdf-bookmarks", "three-pages.pdf");
    await expect(page.getByTestId("bm-count").locator("visible=true")).toHaveText("No bookmarks yet");
    await expect(primary(page)).toBeDisabled();
    const box = await editor(page);
    await expect(box).toContainText("This file has no bookmarks yet.");
    await box.getByTestId("bm-add").click();
    await expect(box.getByRole("textbox", { name: "Name of bookmark 1" })).toBeFocused();
    await page.keyboard.type("Chapter one");
    await expect(box.getByTestId("bm-error")).toHaveText("\u00a0");
    await box.getByTestId("bm-more").first().click();
    await page.getByRole("menuitem", { name: "Add inside", exact: true }).click();
    await page.keyboard.type("Section");
    await box.getByRole("textbox", { name: "Page for Section" }).fill("3");
    await expectNoSeriousAxeViolations(page, "Bookmarks, list");
    await box.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.getByTestId("bm-count").locator("visible=true")).toHaveText("2 bookmarks");
    await run(page);
    const out = await downloadResult(page);
    expect(await outline(out.bytes)).toEqual(["Chapter one@1", "-Section@3"]);
  });

  test("AC-1301: the file's bookmarks are listed; rename, move, delete and a bad page", async ({ page }) => {
    await open(page, "pdf-bookmarks", "bookmarks.pdf");
    await expect(page.getByTestId("bm-count").locator("visible=true")).toHaveText(/^\d+ bookmarks$/);
    await expect(primary(page)).toBeDisabled();
    const out0 = page.getByTestId("bm-count").locator("visible=true");
    const before = Number((await out0.innerText()).split(" ")[0]);
    const box = await editor(page);
    const names = box.getByRole("textbox", { name: /^Name of bookmark/ });
    await expect(names).toHaveCount(before);
    const first = await names.first().inputValue();
    await names.first().fill("Renamed");
    await box.getByRole("textbox", { name: "Page for Renamed" }).fill("999");
    await expect(box.getByTestId("bm-error")).toContainText("Page numbers go from 1 to");
    await box.getByRole("textbox", { name: "Page for Renamed" }).fill("1");
    await box.getByTestId("bm-more").last().click();
    await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
    await expect(names).toHaveCount(before - 1);
    await box.getByRole("button", { name: "Done", exact: true }).click();
    await run(page);
    const got = await outline((await downloadResult(page)).bytes);
    expect(got.length).toBe(before - 1);
    expect(got[0]).toBe("Renamed@1");
    expect(got.join(" ")).not.toContain(first);
  });

  test("AC-1303: the page a bookmark opens is shown, and follows the row in hand and the page typed", async ({ page }) => {
    await open(page, "pdf-bookmarks", "three-pages.pdf");
    const box = await editor(page);
    await expect(box.getByTestId("bm-peek")).toHaveCount(0);
    await box.getByTestId("bm-add").click();
    await box.getByRole("textbox", { name: /^Name of bookmark 1/ }).fill("Start");
    const peek = box.getByTestId("bm-peek");
    await expect(peek).toHaveAttribute("data-page", "1");
    // The picture is beside the list from 1024 px; below, the line names the page and the viewer shows it.
    if ((page.viewportSize()?.width ?? 0) >= 1024) await expect(peek.locator("canvas")).toBeVisible();
    else await expect(peek.locator("canvas")).toHaveCount(0);
    await box.getByRole("textbox", { name: "Page for Start" }).fill("3");
    await expect(peek).toHaveAttribute("data-page", "3");
    await expect(peek).toContainText("Page 3: where Start opens");
    await box.getByTestId("bm-add").click();
    await box.getByRole("textbox", { name: /^Name of bookmark 2/ }).fill("Second");
    await box.getByRole("textbox", { name: "Page for Second" }).fill("2");
    await expect(peek).toHaveAttribute("data-page", "2");
    await box.getByRole("textbox", { name: /^Name of bookmark 1/ }).focus();
    await expect(peek).toHaveAttribute("data-page", "3");
    // The whole dialog stays on screen with the page in it.
    const done = (await box.getByRole("button", { name: "Done", exact: true }).boundingBox())!;
    expect(done.y + done.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  });

  test("AC-1304: a filter keeps the row in hand, is cleared with the dialog, and never strands the list", async ({ page }) => {
    await open(page, "pdf-bookmarks", "three-pages.pdf");
    const box = await editor(page);
    for (const name of ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta"]) {
      await box.getByTestId("bm-add").click();
      await box.getByRole("textbox", { name: /^Name of bookmark/ }).last().fill(name);
    }
    const names = box.getByRole("textbox", { name: /^Name of bookmark/ });
    const find = box.getByRole("searchbox", { name: "Find a bookmark" });
    await find.fill("eta");
    await expect(names).toHaveCount(2); // Beta and Zeta
    // Typing a name that stops matching keeps the row under the keyboard.
    const beta = box.getByRole("textbox", { name: "Name of bookmark 2" });
    await beta.fill("Second");
    await expect(beta).toBeFocused();
    await expect(beta).toHaveValue("Second");
    // Fewer than six rows left: the field stays while it still filters.
    await box.getByTestId("bm-more").first().click();
    await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
    await expect(find).toBeVisible();
    await box.getByRole("button", { name: "Done", exact: true }).click();
    await page.getByTestId("bm-edit-bar").click();
    await expect(names).toHaveCount(5);
  });

  test("AC-1302: edits stay after going back from the result; the keyboard keeps its place", async ({ page }) => {
    await open(page, "pdf-bookmarks", "three-pages.pdf");
    let box = await editor(page);
    await box.getByTestId("bm-add").click();
    await page.keyboard.type("One");
    await box.getByTestId("bm-add").click();
    await page.keyboard.type("Two");
    await box.getByTestId("bm-more").last().click();
    await page.getByRole("menuitem", { name: "Move in a level", exact: true }).click();
    await expect(box.getByRole("textbox", { name: "Name of bookmark 2, level 2" })).toBeFocused();
    await expect(box.getByTestId("bm-said")).toHaveText("Moved in, now level 2");
    await box.getByTestId("bm-more").last().click();
    await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
    await expect(box.getByRole("textbox", { name: "Name of bookmark 1" })).toBeFocused();
    await box.getByRole("button", { name: "Done", exact: true }).click();
    await run(page);
    await backToOptions(page);
    await expect(page.getByTestId("bm-count").locator("visible=true")).toHaveText("1 bookmark");
    box = await editor(page);
    await expect(box.getByRole("textbox", { name: "Name of bookmark 1" })).toHaveValue("One");
  });
});

test.describe("Metadata", () => {
  const field = (page: Page, name: string, where: string) => page.locator(`#meta-${name}-${where}`);
  /** The details form: one plain button opens it at every width. */
  async function inDetails(page: Page, change: (where: "more") => Promise<void>) {
    await page.getByTestId("meta-edit").locator("visible=true").click();
    await change("more");
    await page.getByRole("dialog").getByRole("button", { name: "Done", exact: true }).click();
  }

  test("AC-1250, AC-1251: the form is filled from the file; edits and a new field are saved", async ({ page }) => {
    await open(page, "edit-pdf-metadata", "annotated.pdf");
    await expectNoSeriousAxeViolations(page, "Metadata, loaded");
    await inDetails(page, async (where) => {
      await expect(field(page, "Title", where)).toHaveValue("Quarterly report");
      await expect(field(page, "Author", where)).toHaveValue("Asha Rao");
      await expect(page.locator(`#meta-own-name-0-${where}`)).toHaveValue("Department");
      await field(page, "Title", where).fill("Annual report");
      await field(page, "Keywords", where).fill("finance, 2026");
      await field(page, "Author", where).fill("");
      await page.getByTestId(`meta-add-${where}`).click();
      await page.locator(`#meta-own-name-1-${where}`).fill("Project");
      await page.locator(`#meta-own-value-1-${where}`).fill("Berry");
    });
    await run(page);
    const doc = await PDFDocument.load((await downloadResult(page)).bytes, { updateMetadata: false });
    expect(doc.getTitle()).toBe("Annual report");
    expect(doc.getKeywords()).toBe("finance, 2026");
    expect(doc.getAuthor()).toBeUndefined();
    const info = doc.context.lookup(doc.context.trailerInfo.Info, PDFDict);
    expect(info.has(PDFName.of("Project"))).toBe(true);
    expect(info.has(PDFName.of("Department"))).toBe(true);
    expect(doc.catalog.has(PDFName.of("Metadata"))).toBe(false);
  });

  test("AC-1254: with one file, saving waits until a detail changes", async ({ page }) => {
    await open(page, "edit-pdf-metadata", "annotated.pdf");
    await expect(page.getByTestId("dock-status")).toHaveText("Change a detail first");
    await expect(primary(page)).toBeDisabled();
    await inDetails(page, async (where) => field(page, "Title", where).fill("Quarterly report, final"));
    await expect(primary(page)).toBeEnabled();
    await inDetails(page, async (where) => field(page, "Title", where).fill("Quarterly report"));
    await expect(primary(page)).toBeDisabled();
  });

  test("AC-1252: a bad field name keeps the button waiting and says why", async ({ page }) => {
    await open(page, "edit-pdf-metadata", "three-pages.pdf");
    await inDetails(page, async (where) => {
      await page.getByTestId(`meta-add-${where}`).click();
      await page.locator(`#meta-own-name-0-${where}`).fill("Title");
      await page.locator(`#meta-own-value-0-${where}`).fill("x");
    });
    await expect(primary(page)).toBeDisabled();
    await expect(page.getByTestId("dock-status")).toHaveText("There is already a field with this name");
  });

  test("AC-1253: remove all leaves no details in the file", async ({ page }) => {
    await open(page, "edit-pdf-metadata", "annotated.pdf");
    await page.getByRole("radio", { name: "Remove all" }).locator("visible=true").first().click();
    await run(page);
    const out = await downloadResult(page);
    const doc = await PDFDocument.load(out.bytes, { updateMetadata: false });
    expect(doc.context.trailerInfo.Info).toBeUndefined();
    expect(new TextDecoder("latin1").decode(out.bytes)).not.toContain("xmpmeta");
  });
});

test("AC-1305: a form taller than the screen scrolls inside the dialog; the title, the intro and Done keep their place (key checks G-13)", async ({ page }) => {
  await open(page, "edit-pdf-metadata", "three-pages.pdf");
  const details = page.getByTestId("meta-edit").locator("visible=true").first();
  await expect(details).toBeEnabled();
  await details.click();
  const box = page.getByRole("dialog");
  const add = box.getByTestId("meta-add-more");
  for (let i = 0; i < 6; i++) {
    await add.click();
    // The new field takes the focus (G-17).
    await expect(box.locator(`#meta-own-name-${i}-more`)).toBeFocused();
  }
  // Settled either way: a hover transition that is cut short (the Add button moves from under the pointer
  // as fields arrive) rejects `finished`, and is over all the same.
  await box.evaluate((d) => Promise.all(d.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
  const m = await box.evaluate((d) => {
    const r = (el: Element) => el.getBoundingClientRect();
    const body = d.querySelector("[data-testid=dialog-body]")!;
    const intro = d.querySelector("h2")!.parentElement!;
    return { dialog: r(d), body: r(body), intro: r(intro), footer: r(d.querySelector("[data-testid=dialog-footer]")!), scrolls: body.scrollHeight > body.clientHeight, self: d.scrollHeight - d.clientHeight, vh: innerHeight };
  });
  expect(m.scrolls, "the content scrolls").toBe(true);
  expect(m.self, "the dialog itself does not").toBeLessThanOrEqual(1);
  expect(m.intro.bottom, "the content starts under the intro").toBeLessThanOrEqual(m.body.top + 8.5);
  expect(m.intro.top).toBeGreaterThanOrEqual(m.dialog.top);
  expect(m.footer.top, "the buttons are under the content").toBeGreaterThanOrEqual(m.body.bottom - 8.5);
  expect(m.footer.bottom, "Done is inside the dialog").toBeLessThanOrEqual(m.dialog.bottom);
  expect(m.dialog.bottom).toBeLessThanOrEqual(m.vh);
  await expect(box.getByRole("button", { name: "Done", exact: true })).toBeInViewport({ ratio: 1 });
});

test("AC-1306: Read the page opens the bookmark's page in the page viewer, and closing it returns to the list (key checks G-2)", async ({ page }) => {
  await open(page, "pdf-bookmarks", "three-pages.pdf");
  const edit = page.locator('[data-testid^="bm-edit-"]').locator("visible=true").first();
  await expect(edit).toBeEnabled();
  await edit.click();
  const box = page.getByRole("dialog");
  for (let i = 0; i < 7; i++) await box.getByTestId("bm-add").click();
  await box.getByRole("textbox", { name: /^Page/ }).last().fill("2");
  await expect(box.getByTestId("bm-peek")).toHaveAttribute("data-page", "2");
  // A long name shortens in the caption: the list keeps its width (key checks G-18).
  const nameBox = box.getByRole("textbox", { name: /^Name of bookmark 1/ });
  const before = (await nameBox.boundingBox())!.width;
  await box.getByRole("textbox", { name: /^Name of bookmark/ }).last().fill("A very long section name that goes on and on, well past anything a caption could hold in one line");
  expect((await nameBox.boundingBox())!.width, "the list keeps its width").toBe(before);
  // A long list scrolls in its own box: the dialog's content never scrolls around it (one scroller).
  expect(await box.getByTestId("dialog-body").evaluate((b) => b.scrollHeight - b.clientHeight), "the dialog fits its content").toBeLessThanOrEqual(1);
  await box.getByTestId("bm-read").click();
  await expect(page.getByTestId("page-preview-page")).toBeVisible();
  await expect(page.getByTestId("page-preview-counter")).toContainText(/2\s*(\/|of)\s*3/);
  // On top of the bookmarks dialog, and filling the screen.
  const top = await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest("dialog")?.querySelector("[data-testid=page-preview]") !== null);
  expect(top, "the viewer is the top layer").toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect(box.getByTestId("bm-list")).toBeVisible();
});

