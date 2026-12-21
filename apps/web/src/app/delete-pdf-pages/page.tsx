import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { DeleteTool } from "@/tools/delete/DeleteTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("delete-pdf-pages");

export const metadata: Metadata = toolMetadata(tool);

export default function DeletePdfPagesPage() {
  return (
    <ToolPage tool={tool}>
      <DeleteTool />
    </ToolPage>
  );
}
