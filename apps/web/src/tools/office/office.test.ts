import { describe, expect, it, vi } from "vitest";
import { officeCopy } from "./copy";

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
    expect(wordKind.choice?.label).toBe("Layout");
    expect(wordKind.choice?.options.map((o) => [o.value, o.label])).toEqual([
      ["exact", "Same as the PDF"],
      ["flow", "Flowing text"],
    ]);
    for (const o of wordKind.choice!.options) expect(o.title, o.value).toBeTruthy();
    expect(wordKind.initial).toBe("exact");
  });
  it("hands the converter each file's name, bytes and password, and the chosen layout", async () => {
    const { wordKind } = await import("./PdfToWordTool");
    const source = new Blob(["%PDF"]);
    const signal = new AbortController().signal;
    const onProgress = () => {};
    const files = [{ id: "1", name: "a.pdf", source, password: "pw", pageCount: 3 }] as never;
    await expect(wordKind.convert(files, "flow", signal, onProgress)).resolves.toMatchObject({ name: "a.docx" });
    expect(word.pdfsToWord).toHaveBeenCalledWith([{ name: "a.pdf", source, password: "pw" }], { layout: "flow" }, signal, onProgress);
    await expect(wordKind.scanned!(files[0])).resolves.toBe(true);
    expect(scan.looksScanned).toHaveBeenCalledWith(source, "pw");
  });
  it("says a scan needs OCR first, naming the file when several are in", () => {
    expect(officeCopy.scan()).toBe("This PDF is a scan. Run OCR first to get text you can edit.");
    expect(officeCopy.scan("scan.pdf")).toBe("scan.pdf is a scan. Run OCR first to get text you can edit.");
  });
});
