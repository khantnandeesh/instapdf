import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { BatesTool } from "@/tools/stamp/BatesTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("bates-numbering");

export const metadata: Metadata = toolMetadata(tool);

export default function BatesPage() {
  return (
    <ToolPage tool={tool}>
      <BatesTool />
    </ToolPage>
  );
}
