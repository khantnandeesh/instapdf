/**
 * Files picked or dropped before the page's code ran (components/site/EarlyIntakeScript.tsx keeps
 * them on `window.__ipEarly`). On a slow connection the picker card paints seconds before the code
 * that handles it arrives; the inline script makes the button open the file dialog at once and holds
 * what the visitor chooses until the tool can take it.
 */
type EarlyWindow = Window & { __ipEarly?: { files: File[] }; __ipReady?: boolean };

/** The page's code now handles picks and drops itself: the inline script stands down. */
export function markIntakeReady(): void {
  (window as EarlyWindow).__ipReady = true;
}

/** Takes the files that arrived early (once), and drops the busy look. */
export function takeEarlyFiles(): File[] | null {
  const w = window as EarlyWindow;
  const files = w.__ipEarly?.files ?? null;
  delete w.__ipEarly;
  document.documentElement.removeAttribute("data-ip-waking");
  return files && files.length ? files : null;
}

/** Puts files back for the next picker to take (its own picker unmounted before it could). */
export function keepEarlyFiles(files: File[]): void {
  (window as EarlyWindow).__ipEarly = { files };
  document.documentElement.setAttribute("data-ip-waking", "");
}
