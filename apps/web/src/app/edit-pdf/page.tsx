import type { Metadata } from "next";
import { ToolFrame } from "@/components/site/ToolFrame";
import { pageMetadata } from "@/lib/seo/metadata";
import { SITE_NAME } from "@/lib/seo/site";
import { EditorTool } from "@/tools/editor/EditorTool";

/**
 * Edit PDF, beta (F16 E1): add text, signatures, marks, drawings, shapes, images and whiteout, and
 * change existing lines. Listed in the catalogue and the All tools menu with its Beta badge
 * (registry slug "edit-pdf", `preview`), but noindex and out of the sitemap, the hero and the header
 * shortcuts until the full editor ships.
 */
export const metadata: Metadata = pageMetadata({
  path: "/edit-pdf",
  title: `Edit PDF (beta) | ${SITE_NAME}`,
  description: "Add text, sign, highlight, draw and change the existing text in a PDF, right in your browser. Nothing is uploaded.",
  noindex: true,
});

export default function EditPdfPage() {
  return (
    <ToolFrame>
      <EditorTool />
    </ToolFrame>
  );
}
