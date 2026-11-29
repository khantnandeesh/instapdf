import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OFF, workerSource } from "./build.mjs";
import { assetPaths, keepable, pageKey, routeOf } from "./policy.mjs";

const O = "https://berrypdf.example";
const req = (path, { method = "GET", mode = "no-cors", headers = {} } = {}) => ({
  url: O + path,
  method,
  mode,
  headers: { get: (n) => headers[n.toLowerCase()] ?? null },
});
const res = (over = {}, headers = {}) => ({ ok: true, status: 200, type: "basic", redirected: false, headers: { get: (n) => headers[n.toLowerCase()] ?? null }, ...over });

describe("routeOf", () => {
  it("pages: same-origin navigations, not server or cloud routes", () => {
    expect(routeOf(req("/merge-pdf", { mode: "navigate" }), O)).toBe("page");
    expect(routeOf(req("/", { mode: "navigate" }), O)).toBe("page");
    for (const p of ["/api/jobs", "/cloud/google", "/cloud-mock", "/test-fixtures/x", "/_next/image"]) expect(routeOf(req(p, { mode: "navigate" }), O), p).toBeNull();
  });
  it("static: hashed files only", () => {
    for (const p of ["/_next/static/chunks/app/page-abc.js", "/_next/static/css/1.css", "/engine/0123456789abcdef/berry_engine_bg.wasm", "/ocr/7.0.0/worker.min.js", "/fonts/lib/fonts/ab12.woff2"]) expect(routeOf(req(p), O), p).toBe("static");
    for (const p of ["/fonts/lib/manifest.json", "/manifest.webmanifest", "/logo.png", "/sw.js", "/engine/manifest.json"]) expect(routeOf(req(p), O), p).toBeNull();
  });
  it("leaves alone other origins, non-GET, ranged and RSC requests", () => {
    expect(routeOf({ ...req("/x"), url: "https://other.example/_next/static/a.js" }, O)).toBeNull();
    expect(routeOf(req("/_next/static/a.js", { method: "POST" }), O)).toBeNull();
    expect(routeOf(req("/_next/static/a.mp4", { headers: { range: "bytes=0-" } }), O)).toBeNull();
    expect(routeOf(req("/merge-pdf", { mode: "navigate", headers: { rsc: "1" } }), O)).toBeNull();
    expect(routeOf(req("/merge-pdf?_rsc=abc"), O)).toBeNull();
  });
});

describe("pageKey and keepable", () => {
  it("keys pages by path; a query is not kept", () => {
    expect(pageKey(O + "/merge-pdf#x")).toBe(O + "/merge-pdf");
    expect(pageKey(O + "/?q=merge")).toBeNull();
  });
  it("keeps plain 200s; pages only as HTML and never no-store", () => {
    expect(keepable(res({}, { "content-type": "text/html; charset=utf-8" }), "page")).toBe(true);
    expect(keepable(res({}, { "content-type": "application/json" }), "page")).toBe(false);
    expect(keepable(res({}, { "content-type": "text/html", "cache-control": "private, no-store" }), "page")).toBe(false);
    expect(keepable(res({ redirected: true }, { "content-type": "text/html" }), "page")).toBe(false);
    expect(keepable(res({ ok: false, status: 404 }), "static")).toBe(false);
    expect(keepable(res({ type: "opaque" }), "static")).toBe(false);
    expect(keepable(res({ status: 206 }), "static")).toBe(false);
    expect(keepable(res(), "static")).toBe(true);
  });
});

describe("assetPaths", () => {
  it("lists the page's own hashed files once", () => {
    const html = '<link rel="stylesheet" href="/_next/static/css/a.css"/><script src="/_next/static/chunks/b.js" async=""></script><script src="/_next/static/chunks/b.js"></script><img src="/logo.png">';
    expect(assetPaths(html)).toEqual(["/_next/static/css/a.css", "/_next/static/chunks/b.js"]);
  });
});

describe("build", () => {
  const template = readFileSync(join(__dirname, "sw.template.js"), "utf8");
  const policy = readFileSync(join(__dirname, "policy.mjs"), "utf8");
  it("inlines the policy and stamps a version that changes with the build", () => {
    const a = workerSource("build1", template, policy, "/_next/static/chunks/webpack-a.js");
    expect(a).not.toMatch(/__POLICY__|__VERSION__|__RUNTIME__|^export /m);
    expect(a).toMatch(/function routeOf/);
    expect(a).toMatch(/const VERSION = "build1-[0-9a-f]{8}"/);
    expect(a).toMatch(/const RUNTIME = "\/_next\/static\/chunks\/webpack-a\.js"/);
    expect(workerSource("build2", template, policy, "/_next/static/chunks/webpack-a.js")).not.toBe(a);
    // Valid script (a worker is a classic script: no import or export).
    expect(() => new Function(a)).not.toThrow();
  });
  it("the off switch empties its caches and unregisters", () => {
    expect(OFF).toMatch(/caches\.delete/);
    expect(OFF).toMatch(/registration\.unregister\(\)/);
  });
});
