import type { ReactNode } from "react";
import { RecordVisit } from "@/components/catalogue/RecordVisit";
import { ToolSeo } from "@/components/seo/ToolSeo";
import type { Tool } from "@/tools/registry";
import { visitSlug } from "@/tools/variants";
import { ToolFrame } from "./ToolFrame";

/**
 * The page of a tool on the shared flow, the same for every one (spec U6): the frame, the visit recorded
 * for the recent tools, and the page text under the tool. A route file says only which tool and which
 * component. A variant page records its parent's visit: it is the same tool (`visitSlug`).
 */
export function ToolPage({ tool, children }: { tool: Tool; children: ReactNode }) {
  return (
    <ToolFrame lead={<RecordVisit slug={visitSlug(tool.slug)} />} tail={<ToolSeo tool={tool} />}>
      {children}
    </ToolFrame>
  );
}
