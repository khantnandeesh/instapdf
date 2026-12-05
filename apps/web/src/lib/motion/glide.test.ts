// @vitest-environment happy-dom
/**
 * The wheel glide's own rules (lib/motion/glide.ts), with Lenis replaced by a stand-in: who gets it,
 * when it steps aside, and what ends a glide in flight. e2e/ui/wheel-glide.spec.ts checks the real thing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GLIDE } from "./tokens";

type Fake = { options: { virtualScroll: (d: { deltaX: number; deltaY: number }) => boolean; prevent: (n: Element) => boolean }; isScrolling: false | "smooth"; animatedScroll: number; targetScroll: number; reset: () => void; destroy: () => void; wheel?: () => void };
const made: Fake[] = [];

vi.mock("lenis", () => ({
  default: class {
    isScrolling: false | "smooth" = false;
    animatedScroll = 0;
    targetScroll = 0;
    reset = vi.fn(() => void (this.isScrolling = false));
    destroy = vi.fn();
    wheel?: () => void;
    constructor(public options: Fake["options"]) {
      made.push(this as unknown as Fake);
    }
    on(_: string, fn: () => void) {
      this.wheel = fn;
    }
  },
}));

let allowed = true;
let mediaChange: (() => void) | undefined;
let longTask: (() => void) | undefined;
let stop: (() => void) | undefined;

beforeEach(() => {
  made.length = 0;
  allowed = true;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  vi.stubGlobal("matchMedia", (q: string) => ({
    media: q,
    get matches() {
      return allowed;
    },
    addEventListener: (_: string, fn: () => void) => void (mediaChange = fn),
    removeEventListener: () => void (mediaChange = undefined),
  }));
  vi.stubGlobal(
    "PerformanceObserver",
    class {
      static supportedEntryTypes = ["longtask"];
      constructor(fn: () => void) {
        longTask = fn;
      }
      observe() {}
      disconnect() {
        longTask = undefined;
      }
    },
  );
});

afterEach(() => {
  stop?.();
  stop = undefined;
  document.documentElement.style.overflowY = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const MEDIA = "(pointer: fine)";
const start = async () => (stop = (await import("./glide")).startGlide(MEDIA));
const frame = () => vi.advanceTimersToNextFrame();

describe("wheel glide", () => {
  it("starts for a visitor its media query matches", async () => {
    await start();
    expect(made).toHaveLength(1);
  });

  it("turns off and on with the visitor's settings", async () => {
    allowed = false;
    await start();
    expect(made).toHaveLength(0);
    allowed = true;
    mediaChange!();
    expect(made).toHaveLength(1);
    allowed = false;
    mediaChange!();
    expect(made[0].destroy).toHaveBeenCalled();
  });

  it("leaves the wheel alone while the page is locked, and a sideways gesture", async () => {
    await start();
    const { virtualScroll } = made[0].options;
    expect(virtualScroll({ deltaX: 0, deltaY: 100 })).toBe(true);
    expect(virtualScroll({ deltaX: -60, deltaY: 2 })).toBe(false);
    document.documentElement.style.overflowY = "hidden";
    expect(virtualScroll({ deltaX: 0, deltaY: 100 })).toBe(false);
  });

  it("never takes the wheel over an overlay", async () => {
    await start();
    const { prevent } = made[0].options;
    const el = (html: string) => Object.assign(document.createElement("div"), { innerHTML: html }).firstElementChild!;
    expect(prevent(el("<dialog></dialog>"))).toBe(true);
    expect(prevent(el("<div popover></div>"))).toBe(true);
    expect(prevent(el('<div data-ip-scroll="overlay"></div>'))).toBe(true);
    expect(prevent(el('<div data-ip-scroll="pages"></div>'))).toBe(false);
    expect(prevent(el("<main></main>"))).toBe(false);
  });

  it("steps aside on a long task and comes back once the main thread is calm", async () => {
    await start();
    longTask!();
    expect(made[0].destroy).toHaveBeenCalled();
    vi.advanceTimersByTime(GLIDE.calm * 1000 - 1);
    longTask!();
    vi.advanceTimersByTime(GLIDE.calm * 1000 - 1);
    expect(made).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(made).toHaveLength(2);
  });

  it("lands a glide in flight where it was going when it steps aside, unless the page was moved", async () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    await start();
    Object.assign(made[0], { isScrolling: "smooth", animatedScroll: 120, targetScroll: 600 });
    vi.stubGlobal("scrollY", 120);
    longTask!();
    expect(scrollTo).toHaveBeenCalledWith({ top: 600, behavior: "instant" });

    vi.advanceTimersByTime(GLIDE.calm * 1000);
    Object.assign(made[1], { isScrolling: "smooth", animatedScroll: 120, targetScroll: 600 });
    vi.stubGlobal("scrollY", 0);
    longTask!();
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it("starts once, however often it is asked", async () => {
    await start();
    await start();
    expect(made).toHaveLength(1);
  });

  it("ends a glide when something else moves the page, and on a press, a key or a click", async () => {
    await start();
    const lenis = made[0];
    const glide = (at: number) => {
      lenis.wheel!();
      lenis.isScrolling = "smooth";
      lenis.animatedScroll = at;
      vi.stubGlobal("scrollY", at);
    };

    glide(120);
    frame();
    frame();
    expect(lenis.reset, "its own scroll").not.toHaveBeenCalled();
    vi.stubGlobal("scrollY", 0);
    frame();
    expect(lenis.reset, "a scroll from elsewhere").toHaveBeenCalledTimes(1);

    glide(120);
    window.dispatchEvent(new Event("pointerdown"));
    expect(lenis.reset).toHaveBeenCalledTimes(2);
    glide(120);
    window.dispatchEvent(new Event("keydown"));
    expect(lenis.reset).toHaveBeenCalledTimes(3);
    glide(120);
    window.dispatchEvent(new Event("click"));
    expect(lenis.reset).toHaveBeenCalledTimes(4);
    // Nothing to end when no glide is running.
    window.dispatchEvent(new Event("click"));
    expect(lenis.reset).toHaveBeenCalledTimes(4);
  });

  it("cleans up", async () => {
    await start();
    stop!();
    stop = undefined;
    expect(made[0].destroy).toHaveBeenCalled();
    expect(longTask).toBeUndefined();
    expect(mediaChange).toBeUndefined();
  });
});
