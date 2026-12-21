import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { CompressTool } from "@/tools/optimize/CompressTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("compress-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function CompressPage() {
  return (
    <ToolPage tool={tool}>
      <CompressTool />
    </ToolPage>
  );
}
