import { describe, expect, it } from "vitest";
import { ADDRESS_FILE_EXTENSION, ADDRESS_FILE_TYPE, ADDRESS_WORDS, addressResultName, checkPublicAddress, hostList, MAX_ADDRESS_LENGTH } from "./public-address";

const check = (text: string) => checkPublicAddress(text, { ownHosts: ["berrypdf.test"], blockedHosts: ["leave-us-alone.example", "shop.example.org"] });
/** "ok", or the reason the text is turned away. */
const verdict = (text: string) => {
  const r = check(text);
  return r.ok ? "ok" : r.reason;
};

describe("the address check (f14-html-to-pdf §3.1, §3.5, AC-1867): one function for the dialog and the job API", () => {
  it("a public http or https address passes, in its parsed form, with its host and the result's name", () => {
    expect(check("https://www.example.com/docs/pricing?x=1")).toEqual({ ok: true, address: "https://www.example.com/docs/pricing?x=1", host: "www.example.com", name: "example.com-pricing" });
    expect(check("http://example.com")).toEqual({ ok: true, address: "http://example.com/", host: "example.com", name: "example.com" });
    // Upper case, a closing dot, white space around it and a fragment are all still that address.
    expect(check("  HTTPS://Example.COM./a#part \n")).toMatchObject({ ok: true, address: "https://example.com./a#part", host: "example.com", name: "example.com-a" });
    // A public number is an address too.
    expect(check("http://93.184.216.34/")).toMatchObject({ ok: true, host: "93.184.216.34" });
    // A name in another script is sent as the parser spells it.
    expect(check("https://münchen.example/straße")).toMatchObject({ ok: true, host: "xn--mnchen-3ya.example", name: "xn--mnchen-3ya.example-straße" });
  });

  it("an address typed without a scheme gets https://, never http://", () => {
    expect(check("example.com")).toMatchObject({ ok: true, address: "https://example.com/" });
    expect(check("www.example.com/a/b.html?q=1")).toMatchObject({ ok: true, address: "https://www.example.com/a/b.html?q=1", name: "example.com-b" });
    // A host with the scheme's own port is still a host, not a scheme.
    expect(check("example.com:443/page")).toMatchObject({ ok: true, address: "https://example.com/page" });
  });

  it("the scheme's own port is the only one: 80 for http, 443 for https", () => {
    expect(verdict("http://example.com:80/")).toBe("ok");
    expect(verdict("https://example.com:443/")).toBe("ok");
    for (const text of ["http://example.com:8080/", "https://example.com:8443/", "http://example.com:443/", "https://example.com:80/", "example.com:3000", "http://example.com:22/"]) expect(verdict(text), text).toBe("refused");
  });

  it("an empty field has its own words", () => {
    for (const text of ["", "   ", "\n\t"]) expect(check(text), JSON.stringify(text)).toEqual({ ok: false, reason: "empty", message: ADDRESS_WORDS.empty });
  });

  it("every other scheme, and text that is no address, is not an address", () => {
    const not = [
      "file:///etc/passwd",
      "file://localhost/etc/passwd",
      "data:text/html,<p>x</p>",
      "blob:https://example.com/0b0e2d4c",
      "ftp://example.com/a",
      "chrome://settings",
      "view-source:https://example.com",
      "javascript:alert(1)",
      "about:blank",
      "mailto:someone@example.com",
      "ws://example.com/",
      "gopher://example.com/",
      "not an address",
      "https://exa mple.com/",
      "https://example.com/a b",
      "https://",
      "http:///",
      "example",
      "https://example/",
      "1.2.3.4.5",
    ];
    for (const text of not) expect(check(text), text).toEqual({ ok: false, reason: "invalid", message: ADDRESS_WORDS.invalid });
  });

  it("a user name or a password in the address is refused", () => {
    for (const text of ["https://user@example.com/", "https://user:secret@example.com/", "http://:secret@example.com/"]) expect(verdict(text), text).toBe("refused");
    // What looks like a public host before the @ is a user name: the host is what follows.
    expect(verdict("https://example.com@127.0.0.1/")).toBe("refused");
    expect(check("https://example.com\\@evil.example/")).toMatchObject({ ok: true, host: "example.com" });
  });

  it("more than 2,048 characters is refused, typed or as parsed", () => {
    const base = "https://example.com/";
    expect(verdict(base + "a".repeat(MAX_ADDRESS_LENGTH - base.length))).toBe("ok");
    expect(verdict(base + "a".repeat(MAX_ADDRESS_LENGTH - base.length + 1))).toBe("refused");
    // Short as typed, too long once the parser has escaped it.
    expect(verdict(base + "é".repeat(400))).toBe("refused");
  });

  it("an IPv6 literal is refused, whatever it holds", () => {
    for (const text of ["http://[::1]/", "https://[::ffff:127.0.0.1]/", "https://[2606:4700:4700::1111]/", "http://[fe80::1]/", "http://[fd00::1]/", "http://[::]/"]) expect(verdict(text), text).toBe("refused");
  });

  it("a literal in each refused range is refused, at both of the range's edges, and its neighbours pass", () => {
    const ranges: [first: string, last: string, before: string | null, after: string | null][] = [
      ["0.0.0.0", "0.255.255.255", null, "1.0.0.0"],
      ["10.0.0.0", "10.255.255.255", "9.255.255.255", "11.0.0.0"],
      ["100.64.0.0", "100.127.255.255", "100.63.255.255", "100.128.0.0"],
      ["127.0.0.0", "127.255.255.255", "126.255.255.255", "128.0.0.0"],
      ["169.254.0.0", "169.254.255.255", "169.253.255.255", "169.255.0.0"],
      ["172.16.0.0", "172.31.255.255", "172.15.255.255", "172.32.0.0"],
      ["192.0.0.0", "192.0.0.255", "191.255.255.255", "192.0.1.0"],
      ["192.0.2.0", "192.0.2.255", "192.0.1.255", "192.0.3.0"],
      ["192.88.99.0", "192.88.99.255", "192.88.98.255", "192.88.100.0"],
      ["192.168.0.0", "192.168.255.255", "192.167.255.255", "192.169.0.0"],
      ["198.18.0.0", "198.19.255.255", "198.17.255.255", "198.20.0.0"],
      ["198.51.100.0", "198.51.100.255", "198.51.99.255", "198.51.101.0"],
      ["203.0.113.0", "203.0.113.255", "203.0.112.255", "203.0.114.0"],
      ["224.0.0.0", "239.255.255.255", "223.255.255.255", null],
      ["240.0.0.0", "255.255.255.255", null, null],
    ];
    for (const [first, last, before, after] of ranges) {
      for (const inside of [first, last]) expect(verdict(`http://${inside}/`), inside).toBe("refused");
      for (const outside of [before, after]) if (outside) expect(verdict(`http://${outside}/`), outside).toBe("ok");
    }
    // The ones that matter most, by name.
    for (const text of ["http://127.0.0.1/", "http://169.254.169.254/computeMetadata/v1/", "http://10.0.0.1/", "http://192.168.1.1/", "http://0.0.0.0/"]) expect(verdict(text), text).toBe("refused");
  });

  it("the same literals under each odd spelling are refused: decimal, hex, octal, short, a closing dot, full-width digits", () => {
    const loopback = ["2130706433", "0x7f000001", "0x7f.0.0.1", "0177.0.0.1", "017700000001", "127.1", "127.0.1", "127.0.0.1.", "１２７.０.０.１", "127。0。0。1", "0x7F.1"];
    for (const host of loopback) expect(verdict(`http://${host}/`), host).toBe("refused");
    const metadata = ["2852039166", "0xa9fea9fe", "0251.0376.0251.0376", "169.254.43518", "169.254.169.254.", "１６９.２５４.１６９.２５４"];
    for (const host of metadata) expect(verdict(`http://${host}/`), host).toBe("refused");
    // Without a scheme too.
    for (const text of ["127.0.0.1", "2130706433", "0x7f.1/admin", "10.1"]) expect(verdict(text), text).toBe("refused");
  });

  it("localhost, .localhost, .local and .internal names are refused before anything is looked up", () => {
    for (const host of ["localhost", "LOCALHOST", "localhost.", "app.localhost", "printer.local", "metadata.google.internal", "db.corp.internal", "a.b.LOCAL."]) expect(verdict(`http://${host}/`), host).toBe("refused");
    // The endings are whole labels.
    for (const host of ["mylocal.example", "internal.example.com", "notlocalhost.example"]) expect(verdict(`https://${host}/`), host).toBe("ok");
  });

  it("a one-label name is no public address: the metadata server's short name among them", () => {
    for (const host of ["metadata", "intranet", "router"]) expect(check(`http://${host}/`).ok, host).toBe(false);
  });

  it("our own hosts and the hosts we were asked to leave alone are refused, with every name under them", () => {
    for (const text of ["https://berrypdf.test/html-to-pdf", "https://www.berrypdf.test/", "http://staging.eu.berrypdf.test/", "https://BerryPDF.test./", "https://leave-us-alone.example/a", "https://www.leave-us-alone.example/", "https://shop.example.org/"]) expect(verdict(text), text).toBe("refused");
    // A name that only ends in the same letters, and a blocked host's parent and siblings, are other sites.
    for (const text of ["https://notberrypdf.test/", "https://berrypdf.test.example.com/", "https://example.org/", "https://blog.example.org/"]) expect(verdict(text), text).toBe("ok");
    // A host given with a scheme, a port or a path is still that host; an empty one refuses nothing.
    expect(checkPublicAddress("https://example.com/", { ownHosts: ["https://example.com:3000/x"] }).ok).toBe(false);
    expect(checkPublicAddress("https://example.com/", { ownHosts: ["localhost:3000", ""], blockedHosts: [""] }).ok).toBe(true);
    expect(checkPublicAddress("https://berrypdf.test/").ok).toBe(true);
  });

  it("every refusal carries our words for its reason", () => {
    expect(check("http://127.0.0.1/")).toEqual({ ok: false, reason: "refused", message: ADDRESS_WORDS.refused });
    expect(ADDRESS_WORDS).toEqual({
      empty: "Type or paste a web address first.",
      invalid: "That isn't a web address. Try one like https://example.com/page.",
      refused: "Only public web pages can be converted, not private networks or this site.",
    });
  });
});

describe("the result's name (f14-html-to-pdf §3.1): from the address alone", () => {
  const name = (address: string) => addressResultName(new URL(address));

  it("is the host without www., then the last part of the path when there is one", () => {
    expect(name("https://www.example.com/docs/pricing?x=1")).toBe("example.com-pricing");
    expect(name("https://example.com/")).toBe("example.com");
    expect(name("https://example.com")).toBe("example.com");
    expect(name("https://blog.example.co.uk/2026/12/a-post/")).toBe("blog.example.co.uk-a-post");
    expect(name("https://example.com/?page=2#top")).toBe("example.com");
    expect(name("https://example.com/report.html")).toBe("example.com-report");
    expect(name("https://example.com/old/INDEX.HTM")).toBe("example.com-INDEX");
    expect(name("https://example.com/v1.2/notes.txt")).toBe("example.com-notes.txt");
    // A name in another script keeps the parser's spelling; an empty first label leaves no hidden file.
    expect(name("https://münchen.example/")).toBe("xn--mnchen-3ya.example");
    expect(name("https://.example.com/a")).toBe("example.com-a");
  });

  it("keeps letters, digits, dots and dashes only, and nothing that could leave the folder it is saved in", () => {
    expect(name("https://example.com/a%20b_c(1)")).toBe("example.com-a-b-c-1");
    expect(name("https://example.com/%2e%2e%2f%2e%2e%2fetc%2fpasswd")).toBe("example.com-etc-passwd");
    expect(name("https://example.com/a/..%5C..%5Cboot.ini")).toBe("example.com-boot.ini");
    expect(name("https://example.com/caf%C3%A9-men%C3%BC")).toBe("example.com-café-menü");
    expect(name("https://example.com/%E0%A4%A")).toBe("example.com-E0-A4-A");
    expect(name("https://example.com/<script>")).toBe("example.com-script");
    for (const made of [name("https://example.com/a%00b"), name("https://example.com/con:aux|nul")]) expect(made).toMatch(/^[\p{L}\p{N}\p{M}.-]+$/u);
  });

  it("is 80 characters at most, cut between characters, with no dash or dot left at the end", () => {
    const long = name(`https://example.com/${"a".repeat(200)}`);
    expect([...long]).toHaveLength(80);
    expect(long.startsWith("example.com-aaa")).toBe(true);
    expect(name(`https://example.com/${"a".repeat(67)}-${"b".repeat(50)}`)).toBe(`example.com-${"a".repeat(67)}`);
    expect([...name(`https://example.com/${encodeURIComponent("𝒳".repeat(200))}`)]).toHaveLength(80);
  });
});

describe("the file an address is to the flow, and the setting", () => {
  it("is a text/uri-list file whose name ends in .url", () => {
    expect([ADDRESS_FILE_TYPE, ADDRESS_FILE_EXTENSION]).toEqual(["text/uri-list", ".url"]);
  });

  it("a blocked host written in another script matches the address as the parser spells it, however either is typed", () => {
    // The checked host is always punycode (`xn--…`): the list's entry is put through the same parser.
    expect(hostList("bücher.example, 例え.jp")).toEqual(["xn--bcher-kva.example", "xn--r8jz45g.jp"]);
    for (const blockedHosts of [["bücher.example"], ["BÜCHER.example"], ["https://bücher.example/shop"], ["xn--bcher-kva.example"], hostList("bücher.example")]) {
      for (const address of ["https://bücher.example/", "https://xn--bcher-kva.example/a", "https://shop.bücher.example/"]) expect(checkPublicAddress(address, { blockedHosts }), `${blockedHosts} ${address}`).toMatchObject({ ok: false, reason: "refused" });
      expect(checkPublicAddress("https://bucher.example/", { blockedHosts }).ok).toBe(true);
    }
    // An entry the parser will not take as a host stays as typed: it blocks nothing new and breaks nothing.
    expect(hostList("not a host%, exa mple, [bad")).toEqual(["not", "a", "host%", "exa", "mple", "[bad"]);
    expect(checkPublicAddress("https://example.com/", { blockedHosts: ["host%", "[bad", "%%"] }).ok).toBe(true);
  });

  it("FETCH_BLOCKED_HOSTS is a list of hosts separated by commas or spaces", () => {
    expect(hostList(" Example.com, https://shop.example.org/x  news.example:443\n")).toEqual(["example.com", "shop.example.org", "news.example"]);
    expect(hostList(undefined)).toEqual([]);
    expect(hostList("")).toEqual([]);
  });
});
