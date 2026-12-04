"use client";
import { useRef, useState, type ReactNode } from "react";
import { ToolFlow } from "@/components/tool-flow/ToolFlow";
import type { FlowApi } from "@/components/tool-flow/types";
import { serverProcess } from "@/lib/jobs/server-process";
import { useServerToolsPause } from "@/lib/jobs/use-server-tools";
import type { FlowTool } from "@/tools/registry";

// Nothing to fetch ahead of the click: the work happens on our server, not in the processing worker.
const warm = () => {};
const noOptions = () => null;

/** What a server tool's picker card and wrong-type error say in place of the shared copy (which says "PDF"). */
export type ServerConvertCopy = { pickerButton: string; pickerHint: string; limits: string; limitsFull: string; statusEmpty: string; errorType: (name: string) => string };

type Props = {
  tool: FlowTool;
  copy: ServerConvertCopy;
  /** The tool's options as they stand at the click, sent with the job. Read once per run, so it must read live state (a ref). */
  options?: () => Record<string, string>;
  /** The options behind the Options button, and the same in one row from 1280 px. */
  renderOptions?: () => ReactNode;
  rowOptions?: () => ReactNode;
  optionsBadge?: string;
};

/**
 * Every server tool that turns one file into a PDF (spec F14: Word to PDF, HTML to PDF): the file is
 * uploaded, converted on our server and comes back as a PDF. The shared flow shows the upload, the
 * place in line and the work in the action pill; a tool adds its words and, when it has any, its options.
 */
export function ServerConvertTool({ tool, copy, options, renderOptions = noOptions, rowOptions, optionsBadge }: Props) {
  const api = useRef<FlowApi | null>(null);
  const pause = useServerToolsPause(api);
  const [process] = useState(() => serverProcess(tool.slug, options));
  return <ToolFlow tool={tool} process={process} warm={warm} renderOptions={renderOptions} rowOptions={rowOptions} rowOptionsComplete={rowOptions !== undefined} optionsBadge={optionsBadge} copyOverrides={copy} apiRef={api} canRun={pause.canRun} onReset={pause.onReset} />;
}
