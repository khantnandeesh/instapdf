import type { Metadata } from "next";
import { ToolFrame } from "@/components/site/ToolFrame";
import { pageMetadata } from "@/lib/seo/metadata";
import { SITE_NAME } from "@/lib/seo/site";
import { EditorTool } from "@/tools/editor/EditorTool";

/**
 * Fill & sign, beta (spec F17): the editor with only what filling a form and signing it needs
 * (Select, Text, Sign). The file's own form fields are filled in place. Like Edit PDF it is listed
 * with its Beta badge (registry slug "sign-pdf", `preview`), noindex until the full editor ships.
 */
export const metadata: Metadata = pageMetadata({
  path: "/sign-pdf",
  title: `Fill & sign PDF (beta) | ${SITE_NAME}`,
  description: "Fill in a PDF form and sign it by drawing, typing or adding a picture of your signature, right in your browser. Nothing is uploaded.",
  noindex: true,
});

export default function SignPdfPage() {
  return (
    <ToolFrame>
      <EditorTool mode="sign" />
    </ToolFrame>
  );
}
