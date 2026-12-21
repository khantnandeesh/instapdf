"use client";
import "./notice-stack.css";
import { useEffect, useRef, useState } from "react";
import { exit } from "@/lib/motion";
import { LinkButton } from "../ui/LinkButton";
import { Notice } from "../ui/Notice";
import type { FlowNoticeInput } from "./types";

export type FlowNotice = FlowNoticeInput;

/**
 * Floating notices (never in the document flow, so they never move content), as BerryPDF
 * Alerts: bottom centre on every tool page and on the editor's landing, above the phone's dock and the
 * selection bar (notice-stack.css, which this file brings with it); under the site header elsewhere.
 * Rising in 200ms from just below (CSS). A dismissed or expired notice
 * fades out in 120ms (lib/motion, inert at once) before it is removed. Newest first, three
 * visible, the rest behind "+N more". Errors never auto-dismiss.
 */
export function NoticeStack({ notices, onDismiss }: { notices: FlowNotice[]; onDismiss: (id: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const ordered = [...notices].reverse();
  const visible = expanded ? ordered : ordered.slice(0, 3);
  const hidden = ordered.length - visible.length;
  return (
    <div
      className="ip-notice-stack"
      onKeyDown={(e) => {
        if (e.key === "Escape" && expanded) setExpanded(false);
      }}
    >
      <div data-ip-scroll="overlay">
        {visible.map((n) => (
          <TimedNotice key={n.id} notice={n} onDismiss={() => onDismiss(n.id)} />
        ))}
        {hidden > 0 && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="mp-btn mp-btn--outline mp-btn--sm self-center shadow-menu"
          >
            +{hidden} more
          </button>
        )}
      </div>
    </div>
  );
}

function NoticeItems({ items }: { items: string[] }) {
  const [open, setOpen] = useState(false);
  const shown = open ? items : items.slice(0, 3);
  return (
    <>
      <ul className="mt-1 space-y-1">
        {shown.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
      {items.length > 3 && !open && (
        <LinkButton kind="inline" tone="inherit" className="mt-1" onClick={() => setOpen(true)}>
          Show {items.length - 3} more
        </LinkButton>
      )}
    </>
  );
}

/**
 * A notice's clock: after `ms` it calls `onTime`, but it stands still while the pointer is over the
 * notice or focus is inside it (WCAG 2.2.1). The ref it returns goes on the notice's box. It listens on
 * the box itself, so what another component draws into the notice (a portal) counts as the notice.
 * The editor's own messages run on it too (spec U7 §2).
 */
export function useNoticeClock(ms: number | undefined, onTime: () => void) {
  const box = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const left = useRef(ms ?? 0);
  const fire = useRef(onTime);
  fire.current = onTime;
  useEffect(() => {
    if (!ms || paused) return;
    const started = Date.now();
    const t = setTimeout(() => fire.current(), left.current);
    return () => {
      clearTimeout(t);
      left.current -= Date.now() - started;
    };
  }, [ms, paused]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const types = ["pointerenter", "pointerleave", "focusin", "focusout"];
    // The last thing to happen decides, as before: in or onto it holds the clock, out or off it lets it run.
    const on = (e: Event) => setPaused(e.type === "pointerenter" || e.type === "focusin" || (e.type === "focusout" && el.contains((e as FocusEvent).relatedTarget as Node | null)));
    for (const t of types) el.addEventListener(t, on);
    return () => {
      for (const t of types) el.removeEventListener(t, on);
    };
  }, []);
  return box;
}

/** One notice. With `timeoutMs` it dismisses itself, on the notice's clock. */
function TimedNotice({ notice: n, onDismiss }: { notice: FlowNotice; onDismiss: () => void }) {
  const dismiss = () => void exit(box.current, "toast").then(onDismiss);
  const box = useNoticeClock(n.timeoutMs, () => {
    n.onExpire?.();
    dismiss();
  });
  return (
    <div
      ref={box}
      data-testid="notice"
    >
      <Notice tone={n.tone} look="alert" title={n.title} onDismiss={dismiss} action={n.action}>
        {n.body && <p>{n.body}</p>}
        {n.items && n.items.length > 0 && <NoticeItems items={n.items} />}
      </Notice>
    </div>
  );
}
