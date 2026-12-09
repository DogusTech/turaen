import type { MetadataRoute } from 'next';

const SITE_URL = 'https://turaen.com';

/**
 * Dynamic robots.txt for https://turaen.com.
 *
 * Opens public pages to both classic search crawlers (Googlebot, Bingbot) and
 * the AI search/training crawlers that power answer engines and assistants
 * (GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, PerplexityBot,
 * Google-Extended, Applebot-Extended) so Turaen is discoverable and quotable in
 * generative results. Auth endpoints and the API surface stay closed.
 */
export default function robots(): MetadataRoute.Robots {
  const disallow = ['/api/', '/login', '/register', '/__/auth/'];

  const searchBots = [
    'Googlebot',
    'Bingbot',
    'GPTBot',
    'OAI-SearchBot',
    'ChatGPT-User',
    'ClaudeBot',
    'PerplexityBot',
    'Google-Extended',
    'Applebot-Extended',
  ];

  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow,
      },
      {
        userAgent: searchBots,
        allow: '/',
        disallow,
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
