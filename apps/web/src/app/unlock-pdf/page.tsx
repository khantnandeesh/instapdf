import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { UnlockTool } from "@/tools/unlock/UnlockTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("unlock-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function UnlockPage() {
  return (
    <ToolPage tool={tool}>
      <UnlockTool />
    </ToolPage>
  );
}
