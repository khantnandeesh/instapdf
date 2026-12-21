"use client";
import { useCallback, useState } from "react";
import { ROW_TABS, SCOPES } from "@/components/page-select/scopes";
import { ToolFlow } from "@/components/tool-flow/ToolFlow";
import type { FlowContext, LoadedFile, ProcessFn } from "@/components/tool-flow/types";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { ResetIcon, RotateLeftIcon, RotateRightIcon } from "@/components/ui/icons";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { describeDelta, isInScope, normalizeRotation, rotatePage, rotateScope, turnedCount, type RotateScope } from "@/lib/pdf/rotation";
import { plural } from "@/lib/format-count";
import { runInWorker } from "@/lib/pdf/worker-client";
import { flowTool } from "@/tools/registry";

const tool = flowTool("rotate-pdf");

/** "Apply to": the first three shared page scopes (spec U2), under their full names. A single page is turned by its own buttons. */
const scopes = SCOPES.slice(0, 3).map((s) => ({ value: s.value as RotateScope, label: s.long, shortLabel: s.label }));

/** Pending rotation per file id: unbounded display degrees per page. */
type Deltas = Record<string, number[]>;

/**
 * Hands the in-memory Files (Blobs) to the worker without reading them here;
 * the worker reads, rotates and emits one file at a time.
 */
const process: (deltas: Deltas) => ProcessFn = (deltas) => async (files, signal, onProgress) => {
  const out = await runInWorker(
    {
      kind: "rotate",
      zipName: tool.flow.outputName?.(files.map((f) => f.name)) ?? "",
      files: files.map((f) => ({
        name: f.name,
        source: f.source,
        password: f.password,
        deltas: Array.from({ length: f.pageCount }, (_, i) => normalizeRotation(deltas[f.id]?.[i] ?? 0)),
      })),
    },
    { signal, onProgress },
  );
  return {
    name: out.name,
    type: out.type,
    blob: out.blob,
    size: out.blob.size,
    pageCount: out.pageCount,
    entries: out.entries,
    wasEncrypted: out.wasEncrypted,
  };
};

export function RotateTool() {
  const [scope, setScope] = useState<RotateScope>("all");
  const [deltas, setDeltas] = useState<Deltas>({});

  const rotateAll = useCallback(
    (ctx: FlowContext, step: number) => {
      setDeltas((prev) => {
        const next: Deltas = { ...prev };
        for (const f of ctx.readyFiles) next[f.id] = rotateScope(prev[f.id] ?? [], f.pageCount, scope, step);
        return next;
      });
      const label = scopes.find((s) => s.value === scope)!.label;
      const first = ctx.readyFiles[0];
      if (first) {
        const firstIdx = scope === "even" ? 1 : 0;
        const after = (deltas[first.id]?.[firstIdx] ?? 0) + step;
        ctx.announce(`${label}: ${describeDelta(after)}`);
      }
    },
    [deltas, scope],
  );

  const rotateOne = useCallback((file: LoadedFile, index: number, step: number) => {
    setDeltas((prev) => ({ ...prev, [file.id]: rotatePage(prev[file.id] ?? [], file.pageCount, index, step) }));
  }, []);

  // Turned pages of the files in the flow: the status line counts them (one line, as in every tool). A
  // removed file's turns stay in `deltas` and are not counted.
  const turnedIn = (files: readonly LoadedFile[]) => files.reduce((n, f) => n + turnedCount(deltas[f.id], f.pageCount), 0);

  return (
    <ToolFlow
      tool={tool}
      process={process(deltas)}
      readyStatus={(files) => {
        const turned = turnedIn(files);
        return turned ? `${plural(turned, "page")} turned` : "No changes yet";
      }}
      onReset={() => {
        setDeltas({});
        setScope("all");
      }}
      decoratePage={(file, index) => ({ pendingDelta: deltas[file.id]?.[index] ?? 0, inScope: isInScope(scope, index) })}
      renderPageActions={(file, index, tabIndex) => (
        <>
          <IconButton label={`Rotate page ${index + 1} left`} variant="soft" tabIndex={tabIndex} icon={<RotateLeftIcon size={16} />} onClick={() => rotateOne(file, index, -90)} />
          <IconButton label={`Rotate page ${index + 1} right`} variant="soft" tabIndex={tabIndex} icon={<RotateRightIcon size={16} />} onClick={() => rotateOne(file, index, 90)} />
        </>
      )}
      onPageKey={(file, index, key) => {
        if (key === "[" || key === "]") {
          rotateOne(file, index, key === "]" ? 90 : -90);
          return true;
        }
        return false;
      }}
      renderOptions={(ctx) => (
        // BerryPDF working mode: numbered steps, ChoiceTiles for the scope, the rotate actions as
        // blueberry editing tools, Reset as a bare soft button (tint on hover); the berry primary sits below in the dock.
        // In the bottom bar (dock-bar) the same controls fold into one row; the rotate actions keep their words
        // from 1024 px, and Reset is its icon on a phone and in the row below 1280 px, where the track needs the room.
        <div className="flex items-center gap-3 max-[359px]:gap-2">
          <SegmentedControl look="tabs" label="Apply to" value={scope} options={scopes} onChange={setScope} className={ROW_TABS} />
          <div className="flex flex-col gap-3.5">
            <div className="flex items-center gap-3 max-[359px]:gap-2">
              <div className="mp-toolbar">
                <Button variant="tool" className="max-lg:size-11 max-lg:px-0" iconStart={<RotateLeftIcon size={18} />} aria-label="Rotate left" title="Rotate left" onClick={() => rotateAll(ctx, -90)}>
                  <span className="hidden lg:inline">Rotate left</span>
                </Button>
                <Button variant="tool" className="max-lg:size-11 max-lg:px-0" iconStart={<RotateRightIcon size={18} />} aria-label="Rotate right" title="Rotate right" onClick={() => rotateAll(ctx, 90)}>
                  <span className="hidden lg:inline">Rotate right</span>
                </Button>
              </div>
              <Button
                variant="soft"
                className="ip-bare max-sm:size-11 max-sm:px-0 lg:max-xl:size-11 lg:max-xl:px-0"
                iconStart={<ResetIcon size={16} />}
                aria-label="Reset rotation"
                title="Reset rotation"
                disabled={!turnedIn(ctx.readyFiles)}
                onClick={() => {
                  setDeltas({});
                  ctx.announce("Rotation reset");
                }}
              >
                <span className="max-sm:hidden lg:max-xl:hidden" aria-hidden="true">
                  Reset
                </span>
              </Button>
            </div>
          </div>
        </div>
      )}
    />
  );
}
