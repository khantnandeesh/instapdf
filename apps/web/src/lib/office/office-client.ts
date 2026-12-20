"use client";
/**
 * Page side of the office converters' worker: created on first use, one call at a time answered by
 * id, terminated to stop a conversion mid-way (the only way to stop work inside it).
 */
import type { OfficeFailure, OfficeReply, OfficeRequest, OfficeResponse } from "./office.worker";

type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;
type Call = DistributiveOmit<OfficeRequest, "id">;
type ReplyFor<O extends Call["op"]> = Extract<OfficeReply, { op: O }>;

/** What a call rejects with when the worker answers with a failure. */
export class OfficeError extends Error {
  constructor(readonly failure: OfficeFailure) {
    super(failure.kind);
    this.name = "OfficeError";
  }
}

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (r: OfficeReply) => void; reject: (e: unknown) => void }>();

function getWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL("./office.worker.ts", import.meta.url), { type: "module", name: "berry-office" });
  w.onmessage = (event: MessageEvent<OfficeResponse>) => {
    const msg = event.data;
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.ok) p.resolve(msg.reply);
    else p.reject(new OfficeError(msg.error));
  };
  w.onerror = (event) => {
    event.preventDefault();
    if (worker === w) disposeOffice(new OfficeError({ kind: /memory/i.test(event.message ?? "") ? "memory" : "internal", message: "worker" }));
  };
  worker = w;
  return w;
}

/** Starts the worker ahead of the first conversion, so its code is there when a file is. */
export function warmOffice(): void {
  getWorker();
}

/** Terminates the worker and settles the calls still waiting (with an AbortError unless a reason is given). */
export function disposeOffice(reason: unknown = new DOMException("Aborted", "AbortError")): void {
  worker?.terminate();
  worker = null;
  const waiting = [...pending.values()];
  pending.clear();
  for (const p of waiting) p.reject(reason);
}

export function callOffice<C extends Call>(call: C, transfer: Transferable[] = []): Promise<ReplyFor<C["op"]>> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve: resolve as (r: OfficeReply) => void, reject });
    getWorker().postMessage({ ...call, id } as OfficeRequest, transfer);
  });
}
