import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { NupTool } from "@/tools/page-shape/NupTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("n-up-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function NupPage() {
  return (
    <ToolPage tool={tool}>
      <NupTool />
    </ToolPage>
  );
}
