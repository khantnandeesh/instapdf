import { afterEach, describe, expect, it, vi } from "vitest";
import { placeBy } from "./anchor";

/** A trigger's box and a panel of a given size, on a 1000 × 600 screen. */
function place(t: { left: number; top: number; width: number; height: number }, size: { w: number; h: number }, align: number, gap: number) {
  vi.stubGlobal("innerWidth", 1000);
  vi.stubGlobal("innerHeight", 600);
  const rect = { ...t, right: t.left + t.width, bottom: t.top + t.height } as DOMRect;
  const panel = { offsetWidth: size.w, offsetHeight: size.h, style: {} as Record<string, string> };
  placeBy(rect, panel as unknown as HTMLElement, align, gap);
  return { top: parseFloat(panel.style.top), left: parseFloat(panel.style.left) };
}

describe("placeBy: a menu or a popover by its trigger (spec U7 §3, AC-2060)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const trigger = { left: 400, top: 100, width: 40, height: 40 };

  it("opens below the trigger, the gap away", () => {
    expect(place(trigger, { w: 200, h: 300 }, 0, 4).top).toBe(144);
    expect(place(trigger, { w: 200, h: 300 }, 0.5, 6).top).toBe(146);
  });

  it("lines up start edges, centres, or lines up end edges", () => {
    expect(place(trigger, { w: 200, h: 100 }, 0, 4).left).toBe(400);
    expect(place(trigger, { w: 200, h: 100 }, 0.5, 4).left).toBe(320);
    expect(place(trigger, { w: 200, h: 100 }, 1, 4).left).toBe(240);
  });

  it("opens above when it does not fit below and there is more room above", () => {
    const low = { left: 400, top: 500, width: 40, height: 40 };
    expect(place(low, { w: 200, h: 300 }, 0, 4).top).toBe(196);
    expect(place(low, { w: 200, h: 300 }, 0.5, 6).top).toBe(194);
  });

  it("stays below when there is no more room above than below, kept on screen", () => {
    const high = { left: 400, top: 250, width: 40, height: 40 };
    // 310 below, 250 above, the panel 400 high: below, pulled up to end 8px over the bottom edge.
    expect(place(high, { w: 200, h: 400 }, 0, 4).top).toBe(192);
  });

  it("stays below on a tie, and counts the 8px margin when it asks whether the panel fits below", () => {
    // 280 above and 280 below, the panel 300 high: a tie stays below (pulled up to fit).
    expect(place({ left: 400, top: 280, width: 40, height: 40 }, { w: 200, h: 300 }, 0, 4).top).toBe(292);
    // 204 below, the panel 200 high: it would fit without the margin, not with it, so it opens above.
    expect(place({ left: 400, top: 356, width: 40, height: 40 }, { w: 200, h: 200 }, 0, 4).top).toBe(152);
    // 208 below: it fits with the margin and stays below.
    expect(place({ left: 400, top: 352, width: 40, height: 40 }, { w: 200, h: 200 }, 0, 4).top).toBe(392);
  });

  it("never comes closer than 8px to a screen edge", () => {
    expect(place({ left: 2, top: 100, width: 40, height: 40 }, { w: 200, h: 100 }, 0.5, 6).left).toBe(8);
    expect(place({ left: 950, top: 100, width: 40, height: 40 }, { w: 200, h: 100 }, 0, 4).left).toBe(792);
    // Taller than the screen: its top stays in view.
    expect(place({ left: 400, top: 500, width: 40, height: 40 }, { w: 200, h: 700 }, 0, 4).top).toBe(8);
  });
});
