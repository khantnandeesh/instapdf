import type { ReactNode } from "react";
import { RecordVisit } from "@/components/catalogue/RecordVisit";
import { ToolSeo } from "@/components/seo/ToolSeo";
import type { Tool } from "@/tools/registry";
import { ToolFrame } from "./ToolFrame";

/**
 * The page of a tool on the shared flow, the same for every one (spec U6): the frame, the visit recorded
 * for the recent tools, and the page text under the tool. A route file says only which tool and which
 * component.
 *
 * `visit` is the slug to record when it is not the tool's own (a variant page records its parent: it is
 * the same tool).
 */
export function ToolPage({ tool, visit = tool.slug, children }: { tool: Tool; visit?: string; children: ReactNode }) {
  return (
    <ToolFrame lead={<RecordVisit slug={visit} />} tail={<ToolSeo tool={tool} />}>
      {children}
    </ToolFrame>
  );
}
