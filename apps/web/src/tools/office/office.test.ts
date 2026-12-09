import { describe, expect, it, vi } from "vitest";
import { officeCopy } from "./copy";
import { changedCount } from "./changed";
import { firstOptions, keptOptions, placedChoices, type OfficeKind } from "./kind";

// The page's component is not under test here: only what each tool hands it.
vi.mock("./OfficeTool", () => ({ OfficeTool: () => null }));
vi.mock("./OfficeMore", () => ({ OfficeMore: () => null }));
const word = vi.hoisted(() => ({ pdfsToWord: vi.fn(async () => ({ name: "a.docx" })), warmWord: vi.fn() }));
const powerPoint = vi.hoisted(() => ({ pdfsToPowerPoint: vi.fn(async () => ({ name: "a.pptx" })), warmPowerPoint: vi.fn() }));
const excel = vi.hoisted(() => ({ pdfsToExcel: vi.fn(async () => ({ name: "a.xlsx" })), warmExcel: vi.fn() }));
const scan = vi.hoisted(() => ({ looksScanned: vi.fn(async () => true) }));
vi.mock("@/lib/office/word", () => word);
vi.mock("@/lib/office/powerpoint", () => powerPoint);
vi.mock("@/lib/office/excel", () => excel);
vi.mock("@/lib/office/scan", () => scan);

const source = new Blob(["%PDF"]);
const signal = new AbortController().signal;
const onProgress = () => {};
const files = [{ id: "1", name: "a.pdf", source, password: "pw", pageCount: 3 }] as never;

describe("PDF to Word's page config (F14 PDF to Office §1)", () => {
  it("offers the two layouts, Same as the PDF first and by default", async () => {
    const { wordKind } = await import("./PdfToWordTool");
    expect(wordKind.tool.slug).toBe("pdf-to-word");
    expect(Object.keys(wordKind.choices)).toEqual(["layout"]);
    const { layout } = wordKind.choices;
    expect(layout.label).toBe("Layout");
    expect(layout.options.map((o) => [o.value, o.label])).toEqual([
      ["exact", "Same as the PDF"],
      ["flow", "Flowing text"],
    ]);
    for (const o of layout.options) expect(o.title, o.value).toBeTruthy();
    expect(firstOptions(wordKind.choices)).toEqual({ layout: "exact" });
  });
  it("hands the converter each file's name, bytes and password, and the chosen layout", async () => {
    const { wordKind } = await import("./PdfToWordTool");
    await expect(wordKind.convert(files, { layout: "flow" }, signal, onProgress)).resolves.toMatchObject({ name: "a.docx" });
    expect(word.pdfsToWord).toHaveBeenCalledWith([{ name: "a.pdf", source, password: "pw" }], { layout: "flow" }, signal, onProgress);
    await expect(wordKind.scanned!(files[0])).resolves.toBe(true);
    expect(scan.looksScanned).toHaveBeenCalledWith(source, "pw");
  });
  it("shows its one choice in the row, with no More options and the registry's action label", async () => {
    const { wordKind } = await import("./PdfToWordTool");
    expect(wordKind.More).toBeUndefined();
    expect(wordKind.action).toBeUndefined();
    expect(placedChoices(wordKind).row.map(([key]) => key)).toEqual(["layout"]);
    expect(placedChoices(wordKind).more).toEqual([]);
  });
  it("says a scan needs OCR first, naming the file when several are in", () => {
    expect(officeCopy.scan()).toBe("This PDF is a scan. Run OCR first to get text you can edit.");
    expect(officeCopy.scan("scan.pdf")).toBe("scan.pdf is a scan. Run OCR first to get text you can edit.");
  });
});

describe("PDF to PowerPoint's page config (F14 PDF to Office §5, AC-1970)", () => {
  it("has nothing to choose: no row, no More options, the registry's action label", async () => {
    const { powerPointKind } = await import("./PdfToPowerPointTool");
    expect(powerPointKind.tool.slug).toBe("pdf-to-ppt");
    expect(powerPointKind.choices).toEqual({});
    expect(firstOptions(powerPointKind.choices)).toEqual({});
    expect(placedChoices(powerPointKind)).toEqual({ row: [], more: [] });
    expect(powerPointKind.More).toBeUndefined();
    expect(powerPointKind.action).toBeUndefined();
  });
  it("hands its converter each file's name, bytes and password, warms it, and checks for scans as Word does", async () => {
    const { powerPointKind } = await import("./PdfToPowerPointTool");
    await expect(powerPointKind.convert(files, {}, signal, onProgress)).resolves.toMatchObject({ name: "a.pptx" });
    expect(powerPoint.pdfsToPowerPoint).toHaveBeenCalledWith([{ name: "a.pdf", source, password: "pw" }], {}, signal, onProgress);
    expect(word.pdfsToWord, "another tool's converter is never run").not.toHaveBeenCalledWith(expect.anything(), {}, signal, onProgress);
    powerPointKind.warm();
    await vi.waitFor(() => expect(powerPoint.warmPowerPoint).toHaveBeenCalled());
    scan.looksScanned.mockClear();
    await expect(powerPointKind.scanned!(files[0])).resolves.toBe(true);
    expect(scan.looksScanned).toHaveBeenCalledWith(source, "pw");
  });
});

describe("PDF to Excel's page config (F14 PDF to Office §6, AC-1974)", () => {
  it("offers Content, Sheets and Format, each on the spec's default", async () => {
    const { excelKind } = await import("./PdfToExcelTool");
    expect(excelKind.tool.slug).toBe("pdf-to-excel");
    expect(Object.entries(excelKind.choices).map(([key, c]) => [key, c.label, c.options.map((o) => [o.value, o.label])])).toEqual([
      ["content", "Content", [["tables", "Tables only"], ["page", "Whole page"]]],
      ["sheets", "Sheets", [["per-table", "One per table"], ["per-page", "One per page"], ["one", "One sheet"]]],
      ["format", "Format", [["xlsx", "Excel"], ["csv", "CSV"]]],
    ]);
    for (const o of excelKind.choices.content.options) expect(o.title, o.value).toBeTruthy();
    expect(firstOptions(excelKind.choices)).toEqual({ content: "tables", sheets: "per-table", format: "xlsx" });
  });
  it("keeps Content in the row and Sheets and Format behind More options (§6 UI)", async () => {
    const { excelKind } = await import("./PdfToExcelTool");
    const { row, more } = placedChoices(excelKind);
    expect(row.map(([key]) => key)).toEqual(["content"]);
    expect(more.map(([key]) => key)).toEqual(["sheets", "format"]);
    expect(excelKind.More).toBeDefined();
    // The count on the More options button: the choices kept there that are off their first value.
    expect(changedCount(more, { content: "page", sheets: "per-table", format: "xlsx" })).toBe(0);
    expect(changedCount(more, { content: "tables", sheets: "one", format: "xlsx" })).toBe(1);
    expect(changedCount(more, { content: "tables", sheets: "per-page", format: "csv" })).toBe(2);
  });
  it("names the main button by the format: Convert to CSV for CSV, the registry's label otherwise", async () => {
    const { excelKind } = await import("./PdfToExcelTool");
    expect(excelKind.action!({ content: "tables", sheets: "per-table", format: "csv" })).toBe("Convert to CSV");
    expect(excelKind.action!({ content: "page", sheets: "one", format: "xlsx" })).toBeUndefined();
    expect(excelKind.tool.flow.actionLabel).toBe("Convert to Excel");
  });
  it("hands its converter each file's name, bytes and password and the three choices", async () => {
    const { excelKind } = await import("./PdfToExcelTool");
    const options = { content: "page", sheets: "one", format: "csv" } as const;
    await expect(excelKind.convert(files, options, signal, onProgress)).resolves.toMatchObject({ name: "a.xlsx" });
    expect(excel.pdfsToExcel).toHaveBeenCalledWith([{ name: "a.pdf", source, password: "pw" }], options, signal, onProgress);
    excelKind.warm();
    await vi.waitFor(() => expect(excel.warmExcel).toHaveBeenCalled());
    await expect(excelKind.scanned!(files[0])).resolves.toBe(true);
  });
});

// The same page serves every one of them: a kind with no choice and one with several.
describe("a PDF to Office tool's choices (kind.ts)", () => {
  type Sheet = { format: "xlsx" | "csv"; sheets: "each" | "one" };
  const rest = { tool: {} as OfficeKind<Sheet>["tool"], warm: () => {}, convert: async () => ({}) as never };
  const none: OfficeKind<Record<never, never>> = { ...rest, choices: {} };
  const several: OfficeKind<Sheet> = {
    ...rest,
    choices: {
      format: { label: "Format", options: [{ value: "xlsx", label: "Excel" }, { value: "csv", label: "CSV" }], initial: "xlsx" },
      sheets: { label: "Sheets", options: [{ value: "each", label: "A sheet per table" }, { value: "one", label: "One sheet" }], initial: "each" },
    },
  };
  it("a first visit starts each choice on its own first value, and a tool with no choice has no options", () => {
    expect(firstOptions(none.choices)).toEqual({});
    expect(firstOptions(several.choices)).toEqual({ format: "xlsx", sheets: "each" });
    expect(Object.keys(several.choices), "the row's order").toEqual(["format", "sheets"]);
  });
  it("a choice marked `more` goes behind More options only when the kind brings the control: none is ever lost from the page", () => {
    const marked: OfficeKind<Sheet> = { ...several, choices: { ...several.choices, sheets: { ...several.choices.sheets, more: true } } };
    expect(placedChoices(marked).row.map(([key]) => key)).toEqual(["format", "sheets"]);
    expect(placedChoices(marked).more).toEqual([]);
    const placed = placedChoices({ ...marked, More: () => null });
    expect(placed.row.map(([key]) => key)).toEqual(["format"]);
    expect(placed.more.map(([key]) => key)).toEqual(["sheets"]);
    expect(placedChoices(none)).toEqual({ row: [], more: [] });
  });
  it("keeps what was remembered only where it is still on offer", () => {
    expect(keptOptions(several.choices, { format: "csv", sheets: "one" })).toEqual({ format: "csv", sheets: "one" });
    expect(keptOptions(several.choices, { format: "ods", sheets: 2, other: "x" })).toEqual({});
    expect(keptOptions(several.choices, { sheets: "one" })).toEqual({ sheets: "one" });
    expect(keptOptions(none.choices, { layout: "flow" })).toEqual({});
    // What an earlier build stored under another key is dropped, never passed to the converter.
    expect(keptOptions(wordChoices(), { choice: "flow" })).toEqual({});
    expect(keptOptions(wordChoices(), { layout: "flow" })).toEqual({ layout: "flow" });
  });
});

function wordChoices(): OfficeKind<{ layout: "exact" | "flow" }>["choices"] {
  return { layout: { label: "Layout", options: [{ value: "exact", label: "Same as the PDF" }, { value: "flow", label: "Flowing text" }], initial: "exact" } };
}
