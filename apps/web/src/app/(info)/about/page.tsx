/*
 * About (F21). Our own words. Every statement is about how the product works today; keep it true
 * when that changes (server tools, accounts or paid extras would each need an edit here).
 */
import type { Metadata } from "next";
import { Contact, LegalPage, List, Section, TextLink } from "@/components/legal/Legal";
import { ToolLink } from "@/components/site/ToolLink";
import { pageMetadata } from "@/lib/seo/metadata";
import { listed, liveServerTools } from "@/components/legal/server-tools";
import { isUsable, popularTools, tools } from "@/tools/registry";

export const metadata: Metadata = pageMetadata({
  path: "/about",
  title: "About BerryPDF: Free PDF Tools in Your Browser",
  description: "BerryPDF is a free set of online PDF tools that work in your browser. No sign-up, no watermark and no ads, and your files stay on your device.",
});

export default function AboutPage() {
  const usable = tools.filter(isUsable);
  const popular = popularTools().filter(isUsable).slice(0, 6);
  return (
    <LegalPage
      title="About BerryPDF"
      updated={false}
      intro={
        <p>
          BerryPDF is a free set of online PDF tools. You can merge, split, compress, convert, protect and number PDF files from any computer or phone, with nothing to
          install and no account to create. There are {usable.length} tools today, and the files you use them on stay on your own device.
        </p>
      }
    >
      <Section id="how" title="Your browser does the work">
        <p>
          Most online PDF services send your file to their servers, process it there and send it back. BerryPDF works the other way round. When you open a tool, your
          browser downloads the PDF engine along with the page, and the work happens on your computer or phone. On these tools the file you add is never uploaded,
          so there is no copy of it on our side to keep, share or lose.
        </p>
        <p>
          This is not only a promise. Each tool page tells your browser to refuse connections to anywhere but our own site, and the{" "}
          <TextLink href="/privacy#files">privacy page</TextLink> shows how to check that in a minute with the browser&apos;s own tools. The{" "}
          <TextLink href="/security">security page</TextLink> lists the other protections.
        </p>
      </Section>

      <Section id="free" title="Free, without the usual catches">
        <List>
          <li>No sign-up and no email address needed.</li>
          <li>No watermark on your files and no ads on the page.</li>
          <li>No daily task count on browser tools. Each task can take up to 100 MB per file and 1,000 pages in total on most tools.</li>
          <li>The same tools on phones, tablets and computers, in any current browser.</li>
        </List>
      </Section>

      <Section id="tools" title="What you can do">
        <p>
          The most used tools are{" "}
          {popular.map((t, i) => (
            <span key={t.slug}>
              <ToolLink tool={t} prefetch={false}>
                {t.flow?.title ?? t.name}
              </ToolLink>
              {i < popular.length - 2 ? ", " : i === popular.length - 2 ? " and " : ""}
            </span>
          ))}
          . The rest cover page layout, stamps and numbering, document details, scans and conversions. You can find all of them on the{" "}
          <TextLink href="/#tools">home page</TextLink>.
        </p>
        <p>
          A few jobs can&apos;t be done well in a browser. For those ({listed(liveServerTools().map((t) => t.name))}) we use a server: the page says clearly that the file is uploaded
          before you add one, and the file is deleted within two hours. More tools like it are being built.
        </p>
      </Section>

      <Section id="open-source" title="Built on open source">
        <p>
          BerryPDF stands on open-source work: PDF.js to show pages, pdf-lib to write files, Tesseract to read text in scans and our own engine for editing text.
          Every library, font and icon set we use, with its license, is on the <TextLink href="/licenses">open-source licenses</TextLink> page.
        </p>
      </Section>

      <Section id="contact" title="Contact">
        <Contact />
      </Section>
    </LegalPage>
  );
}
