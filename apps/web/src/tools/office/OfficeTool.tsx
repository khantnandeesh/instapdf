"use client";
import { useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { useRemembered } from "@/components/page-select/hooks";
import { ToolFlow } from "@/components/tool-flow/ToolFlow";
import type { FlowApi, LoadedFile, ProcessFn } from "@/components/tool-flow/types";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { firstOptions, keptOptions, officePart, placedChoices, type OfficeKind } from "./kind";
import type { Looked } from "./work";

/**
 * The page of the three PDF to Office tools (spec F14 PDF to Office §0): the shared flow, one options row
 * and the shared result card. Each tool is this component with its own `kind` (kind.ts): the row shows the
 * kind's choices as tabs (no row at all for a tool with none), a choice marked `more` is behind the shared
 * More options button, and the converter is handed the value of each. What happens once a file is in (the
 * scan notice, the run, the result's picture) is in the tools' lazy part (work.ts).
 */
export function OfficeTool<O extends Record<string, string>>({ kind }: { kind: OfficeKind<O> }) {
  const { tool, choices, More, action } = kind;
  const { row, more } = placedChoices(kind);
  const router = useRouter();
  const api = useRef<FlowApi | null>(null);
  const [opts, setOpts, optsLive] = useRemembered<O>(tool.slug, firstOptions(choices), (stored) => keptOptions(choices, stored));
  const choose = (key: string, value: string) => setOpts({ [key]: value } as Partial<O>);
  const looked = useRef<Looked>(new Map());
  const process: ProcessFn = async (files, signal, onProgress) => (await officePart()).convertWith(kind, files, optsLive.current, signal, onProgress, api.current, looked.current);
  const onFilesChange = useCallback(
    // Nothing is fetched for a page with no file in and none to forget.
    (files: LoadedFile[]) => void ((files.length || looked.current.size) && officePart().then((part) => part.nameScans(kind, files, looked.current, api, router), () => {})),
    [kind, router],
  );
  return (
    <ToolFlow
      tool={tool}
      process={process}
      warm={kind.warm}
      apiRef={api}
      onFilesChange={onFilesChange}
      primaryLabel={action && (() => action(opts) ?? tool.flow.actionLabel)}
      renderMore={More && more.length ? (ctx) => <More choices={more} value={opts} onChange={choose} disabled={ctx.disabled} /> : undefined}
      renderOptions={() =>
        row.length ? (
          <div className="flex min-w-0 items-center gap-3 dock-bar:flex-1">
            {row.map(([key, choice]) => (
              <SegmentedControl key={key} look="tabs" label={choice.label} value={opts[key]} options={choice.options} onChange={(value) => choose(key, value)} className="shrink-0" />
            ))}
          </div>
        ) : null
      }
    />
  );
}
