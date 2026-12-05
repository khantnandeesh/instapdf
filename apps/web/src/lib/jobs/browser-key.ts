/**
 * The browser's own key for the server tools' limits (Q3 §2): a short code worked out here, from
 * details of this browser and device, so that people behind one shared address (a college, an office,
 * a phone network) each get their own allowance.
 *
 * - Worked out only when a server job starts, never on page load: the library is its own chunk.
 * - Only the code leaves the browser, with our own job calls; the details it is made from never do.
 *   The server keeps it only inside a keyed hash that is replaced daily (lib/server-tools/limits.ts).
 * - Nothing is stored on the device, and the library's own usage ping is off (`monitoring: false`;
 *   the page's connect-src would block it too).
 * - It is a convenience, not a lock: a job is never held up or refused for the lack of one. Without
 *   a key the visitor shares the allowance of everyone on their address who has none.
 */

/** The header every job call carries the key in. */
export const BROWSER_KEY_HEADER = "X-Browser-Key";

/** The longest a job waits for the key. A slow device goes on without one, and has it for the next call. */
const WAIT_MS = 1500;

let made: Promise<string | null> | undefined;

async function make(): Promise<string | null> {
  const { load } = await import("@fingerprintjs/fingerprintjs");
  const agent = await load({ monitoring: false });
  const { visitorId } = await agent.get();
  return /^[0-9a-f]{32}$/.test(visitorId) ? visitorId : null;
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
