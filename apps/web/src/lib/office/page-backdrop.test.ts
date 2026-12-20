import { describe, expect, it } from "vitest";
import { applyPatches, scanContent } from "@/lib/pdf/content-scan";
import { nodeEngine, readPdf } from "./node-read";
import { stripContent } from "./page-backdrop";
import { fixture } from "./test-model";

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder("latin1").decode(b);

describe("page backdrop (spec f14-pdf-to-office.md §0, §3; AC-1905)", () => {
  it("cuts the text-showing operators and nothing else (AC-1905)", () => {
    const src = "q 1 0 0 RG 10 10 100 50 re S BT /F1 12 Tf 72 700 Td (Hello \\(world\\)) Tj [(A) -20 (B)] TJ T* (next) ' 1 2 (q) \" ET 0 0 1 rg 5 5 20 20 re f Q";
    const out = dec(stripContent(enc(src)));
    expect(out).not.toMatch(/Tj|TJ|Hello|next|\(A\)/);
    expect(out).toContain("10 10 100 50 re S");
    expect(out).toContain("/F1 12 Tf 72 700 Td");
    expect(out).toContain("5 5 20 20 re f Q");
    // A stream with no text comes back as the same bytes.
    const plain = enc("0 0 10 10 re f");
    expect(stripContent(plain)).toBe(plain);
  });

  it("cuts the placed pictures' Do and keeps the other XObjects (AC-1908)", () => {
    const out = dec(stripContent(enc("q 100 0 0 80 10 10 cm /Im1 Do Q q /Fm1 Do Q /Im2 Do"), new Set(["Im1"])));
    expect(out).not.toContain("/Im1");
    expect(out).toContain("/Fm1 Do");
    expect(out).toContain("/Im2 Do");
  });

  it("steps over an inline picture whose data looks like operators", () => {
    const src = "BI /W 2 /H 1 /BPC 8 /CS /G ID Tj EI (kept?) Tj 1 0 0 rg";
    const seen: string[] = [];
    scanContent(enc(src), { operator: (op) => void seen.push(op) });
    expect(seen).toEqual(["Tj", "rg"]);
    expect(dec(stripContent(enc(src)))).toContain("ID Tj EI");
  });

  it("applies patches in order and skips one that overlaps the one before", () => {
    const out = applyPatches(enc("0123456789"), [
      { start: 6, end: 8, bytes: enc("X") },
      { start: 1, end: 3, bytes: enc("abc") },
      { start: 2, end: 4, bytes: enc("no") },
    ]);
    expect(dec(out)).toBe("0abc345X89");
  });

  it("gives a backdrop PDF with no text and without the placed pictures, the rules still drawn (AC-1905)", async () => {
    const conversion = await readPdf(fixture("report"));
    expect(conversion.model.pages[0].pictures).toHaveLength(2);
    const backdrop = await conversion.backdropPdf();
    expect(backdrop?.pages).toEqual([0]);
    const { BerryDocument } = await nodeEngine();
    const doc = new BerryDocument(backdrop!.bytes);
    expect(doc.pageText(0).lines).toHaveLength(0);
    doc.free();
    const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = getDocument({ data: backdrop!.bytes.slice(), verbosity: 0 });
    const ops = await (await (await task.promise).getPage(1)).getOperatorList();
    const fns = Array.from(ops.fnArray);
    expect(fns).not.toContain(OPS.showText);
    expect(fns).not.toContain(OPS.paintImageXObject);
    expect(fns).toContain(OPS.constructPath);
    await task.destroy();
  });

  it("asks for no backdrop when a page draws nothing but text (spec §0)", async () => {
    const conversion = await readPdf(fixture("lists"));
    expect(conversion.model.pages[0].drawn).toBe(false);
    expect(await conversion.backdropPdf()).toBeNull();
  });
});
