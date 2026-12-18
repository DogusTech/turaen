import type { MetadataRoute } from "next"
import { readdirSync } from "node:fs"
import { join } from "node:path"

export const dynamic = "force-static"

export default function sitemap(): MetadataRoute.Sitemap {
  const articles = readdirSync(join(process.cwd(), "content", "articles"))
    .filter(name => name.endsWith(".md"))
    .sort()
    .map(name => `/blog/${name.slice(0, -3)}`)

  // Publication dates are not modification dates. Omit lastmod without a reliable per-page source.
  return [
    "/", "/get-started", "/support", "/preview", "/changelog", "/about", "/security",
    "/docs", "/docs/windows-quickstart", "/docs/mcp",
    "/privacy-policy", "/terms-of-service", "/terms-of-use",
    "/blog", "/blog/the-ai-coding-paradox", ...articles,
  ].map(path => ({ url: new URL(path, "https://turaen.com").href }))
}
