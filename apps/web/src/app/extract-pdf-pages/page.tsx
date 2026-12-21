import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { ExtractTool } from "@/tools/extract/ExtractTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("extract-pdf-pages");

export const metadata: Metadata = toolMetadata(tool);

export default function ExtractPdfPagesPage() {
  return (
    <ToolPage tool={tool}>
      <ExtractTool />
    </ToolPage>
  );
}
