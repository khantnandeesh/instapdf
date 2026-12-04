// @vitest-environment happy-dom
/** useLeaveGuard: the browser's "leave?" prompt while files are held, and the one-time release after our own dialog's Leave. */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useLeaveGuard } from "./useLeaveGuard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let release: () => void;
function Host({ active }: { active: boolean }) {
  release = useLeaveGuard(active);
  return null;
}

/** True when the browser would ask before unloading. */
function asks(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("useLeaveGuard", () => {
  let root: Root;
  const render = (active: boolean) => act(() => root.render(createElement(Host, { active })));
  beforeEach(() => {
    root = createRoot(document.createElement("div"));
  });
  afterEach(() => act(() => root.unmount()));

  it("asks while active and not otherwise", () => {
    render(false);
    expect(asks()).toBe(false);
    render(true);
    expect(asks()).toBe(true);
    render(false);
    expect(asks()).toBe(false);
  });

  it("a release lets one unload through without asking; if the page is still here, the next one is asked about again", () => {
    render(true);
    release();
    // The full load that follows Leave in our dialog: no second question.
    expect(asks()).toBe(false);
    // That load was stopped and the visitor still holds their files: a reload asks.
    expect(asks()).toBe(true);
  });
});
