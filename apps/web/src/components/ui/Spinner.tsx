import { BerryLoader } from "../berry/Berry";
import { cx } from "./cx";

/**
 * Small busy indicator: the BerryPDF berry loader drawn at 16-24px (BerryLoader "inside buttons
 * and rows"). With `label` it is `role="status"` with that text for screen readers. Under reduced
 * motion the berry stands still and pulses (F1 U-4: it carries state).
 *
 * `still`: that still, pulsing berry always. For indicators shown many at once (one per file or page
 * in a grid): twenty animated loaders repaint every frame on the main thread and slowed reading the
 * files themselves 2.6x (20 files: 5.5 s instead of 2.1 s); the pulse is one opacity change each.
 */
export function Spinner({ size = 20, label, className, still = false }: { size?: 16 | 20 | 24; label?: string; className?: string; still?: boolean }) {
  const berry = <BerryLoader size={size} className={cx("ip-busy shrink-0", still && "mp-berry--still", className)} />;
  if (!label) return berry;
  return (
    <span role="status" className="inline-flex">
      {berry}
      <span className="sr-only">{label}</span>
    </span>
  );
}
