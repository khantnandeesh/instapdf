import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { ExtractImagesTool } from "@/tools/extract-images/ExtractImagesTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("extract-images");

export const metadata: Metadata = toolMetadata(tool);

export default function ExtractImagesPage() {
  return (
    <ToolPage tool={tool}>
      <ExtractImagesTool />
    </ToolPage>
  );
}
