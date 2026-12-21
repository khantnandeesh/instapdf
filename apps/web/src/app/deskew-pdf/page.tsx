import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { DeskewTool } from "@/tools/scans/DeskewTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("deskew-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function DeskewPage() {
  return (
    <ToolPage tool={tool}>
      <DeskewTool />
    </ToolPage>
  );
}
