import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { checkDocx } from "./check";
import { writeDocx, type WordLayout } from "./docx";
import { pdfToDocx } from "./node-read";
import { fixture, line, model, page } from "./test-model";
import { encodePng } from "./png";

const doc = () =>
  model(
    [page([line("The first line of the letter", 72, 100, { paragraph: 0 }), line("Total due: 424.20", 72, 140, { paragraph: 1 })], { pictures: [{ box: { x0: 72, y0: 200, x1: 172, y1: 260 }, media: "m" }] })],
    [["m", { bytes: encodePng(new Uint8Array(16).fill(255), 2, 2), mime: "image/png", width: 2, height: 2 }]],
  );
/** The package with one part rewritten (or dropped, when `edit` returns null). */
function altered(bytes: Uint8Array, path: string, edit: (xml: string) => string | null): Uint8Array {
  const parts = unzipSync(bytes);
  const next = edit(strFromU8(parts[path]));
  if (next === null) delete parts[path];
  else parts[path] = strToU8(next);
  return zipSync(parts);
}
const LAYOUTS: WordLayout[] = ["exact", "flow"];

describe("read-back check (spec f14-pdf-to-office.md §3 step 4; AC-1911)", () => {
  it.each(LAYOUTS)("passes the document as written, %s layout (AC-1911)", (layout) => {
    const d = doc();
    const out = writeDocx(d, layout);
    expect(checkDocx(out.bytes, d, layout, out.structure)).toEqual({ ok: true });
  });

  it.each(LAYOUTS)("refuses a document whose text is not the PDF's: a changed digit, a lost word, a doubled line, %s layout (AC-1911)", (layout) => {
    const d = doc();
    const out = writeDocx(d, layout);
    const edits: ((xml: string) => string)[] = [
      (xml) => xml.replaceAll("424.20", "424.50"),
      (xml) => xml.replaceAll("of the letter", "of the"),
      (xml) => xml.replaceAll(">Total due: 424.20<", ">Total due: 424.20Total due: 424.20<"),
    ];
    for (const edit of edits) {
      const bad = altered(out.bytes, "word/document.xml", edit);
      expect(bad).not.toEqual(out.bytes);
      expect(checkDocx(bad, d, layout, out.structure)).toMatchObject({ ok: false, reason: "text-differs" });
    }
  });

  it("refuses flowing text whose lines are in pieces, though every character is there (AC-1911)", () => {
    const d = doc();
    const out = writeDocx(d, "flow");
    const bad = altered(out.bytes, "word/document.xml", (xml) => xml.replace("The first line of the letter", "line of the letter The first"));
    expect(checkDocx(bad, d, "flow", out.structure)).toMatchObject({ ok: false, reason: "text-differs" });
  });

  it("refuses a part that is not well-formed XML (AC-1911)", () => {
    const d = doc();
    const out = writeDocx(d, "exact");
    for (const [path, edit] of [
      ["word/document.xml", (xml: string) => xml.replace("</w:body>", "")],
      ["word/styles.xml", (xml: string) => xml.replace(/<w:style /, "<w:style & ")],
      ["word/document.xml", (xml: string) => xml.replace("Total due", "Total <due")],
    ] as const) {
      expect(checkDocx(altered(out.bytes, path, edit), d, "exact")).toMatchObject({ ok: false, reason: "bad-xml" });
    }
  });

  it("refuses a lost picture, a relationship to a missing part, a missing part and bytes that are no package (AC-1911)", () => {
    const d = doc();
    const out = writeDocx(d, "exact");
    const noBlip = altered(out.bytes, "word/document.xml", (xml) => xml.replace(/<a:blip [^>]*\/>/, ""));
    expect(checkDocx(noBlip, d, "exact")).toMatchObject({ ok: false, reason: "picture-count" });
    const media = Object.keys(unzipSync(out.bytes)).find((p) => p.startsWith("word/media/"))!;
    const parts = unzipSync(out.bytes);
    delete parts[media];
    expect(checkDocx(zipSync(parts), d, "exact")).toMatchObject({ ok: false, reason: "bad-relationship" });
    expect(checkDocx(altered(out.bytes, "word/styles.xml", () => null), d, "exact")).toMatchObject({ ok: false, reason: "missing-part" });
    expect(checkDocx(out.bytes.subarray(0, 200), d, "exact")).toMatchObject({ ok: false, reason: "not-a-package" });
  });

  it.each(["letter", "lists", "report", "invoice", "article", "paper"])("passes %s.pdf in both layouts (AC-1911)", async (name) => {
    for (const layout of LAYOUTS) expect((await pdfToDocx(fixture(name), layout)).check).toEqual({ ok: true });
  });
});
