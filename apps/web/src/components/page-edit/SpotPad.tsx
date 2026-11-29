"use client";
import "./spot-pad.css";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import { useRef } from "react";

export type Spot = { /** Shares of the page, from its left and its top (0–1). */ x: number; y: number };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const round = (v: number) => Math.round(clamp01(v) * 100) / 100;

/**
 * A small page to point at: drag, tap or use the arrow keys to say where something goes on the
 * page. `children` is drawn on it (the thing being placed, as the file will have it). Whole
 * percentages only, so a field beside it can hold the same value.
 */
export function SpotPad({ page, value, onChange, label, valueText, children }: { page: { w: number; h: number }; value: Spot; onChange: (spot: Spot) => void; label: string; /** How a screen reader hears the spot. */ valueText: (spot: Spot) => string; children?: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  const at = (e: PointerEvent) => {
    const r = host.current!.getBoundingClientRect();
    onChange({ x: round((e.clientX - r.left) / r.width), y: round((e.clientY - r.top) / r.height) });
  };
  const key = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.01;
    const move: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const d = move[e.key];
    if (!d) return;
    e.preventDefault();
    onChange({ x: round(value.x + d[0]), y: round(value.y + d[1]) });
  };
  return (
    <div
      ref={host}
      className="ip-spot"
      style={{ aspectRatio: `${page.w} / ${page.h}` }}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value.x * 100)}
      aria-valuetext={valueText(value)}
      data-testid="spot-pad"
      onKeyDown={key}
      onPointerDown={(e) => {
        if (e.button !== 0 && e.pointerType === "mouse") return;
        e.preventDefault();
        e.currentTarget.focus({ preventScroll: true });
        e.currentTarget.setPointerCapture(e.pointerId);
        held.current = true;
        at(e);
      }}
      onPointerMove={(e) => held.current && at(e)}
      onPointerUp={() => (held.current = false)}
      onPointerCancel={() => (held.current = false)}
    >
      {children}
      <span className="ip-spot__dot" aria-hidden="true" style={{ left: `${value.x * 100}%`, top: `${value.y * 100}%` }} />
    </div>
  );
}
