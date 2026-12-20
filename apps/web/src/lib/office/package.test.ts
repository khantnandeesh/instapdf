import { strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { esc, findAll, OfficePackage, parseXml, readPackage, REL } from "./package";

describe("office package (spec f14-pdf-to-office.md §0; AC-1904)", () => {
  it("escapes markup and drops what XML cannot carry, keeping astral characters (AC-1904)", () => {
    expect(esc(`a & b < c > "d"`)).toBe("a &amp; b &lt; c &gt; &quot;d&quot;");
    expect(esc("x\u0000\u0001\u000by￾z")).toBe("xyz");
    expect(esc("tab\there")).toBe("tab\there");
    expect(esc("\u{1F600} \u{20BB7}")).toBe("\u{1F600} \u{20BB7}");
    // Half of a surrogate pair is not a character.
    expect(esc("a\ud83db")).toBe("ab");
    expect(esc("a\ude00b")).toBe("ab");
  });

  it("writes content types first, relationships beside their part, and media once per key (AC-1904)", () => {
    const pkg = new OfficePackage();
    pkg.addXml("word/document.xml", "<w:document xmlns:w=\"x\"/>", "application/x-main");
    pkg.relate("", REL.officeDocument, "word/document.xml");
    const a = pkg.addMedia("word/media/", "k1", new Uint8Array([1, 2, 3]), "image/png");
    const b = pkg.addMedia("word/media/", "k1", new Uint8Array([9]), "image/png");
    const c = pkg.addMedia("word/media/", "k2", new Uint8Array([0xff, 0xd8]), "image/jpeg");
    expect(a).toBe(b);
    expect(c).toBe("word/media/image2.jpeg");
    const id = pkg.relate("word/document.xml", REL.image, "media/image1.png");
    expect(pkg.relate("word/document.xml", REL.image, "media/image1.png")).toBe(id);
    const link = pkg.relate("word/document.xml", REL.hyperlink, "https://example.org/?a=1&b=2", true);
    const bytes = pkg.toBytes();
    const parts = readPackage(bytes);
    expect(Object.keys(parts)[0]).toBe("[Content_Types].xml");
    expect([...parts["word/media/image1.png"]]).toEqual([1, 2, 3]);
    const types = parseXml(strFromU8(parts["[Content_Types].xml"]));
    expect(findAll(types, "Override").map((o) => o.attrs.PartName)).toEqual(["/word/document.xml"]);
    expect(findAll(types, "Default").map((o) => o.attrs.Extension).sort()).toEqual(["jpeg", "png", "rels", "xml"]);
    const rels = findAll(parseXml(strFromU8(parts["word/_rels/document.xml.rels"])), "Relationship");
    expect(rels.find((r) => r.attrs.Id === link)?.attrs).toMatchObject({ Target: "https://example.org/?a=1&b=2", TargetMode: "External" });
    expect(findAll(parseXml(strFromU8(parts["_rels/.rels"])), "Relationship")[0].attrs.Target).toBe("word/document.xml");
    // The same input gives the same bytes: no clock in the file.
    const again = new OfficePackage();
    again.addXml("a.xml", "<a/>");
    const once = new OfficePackage();
    once.addXml("a.xml", "<a/>");
    expect([...again.toBytes()]).toEqual([...once.toBytes()]);
  });

  it("reads well-formed XML and refuses the rest (AC-1904, AC-1911)", () => {
    const tree = parseXml(`<?xml version="1.0"?><a x="1 &amp; 2"><b>t &lt; u &#x1F600;</b><c/></a>`);
    expect(tree.attrs.x).toBe("1 & 2");
    expect(findAll(tree, "b")[0].children).toEqual(["t < u \u{1F600}"]);
    for (const bad of ["<a><b></a>", "<a>", "<a></a><b/>", "<a x=1/>", '<a x="1" x="2"/>', "<a>&nope;</a>", "<a>a & b</a>", "<a>\u0001</a>", "text", '<a x="<"/>', "<a>&#1;</a>", "<1a/>"]) {
      expect(() => parseXml(bad), bad).toThrow();
    }
  });
});
