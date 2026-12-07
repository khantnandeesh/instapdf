/**
 * A web address as a server tool's source (docs/specs/f14-html-to-pdf.md §3.5). To the flow an address
 * is a file, as pasted code is: a small text file of type `text/uri-list` that holds the address, named
 * as the PDF will be (`example.com-pricing`, no ending: section 4.4). The tile, Remove and the remembered
 * options stay the flow's. The job client sends such a file's address as `address` and uploads nothing.
 *
 * No React and nothing of the flow: the page loads this with the dialog's lazy part and with the job client.
 */
import { ADDRESS_FILE_TYPE, checkPublicAddress, type AddressCheck } from "@/lib/net/public-address";

/**
 * The address check as a page runs it: the job API's own (lib/net/public-address.ts), on the text alone,
 * with this site's own host refused as the server refuses it. It is the cheap, friendly part: a slip is
 * caught before anything is sent. The server decides again on every job.
 */
export const checkAddress = (text: string, ownHost = typeof location === "undefined" ? "" : location.hostname): AddressCheck => checkPublicAddress(text, { ownHosts: ownHost ? [ownHost] : [] });

/** The files made here, each with its address. Only these stand for an address: a file a visitor picks or drops never does, whatever its name or type. */
const made = new WeakMap<Blob, string>();

/** The file an address becomes, or our words for why it is not one we fetch. */
export function addressFile(text: string, ownHost?: string): File | string {
  const checked = checkAddress(text, ownHost);
  if (!checked.ok) return checked.message;
  const file = new File([checked.address], checked.name, { type: ADDRESS_FILE_TYPE });
  made.set(file, checked.address);
  return file;
}

/**
 * The address a file in the flow stands for, or `undefined` for a file that is not one `addressFile` made
 * on this page. One question for the job client (send the address, upload nothing), for the tile and for
 * the dialog that opens on it again. A `.url` shortcut from a desktop is no address here: nobody was told
 * where it would be sent, and the flow turns it away as a wrong type like any other file it does not take.
 */
export const addressOf = (file: { source: Blob }): string | undefined => made.get(file.source);
