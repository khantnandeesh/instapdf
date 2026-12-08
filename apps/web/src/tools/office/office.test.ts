import { describe, expect, it, vi } from "vitest";
import { officeCopy } from "./copy";
import { firstOptions, keptOptions, type OfficeKind } from "./kind";

// The page's component is not under test here: only what PDF to Word hands it.
vi.mock("./OfficeTool", () => ({ OfficeTool: () => null }));
const word = vi.hoisted(() => ({ pdfsToWord: vi.fn(async () => ({ name: "a.docx" })), warmWord: vi.fn() }));
const scan = vi.hoisted(() => ({ looksScanned: vi.fn(async () => true) }));
vi.mock("@/lib/office/word", () => word);
vi.mock("@/lib/office/scan", () => scan);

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
    const source = new Blob(["%PDF"]);
    const signal = new AbortController().signal;
    const onProgress = () => {};
    const files = [{ id: "1", name: "a.pdf", source, password: "pw", pageCount: 3 }] as never;
    await expect(wordKind.convert(files, { layout: "flow" }, signal, onProgress)).resolves.toMatchObject({ name: "a.docx" });
    expect(word.pdfsToWord).toHaveBeenCalledWith([{ name: "a.pdf", source, password: "pw" }], { layout: "flow" }, signal, onProgress);
    await expect(wordKind.scanned!(files[0])).resolves.toBe(true);
    expect(scan.looksScanned).toHaveBeenCalledWith(source, "pw");
  });
  it("says a scan needs OCR first, naming the file when several are in", () => {
    expect(officeCopy.scan()).toBe("This PDF is a scan. Run OCR first to get text you can edit.");
    expect(officeCopy.scan("scan.pdf")).toBe("scan.pdf is a scan. Run OCR first to get text you can edit.");
  });
});

// The same page serves the tools that come next (spec §5, §6): a kind with no choice and one with several.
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
