/**
 * A job's files in the jobs bucket (Cloud Storage over REST). The visitor's browser sends the bytes
 * straight to the bucket through an upload session we open for exactly one object of exactly one size;
 * everything else (checking, reading the result, deleting) is done here, by the service.
 */
import type { Gcp } from "./gcp";

export interface JobFiles {
  /** Opens an upload session for `object` and returns its address: whoever holds it may send those bytes, nothing else. */
  startUpload(object: string, size: number, origin: string): Promise<string>;
  /** Ends an upload session and discards what it received. */
  cancelUpload(url: string): Promise<void>;
  /** The object's size, or null when it does not exist. */
  size(object: string): Promise<number | null>;
  /** The object's bytes as a stream, or null when it does not exist. */
  read(object: string): Promise<ReadableStream<Uint8Array> | null>;
  /** Deletes the object. Already gone is fine. */
  remove(object: string): Promise<void>;
}

const HOST = "https://storage.googleapis.com";

export function bucketFiles(bucket: string, gcp: Gcp): JobFiles {
  const objectUrl = (object: string) => `${HOST}/storage/v1/b/${bucket}/o/${encodeURIComponent(object)}`;
  return {
    async startUpload(object, size, origin) {
      const r = await gcp.call("POST", `${HOST}/upload/storage/v1/b/${bucket}/o?uploadType=resumable&name=${encodeURIComponent(object)}`, {
        headers: {
          "Content-Length": "0",
          // The session accepts exactly this many bytes, and answers the page's origin (CORS).
          "X-Upload-Content-Length": String(size),
          "X-Upload-Content-Type": "application/octet-stream",
          Origin: origin,
        },
      });
      const url = r.headers.get("location");
      if (!r.ok || !url?.startsWith(`${HOST}/upload/storage/v1/b/${bucket}/`)) throw new Error(`storage start upload: ${r.status}`);
      return url;
    },

    async cancelUpload(url) {
      // Only ever one of our own sessions: the address was stored by us, but it is checked all the same.
      if (!url.startsWith(`${HOST}/upload/storage/v1/b/${bucket}/`)) return;
      // 499 is the documented answer to a cancelled session; a finished or expired one answers 4xx too.
      const r = await gcp.call("DELETE", url, { headers: { "Content-Length": "0" } });
      if (r.status >= 500) throw new Error(`storage cancel upload: ${r.status}`);
    },

    async size(object) {
      const r = await gcp.call("GET", `${objectUrl(object)}?fields=size`);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`storage size: ${r.status}`);
      return Number(((await r.json()) as { size: string }).size);
    },

    async read(object) {
      const r = await gcp.call("GET", `${objectUrl(object)}?alt=media`, { timeoutMs: 0 });
      if (r.status === 404) return null;
      if (!r.ok || !r.body) throw new Error(`storage read: ${r.status}`);
      return r.body;
    },

    async remove(object) {
      const r = await gcp.call("DELETE", objectUrl(object));
      if (!r.ok && r.status !== 404) throw new Error(`storage remove: ${r.status}`);
    },
  };
}
