import { cx } from "./cx";
import "./progress.css";

/**
 * The one progress bar (docs/design/motion.md T11). Every tool's progress pill, the cloud download
 * cards and the cloud window draw this, so progress looks and moves the same everywhere.
 * - `value` 0-100 set: the fill grows from the left with a transform (never its width), 200ms per update.
 * - No `value` (the queue, a server that sends no fraction): a soft-edged highlight sweeps along the
 *   track. Under reduced motion it rests as a still, soft glow.
 * - By default a slim rounded track; `wash` fills its positioned parent (the pill) with a pale tint
 *   and keeps the line along the bottom edge.
 * `role="progressbar"`, named by `label`; put the number in text beside it.
 */
export function ProgressBar({ label, value, valueText, wash, className }: { label: string; /** A whole number, 0-100. */ value?: number; valueText?: string; wash?: boolean; className?: string }) {
  const known = value !== undefined;
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      aria-valuetext={valueText}
      className={cx("mp-bar", wash && "mp-bar--wash", !known && "mp-bar--sweep", className)}
    >
      {/* The fill's scale is set after hydration through the CSSOM (never in server HTML). */}
      <i style={known ? { transform: `scaleX(${value / 100})` } : undefined} />
    </span>
  );
}
