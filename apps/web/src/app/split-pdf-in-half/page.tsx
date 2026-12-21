import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { SplitInHalfTool } from "@/tools/split/SplitInHalfTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("split-pdf-in-half");

export const metadata: Metadata = toolMetadata(tool);

export default function SplitInHalfPage() {
  return (
    <ToolPage tool={tool}>
      <SplitInHalfTool />
    </ToolPage>
  );
}
