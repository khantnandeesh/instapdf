import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { ResizeTool } from "@/tools/page-shape/ResizeTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("resize-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function ResizePage() {
  return (
    <ToolPage tool={tool}>
      <ResizeTool />
    </ToolPage>
  );
}
