import { copy } from "./copy";
import type { ProcessError } from "./types";

/**
 * What the error's main button does and says (F25 §6, key checks F14 G-6). A repair that failed fails the
 * same way again: Start over. A failure the same file would meet again (`ProcessError.otherFile`):
 * "Replace file", which opens the toolbar's picker, or the label and the opening the failure names itself
 * (a web address: "Change address"). Anything else: the same run once more, "Try again".
 *
 * `flow` and `api` are the tool's own, handed over whole: ToolFlow is in every tool page's first load and
 * this is not (loaded-chrome.ts), so what can be decided here is decided here.
 */
export function retryOf(flow: { acceptDamaged?: boolean }, other: ProcessError["otherFile"], startOver: () => void, api: { openPicker: () => void }, run: () => void): { onRetry: () => void; retryLabel?: string } {
  if (flow.acceptDamaged) return { onRetry: startOver, retryLabel: copy.startOver };
  if (!other) return { onRetry: run };
  return other === true ? { onRetry: api.openPicker, retryLabel: copy.replaceFile } : { onRetry: other.open, retryLabel: other.label };
}
