import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { PdfToExcelTool } from "@/tools/office/PdfToExcelTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("pdf-to-excel");

export const metadata: Metadata = toolMetadata(tool);

export default function PdfToExcelPage() {
  return (
    <ToolPage tool={tool}>
      <PdfToExcelTool />
    </ToolPage>
  );
}
