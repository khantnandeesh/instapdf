"use client";
/**
 * A button and the small panel it opens (spec U7 §3; the editor's U-E12 `Popover`): a color picker, a
 * list of fonts, a field or two. Beside `MenuButton` (a list of actions) it is the kit's other anchored
 * panel, with the same surface and the same motion (`.mp-pop`, globals.css). Native `popover="auto"`:
 * top layer, light dismiss. It opens centred below its trigger, or above when there is no room, and
 * stays 8px inside the screen. Escape closes it and returns focus to the trigger. The trigger takes
 * its look from `className` (a button class of the kit, or the editor's `.ed-ctl`).
 */
import { Fragment, useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { placeBy } from "./anchor";
import { cx } from "./cx";
import { popoverLeaving } from "@/lib/motion";

export function PopoverButton({
  label,
  trigger,
  children,
  className,
  panelClassName,
  tip,
  disabled,
  testId,
}: {
  label: string;
  trigger: ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  className?: string;
  panelClassName?: string;
  /** The trigger's tooltip (its `data-tip`, shown by the surface's `TipLayer`) and its description; without it the tooltip is the label. */
  tip?: string;
  disabled?: boolean;
  testId?: string;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // The content stays while the panel fades out (globals.css `.mp-pop`, motion.md S8), inert and hidden.
  const [leaving, setLeaving] = useState(false);
  // Each opening draws the content afresh, even when it reopens while the last one is fading.
  const [opened, setOpened] = useState(0);
  // The timer that ends a fade. Cleared on every toggle: one left from an earlier close would otherwise
  // cut a later fade short (close, reopen, close again within 160ms).
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const id = useId();

  const place = useCallback(() => {
    const t = btn.current?.getBoundingClientRect();
    const p = panel.current;
    if (!t || !p) return;
    placeBy(t, p, 0.5, 6);
  }, []);

  useEffect(() => {
    const p = panel.current;
    if (!p) return;
    const onToggle = (e: Event) => {
      const isOpen = (e as ToggleEvent).newState === "open";
      setOpen(isOpen);
      if (isOpen) setOpened((n) => n + 1);
      const fades = !isOpen && getComputedStyle(p).transitionDuration.split(",").some((d) => parseFloat(d) > 0);
      setLeaving(fades);
      clearTimeout(leaveTimer.current);
      if (fades) leaveTimer.current = setTimeout(() => !p.matches(":popover-open") && setLeaving(false), 160);
      if (isOpen) {
        place();
        // On a touch screen a focused text field would raise the keyboard over the panel: the
        // first control takes the focus instead.
        const touch = matchMedia("(pointer: coarse)").matches;
        requestAnimationFrame(() => p.querySelector<HTMLElement>(touch ? "[aria-checked=true], [aria-selected=true], button, [tabindex='0']" : "[data-autofocus], [aria-checked=true], button, input, [tabindex='0']")?.focus({ preventScroll: true }));
      }
    };
    p.addEventListener("beforetoggle", popoverLeaving);
    p.addEventListener("toggle", onToggle);
    // The content is drawn after the panel opens and can grow (a list that loads): place it
    // again whenever its size changes, so a panel opened near the bottom edge stays on screen.
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => p.matches(":popover-open") && place());
    ro?.observe(p);
    return () => {
      p.removeEventListener("beforetoggle", popoverLeaving);
      p.removeEventListener("toggle", onToggle);
      ro?.disconnect();
      clearTimeout(leaveTimer.current);
    };
  }, [place]);

  const close = useCallback(() => {
    try {
      panel.current?.hidePopover();
    } catch {
      // already closed
    }
    btn.current?.focus();
  }, []);

  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={id}
        aria-describedby={tip && `${id}-tip`}
        data-tip={tip ?? label}
        disabled={disabled}
        data-testid={testId}
        className={className}
        onClick={() => {
          const p = panel.current;
          if (!p) return;
          try {
            if (open) p.hidePopover();
            else {
              p.showPopover();
              place();
            }
          } catch {
            // unsupported: nothing
          }
        }}
      >
        {trigger}
      </button>
      {tip && (
        <span id={`${id}-tip`} hidden>
          {tip}
        </span>
      )}
      <div
        ref={panel}
        id={id}
        role="dialog"
        aria-label={label}
        popover="auto"
        data-popover
        // A popover's button may sit in a notice (the editor's font notice), whose live region would
        // otherwise say all of it again each time the panel opens or its content changes.
        aria-live="off"
        className={cx("mp-pop", panelClassName)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") {
            e.preventDefault();
            close();
          }
        }}
      >
        {(open || leaving) && <Fragment key={opened}>{typeof children === "function" ? children(close) : children}</Fragment>}
      </div>
    </>
  );
}
