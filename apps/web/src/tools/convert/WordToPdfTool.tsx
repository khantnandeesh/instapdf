"use client";
import { flowTool } from "@/tools/registry";
import { ServerConvertTool, type ServerConvertCopy } from "./ServerConvertTool";

const tool = flowTool("word-to-pdf");
const MB = Math.round(tool.flow.maxFileBytes / 1024 / 1024);

const copy: ServerConvertCopy = {
  pickerButton: "Choose document",
  pickerHint: "or drop a Word document here",
  limits: `One DOCX, DOC, ODT or RTF, up to ${MB} MB`,
  limitsFull: `One Word document (DOCX, DOC, ODT or RTF), up to ${MB} MB`,
  statusEmpty: "Add a document to start",
  errorType: (name: string) => `${name} isn't a Word document, so it was skipped. This tool accepts DOCX, DOC, ODT and RTF files.`,
};

/** Word to PDF (spec F14): no options, so the conversion starts as soon as a document is accepted (`autoStart` in its registry entry). */
export function WordToPdfTool() {
  return <ServerConvertTool tool={tool} copy={copy} />;
}
