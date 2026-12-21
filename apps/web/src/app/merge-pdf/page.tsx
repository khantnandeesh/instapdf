import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { MergeTool } from "@/tools/merge/MergeTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("merge-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function MergePdfPage() {
  return (
    <ToolPage tool={tool}>
      <MergeTool />
    </ToolPage>
  );
}
