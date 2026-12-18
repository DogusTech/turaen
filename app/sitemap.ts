export const dynamic = 'force-static';
import type { MetadataRoute } from 'next';

const SITE_URL = 'https://turaen.com';

/**
 * Dynamic XML sitemap for https://turaen.com.
 *
 * Lists only the public, indexable surface: the Turaen homepage (`/`), the
 * public onboarding entry (`/get-started`) and the supporting informational
 * pages. Auth-only routes (`/login`, `/register`, `/__/auth/`), the API surface
 * (`/api/`), internal dashboards and the web workspace are intentionally
 * excluded so crawlers and AI agents are pointed at the product story only.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();

  const publicRoutes: Array<{
    route: string;
    changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency'];
    priority: number;
  }> = [
    { route: '', changeFrequency: 'weekly', priority: 1 },
    { route: '/get-started', changeFrequency: 'weekly', priority: 0.9 },
    { route: '/preview', changeFrequency: 'weekly', priority: 0.8 },
    { route: '/docs', changeFrequency: 'weekly', priority: 0.8 },
    { route: '/docs/windows-quickstart', changeFrequency: 'monthly', priority: 0.8 },
    { route: '/docs/mcp', changeFrequency: 'monthly', priority: 0.8 },
    { route: '/changelog', changeFrequency: 'weekly', priority: 0.7 },
    ...[
      'ollama-coding-windows-local-terminal', 'local-ai-coding-agent-windows-offline',
      'native-desktop-ai-vs-browser-llms', 'building-secure-ipc-electron-ai-agents', 'online-code-review-tools',
    ].map(slug => ({ route: `/blog/${slug}`, changeFrequency: 'monthly' as const, priority: 0.7 })),
    { route: '/security', changeFrequency: 'monthly', priority: 0.7 },
    { route: '/about', changeFrequency: 'monthly', priority: 0.7 },
    { route: '/support', changeFrequency: 'monthly', priority: 0.6 },
  ];

  return publicRoutes.map(({ route, changeFrequency, priority }) => ({
    url: `${SITE_URL}${route}`,
    lastModified: now,
    changeFrequency,
    priority,
  }));
}

