import type { LoadedFile } from "@/components/tool-flow/types";

/**
 * A server tool with no options starts by itself (`flow.autoStart` in the registry; F14 §1, key checks M5: one action fewer): each accepted file
 * starts one run, when it is ready and the tool may run (`canRun`: not while server tools are paused).
 * A refused file is never accepted, so it starts nothing. Only a new file starts a run: after Cancel, a
 * failure, "Back to editing" or "Start over" the visitor presses the button, so nothing runs in a loop
 * and a visitor's limit is spent only on files they chose.
 */
export function autoStart(submit: () => void, canRun: () => true | string) {
  let waiting: string | undefined;
  return {
    onFilesAdded: (added: LoadedFile[]) => void (waiting = added[0]?.id),
    onFilesChange(files: LoadedFile[]) {
      if (files.find((f) => f.id === waiting)?.status !== "ready") return;
      waiting = undefined;
      if (canRun() === true) submit();
    },
  };
}
