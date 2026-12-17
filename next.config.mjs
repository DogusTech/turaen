/** @type {import('next').NextConfig} */
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = dirname(fileURLToPath(import.meta.url));

const nextConfig = {
  output: 'standalone',
  reactStrictMode: false,
  serverExternalPackages: ['@azure/cosmos', '@azure/service-bus'],
  devIndicators: false,
  // Pin the workspace root so a stray lockfile in a parent directory can never
  // make Next.js infer the wrong root (and warn) on build. Builds also respect
  // NEXT_DIST_DIR so a `next build` can run alongside a live `next dev` without
  // contending for the same `.next` directory.
  turbopack: {
    root: projectRoot,
  },
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    unoptimized: true,
  },
  async rewrites() {
    // İsmi Vercel'in otomatik kurallarla ezemeyeceği bir kelimeye çevirdik
    const baseUrl = (process.env.TOGETLINK_BACKEND_URL || 'https://togetlink-ui-production.up.railway.app').replace(/\/$/, '');

    // Firebase serves its OAuth/email handlers under `__/auth/*` and the SDK
    // init scripts under `__/firebase/*`. When the app sets a custom
    // `authDomain` (e.g. turaen.com) the browser loads those resources from the
    // custom origin, so we transparently proxy BOTH trees to the managed
    // `togetlink-7beaf.firebaseapp.com` handler. Without this, `signInWithPopup`
    // (and the email flows) fall back to the raw
    // `auth/permission-denied-on-the-service` error and the popup leaks the
    // `.firebaseapp.com` host — proxying keeps the sign-in surface on turaen.com.
    //
    // IMPORTANT: the destination intentionally has NO query string. Next.js
    // forwards the original query for these paths (apiKey, continueUrl, mode,
    // oobCode, authType/signInViaRedirect, etc.), which Firebase's handler
    // depends on — "The requested action is invalid." is the error you get when
    // that state is dropped. Do NOT add a `?...` segment here; it would override
    // the forwarded query and break OAuth.
    const firebaseProjectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'togetlink-7beaf';
    const firebaseAuthOrigin = `https://${firebaseProjectId}.firebaseapp.com`;

    return {
      beforeFiles: [
        { source: '/mcp', destination: '/api/mcp' },
        {
          source: '/__/auth/:path*',
          destination: `${firebaseAuthOrigin}/__/auth/:path*`,
        },
        {
          source: '/__/firebase/:path*',
          destination: `${firebaseAuthOrigin}/__/firebase/:path*`,
        },
      ],
      fallback: [
        {
          source: '/.well-known/api-catalog',
          destination: '/api/api-catalog',
        },
        {
          source: '/.well-known/openid-configuration',
          destination: '/api/auth/openid-configuration',
        },
        {
          source: '/.well-known/oauth-protected-resource',
          destination: '/api/auth/oauth-protected-resource',
        },
        {
          source: '/api/:path*',
          destination: `${baseUrl}/api/:path*`,
        },
        {
          source: '/landing',
          destination: '/landing/index.html',
        },
      ]
    }
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Link',
            value: '</llms.txt>; rel="api-catalog", </AGENTS.md>; rel="service-doc"'
          }
        ]
      }
    ];
  },
  async redirects() {
    return [
      { source: '/pricing', destination: '/#plans', permanent: true },
      {
        source: '/en',
        destination: '/',
        permanent: true,
      },
      {
        source: '/en/:path*',
        destination: '/',
        permanent: true,
      },
    ]
  },
}

export default nextConfig
