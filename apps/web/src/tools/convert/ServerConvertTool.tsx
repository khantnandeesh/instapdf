"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ToolFlow } from "@/components/tool-flow/ToolFlow";
import { onIntent } from "@/components/tool-flow/intent";
import type { FlowApi, FlowContext, LoadedFile, ProcessFn } from "@/components/tool-flow/types";
import { autoStart } from "@/lib/jobs/auto-start";
import type { JobSource, SourceChange, SourceParts } from "@/lib/jobs/server-process";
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
// server tools are paused, and a wake that fails changes nothing. The job client is told (server-process.ts `filesComing`).
const wake = (open: () => true | string) => void loadRun().then((m) => m.filesComing(open), () => {});
/** The signs: a file chooser opening (the click that opens it lands on its `<input type="file">`) and a drag of files coming in. */
const FILE_SIGNS = ["click", "dragenter"];
const noOptions = () => null;

/** What a server tool's picker card and wrong-type error say in place of the shared copy (which says "PDF"). */
export type ServerConvertCopy = { pickerButton: string; pickerHint: string; limits: string; limitsFull: string; statusEmpty: string; errorType: (name: string) => string };

type Props = {
  tool: FlowTool;
  copy: ServerConvertCopy;
  /**
   * The tool's options as they stand at the click, sent with the job. Read once per run, so it must read
   * live state (a ref). It is told whether the job is made from a web address, and may wait for a lazy part.
   */
  options?: (source: JobSource) => Record<string, string> | Promise<Record<string, string>>;
  /**
   * The options behind the Options button, and the same in one row from 1280 px. A tool with none has
   * nothing to ask before the work: its registry entry says `autoStart`, and it starts converting as soon
   * as a file is accepted.
   */
  renderOptions?: (ctx: FlowContext) => ReactNode;
  rowOptions?: (ctx: FlowContext) => ReactNode;
  /** `rowOptions` is not every option: the row keeps its More options trigger beside it. */
  moreOptions?: boolean;
  /** The chip on the Options button; a function where it depends on the file that is in. */
  optionsBadge?: string | ((ctx: FlowContext) => string | undefined);
  /** The tool's own reason to wait (a setting that cannot be sent as it stands), asked once the server tools are open. */
  canRun?: () => true | string;
  /**
   * Other ways in under the picker (PasteSources): they get `add`, which hands a file to the flow as a
   * pick would; with `run` (the dialog's filled button made the file) the conversion starts as soon as
   * the file is in, when the tool may run.
   */
  pickerExtra?: (add: (file: File, trigger: HTMLElement | null, run?: boolean) => void) => ReactNode;
  /**
   * With `pickerExtra`: the part those sources load at their first press (the same `load` they are given).
   * A file a source made is replaced through the source's own dialog ("Change address"), from the toolbar
   * and after a failed run that only other text can mend: this part is asked for it (PasteDialog.tsx `changeFor`).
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
  // The whole answer, the tool's own reason too: what a run that starts by itself asks before it starts.
  const check = () => {
    const open = pause.canRun();
    return open === true && ownCheck ? ownCheck() : open;
  };
  const canRun = useRef(check);
  canRun.current = check;
  // A source's dialog opened again, to change its file or after a failed run: mounted here, since the card it first opened from is gone.
  const [again, setAgain] = useState<ReactNode>(null);
  const [process] = useState<ProcessFn>(() => async (...run: Parameters<ProcessFn>) => (await loadRun()).serverProcess(tool.slug, options, { change: sources && { load: sources, flow: api, show: setAgain } })(...run));
  useEffect(() => onIntent(warm), []);
  useEffect(() => {
    const coming = (e: Event) =>
      void ((e.type === "click" ? (e.target as Partial<HTMLInputElement> | null)?.type === "file" : (e as DragEvent).dataTransfer?.types.includes("Files")) && wake(() => canRun.current()));
    for (const sign of FILE_SIGNS) window.addEventListener(sign, coming, true);
    return () => FILE_SIGNS.forEach((sign) => window.removeEventListener(sign, coming, true));
  }, []);
  // Made once, so the flow sees the same listeners on every render. Every accepted file wakes the worker
  // (a paste, a cloud pick and a hand-over open no chooser). A tool with no options also starts on it; a
  // tool with options starts on a file a dialog's filled button made (`add` with `run`), and that run is
  // a quiet one: nobody pressed the main button, so focus goes to the heading (FlowApi `submit`).
  const [auto] = useState(() => {
    const start = autoStart(() => api.current?.submit(!tool.flow.autoStart), () => canRun.current(), (tag) => !!tool.flow.autoStart || tag === true);
    return { ...start, onFilesAdded: (added: LoadedFile[], tag: unknown) => (wake(() => canRun.current()), start.onFilesAdded(added, tag)) };
  });
  // A file a source made is in: the part that made it (it is here already) gives the toolbar's replace
  // button for such a file, the source's own ("Change address"), in place of the file picker.
  const [parts, setParts] = useState<SourceParts>();
  const extra = pickerExtra?.((file, trigger, run) => {
    // The part first (it is loaded: its dialog made the file), so the file's own replace button is in the toolbar with the file.
    void Promise.resolve(sources?.().then(setParts, () => {})).then(() => api.current?.intake([file], trigger, run));
  });
  return (
    <>
      <ToolFlow tool={tool} process={process} warm={warm} renderOptions={renderOptions} rowOptions={rowOptions} rowOptionsComplete={rowOptions !== undefined && !moreOptions} optionsBadge={optionsBadge} copyOverrides={copy} pickerExtra={extra} replaceButton={parts && ((ctx, hidden) => parts.replaceButton(ctx, hidden, api.current, setAgain))} apiRef={api} canRun={check} {...auto} onReset={pause.onReset} />
      {again}
    </>
  );
}
