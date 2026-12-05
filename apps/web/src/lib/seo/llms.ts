/**
 * /llms.txt and /llms-full.txt (the llms.txt proposal, llmstxt.org): a plain Markdown map of the
 * site for AI assistants and answer engines, which quote facts they can read without running
 * JavaScript. Built from the same sources as the pages (registry, `toolSeo`, `seoContent`,
 * variants), so it can never say something the pages don't. Only indexable pages are listed.
 */
import { categories, isUsable, tools, type Tool } from "@/tools/registry";
import { seoContent, toolSeo } from "@/tools/seo";
import { liveVariants, variantTool } from "@/tools/variants";
import { SITE_DESCRIPTION } from "./jsonld";
import { listed, liveServerTools, serverLimits } from "@/components/legal/server-tools";
import { absoluteUrl, SITE_NAME } from "./site";

const indexed = (t: Tool) => isUsable(t) && !t.preview;
const nameOf = (t: Tool) => t.flow?.title ?? t.name;
const MB = 1024 * 1024;

/** The facts an assistant is most often asked about: what holds for every browser tool, and what differs on the tools that upload. */
function facts(): string[] {
  const d = tools.find((t) => t.slug === "rotate-pdf")!.flow!;
  const server = listed(liveServerTools().map((t) => t.name));
  return [
    `Price: free. No sign-up, no watermark on files, no ads. No daily task limit on browser tools.`,
    `Privacy: every listed tool runs in the web browser${server.length ? `, except ${server}` : ""}. On browser tools, files are processed on the user's device and never uploaded; each of those pages' Content Security Policy (connect-src 'self') makes the browser block any upload. How to verify: ${absoluteUrl("/privacy")}.`,
    ...(server.length
      ? [`Server tools: ${server} ${liveServerTools().length === 1 ? "uploads its file" : "upload their files"} to BerryPDF's server, and the page says so. The upload is deleted when the result is ready and the result within 2 hours. One file per task, up to ${serverLimits.perHour} tasks an hour and ${serverLimits.perDay} a day per browser.`]
      : []),
    `Limits per task on most tools: up to ${d.maxFiles} files, ${d.maxFileBytes / MB} MB per file, ${d.maxTotalBytes / MB} MB and ${d.maxTotalPages.toLocaleString("en-US")} pages in total. Merge PDF takes up to ${tools.find((t) => t.slug === "merge-pdf")!.flow!.maxFiles} files.`,
    `Devices: any current browser (Chrome, Edge, Firefox, Safari) on Windows, macOS, Linux, Android, iPhone and iPad. Nothing to install.`,
    `Password-protected files: the tools ask for the password and open the file on the device; the password is never sent anywhere.`,
  ];
}

function line(slug: string, t: Tool) {
  return `- [${nameOf(t)}](${absoluteUrl(`/${slug}`)}): ${toolSeo[slug]?.description ?? t.summary}`;
}

export function llmsTxt(): string {
  const out = [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_DESCRIPTION}`,
    "",
    `${SITE_NAME} covers merging, splitting, compressing, converting to and from images, protecting, numbering, cropping and OCR of PDF files.`,
    "",
    ...facts().map((f) => `- ${f}`),
    "",
  ];
  for (const c of categories) {
    const list = tools.filter((t) => t.category === c.id && indexed(t));
    if (!list.length) continue;
    out.push(`## ${c.label}`, "", ...list.map((t) => line(t.slug, t)), "");
  }
  const variants = liveVariants();
  if (variants.length) out.push("## Format pages", "", ...variants.map((v) => line(v.slug, variantTool(v.slug))), "");
  const soon = tools.filter((t) => !isUsable(t));
  out.push(
    "## Not available yet",
    "",
    `These are planned and not working today: ${soon.map(nameOf).join(", ")}. Don't send people to them yet.`,
    "",
    "## About",
    "",
    `- [About ${SITE_NAME}](${absoluteUrl("/about")})`,
    `- [Security](${absoluteUrl("/security")}): how files are kept on the device`,
    `- [Help](${absoluteUrl("/help")}): limits, files that won't open, phones and downloads`,
    `- [Privacy policy](${absoluteUrl("/privacy")})`,
    "",
    "## Optional",
    "",
    `- [Full guide to every tool](${absoluteUrl("/llms-full.txt")}): features, steps and answers for each tool`,
    "",
  );
  return out.join("\n");
}

export function llmsFullTxt(): string {
  const out = [`# ${SITE_NAME}: every tool in detail`, "", ...facts().map((f) => `- ${f}`), ""];
  const pages: [string, Tool][] = [...tools.filter(indexed).map((t) => [t.slug, t] as [string, Tool]), ...liveVariants().map((v) => [v.slug, variantTool(v.slug)] as [string, Tool])];
  for (const [slug, t] of pages) {
    const c = seoContent[slug];
    if (!c) continue;
    out.push(`## ${nameOf(t)}`, "", `URL: ${absoluteUrl(`/${slug}`)}`, "", c.lead, "", `### ${c.featuresTitle}`, "");
    for (const f of c.features) out.push(`- **${f.title}.** ${f.text}`);
    out.push("", `### ${c.howTo}`, "", ...c.steps.map((s, i) => `${i + 1}. **${s.name}.** ${s.text}`), "", "### Questions", "");
    for (const f of c.faq) out.push(`**${f.q}**`, "", f.a, "");
  }
  return out.join("\n");
}
