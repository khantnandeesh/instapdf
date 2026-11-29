"use client";
import { useEffect } from "react";
import { nearestTap } from "@/lib/forms/near-tap";

/** How far outside a tick box or radio button a finger may land and still mean it, CSS px. */
export const TAP_SLOP = 12;

let users = 0;
let off: (() => void) | null = null;

/** The box a touch at (x, y) means when it landed on the page beside one, or null. */
function meant(e: PointerEvent | MouseEvent): HTMLInputElement | null {
  const t = e.target instanceof Element ? e.target : null;
  // A direct hit on a field, a placed object or any control is that thing's own.
  if (!t || t.closest(".bf-field, .bf-proposal, [data-obj-id], [data-handle], .ed-frame, button, a, input, select, textarea, [contenteditable]")) return null;
  // Only with the Select tool: with Text or Sign armed, a tap on the page places that, even right beside a box.
  const page = t.closest(".ed-pagewrap--select");
  if (!page) return null;
  // The boxes on the page that was touched.
  const hits = [...page.querySelectorAll<HTMLElement>('.bf-layer[data-mode="fill"] .bf-hit')];
  const i = nearestTap(
    e.clientX,
    e.clientY,
    hits.map((h) => h.getBoundingClientRect()),
    TAP_SLOP,
  );
  const input = i < 0 ? null : hits[i].querySelector("input");
  return input && !input.disabled ? input : null;
}

function listen(): () => void {
  let pending: { input: HTMLInputElement; at: number } | null = null;
  const down = (e: PointerEvent) => {
    pending = null;
    if (e.pointerType !== "touch") return;
    const input = meant(e);
    if (!input) return;
    pending = { input, at: e.timeStamp };
    e.stopPropagation();
  };
  const up = (e: PointerEvent) => {
    if (pending && e.pointerType === "touch") e.stopPropagation();
  };
  const click = (e: MouseEvent) => {
    const p = pending;
    if (!p) return;
    pending = null;
    // The same tap, and still beside that box (a drag or a long press is not a tap).
    if (e.timeStamp - p.at > 700 || meant(e) !== p.input) return;
    e.stopPropagation();
    e.preventDefault();
    p.input.click();
  };
  document.addEventListener("pointerdown", down, true);
  document.addEventListener("pointerup", up, true);
  document.addEventListener("click", click, true);
  return () => {
    document.removeEventListener("pointerdown", down, true);
    document.removeEventListener("pointerup", up, true);
    document.removeEventListener("click", click, true);
  };
}

/**
 * Touch only: a tap that lands on the page just beside a tick box or radio button goes to the
 * nearest one within TAP_SLOP, and to nothing when two are as near (F17 G-2). One listener for
 * the whole document, however many pages show fields.
 */
export function useNearTaps(on: boolean) {
  useEffect(() => {
    if (!on) return;
    if (users++ === 0) off = listen();
    return () => {
      if (--users === 0) {
        off?.();
        off = null;
      }
    };
  }, [on]);
}
