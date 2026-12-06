import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

/** A fresh copy of the module (it remembers when it last asked) and a fetch that records. */
async function setup(answer: () => Promise<Response> = async () => new Response(null, { status: 204 })) {
  vi.resetModules();
  const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() => answer());
  vi.stubGlobal("fetch", fetcher);
  return { fetcher, ...(await import("./wake")) };
}

describe("wakeWorker (F14 AC-1864): one small call that says a file is on its way", () => {
  it("is a POST to our own origin with no body and no header of ours: no file, no name, no browser key", async () => {
    const { fetcher, wakeWorker } = await setup();
    wakeWorker();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]).toEqual(["/api/jobs/wake", { method: "POST", keepalive: true }]);
  });

  it("asks once a minute at most, however many signs of a file there are", async () => {
    const { fetcher, wakeWorker, WAKE_EVERY_MS } = await setup();
    const t = 1_000_000;
    wakeWorker(undefined, t);
    wakeWorker(undefined, t + 1);
    wakeWorker(undefined, t + WAKE_EVERY_MS - 1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    wakeWorker(undefined, t + WAKE_EVERY_MS);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("f14-html-to-pdf §3.2: the address dialog's call names the renderer and nothing else, and is counted apart from the worker's", async () => {
    const { fetcher, wakeWorker, WAKE_EVERY_MS } = await setup();
    const t = 1_000_000;
    wakeWorker(undefined, t, "render");
    expect(fetcher.mock.calls[0]).toEqual(["/api/jobs/wake", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: '{"target":"render"}' }]);
    // The worker's own call still goes out in the same minute (a file added right after), and each is asked once a minute.
    wakeWorker(undefined, t + 1);
    wakeWorker(undefined, t + 2, "render");
    wakeWorker(undefined, t + 3);
    expect(fetcher.mock.calls.map(([, init]) => init?.body ?? null)).toEqual(['{"target":"render"}', null]);
    wakeWorker(undefined, t + WAKE_EVERY_MS, "render");
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["the network is down", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["the server refuses", async () => new Response('{"code":"paused"}', { status: 503 })],
  ])("returns at once and throws nothing when %s", async (_name, answer) => {
    const { wakeWorker } = await setup(answer);
    expect(wakeWorker()).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  it("throws nothing where fetch itself throws", async () => {
    const { wakeWorker } = await setup();
    vi.stubGlobal("fetch", () => {
      throw new Error("blocked");
    });
    expect(() => wakeWorker()).not.toThrow();
  });
});
