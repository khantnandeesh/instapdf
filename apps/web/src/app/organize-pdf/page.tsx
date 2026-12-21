import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { OrganizeTool } from "@/tools/organize/OrganizeTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("organize-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function OrganizePdfPage() {
  return (
    <ToolPage tool={tool}>
      <OrganizeTool />
    </ToolPage>
  );
}
