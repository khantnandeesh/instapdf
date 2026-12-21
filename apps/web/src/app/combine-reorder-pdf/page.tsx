import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { CombineTool } from "@/tools/merge/CombineTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("combine-reorder-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function CombineReorderPdfPage() {
  return (
    <ToolPage tool={tool}>
      <CombineTool />
    </ToolPage>
  );
}
