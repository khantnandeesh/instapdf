import { describe, expect, it } from "vitest";
import { radioKey } from "./SegmentedControl";

describe("radioKey (AC-2084): where a key moves a radio group's choice", () => {
  it("moves one on with Right and Down, one back with Left and Up", () => {
    expect(radioKey("ArrowRight", 0, 3)).toBe(1);
    expect(radioKey("ArrowDown", 1, 3)).toBe(2);
    expect(radioKey("ArrowLeft", 2, 3)).toBe(1);
    expect(radioKey("ArrowUp", 1, 3)).toBe(0);
  });
  it("wraps at both ends", () => {
    expect(radioKey("ArrowRight", 2, 3)).toBe(0);
    expect(radioKey("ArrowLeft", 0, 3)).toBe(2);
    expect(radioKey("ArrowRight", 0, 1)).toBe(0);
  });
  it("goes to the first with Home and the last with End", () => {
    expect(radioKey("Home", 2, 3)).toBe(0);
    expect(radioKey("End", 0, 3)).toBe(2);
  });
  it("leaves every other key alone", () => {
    for (const key of ["Tab", "Enter", " ", "a", "Escape", "PageDown"]) expect(radioKey(key, 1, 3)).toBe(-1);
  });
});
