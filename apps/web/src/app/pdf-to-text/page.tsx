import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { PdfToTextTool } from "@/tools/to-text/PdfToTextTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("pdf-to-text");

export const metadata: Metadata = toolMetadata(tool);

export default function PdfToTextPage() {
  return (
    <ToolPage tool={tool}>
      <PdfToTextTool />
    </ToolPage>
  );
}
