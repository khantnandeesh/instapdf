"use client";
import "./layout.css";
import { Fragment, forwardRef, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import { cx } from "../ui/cx";
import { CheckIcon, ErrorIcon } from "../ui/icons";
import { ProgressBar } from "../ui/ProgressBar";
import type { PillProgress } from "./announce";
import { slotCopy } from "./slot-copy";

/**
 * The action slot (F25 §3, §6): the one place the action lives on every tool and in every state. A box
 * that never changes size (340 × 48 from 1280px, 300 × 48 from 1024px, the dock row below 1024px, the
 * editor's 220px): at rest the status and the berry primary; while working the progress pill; on an error
 * the short danger line and "Try again"; on the result Download. `kind` sizes it.
 */
export function ActionSlot({ kind = "tool", children, className }: { kind?: "tool" | "editor"; children: ReactNode; className?: string }) {
  return (
    <div className={cx("ip-slot", kind === "editor" && "ip-slot--editor", className)} data-testid="action-slot">
      {children}
    </div>
  );
}

/**
 * At rest: the status line before the primary ("250 pages · 250 files", its full text as a tooltip). Each
 * short part stays whole (a line of one part wraps where it must: it is never cut, eval F9 G-21); when the parts don't fit on one line they stack, one per line, and the "·" goes
 * (a wrapped line never starts or ends with a separator; owner polish rule). `reason` marks a line that says
 * why the primary waits: the bottom bar (below 1024px) shows it as a small bubble over the button.
 */
export function SlotStatus({ id, text, extra, reason }: { id: string; text: string; extra?: string; reason?: boolean }) {
  const full = extra ? `${text} · ${extra}` : text;
  const parts = full.split(" · ");
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || parts.length < 2) return;
    const fit = () => {
      el.removeAttribute("data-stacked");
      const spans = el.querySelectorAll<HTMLElement>("[data-part]");
      const stacked = spans[spans.length - 1].offsetTop > spans[0].offsetTop + 2;
      if (stacked) el.setAttribute("data-stacked", "");
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el.parentElement ?? el);
    return () => ro.disconnect();
  }, [full, parts.length]);
  return (
    <p ref={ref} id={id} className="ip-slot__status" title={full} data-testid="dock-status" data-reason={reason ? "" : undefined}>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <span className="ip-slot__sep"> · </span>}
          <span data-part="" className={parts.length > 1 && part.length <= 24 ? "whitespace-nowrap" : undefined}>
            {part}
          </span>
        </Fragment>
      ))}
    </p>
  );
}

export type PillState = PillProgress & {
  /** "Deleting", "Merging", "Downloading"… from the registry (`progressLabel`). */
  verb: string;
  /** Overrides the label ("Preparing fonts…"): the bar glides. */
  note?: string;
};

/**
 * The progress pill (F25 §6): a ring spinner (the queue position in its place while waiting in line;
 * a leaf tick when done), "Deleting… 42%", an optional second line for the server phases, Cancel, and the
 * shared ProgressBar washing through it (a soft sweep while there is no fraction). A `role="group"` named after the action, holding the progressbar.
 * It takes focus when a run starts; Tab reaches Cancel; Escape on it cancels.
 */
export const ProgressPill = forwardRef(function ProgressPill(
  { state, action, onCancel }: { state: PillState; action: string; onCancel?: () => void },
  ref: Ref<HTMLDivElement>,
) {
  const { phase, fraction, position, etaSeconds, verb, note } = state;
  const pct = typeof fraction === "number" ? Math.max(0, Math.min(100, Math.round(fraction * 100))) : null;
  const determinate = pct !== null && !note && phase !== "queue";
  // The estimate as the server gives it (rounded there to a whole job's time): not shown at all under a second.
  const eta = typeof etaSeconds === "number" && etaSeconds >= 1 ? etaSeconds : undefined;
  const label =
    phase === "done"
      ? slotCopy.done
      : phase === "queue"
        ? slotCopy.inLine
        : note ?? (phase === "upload" ? slotCopy.progress(slotCopy.uploading, pct ?? 0) : pct === null ? `${verb}…` : slotCopy.progress(verb, pct));
  const second = phase === "upload" ? slotCopy.keepTabOpen : phase === "queue" ? (eta ? slotCopy.queueEta(eta) : slotCopy.keepTabOpen) : null;
  const valueText = phase === "queue" && position ? slotCopy.queueText(position, eta) : determinate ? `${pct}%` : undefined;
  return (
    <div
      ref={ref}
      role="group"
      aria-label={slotCopy.pillGroup(action)}
      tabIndex={-1}
      className="ip-pill"
      data-testid="processing"
      data-progress={phase}
      onKeyDown={(e) => {
        if (e.key === "Escape" && onCancel && phase !== "done") {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <span className="ip-pill__lead" aria-hidden="true">
        {phase === "done" ? (
          <span className="ip-pill__tick">
            <CheckIcon size={14} />
          </span>
        ) : phase === "queue" && position ? (
          <span className="ip-pill__pos" data-testid="queue-position">
            #{position}
          </span>
        ) : (
          <span className="ip-pill__spin" data-testid="pill-spinner" />
        )}
      </span>
      <span className="ip-pill__text">
        {/* A new node per text: Chrome counts an in-place text change in a clipped line as a layout shift. */}
        <span key={label} className="ip-pill__label">
          {label}
        </span>
        {/* `data-short`: what a slot too narrow for the whole line shows of it (layout.css), never a cut sentence. */}
        {second && (
          <span className="ip-pill__second" data-short={phase === "queue" && eta ? slotCopy.eta(eta) : undefined}>
            {second}
          </span>
        )}
      </span>
      {/* At done Cancel keeps its box, hidden, so "Done" doesn't reflow the pill (no layout shift). */}
      {onCancel &&
        (phase !== "done" ? (
          <button type="button" className="ip-pill__cancel" onClick={onCancel} data-testid="cancel">
            <span className="ip-pill__cancel-text">{slotCopy.cancel}</span>
            {/* A phone's tight slot (layout.css, .ip-slot--beside): an × with the word kept as its name. */}
            <svg className="ip-pill__cancel-x" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        ) : (
          <span className="ip-pill__cancel invisible" aria-hidden="true">
            <span className="ip-pill__cancel-text">{slotCopy.cancel}</span>
          </span>
        ))}
      {phase !== "done" && (
        <ProgressBar wash label={note ?? (phase === "upload" ? slotCopy.uploading : verb)} value={determinate ? pct! : undefined} valueText={valueText} />
      )}
    </div>
  );
});

/**
 * An error in the slot (F25 §6 "Errors"): a 20px danger icon and a short line (its full text is in
 * NoticeStack), the fixing tool when one is ready, and "Try again" in the primary's place.
 */
export const SlotError = forwardRef(function SlotError(
  { line, onRetry, retryLabel, fix }: { line: string; onRetry: () => void; /** When trying again cannot help (Repair): what the button does instead. */ retryLabel?: string; fix?: { label: string; onClick: () => void } },
  ref: Ref<HTMLButtonElement>,
) {
  return (
    <div className="ip-slot__error" data-testid="process-error">
      <ErrorIcon size={20} className="shrink-0 text-danger" />
      <p className="ip-slot__errline" title={line}>
        {line}
      </p>
      {fix && (
        <button type="button" className="mp-btn mp-btn--line shrink-0" onClick={fix.onClick} data-testid="process-fix">
          {fix.label}
        </button>
      )}
      <button ref={ref} type="button" className="mp-btn ip-slot__main shrink-0" onClick={onRetry}>
        {retryLabel ?? slotCopy.tryAgain}
      </button>
    </div>
  );
});

/** The first sentence of an error, when it is short enough for the slot; otherwise the generic line. */
export function shortError(message: string): string {
  const first = message.split(/(?<=\.)\s/)[0] ?? "";
  return first && first.length <= 30 ? first : slotCopy.errorShort;
}
