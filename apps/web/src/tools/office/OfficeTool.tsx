"use client";
import { useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { useRemembered } from "@/components/page-select/hooks";
import { ToolFlow } from "@/components/tool-flow/ToolFlow";
import type { FlowApi, LoadedFile, ProcessFn, ReadyFile } from "@/components/tool-flow/types";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { asFile, handOver } from "@/lib/pdf/handoff";
import { flowTool } from "@/tools/registry";
import { officeCopy as c } from "./copy";
import { firstOptions, keptOptions, type OfficeChoice, type OfficeKind } from "./kind";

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

/**
 * The page of the three PDF to Office tools (spec F14 PDF to Office §0): the shared flow, one options row
 * and the shared result card. Each tool is this component with its own `kind` (kind.ts): the row shows the
 * kind's choices as tabs, however many it has, and the converter is handed the value of each.
 */
export function OfficeTool<O extends Record<string, string>>({ kind }: { kind: OfficeKind<O> }) {
  const { tool, choices, scanned } = kind;
  const row = Object.entries(choices as Record<string, OfficeChoice>);
  const router = useRouter();
  const api = useRef<FlowApi | null>(null);
  const [opts, setOpts, optsLive] = useRemembered<O>(tool.slug, firstOptions(choices), (stored) => keptOptions(choices, stored));
  // Each file is looked at once, when it is ready: a scan is named before any converting, with the way to OCR.
  const looked = useRef(new Map<string, string | null>());
  const process: ProcessFn = async (files, signal, onProgress) => {
    // Converting anyway is the person's answer to the scan notice: it leaves, so it never lies over the result.
    for (const [id, notice] of looked.current) {
      if (!notice) continue;
      api.current?.dismissNotice(notice);
      looked.current.set(id, null);
    }
    const out = await kind.convert(files, optsLive.current, signal, onProgress);
    return out.preview || signal.aborted ? out : { ...out, preview: await firstPage(api.current, files[0]) };
  };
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
        row.length ? (
          <div className="flex min-w-0 items-center gap-3 dock-bar:flex-1">
            {row.map(([key, choice]) => (
              <SegmentedControl key={key} look="tabs" label={choice.label} value={opts[key]} options={choice.options} onChange={(value) => setOpts({ [key]: value } as Partial<O>)} className="shrink-0" />
            ))}
          </div>
        ) : null
      }
    />
  );
}
