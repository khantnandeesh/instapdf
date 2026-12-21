import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { PdfToImageTool } from "@/tools/to-image/PdfToImageTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("pdf-to-jpg");

export const metadata: Metadata = toolMetadata(tool);

export default function PdfToImagePage() {
  return (
    <ToolPage tool={tool}>
      <PdfToImageTool />
    </ToolPage>
  );
}
