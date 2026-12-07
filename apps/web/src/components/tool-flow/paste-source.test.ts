// @vitest-environment happy-dom
/** PasteSource and its dialog (f14-html-to-pdf §3.5): the button while its part loads, and "Change address" after one failure and after the next. */
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The dialog is a lazy part in the app; here it is there at once.
vi.mock("next/dynamic", async () => {
  const { Dialog } = await import("@/components/ui/Dialog");
  return { default: () => Dialog };
});

import { offerChangeFor, PasteDialog, type PasteParts, type PasteWords } from "./PasteDialog";
import { PasteSource } from "./PasteSource";
import type { FlowApi, ProcessError, ReadyFile } from "./types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const words: PasteWords = {
  title: "Web address",
  label: "Web address",
  placeholder: "",
  hint: "The hint.",
  confirm: "Add address",
  line: true,
  make: (text) => (text.trim() ? new File([text], "x.url", { type: "text/uri-list" }) : "Type or paste a web address first."),
  change: "Change address",
  textOf: ({ source }) => (source.type === "text/uri-list" ? source.text() : undefined),
};

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

/** Lets promises, effects and the dialog's focus frame run. */
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 30))));
const button = (name: string, within: ParentNode = document) => [...within.querySelectorAll("button")].find((b) => b.textContent === name)!;
const dialog = () => host.querySelector("dialog")!;
const field = () => host.querySelector("input")!;
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), text);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("Change address after a failed run (offerChangeFor)", () => {
  /** A page as the tool has it: the failure's button and the toolbar's picker outside the dialog's own root, and a flow that takes files. */
  function page() {
    const change = document.createElement("button");
    const toolbar = document.createElement("button");
    toolbar.textContent = "Replace file";
    document.body.append(change, toolbar);
    const taken: File[][] = [];
    const flow = {
      // The failure goes with its file, and its button with it.
      removeFiles: vi.fn(() => change.remove()),
      intake: vi.fn(async (files: File[]) => void taken.push(files)),
      fallbackFocus: () => toolbar,
    } as unknown as FlowApi;
    const offer = offerChangeFor({ address: words });
    const show = (node: ReactNode) => act(() => root.render(node));
    /** A run that failed on `text`: what the failure's button now does. */
    const fail = async (text: string) => {
      const error = Object.assign(new Error("No."), { otherFile: true }) as ProcessError;
      const file = { id: "f1", name: "x.url", source: new File([text], "x.url", { type: "text/uri-list" }) } as unknown as ReadyFile;
      await offer(error, [file], flow, show);
      const way = error.otherFile as { label: string; open: () => void };
      change.textContent = way.label;
      if (!change.isConnected) document.body.prepend(change);
      return async () => {
        change.focus();
        way.open();
        await settle();
      };
    };
    return { change, toolbar, taken, flow, fail };
  }

  it("the first failure's button opens the dialog on the address that failed; Cancel puts focus back on the button", async () => {
    const p = page();
    const press = await p.fail("https://a.example/");
    expect(p.change.textContent).toBe("Change address");
    await press();
    expect(dialog().open).toBe(true);
    expect(field().value).toBe("https://a.example/");
    expect(document.activeElement).toBe(field());
    await act(async () => button("Cancel", host).click());
    expect(dialog().open).toBe(false);
    expect(document.activeElement).toBe(p.change);
    // The same failure's button again: one press, the same text.
    await press();
    expect(dialog().open).toBe(true);
    expect(field().value).toBe("https://a.example/");
  });

  it("two failures in a row with different addresses: the second failure's first press opens the dialog, on the latest address", async () => {
    const p = page();
    const first = await p.fail("https://a.example/");
    await first();
    await act(async () => button("Cancel", host).click());
    expect(dialog().open).toBe(false);

    const second = await p.fail("https://b.example/");
    await second();
    expect(dialog().open, "open at the first press").toBe(true);
    expect(field().value, "on the address that failed now").toBe("https://b.example/");
    expect(host.querySelectorAll("dialog"), "one dialog, not one a failure").toHaveLength(1);
    await act(async () => button("Cancel", host).click());
    expect(document.activeElement).toBe(p.change);

    // And a third, after the second's dialog was used and confirmed.
    await second();
    await type("https://c.example/");
    await act(async () => button("Add address", host).click());
    const third = await p.fail("https://c.example/");
    await third();
    expect(dialog().open).toBe(true);
    expect(field().value).toBe("https://c.example/");
  });

  it("confirming hands the new file to the flow in the failed one's place, and focus lands on the flow's control", async () => {
    const p = page();
    await (await p.fail("https://a.example/"))();
    // Text that makes no file stays in the dialog, focus on the field.
    await type("  ");
    await act(async () => button("Add address", host).click());
    expect(dialog().open).toBe(true);
    expect(host.querySelector("[role=alert]")!.textContent).toBe("Type or paste a web address first.");
    expect(document.activeElement).toBe(field());
    expect(p.flow.intake).not.toHaveBeenCalled();

    await type("https://b.example/");
    await act(async () => button("Add address", host).click());
    await settle();
    expect(dialog().open).toBe(false);
    expect(p.flow.removeFiles).toHaveBeenCalledWith(["f1"]);
    expect(p.taken).toHaveLength(1);
    expect(await p.taken[0][0].text()).toBe("https://b.example/");
    // The button that opened the dialog went with the failure: focus is on the toolbar's picker, not lost to the page.
    expect(p.change.isConnected).toBe(false);
    expect(document.activeElement).toBe(p.toolbar);
  });

  it("offers nothing for a file no source made, a failure another try may get past, or a tool with no flow", async () => {
    const p = page();
    const offer = offerChangeFor({ address: words });
    const show = vi.fn();
    const html = { id: "f1", name: "page.html", source: new File(["<p>"], "page.html", { type: "text/html" }) } as unknown as ReadyFile;
    const own = { ...html, source: new File(["https://a.example/"], "x.url", { type: "text/uri-list" }) } as unknown as ReadyFile;
    for (const [error, file, flow] of [
      [Object.assign(new Error("No."), { otherFile: true }), html, p.flow],
      [new Error("No."), own, p.flow],
      [Object.assign(new Error("No."), { otherFile: true }), own, null],
    ] as const) {
      await offer(error, [file], flow, show);
      expect((error as ProcessError).otherFile === undefined || (error as ProcessError).otherFile === true).toBe(true);
    }
    expect(show).not.toHaveBeenCalled();
  });
});

describe("PasteSource: the button while the dialog's part is on its way", () => {
  const parts: PasteParts<"address"> = { PasteDialog, sources: { address: words } };
  const source = (load: () => Promise<PasteParts<"address">>) => act(() => root.render(createElement(PasteSource<"address">, { button: "Web address", source: "address", load, onFile: () => {} })));
  const trigger = () => button("Web address", host);

  it("shows the shared busy look from the press until the part is here, then the dialog", async () => {
    let arrive!: (p: PasteParts<"address">) => void;
    await source(() => new Promise((done) => (arrive = done)));
    expect(trigger().getAttribute("aria-busy")).toBeNull();
    await act(async () => trigger().click());
    expect(trigger().getAttribute("aria-busy")).toBe("true");
    expect(host.querySelector("dialog")).toBeNull();
    await act(async () => arrive(parts));
    await settle();
    expect(trigger().getAttribute("aria-busy")).toBeNull();
    expect(dialog().open).toBe(true);
    // Closed and opened again: the part is here, so the button is never busy.
    await act(async () => button("Cancel", host).click());
    await act(async () => trigger().click());
    expect(trigger().getAttribute("aria-busy")).toBeNull();
    expect(dialog().open).toBe(true);
  });

  it("drops the busy look when the part does not arrive, and asks for it again at the next press", async () => {
    const load = vi.fn<() => Promise<PasteParts<"address">>>().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(parts);
    await source(load);
    await act(async () => trigger().click());
    await settle();
    expect(trigger().getAttribute("aria-busy")).toBeNull();
    expect(host.querySelector("dialog")).toBeNull();
    await act(async () => trigger().click());
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
    expect(dialog().open).toBe(true);
  });
});
