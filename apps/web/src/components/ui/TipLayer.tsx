"use client";
/**
 * One tooltip for a dense surface (spec U7 §5): the editor, whose panels scroll and would cut off a
 * tooltip drawn inside them. A control says what its tooltip is with `data-tip` (its name), and may add
 * `data-tip-keys` (a shortcut) and `data-tip-hint` (one line of help); `TipLayer`, mounted once, shows
 * it in the top layer in the kit tooltip's look (`.ip-tooltip`'s surface and its 300ms wait, globals.css).
 *
 * It shows for a mouse over the control and for keyboard focus on it (a browser `title` never shows
 * for focus), below the control, or above it when there is no room (`placeBy`, as a menu). It goes when
 * the pointer or the focus leaves, on a press, on Escape, Enter or Space, and, when the mouse brought it,
 * when anything scrolls. One the keyboard brought stays while its control has the focus. It is not
 * shown for a finger, nor while the control has something open (`aria-expanded`).
 *
 * It is decoration (`aria-hidden`) and no control's name or description: whoever gives a control a
 * `data-tip` that says more than its name also says it to assistive tech (`aria-keyshortcuts` for the
 * keys, `aria-describedby` or hidden text for the rest).
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { placeBy } from "./anchor";

type Tip = { el: HTMLElement; name: string; keys?: string; hint?: string };

const tipOf = (t: EventTarget | null) => (t instanceof Element ? t.closest<HTMLElement>("[data-tip]") : null);

export function TipLayer() {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    // `cur` is the control whose tooltip shows, and `by` what brought it. `spent` is a control that was
    // pressed, dismissed with Escape or used with Enter or Space: it stays quiet until the pointer or
    // the focus has gone to something else.
    let cur: HTMLElement | null = null;
    let by: "pointer" | "focus" = "pointer";
    let spent: HTMLElement | null = null;
    const show = (el: HTMLElement | null, how: typeof by) => {
      if (el !== spent) spent = null;
      const name = el && !spent && el.getAttribute("aria-expanded") !== "true" ? el.dataset.tip : undefined;
      const next = el && name ? { el, name, keys: el.dataset.tipKeys, hint: el.dataset.tipHint } : null;
      const to = next && el;
      if (to !== cur) {
        gone?.disconnect();
        changed.disconnect();
        if (to) {
          gone?.observe(to);
          changed.observe(to, { attributeFilter: ["data-tip", "data-tip-keys", "data-tip-hint", "aria-expanded"] });
        }
      }
      cur = to;
      by = how;
      setTip((now) => (now && next && now.el === next.el && now.name === next.name && now.keys === next.keys && now.hint === next.hint ? now : next));
    };
    const hide = (quiet: HTMLElement | null = null) => {
      spent = quiet ?? spent;
      cur = null;
      gone?.disconnect();
      changed.disconnect();
      setTip(null);
    };
    // A control that is taken away while its tooltip shows (a button that ends its own state) tells no
    // one: with the mouse at rest there is no pointer event. Its box going to nothing does.
    const gone = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => cur && !cur.getClientRects().length && hide());
    // Nor does a control whose words change under a mouse at rest (Redo, after a shortcut used it), or
    // one that a shortcut opens: the tooltip is read again.
    const changed = new MutationObserver(() => cur && show(cur, by));
    // A tooltip the keyboard brought stays while its control has the focus (WCAG 1.4.13). The scroll
    // that brings the focused control into view moves it along. The pointer entering something does not
    // end it or take it: the browser reports that by itself when what lies under a mouse at rest changes
    // (a panel opens there, the page scrolls), and never reports a move by itself. So only a mouse that
    // moves on another control takes over.
    const held = () => by === "focus" && !!cur?.matches(":focus-visible");
    const onOver = (e: PointerEvent) => e.pointerType === "mouse" && !held() && show(tipOf(e.target), "pointer");
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || !held()) return;
      const el = tipOf(e.target);
      if (el && el !== cur) show(el, "pointer");
    };
    const onOut = (e: PointerEvent) => !e.relatedTarget && !held() && hide();
    // A click's focus shows nothing and leaves a pressed control quiet; it ends only a tooltip that the
    // keyboard brought (one under the pointer stays).
    const onFocus = (e: FocusEvent) => {
      if (e.target instanceof Element && e.target.matches(":focus-visible")) show(tipOf(e.target), "focus");
      else if (by === "focus") hide();
    };
    const onBlur = (e: FocusEvent) => !e.relatedTarget && hide();
    const onDown = (e: PointerEvent) => hide(tipOf(e.target));
    // Escape dismisses it; Enter and Space use the control, and what the tooltip said may no longer hold.
    // Any other key leaves it.
    const onKey = (e: KeyboardEvent) => (e.key === "Escape" || e.key === "Enter" || e.key === " ") && hide(cur);
    const onMove = () => {
      const r = held() && cur?.getBoundingClientRect();
      if (r && box.current && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth) placeBy(r, box.current, 0.5, 8);
      else hide();
    };
    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerout", onOut);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onBlur);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("scroll", onMove, { capture: true, passive: true });
    window.addEventListener("resize", onMove);
    return () => {
      gone?.disconnect();
      changed.disconnect();
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointermove", onPointerMove);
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
