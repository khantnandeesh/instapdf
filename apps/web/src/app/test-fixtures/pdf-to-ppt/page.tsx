import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ToolFrame } from "@/components/site/ToolFrame";
import { PowerPointFixture } from "@/tools/test-fixture/OfficeFixture";

/**
 * Test-only (F14 PDF to Office), never indexed: PDF to PowerPoint's page with a stand-in converter. Two gates,
 * as for the settings fixture: the middleware answers 404 unless the server runs with IP_TEST_FIXTURES=1, and
 * the deployed image (IP_DEPLOY_BUILD=1) builds this route as a 404. The page stays static, so the strict
 * CSP's script hashes still apply.
 */
export const metadata: Metadata = { title: "PDF to PowerPoint fixture", robots: { index: false, follow: false } };

export default function PowerPointFixturePage() {
  if (process.env.IP_DEPLOY_BUILD === "1") notFound();
  return (
    <ToolFrame>
      <PowerPointFixture />
    </ToolFrame>
  );
}
