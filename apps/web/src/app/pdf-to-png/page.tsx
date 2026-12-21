import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { PdfToImageTool } from "@/tools/to-image/PdfToImageTool";
import { variantTool } from "@/tools/variants";

/** PDF to PNG: PDF to image opened on PNG (a variant page, src/tools/variants.ts). */
const tool = variantTool("pdf-to-png");

export const metadata: Metadata = toolMetadata(tool);

export default function PdfToPngPage() {
  return (
    <ToolPage tool={tool} visit="pdf-to-jpg">
      <PdfToImageTool tool={tool} format="png" />
    </ToolPage>
  );
}
