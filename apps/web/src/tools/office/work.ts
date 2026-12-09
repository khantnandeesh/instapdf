/**
 * What a PDF to Office page does once a file is in (spec F14 PDF to Office §1 "Scanned pages", §0 the result
 * card): it names a scan before any converting, with the way to OCR, and runs the tool's converter. Part of
 * the tools' one lazy part (run.ts): none of it is needed to draw the page, so none of it is in a first load.
 */
import type { useRouter } from "next/navigation";
import type { FlowApi, LoadedFile, ReadyFile, ToolOutput } from "@/components/tool-flow/types";
import { asFile, handOver } from "@/lib/pdf/handoff";
import { flowTool } from "@/tools/registry";
import { officeCopy as c } from "./copy";
import type { OfficeKind } from "./kind";

/** Each file a page has looked at, once, when it was ready: the id of its scan notice while that shows, or null. */
export type Looked = Map<string, string | null>;

const ocr = flowTool("ocr-pdf");
/** The picture drawn for the result, in CSS px on its longer side, and how long the result waits for it. */
const PICTURE_PX = 1000;
const PICTURE_WAIT_MS = 3000;

/** An Office file is not drawn here (spec §1): the result shows the first page of the PDF it came from. */
const firstPage = (api: FlowApi | null, file: ReadyFile) =>
  new Promise<Blob | undefined>((done) => {
    if (!api) return done(undefined);
    const late = setTimeout(done, PICTURE_WAIT_MS);
    api.renderPage(file.id, 0, PICTURE_PX, (canvas) =>
      canvas.toBlob((blob) => {
        clearTimeout(late);
        done(blob ?? undefined);
      }),
    );
  });

/** The run: the kind's converter with the chosen options, and the PDF's first page as the result's picture. */
export async function convertWith<O extends Record<string, string>>(kind: OfficeKind<O>, files: ReadyFile[], options: O, signal: AbortSignal, onProgress: (fraction: number) => void, api: FlowApi | null, looked: Looked): Promise<ToolOutput> {
  // Converting anyway is the person's answer to the scan notice: it leaves, so it never lies over the result.
  for (const [id, notice] of looked) {
    if (!notice) continue;
    api?.dismissNotice(notice);
    looked.set(id, null);
  }
  const out = await kind.convert(files, options, signal, onProgress);
  return out.preview || signal.aborted ? out : { ...out, preview: await firstPage(api, files[0]) };
}

/**
 * Called after every change to the file list. Each file is looked at once, when it is ready: a scan is named
 * before any converting, with the hand-over to OCR; with several files in, the notice names the file. The
 * notice of a file that was removed leaves with it.
 */
export function nameScans<O extends Record<string, string>>({ scanned }: OfficeKind<O>, files: LoadedFile[], looked: Looked, api: { current: FlowApi | null }, router: ReturnType<typeof useRouter>): void {
  if (!scanned) return;
  for (const [id, notice] of looked) {
    if (files.some((f) => f.id === id)) continue;
    if (notice) api.current?.dismissNotice(notice);
    looked.delete(id);
  }
  for (const f of files) {
    if (f.status !== "ready" || !f.pages || f.damaged || looked.has(f.id)) continue;
    looked.set(f.id, null);
    const several = files.length > 1;
    void scanned(f as ReadyFile).then(
      (scan) => {
        if (!scan || !api.current || !looked.has(f.id)) return;
        const title = c.scan(several ? f.name : undefined);
        looked.set(f.id, api.current.pushNotice({ tone: "warning", title, sticky: true, action: { label: ocr.flow.title, onClick: () => handOver(router, ocr.slug, [asFile(f)]) } }));
      },
      () => {},
    );
  }
}
