import type { Metadata } from "next";
import { RecordVisit } from "@/components/catalogue/RecordVisit";
import { CloudSprite } from "@/components/cloud/marks";
import { ToolSeo } from "@/components/seo/ToolSeo";
import { toolMetadata } from "@/lib/seo/metadata";
import { PdfToImageTool } from "@/tools/to-image/PdfToImageTool";
import { variantTool } from "@/tools/variants";

/** PDF to TIFF: PDF to image opened on TIFF (a variant page, src/tools/variants.ts). */
const tool = variantTool("pdf-to-tiff");

export const metadata: Metadata = toolMetadata(tool);

export default function PdfToTiffPage() {
  return (
    <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1280px] px-4 pb-12 outline-none sm:px-6 lg:px-8">
      {/* Recent tools list the parent: a variant is the same tool. */}
      <RecordVisit slug="pdf-to-jpg" />
      {/* F23: the provider marks the cloud controls draw (markup only, no JavaScript). */}
      {process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" && <CloudSprite />}
      <div className="mp-toolstage">
        <PdfToImageTool tool={tool} format="tiff" />
      </div>
      <ToolSeo tool={tool} />
    </main>
  );
}
