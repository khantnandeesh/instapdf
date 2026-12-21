import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { PageNumbersTool } from "@/tools/stamp/PageNumbersTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("add-page-numbers");

export const metadata: Metadata = toolMetadata(tool);

export default function PageNumbersPage() {
  return (
    <ToolPage tool={tool}>
      <PageNumbersTool />
    </ToolPage>
  );
}
