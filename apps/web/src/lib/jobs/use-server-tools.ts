"use client";
/**
 * What every server tool's page does about a pause (F14 §1 "Limits"): asks once when the page
 * opens, shows the shared notice in our words, and keeps the main button waiting with the reason.
 * The tool hands the result to the shared flow: `<ToolFlow apiRef={apiRef} {...useServerToolsPause(apiRef)} />`.
 */
import { useCallback, useEffect, useState } from "react";
import type { FlowApi } from "@/components/tool-flow/types";
import { useOwnDocument } from "./own-document";
import { fetchServerToolsStatus, PAUSED_REASON, pausedMessage, type ServerToolsStatus } from "./server-tools-status";

/** Null until the answer is in (the page is usable meanwhile: a job is checked again when it is created). */
export function useServerToolsStatus(): ServerToolsStatus | null {
  const [status, setStatus] = useState<ServerToolsStatus | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetchServerToolsStatus(controller.signal).then((s) => controller.signal.aborted || setStatus(s));
    return () => controller.abort();
  }, []);
  return status;
}

export function useServerToolsPause(apiRef: { current: FlowApi | null }): { canRun: () => true | string; onReset: () => void } {
  // Every server tool page uploads, so every one needs its own document and policy.
  useOwnDocument();
  const status = useServerToolsStatus();
  const paused = status && !status.available ? pausedMessage(status) : null;
  // Sticky: it outlasts a new pick. Start over clears every notice, so `onReset` shows it again.
  const show = useCallback(() => {
    if (paused) apiRef.current?.pushNotice({ tone: "warning", title: paused, sticky: true });
  }, [apiRef, paused]);
  useEffect(show, [show]);
  return { canRun: () => (paused ? PAUSED_REASON : true), onReset: show };
}
