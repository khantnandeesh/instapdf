import { formatCount, plural } from "@/lib/format-count";
import { CSV_MIME, DOCX_MIME, PPTX_MIME, XLSX_MIME } from "@/lib/office/mime";
/**
 * The action slot's and the progress pill's words (F25 §6, §7). Their own module so they ship with the
 * loaded chrome (loaded-chrome.ts), the result and the editor, never in a tool's first load.
 */
export const slotCopy = {
  cancel: "Cancel",
  keepTabOpen: "Keep this tab open.",
  /** The server's own estimate of the wait (key checks F14 G-5): seconds under a minute, whole minutes from there. */
  queueEta: (seconds: number) => `${slotCopy.eta(seconds)} Keep this tab open.`,
  /** The estimate alone: all of the second line a tight slot has room for (a phone's bar). */
  eta: (seconds: number) => `About ${waitFor(seconds).short}.`,
  inLine: "in line",
  uploading: "Uploading",
  done: "Done",
  tryAgain: "Try again",
  errorShort: "That didn't work.",
  backToEditing: "Back to editing",
  /** The same way back where the tool has nothing to choose (Repair, Unlock, PDF to text, PDF to PowerPoint, Word to PDF): there is no editing to go back to. */
  backToFiles: (many: boolean) => (many ? "Back to files" : "Back to file"),
  startOver: "Start over",
  pillGroup: (action: string) => `${action} progress`,
  queueText: (n: number, seconds?: number) => `${ordinal(n)} in line${seconds ? `, about ${waitFor(seconds).long}` : ""}`,
  partsCounter: (n: number, at = 1) => `${formatCount(at)} / ${formatCount(n)} files`,
  progress: (verb: string, percent: number) => `${verb}… ${percent}%`,
  /** The result's heading, by the output's MIME type: a ZIP holds several files; an image, a text file or a Word file is named as such. */
  resultTitle: (type: string) =>
    type === "application/zip"
      ? "Your files are ready"
      : type.startsWith("image/")
        ? "Your image is ready"
        : type === "text/plain"
          ? "Your text is ready"
          : type === DOCX_MIME
            ? "Your Word file is ready"
            : type === PPTX_MIME
              ? "Your PowerPoint file is ready"
              : type === XLSX_MIME
                ? "Your Excel file is ready"
                : type === CSV_MIME
                  ? "Your CSV file is ready"
                  : "Your PDF is ready",
};

/** One estimate, two wordings: "20 sec" for the pill's second line, "20 seconds" for the progressbar's value text. Minutes from 60 seconds. */
function waitFor(seconds: number): { short: string; long: string } {
  const s = Math.round(seconds);
  const n = s < 60 ? s : Math.round(s / 60);
  return s < 60 ? { short: `${n} sec`, long: plural(n, "second") } : { short: `${n} min`, long: plural(n, "minute") };
}

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st... */
export function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${n % 10 > 3 ? "th" : s}`;
}
