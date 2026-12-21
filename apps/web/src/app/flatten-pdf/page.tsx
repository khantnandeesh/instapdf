import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { FlattenTool } from "@/tools/doc-tools/FlattenTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("flatten-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function FlattenPage() {
  return (
    <ToolPage tool={tool}>
      <FlattenTool />
    </ToolPage>
  );
}
