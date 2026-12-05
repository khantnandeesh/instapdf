import { formatCount } from "@/lib/format-count";
/**
 * The action slot's and the progress pill's words (F25 §6, §7). Their own module so they ship with the
 * loaded chrome (loaded-chrome.ts), the result and the editor, never in a tool's first load.
 */
export const slotCopy = {
  cancel: "Cancel",
  keepTabOpen: "Keep this tab open.",
  /** The server's own estimate of the wait (key checks F14 G-5): seconds under a minute, whole minutes from there. */
  queueEta: (seconds: number) => `About ${seconds < 60 ? `${Math.round(seconds)} sec` : `${Math.round(seconds / 60)} min`}. Keep this tab open.`,
  inLine: "in line",
  uploading: "Uploading",
  done: "Done",
  tryAgain: "Try again",
  errorShort: "That didn't work.",
  backToEditing: "Back to editing",
  startOver: "Start over",
  pillGroup: (action: string) => `${action} progress`,
  queueText: (n: number, seconds?: number) => `${ordinal(n)} in line${seconds ? `, about ${seconds < 60 ? units(Math.round(seconds), "second") : units(Math.round(seconds / 60), "minute")}` : ""}`,
  partsCounter: (n: number, at = 1) => `${formatCount(at)} / ${formatCount(n)} files`,
  progress: (verb: string, percent: number) => `${verb}… ${percent}%`,
};

const units = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st... */
export function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${n % 10 > 3 ? "th" : s}`;
}
