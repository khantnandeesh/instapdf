/**
 * Variant landing pages (docs/seo/keyword-plan.md §2): one engine, its own query. A variant is the
 * parent tool opened with a preset that changes what it does (PDF to PNG starts on PNG), never a
 * copy with only new words, which would be thin duplicate content. It has its own URL, h1, metadata,
 * social card and guide (`toolSeo` / `seoContent` under its slug), and stays out of the catalogue:
 * the parent's guide links to it instead.
 */
import { flowTool, isUsable, toolBySlug, type FlowTool } from "./registry";

export type ToolVariant = {
  slug: string;
  /** The parent tool's slug. */
  of: string;
  /** Page heading and name, e.g. "PDF to PNG". */
  title: string;
};

export const toolVariants: readonly ToolVariant[] = [
  { slug: "pdf-to-png", of: "pdf-to-jpg", title: "PDF to PNG" },
  { slug: "pdf-to-tiff", of: "pdf-to-jpg", title: "PDF to TIFF" },
];

export const variantBySlug = (slug: string) => toolVariants.find((v) => v.slug === slug);

/** The slug a page's visit is recorded under for the recent tools: a variant's parent (it is the same tool), a tool's own. */
export const visitSlug = (slug: string) => variantBySlug(slug)?.of ?? slug;

/** Variants of a tool, for its guide's links. */
export const variantsOf = (slug: string) => toolVariants.filter((v) => v.of === slug);

/** Variants whose parent is usable and indexed: these pages go in the sitemap. */
export const liveVariants = () =>
  toolVariants.filter((v) => {
    const parent = toolBySlug(v.of);
    return !!parent && isUsable(parent) && !parent.preview;
  });

/** The parent tool under the variant's slug and title: what the variant page's flow, metadata and guide read. */
export function variantTool(slug: string): FlowTool {
  const v = variantBySlug(slug);
  if (!v) throw new Error(`No variant ${slug}`);
  const parent = flowTool(v.of);
  return { ...parent, slug: v.slug, name: v.title, popularRank: undefined, flow: { ...parent.flow, title: v.title } };
}
