import Link from "next/link";
import { ToolChip } from "@/components/catalogue/ToolCard";
import { buildToolIndex } from "@/components/catalogue/toolIndex";
import { usable } from "@/components/catalogue/types";
import { breadcrumbLd, faqLd, howToLd, webApplicationLd } from "@/lib/seo/jsonld";
import type { Tool } from "@/tools/registry";
import { seoContent } from "@/tools/seo";
import { variantBySlug, variantsOf } from "@/tools/variants";
import { JsonLd } from "./JsonLd";
import "./tool-guide.css";

/**
 * The search-facing part of a tool page (docs/seo/strategy.md, "Tool pages"): structured data
 * plus a quiet guide below the tool: a breadcrumb, a lead paragraph and four features, the how-to
 * steps, the FAQ (answers folded in <details>, still in the HTML for crawlers) and links to
 * related usable tools. Nothing here sits above or inside the tool flow, so the tool keeps the
 * owner's minimal-text rule.
 */
export function ToolSeo({ tool }: { tool: Tool }) {
  const content = seoContent[tool.slug];
  const name = tool.flow?.title ?? tool.name;
  const items = buildToolIndex().items;
  // A variant page (src/tools/variants.ts) sits under its parent in the breadcrumb.
  const variant = variantBySlug(tool.slug);
  const parent = variant && items.find((i) => i.slug === variant.of);
  const crumbs = [
    { name: "BerryPDF", path: "/" },
    ...(parent ? [{ name: parent.name, path: `/${parent.slug}` }] : []),
    { name, path: `/${tool.slug}` },
  ];
  // Variants have no catalogue entry: they show as their parent's chip under their own name.
  const item = (slug: string) => {
    const v = variantBySlug(slug);
    const base = items.find((i) => i.slug === (v?.of ?? slug) && usable(i));
    return base ? [v ? { ...base, slug: v.slug, name: v.title } : base] : [];
  };
  // A tool's own variant pages lead its related links.
  const related = content ? [...new Set([...variantsOf(tool.slug).map((v) => v.slug), ...content.related])].flatMap(item) : [];

  return (
    <>
      <JsonLd data={[webApplicationLd(tool, name), breadcrumbLd(crumbs), ...(content ? [howToLd(content.howTo, content), faqLd(content)] : [])]} />
      {content && (
        <section className="mp-guide" aria-labelledby="guide-about" data-testid="tool-guide">
          <nav aria-label="Breadcrumb" className="mp-guide__crumbs">
            {crumbs.slice(0, -1).map((c) => (
              <span key={c.path}>
                <Link href={c.path} prefetch={false}>
                  {c.name}
                </Link>
                <span aria-hidden="true"> › </span>
              </span>
            ))}
            <span aria-current="page">{name}</span>
          </nav>
          <h2 id="guide-about">{content.featuresTitle}</h2>
          <p className="mp-guide__lead">{content.lead}</p>
          <div className="mp-guide__features">
            {content.features.map((f) => (
              <div key={f.title}>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </div>
            ))}
          </div>
          <h2 id="guide-howto">{content.howTo}</h2>
          <ol className="mp-guide__steps">
            {content.steps.map((s) => (
              <li key={s.name}>
                <strong>{s.name}</strong>
                <span>{s.text}</span>
              </li>
            ))}
          </ol>
          <h2 id="guide-faq">Questions</h2>
          <div className="mp-guide__faq">
            {content.faq.map((f) => (
              <details key={f.q}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
          {related.length > 0 && (
            <>
              <h2 id="guide-related">Related tools</h2>
              <ul className="flex flex-wrap gap-2">
                {related.map((item) => (
                  <li key={item.slug}>
                    <ToolChip item={item} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </>
  );
}
