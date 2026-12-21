import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { CropTool } from "@/tools/page-shape/CropTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("crop-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function CropPage() {
  return (
    <ToolPage tool={tool}>
      <CropTool />
    </ToolPage>
  );
}
