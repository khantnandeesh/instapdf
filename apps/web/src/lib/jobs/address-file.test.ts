import { describe, expect, it } from "vitest";
import { ADDRESS_WORDS } from "@/lib/net/public-address";
import { addressFile, addressOf } from "./address-file";

describe("a web address as a file (f14-html-to-pdf §3.5)", () => {
  it("a public address becomes a text/uri-list file named after the site, holding the address as it will be sent", async () => {
    const file = addressFile("  https://www.example.com/docs/pricing?x=1 ", "berrypdf.test");
    expect(file).toBeInstanceOf(File);
    const made = file as File;
    expect([made.name, made.type]).toEqual(["example.com-pricing.url", "text/uri-list"]);
    expect(await made.text()).toBe("https://www.example.com/docs/pricing?x=1");
    expect(await addressOf({ source: made })).toBe("https://www.example.com/docs/pricing?x=1");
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

  it("only a file made here stands for an address: a picked or dropped file never does, whatever its name, type or text", async () => {
    const made = addressFile("https://example.com/a", "berrypdf.test") as File;
    expect(await addressOf({ source: made })).toBe("https://example.com/a");
    // An internet shortcut from a desktop, a file with our type, and a copy of our own file with the same name, type and text.
    for (const other of [
      new File(["[InternetShortcut]\r\nURL=https://example.com/a\r\n"], "site.url", { type: "" }),
      new File(["https://example.com/a"], "SITE.URL", { type: "text/uri-list" }),
      new File([made], made.name, { type: made.type }),
      new File(["<p>x</p>"], "page.html", { type: "text/html" }),
    ])
      expect(addressOf({ source: other }), other.name).toBeUndefined();
  });
});
