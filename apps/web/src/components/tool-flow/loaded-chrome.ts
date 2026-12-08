/**
 * The chrome a tool shows once a file is in (F25 §3, §6): the dock (top row or bottom bar) and the action
 * slot's parts. Never in the first load (the empty state is the picker card only): ToolFlow fetches this
 * chunk on intent and awaits it before the first file is drawn, then renders it synchronously.
 */
import { isUsable, toolBySlug, type FlowTool } from "@/tools/registry";
import type { PillProgress } from "./announce";
import { copy } from "./copy";
import { sourceFiles } from "./source-file";
export { ControlDock } from "./ControlDock";
export { ProgressPill, SlotError, SlotStatus, shortError } from "./ActionSlot";
export { retryOf } from "./retry";
export { announcementFor } from "./announce";
export { slotCopy } from "./slot-copy";

// What follows is the flow's own, kept here because it is needed only once a file is in: ToolFlow is in
// every tool page's first load and this part is not.

/** The fixing tool for an error (F25 §6): Repair PDF for a damaged file, only once that tool is usable. */
export function fixFor(slug: string, message: string | null | undefined): FlowTool | null {
  if (!message || !/damaged|couldn.t be opened/i.test(message) || slug === "repair-pdf") return null;
  const t = toolBySlug("repair-pdf");
  return t && isUsable(t) ? (t as FlowTool) : null;
}

/**
 * What a run shows before its first report. A server tool's run starts with the upload: that phase is
 * there from the first frame (the job reports it again). A source that uploads nothing (a web address,
 * source-file.ts) starts at the work, so "Uploading" is never drawn or said for it, not for one frame.
 */
export const firstPhase = (runtime: string, file: { source: Blob }): PillProgress | null =>
  runtime !== "server" ? null : sourceFiles.get(file.source)?.unsent ? { phase: "work" } : { phase: "upload", fraction: 0 };

/** The pill's state from the flow's: the done tick, a server job's phase, or the work with its fraction (none while the server sends none). */
export const pillState = (verb: string, done: boolean, job: PillProgress | null, progress: number, phase?: "fonts" | "pages") =>
  done
    ? { phase: "done" as const, verb }
    : job && job.phase !== "work"
      ? { ...job, verb }
      : { phase: "work" as const, fraction: job && job.fraction === undefined ? undefined : progress, verb, note: phase === "fonts" ? copy.preparingFonts : undefined };

/**
 * The result starts at the top, so Download is never under the header. A smooth scroll already in flight
 * is only cancelled by an instant scroll that really moves the page (scrollTo(0, 0) while scrollY still
 * reads 0 is a no-op), so step to 1 and back, now and again after two frames.
 */
export function resultToTop() {
  const root = document.documentElement;
  const before = root.style.scrollBehavior;
  const toTop = () => {
    window.scrollTo(0, 1);
    window.scrollTo(0, 0);
  };
  root.style.scrollBehavior = "auto";
  toTop();
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      toTop();
      root.style.scrollBehavior = before;
    }),
  );
}
