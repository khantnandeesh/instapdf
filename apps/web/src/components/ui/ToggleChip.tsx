import { CheckIcon } from "./icons";
import { cx } from "./cx";
import "./toggle-chip.css";

/**
 * One choice in a set where any number can be on (kinds of annotation to remove): a pill that is
 * pressed or not. The tick's room is always kept, so the row never moves when a chip is switched.
 * Also one setting of a tool that is on or off, beside others like it (HTML to PDF's panel).
 */
export function ToggleChip({ label, pressed, onChange, className, ...rest }: { label: string; pressed: boolean; onChange: (pressed: boolean) => void; className?: string; /** A tooltip, which is the chip's description to assistive tech too. */ title?: string; "data-testid"?: string }) {
  return (
    <button type="button" aria-pressed={pressed} className={cx("mp-chip", className)} onClick={() => onChange(!pressed)} {...rest}>
      <CheckIcon size={14} aria-hidden="true" />
      {label}
    </button>
  );
}
