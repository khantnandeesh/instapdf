"use client";
import { useRef } from "react";
import { ToolFlow } from "@/components/tool-flow/ToolFlow";
import type { FlowApi } from "@/components/tool-flow/types";
import { serverProcess } from "@/lib/jobs/server-process";
import { useServerToolsPause } from "@/lib/jobs/use-server-tools";
import { flowTool } from "@/tools/registry";

const tool = flowTool("word-to-pdf");
const MB = Math.round(tool.flow.maxFileBytes / 1024 / 1024);

/** The picker card and the wrong-type error name what this tool takes (the shared copy says "PDF"). */
const copy = {
  pickerButton: "Choose document",
  pickerHint: "or drop a Word document here",
  limits: `One DOCX, DOC, ODT or RTF, up to ${MB} MB`,
  limitsFull: `One Word document (DOCX, DOC, ODT or RTF), up to ${MB} MB`,
  statusEmpty: "Add a document to start",
  errorType: (name: string) => `${name} isn't a Word document, so it was skipped. This tool accepts DOCX, DOC, ODT and RTF files.`,
};

const convert = serverProcess(tool.slug);
// Nothing to fetch ahead of the click: the work happens on our server, not in the processing worker.
const warm = () => {};
const noOptions = () => null;

/**
 * Word to PDF (spec F14): no options. The document is uploaded, converted on our server and comes
 * back as a PDF; the shared flow shows the upload, the place in line and the work in the action pill.
 */
export function WordToPdfTool() {
  const api = useRef<FlowApi | null>(null);
  const pause = useServerToolsPause(api);
  return <ToolFlow tool={tool} process={convert} warm={warm} renderOptions={noOptions} copyOverrides={copy} apiRef={api} canRun={pause.canRun} onReset={pause.onReset} />;
}
