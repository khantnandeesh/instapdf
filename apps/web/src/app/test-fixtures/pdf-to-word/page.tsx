import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OfficeFixture } from "@/tools/test-fixture/OfficeFixture";

/**
 * Test-only (F14 AC-1912 to AC-1914), never indexed: PDF to Word's page with a stand-in converter. Two gates,
 * as for the settings fixture: the middleware answers 404 unless the server runs with IP_TEST_FIXTURES=1, and
 * the deployed image (IP_DEPLOY_BUILD=1) builds this route as a 404. The page stays static, so the strict
 * CSP's script hashes still apply.
 */
export const metadata: Metadata = { title: "PDF to Word fixture", robots: { index: false, follow: false } };

export default function OfficeFixturePage() {
  if (process.env.IP_DEPLOY_BUILD === "1") notFound();
  return (
    <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1280px] px-4 pb-12 outline-none sm:px-6 lg:px-8">
      <div className="mp-toolstage">
        <OfficeFixture />
      </div>
    </main>
  );
}
