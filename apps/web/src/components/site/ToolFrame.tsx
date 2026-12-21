import type { ReactNode } from "react";
import { CloudSprite } from "@/components/cloud/marks";
import { TOOL_FRAME } from "./frame";

/**
 * The frame of every tool's page (spec U6): the main landmark, the cloud marks and the tool on its stage.
 * `ToolPage` fills `lead` and `tail` for a tool on the shared flow; the editor's two pages and the pages for
 * tests use the frame bare.
 * Its own file, with nothing a page might not need: what a server page imports joins that page's first load.
 */
export function ToolFrame({ lead, tail, children }: { lead?: ReactNode; tail?: ReactNode; children: ReactNode }) {
  return (
    <main id="main" tabIndex={-1} className={TOOL_FRAME}>
      {lead}
      {/* F23: the provider marks the cloud controls draw (markup only, no JavaScript). */}
      {process.env.NEXT_PUBLIC_CLOUD_SOURCES === "1" && <CloudSprite />}
      <div className="mp-toolstage">{children}</div>
      {tail}
    </main>
  );
}
