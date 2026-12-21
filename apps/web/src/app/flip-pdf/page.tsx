import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { FlipTool } from "@/tools/page-shape/FlipTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("flip-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function FlipPage() {
  return (
    <ToolPage tool={tool}>
      <FlipTool />
    </ToolPage>
  );
}
