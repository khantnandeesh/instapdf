import { describe, expect, it } from "vitest";
import { ADDRESS_WORDS } from "@/lib/net/public-address";
import { addressFile, addressIn, isAddressFile } from "./address-file";

describe("a web address as a file (f14-html-to-pdf §3.5)", () => {
  it("a public address becomes a text/uri-list file named after the site, holding the address as it will be sent", async () => {
    const file = addressFile("  https://www.example.com/docs/pricing?x=1 ", "berrypdf.test");
    expect(file).toBeInstanceOf(File);
    const made = file as File;
    expect([made.name, made.type]).toEqual(["example.com-pricing.url", "text/uri-list"]);
    expect(await made.text()).toBe("https://www.example.com/docs/pricing?x=1");
    expect(isAddressFile(made)).toBe(true);
    expect(await addressIn(made)).toBe("https://www.example.com/docs/pricing?x=1");
  });

  it("an address typed without a scheme gets https://", async () => {
    const made = addressFile("example.com", "berrypdf.test") as File;
    expect(made.name).toBe("example.com.url");
    expect(await made.text()).toBe("https://example.com/");
  });

  it("text that makes no file comes back as the address check's own words", () => {
    expect(addressFile("", "berrypdf.test")).toBe(ADDRESS_WORDS.empty);
    expect(addressFile("   ", "berrypdf.test")).toBe(ADDRESS_WORDS.empty);
    expect(addressFile("not an address", "berrypdf.test")).toBe(ADDRESS_WORDS.invalid);
    expect(addressFile("javascript:alert(1)", "berrypdf.test")).toBe(ADDRESS_WORDS.invalid);
    expect(addressFile("http://127.0.0.1/", "berrypdf.test")).toBe(ADDRESS_WORDS.refused);
    expect(addressFile("http://169.254.169.254/latest", "berrypdf.test")).toBe(ADDRESS_WORDS.refused);
  });

  it("this site's own host is refused in the dialog, as the server refuses it", () => {
    expect(addressFile("https://berrypdf.test/html-to-pdf", "berrypdf.test")).toBe(ADDRESS_WORDS.refused);
    expect(addressFile("https://www.berrypdf.test/", "berrypdf.test")).toBe(ADDRESS_WORDS.refused);
    expect(addressFile("https://berrypdf.test/html-to-pdf", "")).toBeInstanceOf(File);
  });

  it("knows an address file by its type, or by its name (an internet shortcut dropped from a desktop)", async () => {
    expect(isAddressFile({ name: "site.url", type: "" })).toBe(true);
    expect(isAddressFile({ name: "SITE.URL" })).toBe(true);
    expect(isAddressFile({ name: "anything", type: "text/uri-list" })).toBe(true);
    expect(isAddressFile({ name: "page.html", type: "text/html" })).toBe(false);
    expect(isAddressFile({ name: "url.html", type: "" })).toBe(false);
    // A shortcut's own format: the address is its URL line. The job API checks whatever is read.
    expect(await addressIn(new Blob(["[InternetShortcut]\r\nURL=https://example.com/a\r\nIconIndex=0\r\n"]))).toBe("https://example.com/a");
    expect(await addressIn(new Blob(["https://example.com/b\n"]))).toBe("https://example.com/b");
  });
});
