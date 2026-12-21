import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { RenameTool } from "@/tools/doc-tools/RenameTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("rename-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function RenamePage() {
  return (
    <ToolPage tool={tool}>
      <RenameTool />
    </ToolPage>
  );
}
