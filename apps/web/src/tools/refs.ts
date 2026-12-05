/**
 * The reference product's slug for each tool, where it differs from ours: used only by the parity
 * evaluator and the tests. No page imports this file, so none of it reaches a browser.
 */
const refs: Record<string, string> = {
  "rotate-pdf": "rotate-pdf-pages",
  "combine-reorder-pdf": "visually-combine-reorder-pdf",
  "split-pdf-by-bookmarks": "split-pdf-by-outline",
  "split-pdf-in-half": "split-pdf-down-the-middle",
  "create-fillable-pdf": "pdf-forms",
  "add-page-numbers": "page-numbers-pdf",
  "pdf-header-footer": "header-footer-pdf",
  "bates-numbering": "bates-numbering-pdf",
  "remove-pdf-annotations": "delete-pdf-annotations",
  "protect-pdf": "encrypt-pdf",
  "pdf-to-text": "extract-text-from-pdf",
  "extract-images": "extract-images-from-pdf",
};

export const refOf = (slug: string) => refs[slug] ?? slug;
