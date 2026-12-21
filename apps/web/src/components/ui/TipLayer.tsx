"use client";
/**
 * One tooltip for a dense surface (spec U7 §5): the editor, whose panels scroll and would cut off a
 * tooltip drawn inside them. A control says what its tooltip is with `data-tip` (its name), and may add
 * `data-tip-keys` (a shortcut) and `data-tip-hint` (one line of help); `TipLayer`, mounted once, shows
 * it in the top layer in the kit tooltip's look (`.ip-tooltip`'s surface and its 300ms wait, globals.css).
 *
 * It shows for a mouse over the control and for keyboard focus on it (a browser `title` never shows
 * for focus), below the control, or above it when there is no room (`placeBy`, as a menu). It goes when
 * the pointer or the focus leaves, on a press, on Escape, Enter or Space, and when anything scrolls. It is not shown
 * for a finger, nor while the control has something open (`aria-expanded`). It is decoration
 * (`aria-hidden`): the control's name, its `aria-keyshortcuts` and its description say the same to
 * assistive tech.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { placeBy } from "./anchor";

type Tip = { el: HTMLElement; name: string; keys?: string; hint?: string };

const tipOf = (t: EventTarget | null) => (t instanceof Element ? t.closest<HTMLElement>("[data-tip]") : null);

export function TipLayer() {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    // `cur` is the control whose tooltip shows. `spent` is one that was pressed, dismissed with Escape or
    // used with Enter or Space: it stays quiet until the pointer or the focus has gone to something else.
    let cur: HTMLElement | null = null;
    let spent: HTMLElement | null = null;
    const show = (el: HTMLElement | null) => {
      if (el !== spent) spent = null;
      const name = el && !spent && el.getAttribute("aria-expanded") !== "true" ? el.dataset.tip : undefined;
      const next = el && name ? { el, name, keys: el.dataset.tipKeys, hint: el.dataset.tipHint } : null;
      cur = next && el;
      setTip((now) => (now && next && now.el === next.el && now.name === next.name && now.keys === next.keys && now.hint === next.hint ? now : next));
    };
    const hide = (quiet: HTMLElement | null = null) => {
      spent = quiet ?? spent;
      cur = null;
      setTip(null);
    };
    const onOver = (e: PointerEvent) => e.pointerType === "mouse" && show(tipOf(e.target));
    const onOut = (e: PointerEvent) => !e.relatedTarget && hide();
    // A click's focus shows nothing, and leaves a pressed control quiet; it only ends a tooltip that the
    // keyboard brought (one under the pointer stays).
    const onFocus = (e: FocusEvent) => {
      if (e.target instanceof Element && e.target.matches(":focus-visible")) show(tipOf(e.target));
      else if (cur && !cur.matches(":hover")) hide();
    };
    const onBlur = (e: FocusEvent) => !e.relatedTarget && hide();
    const onDown = (e: PointerEvent) => hide(tipOf(e.target));
    // Escape dismisses it; Enter and Space use the control, and what the tooltip said may no longer hold.
    // Any other key leaves it (WCAG 1.4.13: it stays while the focus does).
    const onKey = (e: KeyboardEvent) => (e.key === "Escape" || e.key === "Enter" || e.key === " ") && hide(cur);
    const onMove = () => hide();
    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerout", onOut);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onBlur);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("scroll", onMove, { capture: true, passive: true });
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerout", onOut);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", onBlur);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, []);

  // The top-layer box the shown control is in (a dialog, an open panel), if any.
  const layer = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const p = box.current;
    if (!p?.showPopover) return;
    const open = p.matches(":popover-open");
    if (!tip || !tip.el.isConnected) {
      if (open) p.hidePopover();
      return;
    }
    // The top layer draws in the order things were opened: a tooltip left open from a control outside
    // would sit under a dialog or a panel opened since, so it is opened again for a control in one.
    const host = tip.el.closest("dialog[open], :popover-open");
    if (open && host !== layer.current) p.hidePopover();
    layer.current = host;
    if (!p.matches(":popover-open")) p.showPopover();
    placeBy(tip.el.getBoundingClientRect(), p, 0.5, 8);
  }, [tip]);

  return (
    <div ref={box} popover="manual" aria-hidden="true" className="ip-tip" data-testid="tip">
      {tip && (
        <>
          <span className={tip.hint ? "font-semibold" : undefined}>{tip.name}</span>
          {tip.keys && <kbd>{tip.keys}</kbd>}
          {tip.hint && <span className="ip-tip__hint">{tip.hint}</span>}
        </>
      )}
    </div>
  );
}
