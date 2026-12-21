import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { MetadataTool } from "@/tools/doc-tools/MetadataTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("edit-pdf-metadata");

export const metadata: Metadata = toolMetadata(tool);

export default function MetadataPage() {
  return (
    <ToolPage tool={tool}>
      <MetadataTool />
    </ToolPage>
  );
}
