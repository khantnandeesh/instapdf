"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ToolFlow } from "@/components/tool-flow/ToolFlow";
import { onIntent } from "@/components/tool-flow/intent";
import type { FlowApi, ProcessFn } from "@/components/tool-flow/types";
import { autoStart } from "@/lib/jobs/auto-start";
import { useServerToolsPause } from "@/lib/jobs/use-server-tools";
import type { FlowTool } from "@/tools/registry";

// The work happens on our server, not in the processing worker. What the page needs for it (the job
// client: upload, status calls, the result) stays out of the first load: it is fetched at the first sign
// that the visitor is about to add a file, and a run that starts before it is here waits for it.
const loadRun = () => import("@/lib/jobs/server-process");
const warm = () => void loadRun().catch(() => {});
const noOptions = () => null;

/** What a server tool's picker card and wrong-type error say in place of the shared copy (which says "PDF"). */
export type ServerConvertCopy = { pickerButton: string; pickerHint: string; limits: string; limitsFull: string; statusEmpty: string; errorType: (name: string) => string };

type Props = {
  tool: FlowTool;
  copy: ServerConvertCopy;
  /** The tool's options as they stand at the click, sent with the job. Read once per run, so it must read live state (a ref). */
  options?: () => Record<string, string>;
  /**
   * The options behind the Options button, and the same in one row from 1280 px. A tool with none has
   * nothing to ask before the work: its registry entry says `autoStart`, and it starts converting as soon
   * as a file is accepted.
   */
  renderOptions?: () => ReactNode;
  rowOptions?: () => ReactNode;
  /** `rowOptions` is not every option: the row keeps its More options trigger beside it. */
  moreOptions?: boolean;
  optionsBadge?: string;
  /** The tool's own reason to wait (a setting that cannot be sent as it stands), asked once the server tools are open. */
  canRun?: () => true | string;
  /** Another way in under the picker (PasteSource): it gets `add`, which hands a file to the flow as a pick would. */
  pickerExtra?: (add: (file: File, trigger: HTMLElement | null) => void) => ReactNode;
};

/**
 * Every server tool that turns one file into a PDF (spec F14: Word to PDF, HTML to PDF): the file is
 * uploaded, converted on our server and comes back as a PDF. The shared flow shows the upload, the
 * place in line and the work in the action pill; a tool adds its words and, when it has any, its options.
 */
export function ServerConvertTool({ tool, copy, options, renderOptions = noOptions, rowOptions, moreOptions, optionsBadge, canRun: ownCheck, pickerExtra }: Props) {
  const api = useRef<FlowApi | null>(null);
  const pause = useServerToolsPause(api);
  const canRun = useRef(pause.canRun);
  canRun.current = pause.canRun;
  const [process] = useState<ProcessFn>(() => async (...run: Parameters<ProcessFn>) => (await loadRun()).serverProcess(tool.slug, options)(...run));
  useEffect(() => onIntent(warm), []);
  // Made once, so the flow sees the same two listeners on every render.
  const [auto] = useState(() => (tool.flow.autoStart ? autoStart(() => api.current?.submit(), () => canRun.current()) : undefined));
  const check = () => {
    const open = pause.canRun();
    return open === true && ownCheck ? ownCheck() : open;
  };
  const extra = pickerExtra?.((file, trigger) => void api.current?.intake([file], trigger));
  return <ToolFlow tool={tool} process={process} warm={warm} renderOptions={renderOptions} rowOptions={rowOptions} rowOptionsComplete={rowOptions !== undefined && !moreOptions} optionsBadge={optionsBadge} copyOverrides={copy} pickerExtra={extra} apiRef={api} canRun={check} {...auto} onReset={pause.onReset} />;
}
