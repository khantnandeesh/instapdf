/*
 * Help (F21): the questions that apply to every tool, with links to the tool that solves each
 * problem. Our own words; limits come from the registry so they can't drift from the tools.
 */
import type { Metadata } from "next";
import { Contact, LegalPage, List, Section, Sub, TextLink } from "@/components/legal/Legal";
import { pageMetadata } from "@/lib/seo/metadata";
import { listed, liveServerTools, serverLimits } from "@/components/legal/server-tools";
import { flowTool } from "@/tools/registry";

export const metadata: Metadata = pageMetadata({
  path: "/help",
  title: "Help: Using BerryPDF's Free PDF Tools",
  description: "Help with BerryPDF's free PDF tools: file size limits, files that won't open, password-protected or scanned PDFs, phones and downloads.",
});

const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

export default function HelpPage() {
  const serverNames = listed(liveServerTools().map((t) => t.name));
  const rotate = flowTool("rotate-pdf").flow;
  const merge = flowTool("merge-pdf").flow;
  return (
    <LegalPage
      title="Help"
      updated={false}
      intro={
        <p>
          Answers to the questions that come up with every BerryPDF tool. For a question about one tool, open it and scroll below it: each tool page has its own steps
          and answers.
        </p>
      }
    >
      <Section id="start" title="Getting started">
        <p>
          Pick a tool on the <TextLink href="/#tools">home page</TextLink> or from All tools in the menu. Drop your files on the page or choose them from your device,
          set any options, then select the tool&apos;s main button. When it finishes, download the result. You can keep working on it with another tool from the same
          screen.
        </p>
      </Section>

      <Section id="limits" title="How big can my files be?">
        <p>
          Most tools take up to {rotate.maxFiles} files at a time, up to {mb(rotate.maxFileBytes)} each, with {mb(rotate.maxTotalBytes)} and{" "}
          {rotate.maxTotalPages.toLocaleString("en-US")} pages in total per task. <TextLink href="/merge-pdf">Merge PDF</TextLink> takes up to {merge.maxFiles} files.
          There is no limit on how many tasks you run in a day on tools that work in your browser. Tools that use our server ({serverNames}) take one
          file at a time, {serverLimits.perHour} tasks an hour and {serverLimits.perDay} a day.
        </p>
        <p>
          Because the work happens on your device, very large files need free memory. If a big file is slow or stops, close other tabs and apps, or split it first with{" "}
          <TextLink href="/split-pdf-by-size">Split PDF by size</TextLink>.
        </p>
      </Section>

      <Section id="wont-open" title="My PDF won't open">
        <div className="space-y-5">
          <Sub title="It asks for a password">
            <p>
              Type the password when the tool asks, and the tool opens the file on your device. To save a copy without the password, use{" "}
              <TextLink href="/unlock-pdf">Unlock PDF</TextLink>. We can&apos;t open a file whose password you don&apos;t know.
            </p>
          </Sub>
          <Sub title="It says the file is damaged">
            <p>
              Try <TextLink href="/repair-pdf">Repair PDF</TextLink>. It rebuilds the file&apos;s structure and recovers as many pages as it can, then you can use the
              repaired copy with any other tool.
            </p>
          </Sub>
          <Sub title="It is a scan and the text can't be selected">
            <p>
              A scanned page is a picture of text. <TextLink href="/ocr-pdf">OCR PDF</TextLink> reads the words and adds a text layer you can search and copy. If the
              pages are tilted, straighten them first with <TextLink href="/deskew-pdf">Deskew PDF</TextLink>.
            </p>
          </Sub>
        </div>
      </Section>

      <Section id="devices" title="Phones, tablets and browsers">
        <p>
          BerryPDF works in current versions of Chrome, Edge, Firefox and Safari, on computers, Android phones, iPhones and iPads. There is no app to install.
          JavaScript must be on, because the tools run in the page.
        </p>
        <List>
          <li>On iPhone and iPad, downloads go to the Downloads folder in the Files app.</li>
          <li>On Android, they go to the Downloads folder, and the browser shows a notice when each file is saved.</li>
          <li>If nothing downloads, look for a blocked-download notice in the address bar and allow downloads from this site.</li>
        </List>
      </Section>

      <Section id="privacy" title="Where do my files go?">
        <p>
          For almost every tool, nowhere: the file is processed on your device and nothing is uploaded. The exception is {serverNames}: the file is uploaded to our
          server, the page says so, and it is deleted within two hours. The <TextLink href="/privacy">privacy policy</TextLink> shows how to check this
          yourself, and the <TextLink href="/security">security page</TextLink> explains how it is enforced.
        </p>
      </Section>

      <Section id="contact" title="Still stuck?">
        <p>Write to us with the tool you used, your browser and what happened. Please don&apos;t attach private files.</p>
        <Contact />
      </Section>
    </LegalPage>
  );
}
