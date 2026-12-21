import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { RemoveAnnotationsTool } from "@/tools/doc-tools/RemoveAnnotationsTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("remove-pdf-annotations");

export const metadata: Metadata = toolMetadata(tool);

export default function RemoveAnnotationsPage() {
  return (
    <ToolPage tool={tool}>
      <RemoveAnnotationsTool />
    </ToolPage>
  );
}
