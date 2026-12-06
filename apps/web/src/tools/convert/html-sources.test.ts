/** HTML to PDF's sources (f14-html-to-pdf §3.4, §3.5): the address dialog's words, and the ending the tool takes for the dialog's own file. */
import { describe, expect, it, vi } from "vitest";

// The tool's module is read for its accept list only: the flow and its parts are not under test here.
vi.mock("./ServerConvertTool", () => ({ ServerConvertTool: () => null }));

import { addressFile } from "@/lib/jobs/address-file";
import { ADDRESS_FILE_EXTENSION, ADDRESS_WORDS } from "@/lib/net/public-address";
import { flowTool } from "@/tools/registry";
import { htmlToPdfTool } from "./HtmlToPdfTool";
import { sources } from "./html-sources";

describe("HTML to PDF: a web address as a file in the flow", () => {
  it("the tool's accept list holds the ending of the file an address becomes, beside the registry's own", () => {
    // The tool writes the ending out (the constant is in the dialog's lazy part, not the page's first load): this holds the two together.
    expect(htmlToPdfTool.flow.accept.extensions).toContain(ADDRESS_FILE_EXTENSION);
    expect(htmlToPdfTool.flow.accept.extensions).toEqual([...flowTool("html-to-pdf").flow.accept.extensions, ADDRESS_FILE_EXTENSION]);
    expect((addressFile("https://example.com/a", "berrypdf.test") as File).name.endsWith(ADDRESS_FILE_EXTENSION)).toBe(true);
    // What the server takes as an upload is the registry's list, without it.
    expect(flowTool("html-to-pdf").flow.accept.extensions).not.toContain(ADDRESS_FILE_EXTENSION);
  });

  it("the address dialog says where the page is loaded from and when the address is sent and deleted, in two short lines", () => {
    const { address } = sources;
    expect(address.hint).toBe("Our server loads the page, so it must be public. Pages behind a sign-in won't work.");
    expect(address.privacy).toBe("The address is sent when you select Convert to PDF and deleted when your PDF is ready.");
    // The time a result is kept is the site's setting, said where it is read from, not written into the dialog.
    expect(`${address.hint} ${address.privacy}`).not.toMatch(/\d+ hours?/);
    expect(address.change).toBe("Change address");
  });

  it("the dialog makes the file, or says why not in the address check's words; only its own file is an address again", async () => {
    const { address } = sources;
    const made = address.make("example.com/a") as File;
    expect(made.name).toBe("example.com-a.url");
    expect(await address.textOf!({ source: made })).toBe("https://example.com/a");
    expect(address.textOf!({ source: new File(["[InternetShortcut]\r\nURL=https://example.com/a\r\n"], "a.url") })).toBeUndefined();
    expect(address.make("")).toBe(ADDRESS_WORDS.empty);
    expect(address.make("nope")).toBe(ADDRESS_WORDS.invalid);
    expect(address.make("http://10.0.0.1/")).toBe(ADDRESS_WORDS.refused);
  });
});
