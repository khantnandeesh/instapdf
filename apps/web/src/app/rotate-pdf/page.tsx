import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { RotateTool } from "@/tools/rotate/RotateTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("rotate-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function RotatePdfPage() {
  return (
    <ToolPage tool={tool}>
      <RotateTool />
    </ToolPage>
  );
}
