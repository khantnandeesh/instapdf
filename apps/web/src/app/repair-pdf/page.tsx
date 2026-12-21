import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { RepairTool } from "@/tools/optimize/RepairTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("repair-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function RepairPage() {
  return (
    <ToolPage tool={tool}>
      <RepairTool />
    </ToolPage>
  );
}
