"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ToolFlow } from "@/components/tool-flow/ToolFlow";
import { onIntent } from "@/components/tool-flow/intent";
import type { FlowApi, LoadedFile, ProcessFn } from "@/components/tool-flow/types";
import { autoStart } from "@/lib/jobs/auto-start";
import type { SourceChange } from "@/lib/jobs/server-process";
import { useServerToolsPause } from "@/lib/jobs/use-server-tools";
import type { FlowTool } from "@/tools/registry";

// The work happens on our server, not in the processing worker. What the page needs for it (the job
// client: upload, status calls, the result) stays out of the first load: it is fetched at the first sign
// that the visitor is about to add a file, and a run that starts before it is here waits for it.
const loadRun = () => import("@/lib/jobs/server-process");
const warm = () => void loadRun().catch(() => {});
// The worker that converts the file sleeps when nobody uses it and takes seconds to start (F14 §4): it is
// told a file is coming at the first real sign of one, so it starts while the visitor picks the file and
// the upload runs. One shared call (lib/jobs/wake.ts) with nothing of the visitor's in it; never while
// server tools are paused, and a wake that fails changes nothing. The job client is told (server-process.ts
// `filesComing`), and with an accepted file it is given the file too: one that only looks like a web address
// (a `.url` shortcut from a desktop) is turned away there, in the tool's wrong-type words, before any wake.
const wake = (open: () => true | string, ...added: [LoadedFile[], FlowApi | null, (name: string) => string] | []) => void loadRun().then((m) => m.filesComing(open, ...(added as [])), () => {});
/** The signs: a file chooser opening (the click that opens it lands on its `<input type="file">`) and a drag of files coming in. */
const FILE_SIGNS = ["click", "dragenter"];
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
  /** Other ways in under the picker (PasteSource): they get `add`, which hands a file to the flow as a pick would. */
  pickerExtra?: (add: (file: File, trigger: HTMLElement | null) => void) => ReactNode;
  /**
   * With `pickerExtra`: the part those sources load at their first press (the same `load` they are given).
   * After a failed run that only other text can mend, the main button is the source's own and opens its
   * dialog again ("Change address"): the job client asks this part for it (server-process.ts `change`).
   */
  sources?: SourceChange["load"];
};

/**
 * Every server tool that turns one file into a PDF (spec F14: Word to PDF, HTML to PDF): the file is
 * uploaded, converted on our server and comes back as a PDF. The shared flow shows the upload, the
 * place in line and the work in the action pill; a tool adds its words and, when it has any, its options.
 */
export function ServerConvertTool({ tool, copy, options, renderOptions = noOptions, rowOptions, moreOptions, optionsBadge, canRun: ownCheck, pickerExtra, sources }: Props) {
  const api = useRef<FlowApi | null>(null);
  const pause = useServerToolsPause(api);
  const canRun = useRef(pause.canRun);
  canRun.current = pause.canRun;
  // A source's dialog opened again after a failed run: mounted here, since the card it first opened from is gone.
  const [again, setAgain] = useState<ReactNode>(null);
  const [process] = useState<ProcessFn>(() => async (...run: Parameters<ProcessFn>) => (await loadRun()).serverProcess(tool.slug, options, { change: sources && { load: sources, flow: api, show: setAgain }, wrongType: copy.errorType })(...run));
  useEffect(() => onIntent(warm), []);
  useEffect(() => {
    const coming = (e: Event) =>
      void ((e.type === "click" ? (e.target as Partial<HTMLInputElement> | null)?.type === "file" : (e as DragEvent).dataTransfer?.types.includes("Files")) && wake(() => canRun.current()));
    for (const sign of FILE_SIGNS) window.addEventListener(sign, coming, true);
    return () => FILE_SIGNS.forEach((sign) => window.removeEventListener(sign, coming, true));
  }, []);
  // Made once, so the flow sees the same listeners on every render. Every accepted file wakes the worker
  // (a paste, a cloud pick and a hand-over open no chooser); a tool with no options also starts on it.
  const [auto] = useState(() => {
    const start = tool.flow.autoStart ? autoStart(() => api.current?.submit(), () => canRun.current()) : undefined;
    return { ...start, onFilesAdded: (added: LoadedFile[]) => (wake(() => canRun.current(), added, api.current, copy.errorType), start?.onFilesAdded(added)) };
  });
  const check = () => {
    const open = pause.canRun();
    return open === true && ownCheck ? ownCheck() : open;
  };
  const extra = pickerExtra?.((file, trigger) => void api.current?.intake([file], trigger));
  return (
    <>
      <ToolFlow tool={tool} process={process} warm={warm} renderOptions={renderOptions} rowOptions={rowOptions} rowOptionsComplete={rowOptions !== undefined && !moreOptions} optionsBadge={optionsBadge} copyOverrides={copy} pickerExtra={extra} apiRef={api} canRun={check} {...auto} onReset={pause.onReset} />
      {again}
    </>
  );
}
