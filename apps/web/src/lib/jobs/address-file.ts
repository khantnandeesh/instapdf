/**
 * A web address as a server tool's source (docs/specs/f14-html-to-pdf.md §3.5). To the flow an address
 * is a file, as pasted code is: a small text file of type `text/uri-list`, named `<result name>.url`,
 * that holds the address. The tile, Remove, the result's name and the remembered options stay the
 * flow's. The job client sends such a file's text as `address` and uploads nothing.
 */
import { ADDRESS_FILE_EXTENSION, ADDRESS_FILE_TYPE, checkPublicAddress } from "@/lib/net/public-address";

/**
 * The file an address becomes, or our words for why it is not one we fetch. The check is the job API's
 * own (lib/net/public-address.ts), run here on the text alone so a slip is caught in the dialog; this
 * site's own host is refused as the server refuses it. The server decides again on every job.
 */
export function addressFile(text: string, ownHost = typeof location === "undefined" ? "" : location.hostname): File | string {
  const checked = checkPublicAddress(text, { ownHosts: ownHost ? [ownHost] : [] });
  return checked.ok ? new File([checked.address], checked.name + ADDRESS_FILE_EXTENSION, { type: ADDRESS_FILE_TYPE }) : checked.message;
}

/** A file that stands for an address: ours by its type; one dropped from a desktop (an internet shortcut) by its name. */
export const isAddressFile = (file: { name: string; type?: string }): boolean => file.type === ADDRESS_FILE_TYPE || file.name.toLowerCase().endsWith(ADDRESS_FILE_EXTENSION);

/** The address in such a file: its text, or the `URL=` line of an internet shortcut. Whatever it holds, the job API checks it. */
export async function addressIn(file: Blob): Promise<string> {
  const text = await file.text();
  return (/^URL=(.+)$/im.exec(text)?.[1] ?? text).trim();
}
