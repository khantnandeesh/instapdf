import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { PdfToWordTool } from "@/tools/office/PdfToWordTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("pdf-to-word");

export const metadata: Metadata = toolMetadata(tool);

export default function PdfToWordPage() {
  return (
    <ToolPage tool={tool}>
      <PdfToWordTool />
    </ToolPage>
  );
}
