#!/usr/bin/env node
/**
 * Writes public/sw.js after `next build` (run by `pnpm build`): the template (sw.template.js) with
 * the request policy (policy.mjs) inlined and a version made of the build id and the worker's own
 * text, so every release installs a fresh worker that drops the previous release's pages. It also
 * knows the release's webpack runtime (the file that maps every lazy chunk to its hashed name): a
 * page that loaded another runtime is from another release, and is told to reload.
 *
 * Kill switch: IP_SW=off at build writes a worker that empties its caches and unregisters itself,
 * and the page (components/site/ServiceWorker.tsx) unregisters any worker it finds.
 *
 *   node scripts/sw/build.mjs [apps/web dir]
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const dir = process.argv[2] ?? join(here, "..", "..");
const out = join(dir, "public", "sw.js");

/** The worker that undoes itself (IP_SW=off). */
export const OFF = `/* BerryPDF service worker: switched off (IP_SW=off). Empties its caches and leaves. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith("ip-")) await caches.delete(key);
    await self.registration.unregister();
  })());
});
`;

/** The release's webpack runtime as the page loads it (/_next/static/chunks/webpack-<hash>.js). */
export function runtimePath(nextDir) {
  const files = readdirSync(join(nextDir, "static", "chunks")).filter((f) => /^webpack-[\w-]+\.js$/.test(f));
  if (files.length !== 1) throw new Error(`sw: expected one webpack runtime, found ${files.length}`);
  return `/_next/static/chunks/${files[0]}`;
}

/** The worker's source for a build id: policy inlined (its `export`s dropped), version and runtime stamped. */
export function workerSource(buildId, template, policy, runtime) {
  const inlined = policy.replace(/^export /gm, "");
  const body = template.replace("/*__POLICY__*/", inlined).replace("__RUNTIME__", runtime);
  const version = `${buildId}-${createHash("sha256").update(body).digest("hex").slice(0, 8)}`;
  return body.replace("__VERSION__", version);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const off = process.env.IP_SW === "off";
  const src = off
    ? OFF
    : workerSource(
        readFileSync(join(dir, ".next", "BUILD_ID"), "utf8").trim(),
        readFileSync(join(here, "sw.template.js"), "utf8"),
        readFileSync(join(here, "policy.mjs"), "utf8"),
        runtimePath(join(dir, ".next")),
      );
  writeFileSync(out, src);
  console.log(`sw: wrote public/sw.js (${off ? "switched off" : `${(src.length / 1000).toFixed(1)} kB`})`);
}
