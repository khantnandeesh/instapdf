/** The words about a web address (f14-html-to-pdf §4.4, AC-1899): one privacy sentence, said word for word wherever it is said, and a guide that names what is new. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { addressPrivacy, legalFacts, pagesLoadFrom } from "@/components/legal/facts";
import { faqLd } from "@/lib/seo/jsonld";
import { seoContent } from "@/tools/seo";
import { sources } from "./html-sources";

const guide = seoContent["html-to-pdf"];
const everything = [guide.lead, ...guide.features.flatMap((f) => [f.title, f.text]), ...guide.steps.flatMap((s) => [s.name, s.text]), ...guide.faq.flatMap((f) => [f.q, f.a])].join(" ");
const privacyPage = readFileSync(new URL("../../app/(info)/privacy/page.tsx", import.meta.url), "utf8");

describe("the one privacy sentence for a web address", () => {
  it("is the spec's, with the hours from the site's own setting", () => {
    expect(legalFacts.serverFileHours).toBe(2);
    expect(addressPrivacy).toBe("The address is sent to our server when you select Convert to PDF and deleted when the task ends; the PDF and its name are deleted within 2 hours, or at once if you cancel.");
  });

  it("is the dialog's privacy line, in an FAQ answer (the visible text and the JSON-LD) and on /privacy, word for word", () => {
    expect(sources.address.privacy).toBe(addressPrivacy);
    expect(guide.faq.filter((f) => f.a.includes(addressPrivacy))).toHaveLength(1);
    expect(JSON.stringify(faqLd(guide))).toContain(addressPrivacy);
    // The page prints the constant itself, not a copy of its words.
    expect(privacyPage).toContain("{addressPrivacy}");
    expect(privacyPage).toMatch(/import \{[^}]*\baddressPrivacy\b[^}]*\} from "@\/components\/legal\/facts"/);
  });

  it("is the only statement of how long: no sentence about an address says a day or two, or gives another time", () => {
    const about = (text: string) => text.split(/(?<=[.?!])\s+/).filter((sentence) => /web address|web page|\bthe address\b/i.test(sentence));
    // /privacy: the paragraph on HTML to PDF's web addresses.
    const paragraph = privacyPage.split("<p>").find((p) => p.includes('href="/html-to-pdf"'))!.split("</p>")[0].replace(/\s+/g, " ");
    expect(paragraph).toContain("{addressPrivacy}");
    for (const sentence of [...about(everything), ...about(paragraph)]) {
      expect(sentence, sentence).not.toMatch(/a day or two/i);
      if (!addressPrivacy.includes(sentence) && !sentence.includes("{addressPrivacy}")) expect(sentence, sentence).not.toMatch(/\bdeleted\b|\bhours?\b/i);
    }
  });

  it("says what goes with the request: nothing about the browser but the language chosen", () => {
    expect(everything).toContain("nothing about your browser goes with the request except the language chosen in Options, English unless you change it");
  });
});

describe("the guide and FAQ name what is new (section 4.4)", () => {
  it.each(["A2", "Auto", "50 mm or 2 in", "Screen width", "Phone 390", "320 to 3840 px", "Language", "Skip common cookie notices", "Address and date"])("names %s", (words) => expect(everything).toContain(words));

  it("says what skipping notices cannot catch, and the way out for an empty page", () => {
    const answer = guide.faq.find((f) => /cookie notice/i.test(f.q))!.a;
    expect(answer).toMatch(/cannot catch a notice that a site serves from its own address/);
    expect(answer).toMatch(/not on our list/);
    expect(answer).toMatch(/press no button for you and accept nothing/);
    expect(answer).toMatch(/switch the option off in Options and convert again/);
    expect(everything).not.toMatch(/\b(hide|hides|remove|removes) (the |common )?cookie/i);
  });

  it("says where pages load from, from the one constant, and whose day the date is", () => {
    expect(pagesLoadFrom).toBe("Pages load from our server in the United States.");
    expect(legalFacts.region).toContain("United States");
    expect(everything).toContain(pagesLoadFrom);
    expect(everything).toMatch(/The date is your own calendar day/);
  });
});
