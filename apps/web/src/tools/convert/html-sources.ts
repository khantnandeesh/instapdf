/**
 * HTML to PDF's two ways in beside the file picker (spec f14-html-to-pdf.md §1, §3.5): pasted code and a
 * web address, each through the shared `PasteSource`. Everything here is fetched at the first press of
 * either button, in one lazy part with the dialog itself: none of it is in the page's first load.
 */
import { offerChangeFor, PasteDialog, type PasteWords } from "@/components/tool-flow/PasteDialog";
import { addressFile, addressOf } from "@/lib/jobs/address-file";
import { wakeWorker } from "@/lib/jobs/wake";

/** Pasted code is a file from here on (spec §1): the same limits, the same upload, and `pasted.pdf` comes back. */
const code: PasteWords = {
  title: "Paste HTML",
  label: "HTML code",
  placeholder: "<!doctype html>…",
  hint: "Added as pasted.html. Your code is not sent until you select Convert to PDF.",
  confirm: "Add HTML",
  make: (text) => (text.trim() ? new File([text], "pasted.html", { type: "text/html" }) : "Paste or type some HTML first."),
};

/**
 * A web address is a file too (spec §3.5): a small one that holds the address, named after the site.
 * Its words for an empty field, text that is no address and an address we do not fetch are the address
 * check's own (lib/net/public-address.ts), the ones the job API answers with.
 */
const address: PasteWords = {
  title: "Web address",
  label: "Web address",
  placeholder: "https://example.com/page",
  hint: "Our server loads the page, so it must be public. Pages behind a sign-in won't work.",
  privacy: "The address is sent when you select Convert to PDF and deleted when your PDF is ready.",
  confirm: "Add address",
  line: true,
  make: (text) => addressFile(text),
  // The service that loads the page sleeps like the worker (spec §3.2): it is told as the dialog opens, before any address is typed.
  opened: () => wakeWorker(undefined, undefined, "render"),
  change: "Change address",
  textOf: addressOf,
};

export const sources = { code, address };
export const offerChange = offerChangeFor(sources);
export { PasteDialog };
