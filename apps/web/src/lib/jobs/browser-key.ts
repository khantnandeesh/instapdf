/**
 * The browser's own key for the server tools' limits (Q3 §2): a short code worked out here, from
 * details of this browser and device, so that people behind one shared address (a college, an office,
 * a phone network) each get their own allowance.
 *
 * - Worked out only when a server job starts, never on page load: the library is its own chunk.
 * - Only the code leaves the browser, with our own job calls; the details it is made from never do.
 *   The server keeps it only inside a keyed hash that is replaced daily (lib/server-tools/limits.ts).
 * - Nothing is stored on the device, not even for an instant: the library's `cookiesEnabled` source
 *   sets a test cookie and removes it, and our pages say we set no cookies, so that source is left
 *   out. That is why the sources are loaded here and not through the library's `load()`; this path
 *   also never reaches its usage ping (the page's connect-src would block that too).
 * - It is a convenience, not a lock: a job is never held up or refused for the lack of one. Without
 *   a key the visitor shares the allowance of everyone on their address who has none.
 */

import { BROWSER_KEY_HEADER } from "./browser-key-header";

/** The longest a job waits for the key. A slow device goes on without one, and has it for the next call. */
const WAIT_MS = 1500;

let made: Promise<string | null> | undefined;

async function make(): Promise<string | null> {
  // What `load()` does (5.3.0, pinned: these are the library's less public exports), without the ping and the cookie source.
  const { hashComponents, loadSources, prepareForSources, sources } = await import("@fingerprintjs/fingerprintjs");
  await prepareForSources();
  const components = await loadSources(sources, { cache: {}, debug: false }, ["cookiesEnabled"])();
  const key = hashComponents(components);
  return /^[0-9a-f]{32}$/.test(key) ? key : null;
}

/** This browser's key, or null when it cannot be made (in time). Made once per page. */
export function browserKey(waitMs = WAIT_MS): Promise<string | null> {
  if (typeof document === "undefined") return Promise.resolve(null);
  made ??= make().catch(() => null);
  return Promise.race([made, new Promise<null>((resolve) => setTimeout(() => resolve(null), waitMs))]);
}

/** The header to add to a job call: empty without a key. */
export async function browserKeyHeader(key: () => Promise<string | null> = browserKey): Promise<Record<string, string>> {
  const value = await key().catch(() => null);
  return value ? { [BROWSER_KEY_HEADER]: value } : {};
}
