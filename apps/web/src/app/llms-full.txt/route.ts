import { llmsFullTxt } from "@/lib/seo/llms";

/** /llms-full.txt for AI assistants (src/lib/seo/llms.ts). Built once at build time. */
export const dynamic = "force-static";

export function GET() {
  return new Response(llmsFullTxt(), { headers: { "content-type": "text/plain; charset=utf-8" } });
}
