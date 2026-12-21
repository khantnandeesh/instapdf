import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { OcrTool } from "@/tools/scans/OcrTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("ocr-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function OcrPage() {
  return (
    <ToolPage tool={tool}>
      <OcrTool />
    </ToolPage>
  );
}
