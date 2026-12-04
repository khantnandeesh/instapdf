import Link from "next/link";
import type { ComponentProps } from "react";

type Props = { tool: { slug: string; runtime: "client" | "server" }; prefetch?: boolean } & Omit<ComponentProps<"a">, "href">;

/**
 * The link to a tool's page, used wherever tools are listed. A server tool's page has its own
 * Content Security Policy (it may reach the upload storage), and a policy only arrives with a new
 * document, so that link is a plain one: the browser loads the page whole. Every other tool keeps
 * the in-site transition.
 */
export function ToolLink({ tool, prefetch, ...rest }: Props) {
  const href = `/${tool.slug}`;
  return tool.runtime === "server" ? <a href={href} {...rest} /> : <Link href={href} prefetch={prefetch} {...rest} />;
}
