"use client";
import { useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { useRemembered } from "@/components/page-select/hooks";
import { ToolFlow } from "@/components/tool-flow/ToolFlow";
import type { FlowApi, LoadedFile, ProcessFn, ReadyFile, ToolOutput } from "@/components/tool-flow/types";
import { SegmentedControl, type SegmentOption } from "@/components/ui/SegmentedControl";
import { handOver } from "@/lib/pdf/handoff";
import { flowTool, type FlowTool } from "@/tools/registry";
import { officeCopy as c } from "./copy";

/** What one PDF to Office tool adds to the shared page: its tool, its one choice and its converter. */
export type OfficeKind<C extends string> = {
  tool: FlowTool;
  /** The one choice in the options row (Word's layout), or none. */
  choice?: { label: string; options: SegmentOption<C>[] };
  /** The choice a first visit starts on. */
  initial: C;
  /** Fetches the converter while the person looks at their file, so the press does not wait for code. */
  warm: () => void;
  convert: (files: ReadyFile[], choice: C, signal: AbortSignal, onProgress: (fraction: number) => void) => Promise<ToolOutput>;
  /** Whether a file is a scan (pictures of pages, no text to edit). Absent: the tool has nothing to say about scans. */
  scanned?: (file: ReadyFile) => Promise<boolean>;
};

const ocr = flowTool("ocr-pdf");
/** The picture drawn for the result, in CSS px on its longer side, and how long the result waits for it. */
const PICTURE_PX = 1000;
const PICTURE_WAIT_MS = 3000;

/** A Word file is not drawn here (spec §1): the result shows the first page of the PDF it came from. */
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

const asFile = (f: LoadedFile) => (f.source instanceof File ? f.source : new File([f.source], f.name, { type: f.source.type || "application/pdf" }));

/**
 * The page of the three PDF to Office tools (spec F14 PDF to Office §0): the shared flow, one options row
 * and the shared result card. Each tool is this component with its own `kind`.
 */
export function OfficeTool<C extends string>({ kind }: { kind: OfficeKind<C> }) {
  const { tool, choice, scanned } = kind;
  const router = useRouter();
  const api = useRef<FlowApi | null>(null);
  const [opts, setOpts, optsLive] = useRemembered(tool.slug, { choice: kind.initial }, (s) => (choice?.options.some((o) => o.value === s.choice) ? { choice: s.choice as C } : {}));
  const process: ProcessFn = async (files, signal, onProgress) => {
    const out = await kind.convert(files, optsLive.current.choice, signal, onProgress);
    return out.preview || signal.aborted ? out : { ...out, preview: await firstPage(api.current, files[0]) };
  };
  // Each file is looked at once, when it is ready: a scan is named before any converting, with the way to OCR.
  const looked = useRef(new Map<string, string | null>());
  const onFilesChange = useCallback(
    (files: LoadedFile[]) => {
      if (!scanned) return;
      for (const [id, notice] of looked.current) {
        if (files.some((f) => f.id === id)) continue;
        if (notice) api.current?.dismissNotice(notice);
        looked.current.delete(id);
      }
      for (const f of files) {
        if (f.status !== "ready" || !f.pages || f.damaged || looked.current.has(f.id)) continue;
        looked.current.set(f.id, null);
        const several = files.length > 1;
        void scanned(f as ReadyFile).then(
          (scan) => {
            if (!scan || !api.current || !looked.current.has(f.id)) return;
            const title = c.scan(several ? f.name : undefined);
            looked.current.set(f.id, api.current.pushNotice({ tone: "warning", title, sticky: true, action: { label: ocr.flow.title, onClick: () => handOver(router, ocr.slug, [asFile(f)]) } }));
          },
          () => {},
        );
      }
    },
    [router, scanned],
  );
  return (
    <ToolFlow
      tool={tool}
      process={process}
      warm={kind.warm}
      apiRef={api}
      onFilesChange={onFilesChange}
      renderOptions={() =>
        choice ? (
          <div className="flex min-w-0 items-center gap-3 dock-bar:flex-1">
            <SegmentedControl look="tabs" label={choice.label} value={opts.choice} options={choice.options} onChange={(value) => setOpts({ choice: value })} className="shrink-0" />
          </div>
        ) : null
      }
    />
  );
}
