import { describe, expect, it, vi } from "vitest";
import { copy } from "./copy";
import { retryOf } from "./retry";

describe("the error's main button (F25 §6, F14 G-6, f14-html-to-pdf §3.5)", () => {
  const parts = () => ({ startOver: vi.fn(), openPicker: vi.fn(), run: vi.fn() });
  const pressed = (p: ReturnType<typeof parts>) => Object.entries(p).filter(([, fn]) => fn.mock.calls.length).map(([name]) => name);

  it("runs again, as Try again (no label of its own), after any failure a second try may get past", () => {
    const p = parts();
    const retry = retryOf({}, undefined, p.startOver, p, p.run);
    expect(retry.retryLabel).toBeUndefined();
    retry.onRetry();
    expect(pressed(p)).toEqual(["run"]);
  });

  it("opens the picker, as Replace file, where the same file would fail again", () => {
    const p = parts();
    const retry = retryOf({ acceptDamaged: false }, true, p.startOver, p, p.run);
    expect(retry.retryLabel).toBe(copy.replaceFile);
    retry.onRetry();
    expect(pressed(p)).toEqual(["openPicker"]);
  });

  it("does and says what the failure names, where the source was not a picked file (a web address)", () => {
    const p = parts();
    const open = vi.fn();
    const retry = retryOf({}, { label: "Change address", open }, p.startOver, p, p.run);
    expect(retry.retryLabel).toBe("Change address");
    retry.onRetry();
    expect(open).toHaveBeenCalledTimes(1);
    expect(pressed(p)).toEqual([]);
  });

  it("starts over after a repair that failed, whatever else the failure says", () => {
    const p = parts();
    const retry = retryOf({ acceptDamaged: true }, true, p.startOver, p, p.run);
    expect(retry.retryLabel).toBe(copy.startOver);
    retry.onRetry();
    expect(pressed(p)).toEqual(["startOver"]);
  });
});
