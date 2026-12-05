/**
 * Wheel glide (docs/design/motion.md §2, "Wheel glide"): a mouse wheel or trackpad eases the page to
 * where it is going instead of stepping there. The only file that imports lenis, and a lazy chunk:
 * glide-load.ts fetches it after hydration, and only for a mouse or trackpad with motion allowed
 * (GLIDE_MEDIA). Touch, the keyboard, the scrollbar and anchor jumps stay the browser's own.
 *
 * It only ever eases the page itself, and only while that is the smoothest thing to do:
 * - a region that scrolls on its own (data-ip-scroll, a text box) keeps the browser's scrolling, and an
 *   overlay (a dialog, a popover, the tool menu) keeps the wheel even when its content fits;
 * - while the page is locked (the editor, the phone tool menu) the wheel is left alone, as is a mostly
 *   sideways gesture (a trackpad's back and forward swipe);
 * - an instant scroll that is not the glide's own (scrollTo, scrollIntoView, a new page) ends the glide
 *   where it is, as does a press, a click or a key (which is what starts every smooth scroll the app
 *   makes), so nothing carries the page away from where the app put it;
 * - after a long task (opening or rendering a big file) the glide steps aside until the main thread is
 *   calm, because the browser scrolls off the main thread and a script-driven scroll cannot; a glide in
 *   flight then lands at once where it was going.
 */
import Lenis from "lenis";
import { GLIDE } from "./tokens";

/** What the visitor does that ends a glide in flight (a click too: assistive tech clicks without a press). */
const REST = ["pointerdown", "click", "keydown"] as const;

/** Overlays: the wheel over one never reaches the page (they contain their scroll). */
const OVERLAY = 'dialog, [popover], [data-ip-scroll="overlay"]';

/** Starts the glide for visitors `media` matches and keeps it in step with their settings; returns a cleanup. */
export function startGlide(media: string): () => void {
  // Once a page (React's strict mode runs the caller's effect twice in development).
  return (running ??= start(media));
}

let running: (() => void) | undefined;

function start(media: string): () => void {
  const root = document.documentElement;
  const allowed = matchMedia(media);
  let lenis: Lenis | undefined;
  let calm: ReturnType<typeof setTimeout> | undefined;

  const locked = () => /hidden|clip/.test(getComputedStyle(root).overflowY);
  const off = () => {
    // A glide in flight lands where it was going (the browser would have got there), unless something
    // else has moved the page since.
    if (lenis?.isScrolling === "smooth" && Math.abs(window.scrollY - lenis.animatedScroll) <= 1) window.scrollTo({ top: lenis.targetScroll, behavior: "instant" });
    lenis?.destroy();
    lenis = undefined;
    cancelAnimationFrame(watch);
    watch = 0;
  };
  const sync = () => {
    calm = undefined;
    if (!allowed.matches) off();
    else if (!lenis) {
      lenis = new Lenis({
        lerp: GLIDE.lerp,
        autoRaf: true,
        allowNestedScroll: true,
        prevent: (node) => node.matches(OVERLAY),
        virtualScroll: ({ deltaX, deltaY }) => !locked() && Math.abs(deltaY) >= Math.abs(deltaX),
      });
      lenis.on("virtual-scroll", wheel);
    }
  };
  /** Ends a glide in flight where the page is now. */
  const rest = () => void (lenis?.isScrolling === "smooth" && lenis.reset());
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
  for (const e of REST) window.addEventListener(e, rest, true);
  sync();

  return () => {
    running = undefined;
    tasks?.disconnect();
    clearTimeout(calm);
    allowed.removeEventListener("change", sync);
    for (const e of REST) window.removeEventListener(e, rest, true);
    off();
  };
}
