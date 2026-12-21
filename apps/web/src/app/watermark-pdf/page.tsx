import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { WatermarkTool } from "@/tools/stamp/WatermarkTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("watermark-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function WatermarkPage() {
  return (
    <ToolPage tool={tool}>
      <WatermarkTool />
    </ToolPage>
  );
}
