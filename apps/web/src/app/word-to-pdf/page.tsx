import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { WordToPdfTool } from "@/tools/convert/WordToPdfTool";
import { flowTool } from "@/tools/registry";

const tool = flowTool("word-to-pdf");

export const metadata: Metadata = toolMetadata(tool);

export default function WordToPdfPage() {
  return (
    <ToolPage tool={tool}>
      <WordToPdfTool />
    </ToolPage>
  );
}
