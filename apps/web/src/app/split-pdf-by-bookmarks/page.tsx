import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { SplitTool } from "@/tools/split/SplitTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("split-pdf-by-bookmarks");

export const metadata: Metadata = toolMetadata(tool);

export default function SplitByBookmarksPage() {
  return (
    <ToolPage tool={tool}>
      <SplitTool variant="bookmarks" />
    </ToolPage>
  );
}
