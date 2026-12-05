"use client";
/**
 * Fetches the wheel glide (lib/motion/glide, a lazy chunk) for a visitor with a mouse or trackpad and
 * motion allowed (docs/design/motion.md §2). A phone, a tablet or a reduced-motion visitor never
 * downloads it. Until it arrives the wheel scrolls as the browser does.
 */
import { useEffect } from "react";
import { GLIDE } from "@/lib/motion/tokens";

export function WheelGlide() {
  useEffect(() => {
    if (!matchMedia(GLIDE.media).matches) return;
    let live = true;
    let stop: (() => void) | undefined;
    void import("@/lib/motion/glide").then((m) => live && (stop = m.startGlide()));
    return () => {
      live = false;
      stop?.();
    };
  }, []);
  return null;
}
