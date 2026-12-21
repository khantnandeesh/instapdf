import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { HtmlToPdfTool } from "@/tools/convert/HtmlToPdfTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("html-to-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function HtmlToPdfPage() {
  return (
    <ToolPage tool={tool}>
      <HtmlToPdfTool />
    </ToolPage>
  );
}
