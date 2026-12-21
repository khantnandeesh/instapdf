import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { ImageToPdfTool } from "@/tools/from-image/ImageToPdfTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("jpg-to-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function ImageToPdfPage() {
  return (
    <ToolPage tool={tool}>
      <ImageToPdfTool />
    </ToolPage>
  );
}
