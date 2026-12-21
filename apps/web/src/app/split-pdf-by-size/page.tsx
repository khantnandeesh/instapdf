import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { SplitBySizeTool } from "@/tools/split/SplitBySizeTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("split-pdf-by-size");

export const metadata: Metadata = toolMetadata(tool);

export default function SplitBySizePage() {
  return (
    <ToolPage tool={tool}>
      <SplitBySizeTool />
    </ToolPage>
  );
}
