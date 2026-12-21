import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { BookmarksTool } from "@/tools/doc-tools/BookmarksTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("pdf-bookmarks");

export const metadata: Metadata = toolMetadata(tool);

export default function BookmarksPage() {
  return (
    <ToolPage tool={tool}>
      <BookmarksTool />
    </ToolPage>
  );
}
