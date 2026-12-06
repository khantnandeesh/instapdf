/**
 * A server tool's `process` for the shared flow (F14, F25 §6): every file goes up as one job, the
 * pill follows the upload, the queue and the work, and the PDF that comes back is the result. The
 * same for every server tool that makes a PDF (Word to PDF, then HTML to PDF): a tool gives its
 * slug and, when it has any, its options as they stand at the click.
 */
import type { ReactNode } from "react";
import type { FlowApi, ProcessError, ProcessFn, ReadyFile } from "@/components/tool-flow/types";
import { openPdf } from "@/lib/pdf/pdfjs";
import { USER_ERROR } from "@/lib/pdf/user-error";
import { addressIn, checkAddress, isAddressFile } from "./address-file";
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

/**
 * For a tool with a source that is not a picked file (a web address, PasteSource): after a failure the
 * same address would meet again, the part the source's dialog lives in (`load`) is asked to offer the
 * way out, "Change address" in place of "Replace file" (PasteDialog.tsx `offerChange`). `flow` is the
 * tool's flow and `show` puts the dialog on the page. Only a job made from an address asks for it.
 */
export type SourceChange = {
  load: () => Promise<{ offerChange: (error: unknown, files: ReadyFile[], flow: FlowApi | null, show: (dialog: ReactNode) => void) => Promise<void> }>;
  flow: { current: FlowApi | null };
  show: (dialog: ReactNode) => void;
};

export function serverProcess(tool: string, options: () => Record<string, unknown> = () => ({}), { api = httpJobApi, pollMs, change }: { api?: () => JobApi; pollMs?: number; change?: SourceChange } = {}): ProcessFn {
  return async (files, signal, _onProgress, job) => {
    // A web address in the flow is a small file that holds it (address-file.ts): its text is the job's `address`, and nothing is uploaded.
    const fromAddress = files.length === 1 && isAddressFile({ name: files[0].name, type: files[0].source.type });
    const send = async () => {
      let address: string | undefined;
      if (fromAddress) {
        // The dialog checked what was typed; what a dropped shortcut holds is checked here, the same way.
        // Text that is no public address is told so in the same words and is never sent.
        const checked = checkAddress(await addressIn(files[0].source));
        if (!checked.ok) throw Object.assign(new Error(USER_ERROR + checked.message), { otherFile: true as const });
        address = checked.address;
      }
      const input = { tool, files: fromAddress ? [] : files.map((f) => ({ name: f.name, blob: f.source })), options: options(), address };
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
