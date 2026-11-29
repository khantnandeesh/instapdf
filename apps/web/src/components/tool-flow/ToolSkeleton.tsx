"use client";
import { isUsable, toolBySlug } from "@/tools/registry";
import { Button } from "../ui/Button";
import { UploadIcon } from "../ui/icons";
import { copy } from "./copy";
import { DropCard } from "./DropCard";
import { LimitsNote, PrivacyNote } from "./notes";
import { PageBlank } from "./PageBlank";
import { ToolIntro } from "./ToolIntro";

/**
 * A tool page while its code is on the way (components/site/PendingPage.tsx, shown the moment an in-app link is
 * clicked): the same parts as ToolFlow's empty state (title, picker card, its notes) in the same
 * page frame, so the page changes at once and the real one replaces it without a shift. The picker
 * wears its busy look until the tool can take files. Any other page: PageBlank.
 */
export default function ToolSkeleton({ path }: { path: string }) {
  const tool = toolBySlug(path.slice(1));
  const flow = tool && isUsable(tool) ? tool.flow : undefined;
  if (!tool || !flow) return <PageBlank />;
  return (
    <main id="main" tabIndex={-1} aria-busy="true" className="ip-skeleton mx-auto w-full max-w-[1280px] px-4 pb-12 outline-none sm:px-6 lg:px-8" data-testid="tool-skeleton">
      <div className="mp-toolstage">
        <div className="ip-flow" data-state="empty">
          <ToolIntro title={flow.title} />
          <DropCard>
            <span className="inline-flex">
              <Button variant="primary" size="lg" busy iconStart={<UploadIcon size={24} />} tabIndex={-1}>
                {copy.pickerButton(flow.multiFile)}
              </Button>
            </span>
            <p className="hidden text-sm text-muted [@media(pointer:fine)]:block">{flow.multiFile ? copy.pickerHint : copy.pickerHintOne}</p>
            <LimitsNote text={copy.limits(flow)} full={copy.limitsFull(flow)} />
            <PrivacyNote runtime={tool.runtime} context="intro" />
          </DropCard>
        </div>
      </div>
    </main>
  );
}
