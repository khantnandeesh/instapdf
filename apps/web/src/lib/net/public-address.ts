/**
 * The address check for "a web address as the source" (docs/specs/f14-html-to-pdf.md §3.1, §3.2,
 * AC-1867): one function for the dialog and for the job API. It reads the text only and looks
 * nothing up, so it is the first check and never the last: the renderer's door decides on the
 * address a connection is opened to (services/worker/app/door.py), with the same list of ranges.
 *
 * No imports and no Node API: the dialog loads this in its lazy chunk.
 */

/** Our words for each way the text can fail (spec §3.5), shown as they are by the dialog and by `400 address`. */
export const ADDRESS_WORDS = {
  empty: "Type or paste a web address first.",
  invalid: "That isn't a web address. Try one like https://example.com/page.",
  refused: "Only public web pages can be converted, not private networks or this site.",
} as const;

export type AddressRefusal = keyof typeof ADDRESS_WORDS;

export type AddressCheck =
  /** `address` is what is sent and fetched (the parsed form); `name` is the result's name without `.pdf`. */
  | { ok: true; address: string; host: string; name: string }
  | { ok: false; reason: AddressRefusal; message: string };

export const MAX_ADDRESS_LENGTH = 2048;
/** The type of the file an address is to the flow, and the ending of its name (`<result name>.url`). */
export const ADDRESS_FILE_TYPE = "text/uri-list";
export const ADDRESS_FILE_EXTENSION = ".url";

/** IPv4 ranges that are never fetched, as [first address, prefix length]: the door's own list. */
const REFUSED_RANGES: readonly (readonly [string, number])[] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

const toNumber = (dotted: string) => dotted.split(".").reduce((n, part) => n * 256 + Number(part), 0);

function refusedIpv4(dotted: string): boolean {
  const n = toNumber(dotted);
  return REFUSED_RANGES.some(([first, bits]) => {
    const size = 2 ** (32 - bits);
    return Math.floor(n / size) === Math.floor(toNumber(first) / size);
  });
}

/** Names that never leave a machine or a private network, whatever they would resolve to. */
function privateName(host: string): boolean {
  return host === "localhost" || !host.includes(".") || /\.(localhost|local|internal)$/.test(host);
}

/**
 * A host as it is compared: lower case, no port, no closing dot, and spelled as the URL parser spells the
 * host of an address that is checked (`xn--…` for a name in another script, so an entry of
 * `FETCH_BLOCKED_HOSTS` written in that script matches). Text the parser will not take as a host stays
 * as it was typed, which matches nothing it did not match before. Empty when the text is no host.
 */
function bareHost(text: string): string {
  const typed = text.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/[/?#].*$/, "").replace(/:\d*$/, "").replace(/\.$/, "");
  try {
    return new URL(`http://${typed}`).hostname.replace(/\.$/, "");
  } catch {
    return typed;
  }
}

const sameOrUnder = (host: string, other: string) => other !== "" && (host === other || host.endsWith(`.${other}`));

const failed = (reason: AddressRefusal): AddressCheck => ({ ok: false, reason, message: ADDRESS_WORDS[reason] });

/**
 * The result's name, made from the address alone (never from the page's title): the host without
 * `www.`, then the last part of the path when there is one, kept to letters, digits, dots and dashes,
 * 80 characters at most. `https://www.example.com/docs/pricing?x=1` gives `example.com-pricing`.
 * A closing `.html` or `.htm` is left off the path's part, so the result is not `….html.pdf`.
 */
export function addressResultName(url: URL): string {
  const clean = (text: string) => text.replace(/[^\p{L}\p{N}\p{M}.-]+/gu, "-").replace(/-{2,}/g, "-").replace(/^[-.]+|[-.]+$/g, "");
  // The host is already letters, digits, dots and dashes, and is kept as the parser spells it (`xn--…` for a name in another script).
  const host = url.hostname.replace(/\.$/, "").replace(/^www\./, "");
  let last = url.pathname.split("/").filter(Boolean).pop() ?? "";
  try {
    last = decodeURIComponent(last);
  } catch {}
  last = clean(last.replace(/\.html?$/i, ""));
  // Whole characters, so a name is never cut inside one.
  return [...(last ? `${host}-${last}` : host)].slice(0, 80).join("").replace(/^[-.]+|[-.]+$/g, "") || "page";
}

/**
 * Is this text a public web address we will fetch? `ownHosts` are this site's own host names and
 * `blockedHosts` the hosts we were asked to leave alone (`FETCH_BLOCKED_HOSTS`); each also covers
 * the names under it. Text without a scheme gets `https://`.
 */
export function checkPublicAddress(text: string, { ownHosts = [], blockedHosts = [] }: { ownHosts?: readonly string[]; blockedHosts?: readonly string[] } = {}): AddressCheck {
  const typed = text.trim();
  if (!typed) return failed("empty");
  if (typed.length > MAX_ADDRESS_LENGTH) return failed("refused");
  // White space or a control character inside: a URL parser would quietly drop some of these.
  if (/[\s\u0000-\u001f\u007f]/.test(typed)) return failed("invalid");

  let candidate = typed;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(typed)) {
    // `example.com:443/page` is a host and a port; `javascript:…`, `data:…`, `about:blank`, `view-source:…` are schemes.
    if (/^[a-z][a-z0-9+.-]*:/i.test(typed) && !/^[^/?#@]+:\d{1,5}([/?#]|$)/.test(typed)) return failed("invalid");
    candidate = `https://${typed}`;
  }
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return failed("invalid");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return failed("invalid");
  // From here on it is an address, and the question is whether we fetch it.
  if (url.username || url.password) return failed("refused");
  // The parser drops a scheme's own port, so anything left is another one: only 80 for http and 443 for https.
  if (url.port) return failed("refused");
  if (url.href.length > MAX_ADDRESS_LENGTH) return failed("refused");

  // The parser has already turned every numeric spelling (decimal, hex, octal, short, full-width, a closing dot) into dotted form.
  const host = url.hostname.replace(/\.$/, "");
  if (!host) return failed("invalid");
  if (host.startsWith("[")) return failed("refused"); // IPv6: not in this version
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    if (refusedIpv4(host)) return failed("refused");
  } else if (privateName(host)) {
    // One label is what people type by mistake ("example"); it is still not a public name.
    return failed(host.includes(".") || host === "localhost" ? "refused" : "invalid");
  }
  if ([...ownHosts, ...blockedHosts].some((other) => sameOrUnder(host, bareHost(other)))) return failed("refused");

  return { ok: true, address: url.href, host, name: addressResultName(url) };
}

/** `FETCH_BLOCKED_HOSTS` as a list: host names separated by commas or spaces. */
export const hostList = (setting: string | undefined): string[] => (setting ?? "").split(/[\s,]+/).map(bareHost).filter(Boolean);
