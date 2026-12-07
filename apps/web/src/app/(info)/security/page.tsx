/*
 * Security (F21). Our own words. Header values are quoted from src/lib/security/csp.ts and the
 * encryption facts from the Protect tool; a change to either is a prompt to re-read this page.
 */
import type { Metadata } from "next";
import { Code, Fill, LegalPage, List, Section, Summary, TextLink } from "@/components/legal/Legal";
import { legalFacts as f } from "@/components/legal/facts";
import { listed, liveServerTools } from "@/components/legal/server-tools";
import { pageMetadata } from "@/lib/seo/metadata";
import { serverToolSpec } from "@/lib/server-tools/job-tools";

export const metadata: Metadata = pageMetadata({
  path: "/security",
  title: "Security: How BerryPDF Keeps Files Private",
  description: "How BerryPDF keeps your PDFs safe: files are processed on your device, a strict browser policy blocks uploads, and passwords never leave it.",
});

export default function SecurityPage() {
  // The server tool that also takes a web address (f14-html-to-pdf §3; the job API's own mark), named only while it is live.
  const addressTool = liveServerTools().find((t) => serverToolSpec(t.slug)?.address);
  return (
    <LegalPage
      title="Security"
      updated={false}
      intro={
        <p>
          The safest file is one we never receive. Nearly all of BerryPDF&apos;s tools run in your browser, so your PDFs, the passwords you type and the files you download all stay on
          your device. This page explains how that is enforced and what else protects you.
        </p>
      }
    >
      <Summary>
        <li>Browser tools process files on your device and never upload them.</li>
        <li>Your browser blocks any attempt by a tool page to send data elsewhere.</li>
        <li>The few tools that need a server say so first and delete your files within {f.serverFileHours} hours.</li>
        <li>No accounts, cookies, analytics, ads or third-party scripts.</li>
      </Summary>

      <Section id="device" title="Files stay on your device">
        <p>
          On a browser tool, when you add a PDF, your browser reads it into memory, the tool changes it there, and the result is saved straight to your device. There is no upload step,
          no server copy and no link to a stored file that could be shared by mistake.
        </p>
      </Section>

      <Section id="policy" title="A policy your browser enforces">
        <p>
          Every tool page is sent with a Content Security Policy. Your browser obeys it, not us, and on browser tools it allows network connections only to our own site (
          <Code>{"connect-src 'self'"}</Code>). Scripts, images and frames can only load from our site too (<Code>{"default-src 'self'"}</Code>), and forms can only
          post back to it (<Code>{"form-action 'self'"}</Code>). Our pages contain no code that sends your files anywhere, and this policy would stop it if they did.
        </p>
        <p>
          You can check this yourself in a minute: the <TextLink href="/privacy#files">privacy page</TextLink> has the steps.
        </p>
        <p>Tool pages also carry these headers:</p>
        <List>
          <li>
            <Code>X-Frame-Options: DENY</Code>, so no other site can show our pages in a frame and trick you into clicking.
          </li>
          <li>
            <Code>Cross-Origin-Opener-Policy: same-origin</Code>, which keeps tool pages apart from windows opened by other sites.
          </li>
          <li>
            <Code>Permissions-Policy</Code>, which turns off the microphone, location and payment features we never use. The camera is allowed for this site only, so you can photograph a signature in Fill &amp; sign and Edit PDF: your browser asks you first, and the photo stays on your device.
          </li>
          <li>
            <Code>Referrer-Policy: strict-origin-when-cross-origin</Code> and <Code>X-Content-Type-Options: nosniff</Code>.
          </li>
        </List>
      </Section>

      <Section id="passwords" title="Passwords and encryption">
        <p>
          <TextLink href="/protect-pdf">Protect PDF</TextLink> encrypts files with AES-256, the strongest encryption in the PDF standard, inside your browser.{" "}
          <TextLink href="/unlock-pdf">Unlock PDF</TextLink> removes a password only after you type it. In both, the password is used on your device and is never sent
          or stored. If you forget a password, we can&apos;t recover it, because we never had it.
        </p>
      </Section>

      <Section id="tracking" title="Nothing that follows you">
        <p>
          There are no accounts, no cookies, no analytics and no ads, and the pages load no scripts from other companies. What BerryPDF remembers, such as the tools
          you used recently, stays in your own browser and you can clear it. The <TextLink href="/cookies">cookies page</TextLink> has the details.
        </p>
      </Section>

      <Section id="server" title="Tools that need a server">
        <p>
          A few jobs, such as Office conversions, can&apos;t be done well in a browser. Today: {listed(liveServerTools().map((t) => t.name))}. The page says so
          before you add a file. The file travels over an encrypted connection straight to private storage that only our own services can read. The converter is a
          private service that only our own services may call. It never runs macros and is set not to fetch what a document links to.{" "}
          {addressTool && (
            <>
              {addressTool.name} can also load a public web address you give it. A separate service does that: it has no access to anyone&apos;s files and can reach
              only public addresses.{" "}
            </>
          )}
          Your upload is deleted when the
          result is ready, the result within {f.serverFileHours} hours, and both at once if you cancel. That page&apos;s policy allows one more connection, to the
          upload storage only. The <TextLink href="/privacy#server-tools">privacy policy</TextLink> has the details.
        </p>
      </Section>

      <Section id="report" title="Report a security issue">
        <p>
          If you find a weakness, please email <Fill>security contact email</Fill> with the steps to reproduce it. Please don&apos;t test against other people&apos;s
          files or try to disrupt the service.
        </p>
      </Section>
    </LegalPage>
  );
}
