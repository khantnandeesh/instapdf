import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { GrayscaleTool } from "@/tools/optimize/GrayscaleTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("grayscale-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function GrayscalePage() {
  return (
    <ToolPage tool={tool}>
      <GrayscaleTool />
    </ToolPage>
  );
}
