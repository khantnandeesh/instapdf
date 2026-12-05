/**
 * Fetches the wheel glide (lib/motion/glide, a lazy chunk; docs/design/motion.md §2 "Wheel glide") for a
 * visitor with a mouse or trackpad and motion allowed. A phone, a tablet or a reduced-motion visitor
 * never downloads it. Only components/site/SiteExtras calls this, once, after hydration. Kept apart from glide.ts so that this
 * check is all a phone carries.
 */
const GLIDE_MEDIA = "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)";

export function primeGlide(): void {
  if (matchMedia(GLIDE_MEDIA).matches) void import("./glide").then((m) => m.startGlide(GLIDE_MEDIA));
}
