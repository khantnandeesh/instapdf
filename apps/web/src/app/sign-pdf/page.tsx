import type { Metadata } from "next";
import { CloudSprite } from "@/components/cloud/marks";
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
    <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1280px] px-4 pb-12 outline-none sm:px-6 lg:px-8">
      {process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" && <CloudSprite />}
      <div className="mp-toolstage">
        <EditorTool mode="sign" />
      </div>
    </main>
  );
}
