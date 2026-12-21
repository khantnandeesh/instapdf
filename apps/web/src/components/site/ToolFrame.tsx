import type { ReactNode } from "react";
import { CloudSprite } from "@/components/cloud/marks";

/**
 * The frame of every tool's page (spec U6): the main landmark, the cloud marks and the tool on its stage.
 * `ToolPage` fills `lead` and `tail` for a tool on the shared flow; the editor's pages use the frame bare.
 * Its own file, with nothing a page might not need: what a server page imports joins that page's first load.
 */
export function ToolFrame({ lead, tail, children }: { lead?: ReactNode; tail?: ReactNode; children: ReactNode }) {
  return (
    <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1280px] px-4 pb-12 outline-none sm:px-6 lg:px-8">
      {lead}
      {/* F23: the provider marks the cloud controls draw (markup only, no JavaScript). */}
      {process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" && <CloudSprite />}
      <div className="mp-toolstage">{children}</div>
      {tail}
    </main>
  );
}
