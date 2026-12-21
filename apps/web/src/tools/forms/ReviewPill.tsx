"use client";
/** Detect fields: progress while it runs, then the review pill (U-F5, AC-250). */
import { memo } from "react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon } from "@/components/ui/icons";
import "./forms.css";

export type DetectStatus =
  | { phase: "idle" }
  | { phase: "running"; done: number; total: number }
  | { phase: "review"; count: number; pages: number; index: number }
  | { phase: "none" };

export type ReviewPillProps = {
  status: DetectStatus;
  onCancel: () => void;
  onPrev: () => void;
  onNext: () => void;
  onAcceptAll: () => void;
  onDiscard: () => void;
};

export const ReviewPill = memo(function ReviewPill({ status, onCancel, onPrev, onNext, onAcceptAll, onDiscard }: ReviewPillProps) {
  if (status.phase === "idle") return null;
  return (
    <div className="bf-pill" role="status" aria-live="polite">
      {status.phase === "running" && (
        <>
          <span className="bf-ring" style={{ ["--p" as string]: `${Math.round((status.done / Math.max(1, status.total)) * 100)}%` }} aria-hidden />
          <span className="bf-pill-text">
            Page {Math.min(status.total, status.done + 1)} of {status.total}
          </span>
          <IconButton size="sm" tooltip={false} data-tip="Stop detecting" label="Stop detecting" icon={<CloseIcon size={16} />} onClick={onCancel} />
        </>
      )}
      {status.phase === "review" && (
        <>
          <IconButton size="sm" tooltip={false} data-tip="Previous field" label="Previous field" icon={<ChevronLeftIcon size={16} />} onClick={onPrev} />
          <span className="bf-pill-text">
            {status.count} {status.count === 1 ? "field" : "fields"} on {status.pages} {status.pages === 1 ? "page" : "pages"}
          </span>
          <IconButton size="sm" tooltip={false} data-tip="Next field" label="Next field" icon={<ChevronRightIcon size={16} />} onClick={onNext} />
          <Button variant="soft" size="xs" onClick={onDiscard}>
            Discard
          </Button>
          <Button variant="primary" size="xs" onClick={onAcceptAll}>
            Add all
          </Button>
        </>
      )}
      {status.phase === "none" && <span className="bf-pill-text">No new fields found</span>}
    </div>
  );
});
