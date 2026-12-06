/**
 * Tells our server that a file is on its way (F14 §4, key checks G-3): the worker that converts it
 * sleeps when nobody uses it, and takes several seconds to start. One call for every server tool,
 * made when the file chooser opens, a file is dragged in or a file is accepted, so the worker is
 * starting while the visitor picks the file and the upload runs.
 *
 * It says nothing else: no file, no file name, no options and no browser key go with it, and its
 * answer is not read. When the address dialog opens (f14-html-to-pdf.md §3.2) the call names the
 * renderer, `{ "target": "render" }`, the service that loads a web page: still nothing of the visitor's,
 * and no address (none is typed yet). If it fails, the job starts the worker itself, as before; the visitor sees
 * nothing either way. It goes to our own origin, so every page's `connect-src 'self'` covers it.
 */

/** A worker that has answered stays for minutes: one page asks at most this often. */
export const WAKE_EVERY_MS = 60_000;

/** When each service was last asked ("" is the worker). */
const last: Record<string, number> = {};

export function wakeWorker(url = "/api/jobs/wake", now = Date.now(), target: "" | "render" = ""): void {
  if (now - (last[target] ?? -Infinity) < WAKE_EVERY_MS) return;
  last[target] = now;
  try {
    // keepalive: it still goes out if the page is busy reading the file or the visitor moves on.
    void fetch(url, { method: "POST", keepalive: true, ...(target ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target }) } : {}) }).catch(() => {});
  } catch {}
}
