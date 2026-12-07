/**
 * A server tool's `process` for the shared flow (F14, F25 §6): every file goes up as one job, the
 * pill follows the upload, the queue and the work, and the PDF that comes back is the result. The
 * same for every server tool that makes a PDF (Word to PDF, then HTML to PDF): a tool gives its
 * slug and, when it has any, its options as they stand at the click.
 */
import type { ReactNode } from "react";
import type { FlowApi, FlowContext, ProcessError, ProcessFn, ReadyFile } from "@/components/tool-flow/types";
import { openPdf } from "@/lib/pdf/pdfjs";
import { addressOf } from "./address-file";
import { wakeWorker } from "./wake";
import { httpJobApi, jobCopy, runServerJob, type JobApi } from "./server-job";

/**
 * A server tool's page says a file is on its way (a file chooser opened, a drag came in) or is in: the
 * worker is woken (lib/jobs/wake.ts), unless server tools are paused (`open`, the page's own answer, is
 * asked here). Here, so it reaches the page with the job client's lazy part and no page carries it in
 * its first load.
 */
export function filesComing(open: () => true | string): void {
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
 * same address would meet again, the part the source's dialog lives in (`load`) is asked for the way
 * out, "Change address" in place of "Replace file" (PasteDialog.tsx `changeFor`). `flow` is the tool's
 * flow and `show` puts the dialog on the page. Only a job made from an address asks for it.
 */
/** What a tool's sources part gives the tool once a file of its making is in the flow (PasteDialog.tsx `changeFor`, `replaceButtonFor`). */
export type SourceParts = {
  offerChange: (files: readonly ReadyFile[], flow: FlowApi | null, show: (dialog: ReactNode) => void) => { label: string; open: () => void } | undefined;
  replaceButton: (ctx: FlowContext, hidden: boolean, flow: FlowApi | null, show: (dialog: ReactNode) => void) => ReactNode;
};
export type SourceChange = {
  load: () => Promise<SourceParts>;
  flow: { current: FlowApi | null };
  show: (dialog: ReactNode) => void;
};

/** What a tool's options are asked with: whether the job is made from a web address (some options are an address's alone). */
export type JobSource = { address: boolean };

/**
 * `options`: the tool's options as they stand at the click, as the job takes them. It may be a lazy
 * part's work (HTML to PDF puts its options together in its panel's part), so it is awaited.
 */
export function serverProcess(
  tool: string,
  options: (source: JobSource) => Record<string, unknown> | Promise<Record<string, unknown>> = () => ({}),
  { api = httpJobApi, pollMs, change }: { api?: () => JobApi; pollMs?: number; change?: SourceChange } = {},
): ProcessFn {
  return async (files, signal, _onProgress, job) => {
    // Until the job client's own hook is there (it registers before its first call), a cancel has sent nothing.
    job.onCancel(async () => jobCopy.cancelledUnsent);
    // A web address in the flow is a small file the dialog made (address-file.ts `addressOf`): its address is the job's `address`, and nothing
    // is uploaded. The dialog checked it with the job API's own check; the job API checks it again. Only the
    // dialog's own file is one: a `.url` shortcut picked or dropped never gets this far (the flow's intake
    // turns it away as a wrong type), and would go up as a file the job API refuses if it did.
    const address = files.length === 1 ? addressOf(files[0]) : undefined;
    const fromAddress = address !== undefined;
    const send = async () => {
      const input = { tool, files: fromAddress ? [] : files.map((f) => ({ name: f.name, blob: f.source })), options: await options({ address: fromAddress }), address };
      return runServerJob(api(), input, { signal, onPhase: job.onPhase, onCancel: job.onCancel, pollMs });
    };
    const out = await send().catch(async (error: unknown) => {
      // A part that does not arrive leaves the failure as it is: "Replace file".
      if (change && fromAddress && (error as ProcessError | null)?.otherFile) {
        const other = await change.load().then((m) => m.offerChange(files, change.flow.current, change.show), () => undefined);
        if (other) (error as ProcessError).otherFile = other;
      }
      throw error;
    });
    const pageCount = await countPages(out.blob);
    // A PDF this tab cannot count still downloads: its line says "PDF" instead of "0 pages".
    return { name: out.name, type: "application/pdf", blob: out.blob, size: out.blob.size, wasEncrypted: false, ...(pageCount === undefined ? { lead: "PDF" } : { pageCount }) };
  };
}
