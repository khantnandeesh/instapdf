import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { AlternateTool } from "@/tools/alternate/AlternateTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("alternate-mix-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function AlternateMixPdfPage() {
  return (
    <ToolPage tool={tool}>
      <AlternateTool />
    </ToolPage>
  );
}
