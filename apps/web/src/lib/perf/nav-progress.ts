/**
 * In-app navigation signals: the progress bar's start and end, and the hold the skeleton keeps.
 * Which clicks navigate inside the app: nav-links.ts.
 */
export const NAV_START = "ip:navstart";

export function startNavProgress(): void {
  window.dispatchEvent(new Event(NAV_START));
}

/** Sent when the last hold goes (the skeleton, components/site/PendingPage.tsx): the next page has landed. */
export const NAV_END = "ip:navend";
let holds = 0;

/**
 * Held while the skeleton shows. The progress bar ends on NAV_END while one is held, and on the
 * address change otherwise.
 */
export function holdNav(): () => void {
  holds++;
  return () => {
    if (--holds === 0) window.dispatchEvent(new Event(NAV_END));
  };
}

export const navHeld = () => holds > 0;
