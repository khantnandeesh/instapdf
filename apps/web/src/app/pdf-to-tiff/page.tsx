import type { Metadata } from "next";
import { ToolPage } from "@/components/site/ToolPage";
import { toolMetadata } from "@/lib/seo/metadata";
import { PdfToImageTool } from "@/tools/to-image/PdfToImageTool";
import { variantTool } from "@/tools/variants";

/** PDF to TIFF: PDF to image opened on TIFF (a variant page, src/tools/variants.ts). */
const tool = variantTool("pdf-to-tiff");

export const metadata: Metadata = toolMetadata(tool);

export default function PdfToTiffPage() {
  return (
    <ToolPage tool={tool} visit="pdf-to-jpg">
      <PdfToImageTool tool={tool} format="tiff" />
    </ToolPage>
  );
}
