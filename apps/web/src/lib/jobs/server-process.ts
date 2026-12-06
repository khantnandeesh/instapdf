/**
 * A server tool's `process` for the shared flow (F14, F25 §6): every file goes up as one job, the
 * pill follows the upload, the queue and the work, and the PDF that comes back is the result. The
 * same for every server tool that makes a PDF (Word to PDF, then HTML to PDF): a tool gives its
 * slug and, when it has any, its options as they stand at the click.
 */
import type { ProcessFn } from "@/components/tool-flow/types";
import { openPdf } from "@/lib/pdf/pdfjs";
import { httpJobApi, runServerJob, type JobApi } from "./server-job";

// With the job client, so it reaches the page in the same lazy part and no page carries it in its first load.
export { wakeWorker } from "./wake";

/** The result's page count for the result card, read here (pdf.js is fetched for the preview anyway). */
async function countPages(blob: Blob): Promise<number | undefined> {
  try {
    const opened = await openPdf(new Uint8Array(await blob.arrayBuffer()));
    if (!opened.ok) return undefined;
    const { pageCount } = opened.pdf;
    void opened.pdf.task.destroy();
    return pageCount;
  } catch {
    return undefined;
  }
}

export function serverProcess(tool: string, options: () => Record<string, unknown> = () => ({}), { api = httpJobApi, pollMs }: { api?: () => JobApi; pollMs?: number } = {}): ProcessFn {
  return async (files, signal, _onProgress, job) => {
    const out = await runServerJob(api(), { tool, files: files.map((f) => ({ name: f.name, blob: f.source })), options: options() }, { signal, onPhase: job.onPhase, onCancel: job.onCancel, pollMs });
    const pageCount = await countPages(out.blob);
    // A PDF this tab cannot count still downloads: its line says "PDF" instead of "0 pages".
    return { name: out.name, type: "application/pdf", blob: out.blob, size: out.blob.size, wasEncrypted: false, ...(pageCount === undefined ? { lead: "PDF" } : { pageCount }) };
  };
}
