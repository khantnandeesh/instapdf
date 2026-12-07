/** HTML to PDF's sources (f14-html-to-pdf §3.4, §3.5, §4.3, §4.4): the dialogs' words, the file an address becomes, and what the file chooser lists. */
import { describe, expect, it, vi } from "vitest";

// The tool's module is read for its accept list only: the flow and its parts are not under test here.
vi.mock("./ServerConvertTool", () => ({ ServerConvertTool: () => null }));

import { addressPrivacy } from "@/components/legal/facts";
import { acceptAttribute, hasAcceptedType } from "@/lib/pdf/validation";
import { ADDRESS_WORDS } from "@/lib/net/public-address";
import { flowTool } from "@/tools/registry";
import { htmlToPdfTool } from "./HtmlToPdfTool";
import { sources } from "./html-sources";

describe("HTML to PDF: a web address as a file in the flow", () => {
  it("the file chooser lists .html and .htm only: `.url` is no ending the tool takes (AC-1897)", () => {
    expect(htmlToPdfTool).toBe(flowTool("html-to-pdf"));
    expect(htmlToPdfTool.flow.accept.extensions).toEqual([".html", ".htm"]);
    expect(acceptAttribute(htmlToPdfTool.flow.accept).split(",").filter((part) => part.startsWith("."))).toEqual([".html", ".htm"]);
    // A shortcut from a desktop, and a file with the address type: a wrong type on the ordinary path.
    for (const other of [new File(["[InternetShortcut]\r\nURL=https://example.com/a\r\n"], "site.url"), new File(["https://example.com/a"], "site.url", { type: "text/uri-list" }), new File(["https://example.com/a"], "site", { type: "text/uri-list" })])
      expect(hasAcceptedType(other, htmlToPdfTool.flow.accept), other.name).toBe(false);
  });

  it("both dialogs have the same footer: the quiet button adds, the filled one is the tool's own action (AC-1896)", () => {
    expect([sources.address.confirm, sources.address.convert]).toEqual(["Add address", "Convert to PDF"]);
    expect([sources.code.confirm, sources.code.convert]).toEqual(["Add HTML", "Convert to PDF"]);
    expect(sources.address.convert).toBe(htmlToPdfTool.flow.actionLabel);
  });

  it("the address dialog says where the page is loaded from, and the one privacy sentence word for word (AC-1899)", () => {
    const { address } = sources;
    expect(address.hint).toBe("Our server loads the page, so it must be public. Pages behind a sign-in won't work.");
    expect(address.privacy).toBe(addressPrivacy);
    expect(address.change).toBe("Change address");
  });

  it("the dialog makes the file, or says why not in the address check's words; only its own file is an address again", () => {
    const { address } = sources;
    const made = address.make("example.com/a") as File;
    // Named as the PDF will be: no ending (spec §4.4).
    expect(made.name).toBe("example.com-a");
    expect(address.textOf!({ source: made })).toBe("https://example.com/a");
    expect(address.textOf!({ source: new File(["[InternetShortcut]\r\nURL=https://example.com/a\r\n"], "a.url") })).toBeUndefined();
    expect(address.make("")).toBe(ADDRESS_WORDS.empty);
    expect(address.make("nope")).toBe(ADDRESS_WORDS.invalid);
    expect(address.make("http://10.0.0.1/")).toBe(ADDRESS_WORDS.refused);
  });

  it("an address is shown as one: Web address in the size's place, the Web badge, and nothing uploaded (AC-1897, AC-1898)", () => {
    expect(sources.address.tile).toEqual({ meta: "Web address", badge: "Web", unsent: true });
    // Pasted code is a file like a picked one: its name, its size, Replace file.
    expect(sources.code.tile).toBeUndefined();
    expect(sources.code.change).toBeUndefined();
  });

  it("text pasted on the page goes to the source that takes it: an address, code that starts with a tag, or neither (AC-1896)", () => {
    const { address, code } = sources;
    for (const text of ["https://example.com/pricing", "example.com/docs", "  https://example.com  "]) expect([address.takes!(text), code.takes!(text)], text).toEqual([true, false]);
    for (const text of ["<!doctype html><p>x</p>", "  <p>Hello</p>", "<"]) expect([address.takes!(text), code.takes!(text)], text).toEqual([false, true]);
    for (const text of ["hello there", "", "http://10.0.0.1/", "javascript:alert(1)", "p { color: red }"]) expect([address.takes!(text), code.takes!(text)], text).toEqual([false, false]);
  });
});
