import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { HeaderFooterTool } from "@/tools/stamp/HeaderFooterTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("pdf-header-footer");

export const metadata: Metadata = toolMetadata(tool);

export default function HeaderFooterPage() {
  return (
    <ToolPage tool={tool}>
      <HeaderFooterTool />
    </ToolPage>
  );
}
