import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { PdfToPowerPointTool } from "@/tools/office/PdfToPowerPointTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("pdf-to-ppt");

export const metadata: Metadata = toolMetadata(tool);

export default function PdfToPowerPointPage() {
  return (
    <ToolPage tool={tool}>
      <PdfToPowerPointTool />
    </ToolPage>
  );
}
