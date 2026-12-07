/** What the job API knows about each server tool, read from the one registry (no second list of limits). */
import { HTML_ADDRESS_OPTIONS, HTML_DAY_OPTION, HTML_PAGE_OPTIONS } from "@/tools/convert/html-options";
import { isUsable, toolBySlug } from "@/tools/registry";
import type { ServerToolSpec } from "./jobs";

/** How heavy a tool's job is. A tool not listed is not served, even if the registry marks it as built. */
const WEIGHT: Record<string, Pick<ServerToolSpec, "units" | "secondsPerJob" | "options" | "address" | "addressOptions" | "day">> = {
  "word-to-pdf": { units: 1, secondsPerJob: 20 },
  // The only tool whose source may be a web address (docs/specs/f14-html-to-pdf.md §3.5).
  "html-to-pdf": { units: 1, secondsPerJob: 10, options: HTML_PAGE_OPTIONS, address: true, addressOptions: HTML_ADDRESS_OPTIONS, day: HTML_DAY_OPTION },
};

export function serverToolSpec(slug: string): ServerToolSpec | null {
  const tool = toolBySlug(slug);
  const weight = WEIGHT[slug];
  if (!tool || !weight || tool.runtime !== "server" || !isUsable(tool) || !("flow" in tool) || !tool.flow) return null;
  return { name: tool.name, extensions: tool.flow.accept.extensions, maxBytes: tool.flow.maxFileBytes, ...weight };
}
