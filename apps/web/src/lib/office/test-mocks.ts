/**
 * The stand-ins the tests of the three ways in (word.test.ts, powerpoint.test.ts, excel.test.ts)
 * put in place of the worker, pdf.js, the page drawer and the page reader. Each test file says only
 * what its own converter answers; what every file needs is here once. Test-only.
 *
 * `vi.mock` is hoisted, so a factory loads this module itself:
 * `vi.mock("./office-client", async () => (await import("./test-mocks")).officeClient(...))`.
 */

/** The worker's failure, as office-client.ts throws it. */
export class OfficeError extends Error {
  constructor(readonly failure: { kind: string; message: string }) {
    super(failure.kind);
  }
}

export type OfficeCall = { op: string; layout?: string; password?: string; kind?: string; options?: unknown; index?: number };

/**
 * The module "./office-client". `answer` says what the worker answers a call; for a call it leaves
 * (`undefined`) a page is taken, no backdrop is asked for, and anything else is acknowledged.
 */
export function officeClient(answer: (call: OfficeCall) => unknown, on: { warm?: () => void; dispose?: () => void } = {}) {
  return {
    OfficeError,
    warmOffice: () => void on.warm?.(),
    disposeOffice: () => void on.dispose?.(),
    callOffice: async (call: OfficeCall) => {
      const own = answer(call);
      if (own !== undefined) return own;
      if (call.op === "page") return { op: "page", held: [] };
      if (call.op === "backdropPdf") return { op: "backdropPdf", bytes: null, pages: [] };
      return { op: call.op };
    },
  };
}

/** What `openPdf` answers for a PDF of `pages` pages that opens. */
export const openedPdf = (pages: number) => ({ ok: true as const, pdf: { task: { destroy: async () => {} }, doc: { numPages: pages, getPage: async () => ({ cleanup: () => {} }) } } });

/** The module "@/lib/pdf/pdfjs". `open` answers each opening (see `openedPdf`). */
export function pdfjs(open: (bytes: Uint8Array, password?: string, options?: object) => unknown, on: { warm?: () => void } = {}) {
  return { warmPlainImages: () => void on.warm?.(), loadPdfjs: async () => ({ OPS: {} }), openPdf: async (bytes: Uint8Array, password?: string, options?: object) => open(bytes, password, options) };
}

/** The module "@/lib/pdf/page-images": every page draws as a 2 by 2 picture. */
export function pageImages(onDraw: () => void = () => {}) {
  const blob = () => new Blob([new Uint8Array(4)], { type: "image/png" });
  return {
    canvasBlob: async () => blob(),
    drawPage: async () => {
      onDraw();
      return { canvas: { width: 2, height: 2 }, blob: blob() };
    },
  };
}

/** The module "./page-read": every page reads as an empty page of this size. `onRead` is told whether pictures were asked for. */
export function pageRead(width: number, height: number, onRead: (pictures: boolean) => void = () => {}) {
  return {
    readPage: async (_page: unknown, _ops: unknown, index: number, _signal?: unknown, _known?: unknown, pictures?: boolean) => {
      onRead(pictures !== false);
      return { index, width, height, graphics: { placements: [], rules: [], drawn: false }, links: [], images: [] };
    },
  };
}
