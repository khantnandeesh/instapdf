/**
 * Wheel glide (docs/design/motion.md §2, "Wheel glide"): a mouse wheel or trackpad eases the page to
 * where it is going instead of stepping there. The only file that imports lenis, and a lazy chunk:
 * components/site/WheelGlide fetches it after hydration, and only for a mouse or trackpad with motion
 * allowed (GLIDE.media). Touch, the keyboard, the scrollbar and anchor jumps stay the browser's own.
 *
 * It only ever eases the page itself, and only while that is the smoothest thing to do:
 * - a region that scrolls on its own (data-ip-scroll, a text box) keeps the browser's scrolling;
 * - while the page is locked (the editor, the open tool menu) the wheel is left alone;
 * - any scroll that is not the glide's own (scrollTo, scrollIntoView, a new page, a key) ends the glide
 *   where it is, as does a press or a key, so nothing carries the page away from where the app put it;
 * - while the main thread is busy (long tasks: opening or rendering a big file) the glide steps aside,
 *   because the browser scrolls off the main thread and stays smooth when a script-driven scroll could not.
 */
import Lenis from "lenis";
import { GLIDE } from "./tokens";

/** Starts the glide and keeps it in step with the visitor's settings; returns a cleanup. */
export function startGlide(): () => void {
  const root = document.documentElement;
  const allowed = matchMedia(GLIDE.media);
  let lenis: Lenis | undefined;
  let calm: ReturnType<typeof setTimeout> | undefined;

  const locked = () => /hidden|clip/.test(getComputedStyle(root).overflowY);
  const off = () => {
    lenis?.destroy();
    lenis = undefined;
    cancelAnimationFrame(watch);
    watch = 0;
  };
  const sync = () => {
    calm = undefined;
    if (!allowed.matches) off();
    else if (!lenis) {
      lenis = new Lenis({ lerp: GLIDE.lerp, autoRaf: true, allowNestedScroll: true, virtualScroll: () => !locked() });
      lenis.on("virtual-scroll", wheel);
    }
  };
  /** Ends a glide in flight where the page is now. */
  const rest = () => lenis?.reset();
  /**
   * While a glide runs, each frame before it moves the page: a page that is not where the glide left it
   * (to within a pixel of rounding) was moved by something else, and the glide ends there.
   */
  let watch = 0;
  let fresh = 0;
  const check = () => {
    watch = 0;
    const gliding = lenis?.isScrolling === "smooth";
    // A glide starts a frame after its wheel event: keep watching for those frames too.
    if (!gliding && --fresh < 0) return;
    if (gliding && Math.abs(window.scrollY - lenis!.animatedScroll) > 1) rest();
    else watch = requestAnimationFrame(check);
  };
  const wheel = () => {
    fresh = 2;
    watch ||= requestAnimationFrame(check);
  };
  const busy = () => {
    off();
    clearTimeout(calm);
    calm = setTimeout(sync, GLIDE.calm * 1000);
  };

  const tasks = typeof PerformanceObserver === "function" && PerformanceObserver.supportedEntryTypes.includes("longtask") ? new PerformanceObserver(busy) : undefined;
  tasks?.observe({ type: "longtask" });
  allowed.addEventListener("change", sync);
  window.addEventListener("pointerdown", rest, true);
  window.addEventListener("keydown", rest, true);
  sync();

  return () => {
    tasks?.disconnect();
    clearTimeout(calm);
    allowed.removeEventListener("change", sync);
    window.removeEventListener("pointerdown", rest, true);
    window.removeEventListener("keydown", rest, true);
    off();
  };
}
