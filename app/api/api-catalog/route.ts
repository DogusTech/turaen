import { NextResponse } from 'next/server';

/**
 * RFC 9727 API catalog (linkset) for the public API surface.
 *
 * The origin is derived from the incoming request so the catalog stays correct
 * on preview deployments and custom domains instead of being pinned to a
 * single hardcoded host.
 */

type LinkTarget = {
  href: string;
  type: string;
};

type LinksetEntry = {
  anchor: string;
  'service-doc': LinkTarget[];
  'service-desc': LinkTarget[];
};

type Linkset = {
  linkset: LinksetEntry[];
};

const FALLBACK_ORIGIN = 'https://turaen.com';

/** Resolves the public origin for the current request, honoring proxy headers. */
function resolveOrigin(request: Request): string {
  const forwardedHost = request.headers.get('x-forwarded-host');
  const forwardedProto = request.headers.get('x-forwarded-proto');
  const host = forwardedHost ?? request.headers.get('host');

  if (!host) return FALLBACK_ORIGIN;

  const proto = forwardedProto ?? (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');
  return `${proto}://${host}`;
}

export async function GET(request: Request) {
  const origin = resolveOrigin(request);

  const linkset: Linkset = {
    linkset: [
      {
        anchor: `${origin}/api`,
        'service-doc': [
          {
            href: `${origin}/llms-full.txt`,
            type: 'text/plain',
          },
        ],
        'service-desc': [
          {
            href: `${origin}/AGENTS.md`,
            type: 'text/markdown',
          },
        ],
      },
    ],
  };

  return NextResponse.json(linkset, {
    headers: {
      'Content-Type': 'application/linkset+json',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400',
    },
  });
}
