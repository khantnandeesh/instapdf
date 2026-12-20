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

/** Returns and clears the files waiting for this tool, if any. */
export function takeHandoff(toolSlug: string): File[] | null {
  if (!pending || pending.toolSlug !== toolSlug) return null;
  const { files } = pending;
  pending = null;
  return files;
}

/**
 * A notice's action that hands `file` to `tool` and goes there: what a file that would not open is offered
 * (Repair PDF), by the tool flow and by the editor's landing alike. `go` is the router's push, since the
 * hand-off lives in memory and the move must stay inside the app. The caller passes a tool that is usable.
 */
export function handoffAction(tool: { slug: string; name: string; flow?: { title: string } }, file: File, go: (path: string) => void) {
  return {
    label: tool.flow?.title ?? tool.name,
    onClick: () => {
      setHandoff(tool.slug, [file]);
      go(`/${tool.slug}`);
    },
  };
}
