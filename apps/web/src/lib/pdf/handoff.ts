"use client";
/**
 * In-memory hand-off for "Keep going with this file": the result screen puts
 * the output here and the target tool takes it on mount. Module-level state
 * survives client-side navigation; nothing is written to storage.
 */
type Handoff = { toolSlug: string; files: File[] };

let pending: Handoff | null = null;

export function setHandoff(toolSlug: string, files: File[]): void {
  pending = { toolSlug, files };
}

/** Hands these files to another tool and goes to its page (a notice's or a result's "open this in …"). */
export function handOver(router: { push: (href: string) => void }, toolSlug: string, files: File[]): void {
  setHandoff(toolSlug, files);
  router.push("/" + toolSlug);
}

/** A notice's action that hands these files to `tool`, under the tool's own title ("Repair PDF", "OCR PDF"). */
export const handOverAction = (router: { push: (href: string) => void }, tool: { slug: string; name: string; flow?: { title: string } }, files: File[]) => ({
  label: tool.flow?.title ?? tool.name,
  onClick: () => handOver(router, tool.slug, files),
});

/**
 * A file loaded in a tool as a File again, for the tool it is handed to. Bytes that are not a File (a tool
 * put them in the picked file's place) are named as the file is; with no type of their own they are a PDF.
 */
export const asFile = (f: { source: Blob; name: string }): File =>
  f.source instanceof File ? f.source : new File([f.source], f.name, { type: f.source.type || "application/pdf" });

/** Returns and clears the files waiting for this tool, if any. */
export function takeHandoff(toolSlug: string): File[] | null {
  if (!pending || pending.toolSlug !== toolSlug) return null;
  const { files } = pending;
  pending = null;
  return files;
}
