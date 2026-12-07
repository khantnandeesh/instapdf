// @vitest-environment happy-dom
/** PasteSources and their dialog (f14-html-to-pdf §3.5, §4.3, §4.4): the footer, the buttons while their part loads, paste on the page, and "Change address". */
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The dialog is a lazy part in the app; here it is there at once.
vi.mock("next/dynamic", async () => {
  const { Dialog } = await import("@/components/ui/Dialog");
  return { default: () => Dialog };
});

import { changeFor, PasteDialog, replaceButtonFor, type PasteParts, type PasteWords } from "./PasteDialog";
import { PasteSources } from "./PasteSource";
import { sourceFiles } from "./source-file";
import type { FlowApi, ReadyFile } from "./types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const words: PasteWords = {
  title: "Web address",
  label: "Web address",
  placeholder: "",
  hint: "The hint.",
  confirm: "Add address",
  convert: "Convert to PDF",
  line: true,
  make: (text) => {
    if (!text.trim()) return "Type or paste a web address first.";
    const file = new File([text], "x", { type: "text/uri-list" });
    made.set(file, text.trim());
    return file;
  },
  tile: { meta: "Web address", badge: "Web", unsent: true },
  takes: (text) => text.startsWith("https://"),
  change: "Change address",
  textOf: ({ source }) => made.get(source),
};
/** The files this source made, each with its text: only these are its own, as in address-file.ts. */
const made = new WeakMap<Blob, string>();
const code: PasteWords = { title: "Paste HTML", label: "HTML code", placeholder: "", hint: "The code hint.", confirm: "Add HTML", convert: "Convert to PDF", make: (text) => (text.trim() ? new File([text], "pasted.html", { type: "text/html" }) : "Paste or type some HTML first."), takes: (text) => text.startsWith("<") };
/** A file the source made, as the flow holds it. */
const own = (text: string, id = "f1") => ({ id, name: "x", source: words.make(text) as File }) as unknown as ReadyFile;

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
const dialog = () => host.querySelector<HTMLDialogElement>("dialog[open]") ?? host.querySelector("dialog")!;
const field = () => dialog().querySelector("input")!;
const close = () => act(async () => dialog().querySelector<HTMLButtonElement>("button[aria-label='Close']")!.click());
const key = (el: Element, init: KeyboardEventInit) => act(async () => void el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init })));
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), text);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("the dialog's footer (section 4.3): the quiet button adds, the filled one converts, and there is no Cancel", () => {
  const open = (onFile: (file: File, run?: boolean) => void, source: PasteWords = words, initial?: string, pasted?: boolean) => {
    const onClose = vi.fn();
    act(() => root.render(createElement(PasteDialog, { words: source, open: true, onClose, onFile, initial, pasted })));
    return onClose;
  };
  const buttons = () => [...dialog().querySelectorAll("button")].map((b) => b.textContent || b.getAttribute("aria-label"));

  it("holds the quiet button, then the filled one, then the close button, which is the Tab order after the field: no Cancel", async () => {
    open(() => {});
    await settle();
    expect(buttons()).toEqual(["Add address", "Convert to PDF", "Close"]);
    expect(field().compareDocumentPosition(button("Add address", host)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(button("Convert to PDF", host).className).toBe("mp-btn");
    expect(button("Add address", host).className).toContain("mp-btn--ghost");
    expect(document.activeElement).toBe(field());
  });

  it("the quiet button hands the file over with no run; the filled one and Enter hand it over to run", async () => {
    for (const [press, run] of [
      [() => act(async () => button("Add address", host).click()), undefined],
      [() => act(async () => button("Convert to PDF", host).click()), true],
      [() => key(field(), { key: "Enter" }), true],
    ] as const) {
      const onFile = vi.fn();
      const onClose = open(onFile, words, "https://a.example/");
      await settle();
      await press();
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(onFile).toHaveBeenCalledTimes(1);
      expect(onFile.mock.calls[0][1]).toBe(run);
      act(() => root.render(null));
    }
  });

  it("the text box has the same footer, and Ctrl or Cmd with Enter is the filled button", async () => {
    const onFile = vi.fn();
    open(onFile, code, "<p>x</p>");
    await settle();
    expect(buttons()).toEqual(["Add HTML", "Convert to PDF", "Close"]);
    const box = dialog().querySelector("textarea")!;
    await key(box, { key: "Enter" });
    expect(onFile).not.toHaveBeenCalled();
    await key(box, { key: "Enter", ctrlKey: true });
    expect(onFile.mock.calls[0][1]).toBe(true);
  });

  it("text that makes no file stays in the dialog from either button: the reason is an alert in the hint's place and focus stays in the field", async () => {
    const onFile = vi.fn();
    const onClose = open(onFile);
    await settle();
    for (const name of ["Convert to PDF", "Add address"]) {
      button(name, host).focus();
      await act(async () => button(name, host).click());
      expect(host.querySelector("[role=alert]")!.textContent, name).toBe("Type or paste a web address first.");
      expect(document.activeElement, name).toBe(field());
    }
    expect(onFile).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("a file the source says how to show is written down as it is made: its words, its change button and its full text (section 4.4)", async () => {
    const onFile = vi.fn();
    open(onFile, words, "https://a.example/pricing");
    await settle();
    await act(async () => button("Add address", host).click());
    expect(sourceFiles.get(onFile.mock.calls[0][0] as File)).toEqual({ meta: "Web address", badge: "Web", unsent: true, change: "Change address", title: "https://a.example/pricing" });
    // A source with no such words leaves its file a file like a picked one.
    act(() => root.render(null));
    const plain = vi.fn();
    open(plain, code, "<p>x</p>");
    await settle();
    await act(async () => button("Add HTML", host).click());
    expect(sourceFiles.has(plain.mock.calls[0][0] as File)).toBe(false);
  });

  it("kept text is selected at the opening, and text pasted on the page has the cursor at its end", async () => {
    open(() => {}, words, "https://a.example/");
    await settle();
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, "https://a.example/".length]);
    act(() => root.render(null));
    open(() => {}, words, "https://b.example/", true);
    await settle();
    expect([field().selectionStart, field().selectionEnd]).toEqual(["https://b.example/".length, "https://b.example/".length]);
  });
});

describe("Change address (changeFor): the source's own way to another file", () => {
  /** A page as the tool has it: the button that opens the dialog and the flow's own control outside the dialog's root, and a flow that takes files. */
  function page() {
    const change = document.createElement("button");
    const toolbar = document.createElement("button");
    toolbar.textContent = "Convert to PDF";
    document.body.append(change, toolbar);
    const taken: [File[], HTMLElement | null, unknown][] = [];
    const flow = {
      // The failure goes with its file, and its button with it.
      removeFiles: vi.fn(() => change.remove()),
      intake: vi.fn(async (files: File[], trigger: HTMLElement | null, tag?: unknown) => void taken.push([files, trigger, tag])),
      fallbackFocus: () => toolbar,
    } as unknown as FlowApi;
    const offer = changeFor({ address: words });
    const show = (node: ReactNode) => act(() => root.render(node));
    /** A file made from `text` is in the flow: what its change button now does. */
    const fail = async (text: string) => {
      const way = offer([own(text)], flow, show)!;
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

  it("the button opens the dialog on the file's text; the close button and Escape put focus back on it and keep the text", async () => {
    const p = page();
    const press = await p.fail("https://a.example/");
    expect(p.change.textContent).toBe("Change address");
    await press();
    expect(dialog().open).toBe(true);
    expect(field().value).toBe("https://a.example/");
    expect(document.activeElement).toBe(field());
    await type("https://typed.example/");
    await close();
    expect(dialog().open).toBe(false);
    expect(document.activeElement).toBe(p.change);
    // The same button again: one press, the text as it was left.
    await press();
    expect(dialog().open).toBe(true);
    expect(field().value).toBe("https://typed.example/");
    await act(async () => void dialog().dispatchEvent(new Event("cancel", { cancelable: true })));
    expect(dialog().open).toBe(false);
    await press();
    expect(field().value).toBe("https://typed.example/");
  });

  it("two files in a row with different addresses: the second's first press opens the dialog, on the latest address", async () => {
    const p = page();
    const first = await p.fail("https://a.example/");
    await first();
    await close();
    expect(dialog().open).toBe(false);

    const second = await p.fail("https://b.example/");
    await second();
    expect(dialog().open, "open at the first press").toBe(true);
    expect(field().value, "on this file's address").toBe("https://b.example/");
    expect(host.querySelectorAll("dialog"), "one dialog, not one a file").toHaveLength(1);
    await close();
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

  it("Add address hands the new file to the flow in the old one's place, and focus lands on the flow's control", async () => {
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
    const [[files, trigger, run]] = p.taken;
    expect(await files[0].text()).toBe("https://b.example/");
    // The flow's own control stands in as the trigger, so the flow moves focus on once the file is in; nothing starts.
    expect(trigger).toBe(p.toolbar);
    expect(run).toBeUndefined();
    // The button that opened the dialog went with the old file: focus is on the flow's control, not lost to the page.
    expect(p.change.isConnected).toBe(false);
    expect(document.activeElement).toBe(p.toolbar);
  });

  it("Convert to PDF there takes the old file's place too, and starts the run (section 4.4)", async () => {
    const p = page();
    await (await p.fail("https://a.example/"))();
    await type("https://b.example/");
    await act(async () => button("Convert to PDF", host).click());
    await settle();
    expect(p.flow.removeFiles).toHaveBeenCalledWith(["f1"]);
    expect(p.taken[0][2]).toBe(true);
  });

  it("offers nothing for a file no source made, or a tool with no flow", () => {
    const p = page();
    const offer = changeFor({ address: words, code });
    const show = vi.fn();
    const html = { id: "f1", name: "page.html", source: new File(["<p>"], "page.html", { type: "text/html" }) } as unknown as ReadyFile;
    // A file with the source's type and text that the source did not make is not its own.
    const lookalike = { id: "f1", name: "x", source: new File(["https://a.example/"], "x", { type: "text/uri-list" }) } as unknown as ReadyFile;
    expect(offer([html], p.flow, show)).toBeUndefined();
    expect(offer([lookalike], p.flow, show)).toBeUndefined();
    expect(offer([own("https://a.example/")], null, show)).toBeUndefined();
    expect(offer([], p.flow, show)).toBeUndefined();
    expect(show).not.toHaveBeenCalled();
  });

  it("the toolbar's replace button for such a file says the source's words and opens its dialog; any other file keeps the picker", async () => {
    const p = page();
    const replace = replaceButtonFor({ address: words, code });
    const show = (node: ReactNode) => act(() => root.render(node));
    const html = { id: "f1", name: "page.html", source: new File(["<p>"], "page.html", { type: "text/html" }) } as unknown as ReadyFile;
    expect(replace({ readyFiles: [html], state: "ready" }, false, p.flow, show)).toBeFalsy();
    const side = document.createElement("div");
    document.body.append(side);
    const bar = createRoot(side);
    const draw = (state: "ready" | "processing", hidden: boolean) => act(() => bar.render(replace({ readyFiles: [own("https://a.example/")], state }, hidden, p.flow, show)));
    draw("ready", false);
    const change = side.querySelector("button")!;
    expect(change.textContent).toBe("Change address");
    expect([change.getAttribute("aria-haspopup"), change.disabled, change.className.includes("invisible")]).toEqual(["dialog", false, false]);
    await act(async () => change.click());
    await settle();
    expect(dialog().open).toBe(true);
    expect(field().value).toBe("https://a.example/");
    // No file chooser anywhere in it.
    expect(document.querySelector("input[type=file]")).toBeNull();
    await close();
    // While a run is on it cannot be pressed; while the failure's button says the same it is out of sight.
    draw("processing", false);
    expect(side.querySelector("button")!.disabled).toBe(true);
    draw("ready", true);
    expect(side.querySelector("button")!.className).toContain("invisible");
    act(() => bar.unmount());
  });
});

describe("PasteSources: the buttons, their part, and a paste on the page", () => {
  const parts: PasteParts<"code" | "address"> = { PasteDialog, sources: { code, address: words } };
  const onFile = vi.fn();
  const sources = (load: () => Promise<PasteParts<"code" | "address">>) => act(() => root.render(createElement(PasteSources<"code" | "address">, { buttons: { code: "Paste HTML", address: "Web address" }, load, onFile })));
  const trigger = (name = "Web address") => button(name, host);
  const open = () => host.querySelector<HTMLDialogElement>("dialog[open]");
  /** Text pasted with focus on `target`. */
  const paste = async (text: string, target: EventTarget = document.body, files: File[] = []) => {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.assign(event, { clipboardData: { getData: (kind: string) => (kind === "text/plain" ? text : ""), files } });
    await act(async () => void target.dispatchEvent(event));
    await settle();
  };
  beforeEach(() => onFile.mockClear());

  it("draws one button per source, in order, and asks for the part at no time before a press or a paste", async () => {
    const load = vi.fn(async () => parts);
    await sources(load);
    await settle();
    expect([...host.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Paste HTML", "Web address"]);
    expect(load).not.toHaveBeenCalled();
    expect(host.querySelector("dialog")).toBeNull();
  });

  it("shows the shared busy look from the press until the part is here, then the dialog", async () => {
    let arrive!: (p: PasteParts<"code" | "address">) => void;
    await sources(() => new Promise((done) => (arrive = done)));
    expect(trigger().getAttribute("aria-busy")).toBeNull();
    await act(async () => trigger().click());
    expect(trigger().getAttribute("aria-busy")).toBe("true");
    // Only the pressed button is busy.
    expect(trigger("Paste HTML").getAttribute("aria-busy")).toBeNull();
    expect(open()).toBeNull();
    await act(async () => arrive(parts));
    await settle();
    expect(trigger().getAttribute("aria-busy")).toBeNull();
    expect(open()!.textContent).toContain("The hint.");
    // Closed and opened again: the part is here, so the button is never busy, and the text typed is still there.
    await type("https://kept.example/");
    await close();
    expect(open()).toBeNull();
    await act(async () => trigger().click());
    await settle();
    expect(trigger().getAttribute("aria-busy")).toBeNull();
    expect(field().value).toBe("https://kept.example/");
  });

  it("drops the busy look when the part does not arrive, and asks for it again at the next press", async () => {
    const load = vi.fn<() => Promise<PasteParts<"code" | "address">>>().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(parts);
    await sources(load);
    await act(async () => trigger().click());
    await settle();
    expect(trigger().getAttribute("aria-busy")).toBeNull();
    expect(open()).toBeNull();
    await act(async () => trigger().click());
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
    expect(open()).not.toBeNull();
  });

  it("hands a dialog's file to the flow with the button that opened it, and whether to run", async () => {
    await sources(async () => parts);
    await act(async () => trigger().click());
    await settle();
    await type("https://a.example/");
    await act(async () => button("Convert to PDF", host).click());
    expect(onFile).toHaveBeenCalledTimes(1);
    expect(onFile.mock.calls[0].slice(1)).toEqual([trigger(), true]);
  });

  it("an address pasted on the page opens the address dialog with it in, the cursor at its end, and hands nothing over", async () => {
    const load = vi.fn(async () => parts);
    await sources(load);
    await paste("https://pasted.example/pricing");
    expect(load).toHaveBeenCalledTimes(1);
    expect(open()!.textContent).toContain("The hint.");
    expect(field().value).toBe("https://pasted.example/pricing");
    expect(document.activeElement).toBe(field());
    expect([field().selectionStart, field().selectionEnd]).toEqual([30, 30]);
    expect(onFile).not.toHaveBeenCalled();
    // From there it is the dialog as the button opens it.
    await key(field(), { key: "Enter" });
    expect(onFile.mock.calls[0][2]).toBe(true);
  });

  it("code pasted on the page opens Paste HTML with it in; a second paste replaces the first", async () => {
    await sources(async () => parts);
    await paste("<p>one</p>");
    expect(open()!.textContent).toContain("The code hint.");
    expect(open()!.querySelector("textarea")!.value).toBe("<p>one</p>");
    await close();
    await paste("<p>two</p>");
    expect(open()!.querySelector("textarea")!.value).toBe("<p>two</p>");
  });

  it("other text opens nothing; a paste in a field is the field's own; pasted files are the flow's", async () => {
    await sources(async () => parts);
    await paste("hello there");
    expect(open()).toBeNull();
    const input = document.createElement("input");
    const area = document.createElement("textarea");
    document.body.append(input, area);
    for (const target of [input, area]) {
      await paste("https://a.example/", target);
      expect(open()).toBeNull();
    }
    await paste("https://a.example/", document.body, [new File(["x"], "a.html")]);
    expect(open()).toBeNull();
    // With a dialog open, a paste in its field is typed there and opens nothing else.
    await paste("https://a.example/");
    const first = open()!;
    await paste("<p>x</p>", field());
    expect(open()).toBe(first);
    expect(host.querySelectorAll("dialog[open]")).toHaveLength(1);
  });

  it("stops listening when the buttons leave the page (a file is in)", async () => {
    const load = vi.fn(async () => parts);
    await sources(load);
    act(() => root.render(null));
    await paste("https://a.example/");
    expect(load).not.toHaveBeenCalled();
  });
});
