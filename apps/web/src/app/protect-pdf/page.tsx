import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { ProtectTool } from "@/tools/protect/ProtectTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("protect-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function ProtectPage() {
  return (
    <ToolPage tool={tool}>
      <ProtectTool />
    </ToolPage>
  );
}
