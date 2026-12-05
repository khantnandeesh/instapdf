import { cx } from "./cx";
import "./progress.css";

/**
 * The one progress bar (docs/design/motion.md T11). Every tool's progress pill, the cloud download
 * cards and the cloud window draw this, so progress looks and moves the same everywhere.
 * - `value` 0-100 set: the fill grows from the left with a transform (never its width), 200ms per update.
 * - No `value` (the queue, a server that sends no fraction): a soft-edged highlight sweeps along the
 *   track. Under reduced motion it rests as a still, soft glow.
 * - `variant="line"` is a slim rounded track; `variant="wash"` fills its positioned parent (the pill)
 *   with a pale tint and keeps the line along the bottom edge.
 * `role="progressbar"`, named by `label`; put the number in text beside it.
 */
export function ProgressBar({
  label,
  value,
  valueText,
  variant = "line",
  className,
  testId,
}: {
  label: string;
  value?: number;
  valueText?: string;
  variant?: "line" | "wash";
  className?: string;
  testId?: string;
}) {
  const determinate = typeof value === "number";
  const v = determinate ? Math.max(0, Math.min(100, Math.round(value))) : 0;
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={determinate ? 0 : undefined}
      aria-valuemax={determinate ? 100 : undefined}
      aria-valuenow={determinate ? v : undefined}
      aria-valuetext={valueText}
      className={cx("mp-bar", variant === "wash" && "mp-bar--wash", !determinate && "mp-bar--sweep", className)}
      data-testid={testId}
    >
      {/* The fill's scale is set after hydration through the CSSOM (never in server HTML). */}
      <i style={determinate ? { transform: `scaleX(${v / 100})` } : undefined} />
    </span>
  );
}
