import type { LoadedFile } from "@/components/tool-flow/types";

/**
 * A server tool's run that starts by itself: each accepted file it is told of starts one run, when the
 * file is ready and the tool may run (`canRun`: not while server tools are paused, not with a setting
 * that cannot be sent). A tool with no options starts on every file (`flow.autoStart` in the registry;
 * F14 §1, key checks M5: one action fewer); a tool with options starts on a file its source's dialog
 * made with the filled button ("Convert to PDF", docs/specs/f14-html-to-pdf.md §4.3). `start` says which
 * (`tag`: what `FlowApi.intake` was given). A refused file is never accepted, so it starts nothing. Only
 * a new file starts a run: after Cancel, a failure, "Back to editing" or "Start over" the visitor presses
 * the button, so nothing runs in a loop and a visitor's limit is spent only on files they chose. A file
 * that cannot run when it is ready stays in the flow, with the reason where the main button shows it.
 */
export function autoStart(submit: () => void, canRun: () => true | string, start: (tag: unknown) => boolean = () => true) {
  let waiting: string | undefined;
  return {
    onFilesAdded: (added: LoadedFile[], tag?: unknown) => void (waiting = start(tag) ? added[0]?.id : undefined),
    onFilesChange(files: LoadedFile[]) {
      if (files.find((f) => f.id === waiting)?.status !== "ready") return;
      waiting = undefined;
      if (canRun() === true) submit();
    },
  };
}
