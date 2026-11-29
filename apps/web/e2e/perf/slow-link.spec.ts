/**
 * First paint on a slow phone link (docs/perf/loading.md): a cold load of the home page and of a tool
 * on Slow 4G (150 ms, 1.6 Mbps down, CPU 4x slower) paints its content and its largest element within
 * budget and does not shift. Today's numbers on that profile: FCP and LCP about 1.1-1.4 s; the budgets
 * leave room for a busy CI machine, not for a heavier page (scripts/critical-bytes.mjs guards the bytes).
 * Chromium phone only (the throttling is Chrome's own); one at a time, so the CPU numbers mean something.
 */
import { expect, test } from "@playwright/test";

const SLOW_4G = { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 };

for (const path of ["/", "/merge-pdf"]) {
  test(`${path}: content and the largest element paint within budget on Slow 4G, without shifting`, { tag: "@serial" }, async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "measured once, on the phone profile");
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", SLOW_4G);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.addInitScript(() => {
      const m = { lcp: 0, cls: 0 };
      (window as unknown as { __ipPaint: typeof m }).__ipPaint = m;
      new PerformanceObserver((l) => l.getEntries().forEach((e) => (m.lcp = e.startTime))).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((l) =>
        l.getEntries().forEach((e) => {
          const s = e as PerformanceEntry & { hadRecentInput: boolean; value: number };
          if (!s.hadRecentInput) m.cls += s.value;
        }),
      ).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto(path, { waitUntil: "load", timeout: 30_000 });
    await page.waitForTimeout(1000);
    const r = await page.evaluate(() => ({
      fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? Infinity,
      ...(window as unknown as { __ipPaint: { lcp: number; cls: number } }).__ipPaint,
    }));
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    info.annotations.push({ type: "paint", description: JSON.stringify(r) });
    expect(r.fcp, JSON.stringify(r)).toBeLessThanOrEqual(2200);
    expect(r.lcp, JSON.stringify(r)).toBeLessThanOrEqual(2800);
    expect(r.cls, JSON.stringify(r)).toBeLessThanOrEqual(0.02);
  });
}
