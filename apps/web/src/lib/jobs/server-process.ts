/**
 * A server tool's `process` for the shared flow (F14, F25 §6): every file goes up as one job, the
 * pill follows the upload, the queue and the work, and the PDF that comes back is the result. The
 * same for every server tool that makes a PDF (Word to PDF, then HTML to PDF): a tool gives its
 * slug and, when it has any, its options as they stand at the click.
 */
import type { ReactNode } from "react";
import type { FlowApi, ProcessError, ProcessFn, ReadyFile } from "@/components/tool-flow/types";
import { openPdf } from "@/lib/pdf/pdfjs";
import { ADDRESS_FILE_EXTENSION } from "@/lib/net/public-address";
import { addressOf } from "./address-file";
import { wakeWorker } from "./wake";
import { httpJobApi, runServerJob, type JobApi } from "./server-job";

/**
 * A server tool's page says a file is on its way (a file chooser opened, a drag came in) or is in (`added`,
 * with the flow and the tool's wrong-type words). Here, so it reaches the page with the job client's lazy
 * part and no page carries it in its first load.
 *
 * An accepted file that has an address file's ending and is not one the address dialog made (a `.url`
 * shortcut from a desktop) is taken out again and told as a wrong type: nobody was told where its address
 * would be sent, so it is never read, sent or woken for. Otherwise the worker is woken (lib/jobs/wake.ts),
 * unless server tools are paused (`open`, the page's own answer, is asked here).
 */
export function filesComing(open: () => true | string, added: readonly { id: string; name: string; source: Blob }[] = [], flow?: Pick<FlowApi, "removeFiles" | "pushNotice"> | null, wrongType?: (name: string) => string): void {
  const foreign = added.filter((file) => file.name.toLowerCase().endsWith(ADDRESS_FILE_EXTENSION) && addressOf(file) === undefined);
  if (foreign.length > 0 && flow && wrongType) {
    flow.removeFiles(foreign.map((file) => file.id));
    for (const file of foreign) flow.pushNotice({ tone: "danger", title: wrongType(file.name) });
    return;
  }
  if (open() === true) wakeWorker();
}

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

/**
 * For a tool with a source that is not a picked file (a web address, PasteSource): after a failure the
 * same address would meet again, the part the source's dialog lives in (`load`) is asked to offer the
 * way out, "Change address" in place of "Replace file" (PasteDialog.tsx `offerChangeFor`). `flow` is the
 * tool's flow and `show` puts the dialog on the page. Only a job made from an address asks for it.
 */
export type SourceChange = {
  load: () => Promise<{ offerChange: (error: unknown, files: ReadyFile[], flow: FlowApi | null, show: (dialog: ReactNode) => void) => Promise<void> }>;
  flow: { current: FlowApi | null };
  show: (dialog: ReactNode) => void;
};

export function serverProcess(tool: string, options: () => Record<string, unknown> = () => ({}), { api = httpJobApi, pollMs, change }: { api?: () => JobApi; pollMs?: number; change?: SourceChange } = {}): ProcessFn {
  return async (files, signal, _onProgress, job) => {
    // A web address in the flow is a small file the dialog made (address-file.ts `addressOf`): its text is the job's `address`, and nothing
    // is uploaded. The dialog checked it with the job API's own check; the job API checks it again.
    const held = files.length === 1 ? addressOf(files[0]) : undefined;
    const fromAddress = held !== undefined;
    const send = async () => {
      const input = { tool, files: fromAddress ? [] : files.map((f) => ({ name: f.name, blob: f.source })), options: options(), address: await held };
      return runServerJob(api(), input, { signal, onPhase: job.onPhase, onCancel: job.onCancel, pollMs });
    };
    const out = await send().catch(async (error: unknown) => {
      // A part that does not arrive leaves the failure as it is: "Replace file".
      if (change && fromAddress && (error as ProcessError | null)?.otherFile) await change.load().then((m) => m.offerChange(error, files, change.flow.current, change.show), () => {});
      throw error;
    });
    const pageCount = await countPages(out.blob);
    // A PDF this tab cannot count still downloads: its line says "PDF" instead of "0 pages".
    return { name: out.name, type: "application/pdf", blob: out.blob, size: out.blob.size, wasEncrypted: false, ...(pageCount === undefined ? { lead: "PDF" } : { pageCount }) };
  };
}
