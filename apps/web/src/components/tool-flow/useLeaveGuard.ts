"use client";
import { useCallback, useEffect, useRef } from "react";

/**
 * Asks the browser to confirm leaving while work would be lost (AC-51). Returns `release`: call it
 * once the visitor has already said yes in our own dialog, so a full page load that follows is not
 * asked about a second time by the browser.
 */
export function useLeaveGuard(active: boolean): () => void {
  const released = useRef(false);
  useEffect(() => {
    if (!active) return;
    released.current = false;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      // Good for the one unload it was given for: if that load is stopped and the visitor is still
      // here with their files, the next reload or close is asked about again.
      if (released.current) {
        released.current = false;
        return;
      }
      e.preventDefault();
      e.returnValue = ""; // older browsers need it set
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [active]);
  return useCallback(() => void (released.current = true), []);
}
