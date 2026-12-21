/**
 * Puts an open panel (a menu, a popover) by its trigger: below it, or above it when it does not fit
 * below and there is more room above; never closer than 8px to a screen edge. `align` is where the
 * panel sits along the trigger: 0 start edges together, 0.5 centred, 1 end edges together. The panel
 * is `position: fixed`.
 */
export function placeBy(t: DOMRect, p: HTMLElement, align: number, gap: number) {
  const h = p.offsetHeight;
  const w = p.offsetWidth;
  const below = innerHeight - t.bottom;
  const top = below < h + 8 && t.top > below ? t.top - h - gap : t.bottom + gap;
  p.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, top))}px`;
  p.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, t.left + (t.width - w) * align))}px`;
}
