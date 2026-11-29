import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { absoluteUrl, isIndexable } from "@/lib/seo/site";

/**
 * /robots.txt: prod on the canonical host allows crawling (search and AI crawlers alike) and points at the sitemap; everything
 * else (staging, raw Cloud Run URLs) disallows everything. See src/lib/seo/site.ts.
 */
export const dynamic = "force-dynamic";

/** Search and answer crawlers of the main AI assistants (each vendor's published user agent). */
export const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot",
  "Applebot-Extended",
  "Bingbot",
  "DuckAssistBot",
  "MistralAI-User",
  "CCBot",
];

export default async function robots(): Promise<MetadataRoute.Robots> {
  const h = await headers();
  if (!isIndexable(h.get("host"))) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: ["/api/"] },
      // AI search and assistant crawlers, named so a later blanket rule can never shut them out by accident:
      // many people now find tools through assistants (owner, 28 Nov). They read /llms.txt too.
      { userAgent: AI_CRAWLERS, allow: "/", disallow: ["/api/"] },
    ],
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
