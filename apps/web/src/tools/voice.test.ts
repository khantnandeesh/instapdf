/**
 * One voice (spec U4, docs/design/berrypdf.md "Voice"): the words on the main button and on the progress
 * pill follow one rule in every tool, checked here on the tool list.
 *
 * 1. The button is a verb and what it works on, in sentence case: never a bare verb ("Compress").
 * 2. A button that counts ("Flip 5 pages") uses the plain button's verb. The one exception is a button
 *    that adds something ("Add watermark"): counted, it says what happens to the pages ("Watermark 5
 *    pages", "Number 5 pages", "Add to 5 pages").
 * 3. The progress word is the "-ing" of the verb on the button that was pressed.
 */
import { describe, expect, it } from "vitest";
import { deleteCopy } from "./delete/copy";
import { annotationsCopy } from "./doc-tools/copy";
import { extractCopy } from "./extract/copy";
import { flipCopy, resizeCopy } from "./page-shape/copy";
import { tools } from "./registry";
import { excelCopy } from "./office/excel-copy";
import { splitCopy, splitHalfCopy } from "./split/copy";
import { batesCopy, headerCopy, numbersCopy, watermarkCopy } from "./stamp/copy";
import { toImageCopy } from "./to-image/copy";

/** The counted button of each tool that has one. */
const COUNTED: Record<string, (n: number) => string> = {
  "split-pdf": splitCopy.primary,
  // The same button as Split: both count the files the run will make.
  "split-pdf-by-bookmarks": splitCopy.primary,
  "split-pdf-by-text": splitCopy.primary,
  "split-pdf-in-half": splitHalfCopy.primary,
  "extract-pdf-pages": extractCopy.primary,
  "delete-pdf-pages": deleteCopy.primary,
  "flip-pdf": flipCopy.primary,
  "resize-pdf": resizeCopy.primary,
  "watermark-pdf": watermarkCopy.primary,
  "add-page-numbers": numbersCopy.primary,
  "pdf-header-footer": headerCopy.primary,
  "bates-numbering": batesCopy.primary,
  "remove-pdf-annotations": annotationsCopy.primary,
  "pdf-to-jpg": toImageCopy.primary,
};

const flows = tools.filter((t) => t.flow).map((t) => ({ slug: t.slug, ...t.flow! }));
const verb = (label: string) => label.split(" ")[0];
/** After the first word only names keep a capital. */
const SENTENCE_CASE = /^([a-z&]+|PDFs?|JPG|CSV|Word|Excel|PowerPoint|Bates)$/;
/** A main button no list holds: PDF to Excel's, when the format chosen is CSV. */
const OTHER_BUTTONS: Record<string, string> = { "pdf-to-excel": excelCopy.toCsv };
/** "Merge" and "Merging", "Flip" and "Flipping", "Save" and "Saving": the verb without a final e, then anything, then "ing". */
const isIngOf = (word: string, v: string) => new RegExp(`^${v.replace(/e$/, "")}[a-z]?ing$`).test(word);

describe("U4: one voice on the tool list", () => {
  it("AC-2028: every main button is a verb and what it works on, in sentence case", () => {
    for (const [slug, label] of [...flows.map((f) => [f.slug, f.actionLabel]), ...Object.entries(OTHER_BUTTONS)]) {
      expect(label.split(" ").length, `${slug}: "${label}" names what it works on`).toBeGreaterThanOrEqual(2);
      expect(label, `${slug}: starts with a capital`).toMatch(/^[A-Z][a-z]+ /);
      for (const word of label.split(" ").slice(1)) expect(word, `${slug}: "${label}" is in sentence case`).toMatch(SENTENCE_CASE);
    }
    // The other button of a tool keeps the tool's verb, so its progress word still fits.
    for (const [slug, label] of Object.entries(OTHER_BUTTONS)) expect(verb(label), slug).toBe(verb(flows.find((f) => f.slug === slug)!.actionLabel));
  });

  it("AC-2029: a button that counts keeps the plain button's verb, unless the plain button adds something", () => {
    for (const [slug, counted] of Object.entries(COUNTED)) {
      const f = flows.find((x) => x.slug === slug)!;
      expect(f, slug).toBeTruthy();
      for (const n of [1, 2, 1200]) {
        expect(counted(n), `${slug}: counts`).toMatch(/\d/);
        if (verb(f.actionLabel) !== "Add") expect(verb(counted(n)), `${slug}: "${counted(n)}" beside "${f.actionLabel}"`).toBe(verb(f.actionLabel));
      }
    }
  });

  it("AC-2029: the progress word is the -ing of the verb on the button that was pressed", () => {
    for (const f of flows) {
      // Where the button counts, the counted one is what was pressed.
      const pressed = verb(COUNTED[f.slug]?.(2) ?? f.actionLabel);
      expect(isIngOf(f.progressLabel, pressed), `${f.slug}: "${f.progressLabel}" after "${pressed}"`).toBe(true);
    }
  });

  it("AC-2030: Clear annotations says Clear on its title, its button and its progress", () => {
    const f = flows.find((x) => x.slug === "remove-pdf-annotations")!;
    expect([f.title, f.actionLabel, annotationsCopy.primary(62), f.progressLabel]).toEqual(["Clear annotations", "Clear annotations", "Clear from 62 pages", "Clearing"]);
  });
});
