/**
 * A web address as a server tool's source (docs/specs/f14-html-to-pdf.md §3.5). To the flow an address
 * is a file, as pasted code is: a small text file of type `text/uri-list`, named `<result name>.url`,
 * that holds the address. The tile, Remove, the result's name and the remembered options stay the
 * flow's. The job client sends such a file's text as `address` and uploads nothing.
 */
import { ADDRESS_FILE_EXTENSION, ADDRESS_FILE_TYPE, checkPublicAddress, type AddressCheck } from "@/lib/net/public-address";

/**
 * The address check as a page runs it: the job API's own (lib/net/public-address.ts), on the text alone,
 * with this site's own host refused as the server refuses it. It is the cheap, friendly part: a slip is
 * caught before anything is sent. The server decides again on every job.
 */
export const checkAddress = (text: string, ownHost = typeof location === "undefined" ? "" : location.hostname): AddressCheck => checkPublicAddress(text, { ownHosts: ownHost ? [ownHost] : [] });

/** The file an address becomes, or our words for why it is not one we fetch. */
export function addressFile(text: string, ownHost?: string): File | string {
  const checked = checkAddress(text, ownHost);
  return checked.ok ? new File([checked.address], checked.name + ADDRESS_FILE_EXTENSION, { type: ADDRESS_FILE_TYPE }) : checked.message;
}

/** A file that stands for an address: ours by its type; one dropped from a desktop (an internet shortcut) by its name. */
export const isAddressFile = (file: { name: string; type?: string }): boolean => file.type === ADDRESS_FILE_TYPE || file.name.toLowerCase().endsWith(ADDRESS_FILE_EXTENSION);

/** As much of such a file as is read: an address is 2,048 characters at most, and a shortcut's `URL=` line is near its top. */
const READ_BYTES = 16 * 1024;

/**
 * The address in such a file: its text, or the `URL=` line of an internet shortcut. Only the file's
 * start is read, so a large file that merely has the name is never held, or sent, as an address.
 */
export async function addressIn(file: Blob): Promise<string> {
  const text = await file.slice(0, READ_BYTES).text();
  return (/^URL=(.+)$/im.exec(text)?.[1] ?? text).trim();
}
