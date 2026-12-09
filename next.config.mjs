/** @type {import('next').NextConfig} */
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = dirname(fileURLToPath(import.meta.url));

const nextConfig = {
  reactStrictMode: false,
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

    // Firebase passes its OAuth/email handlers under `__/auth/*`. When the app
    // is served from a custom domain (e.g. turaen.com) we proxy those paths to
    // the managed `firebaseapp.com` handler so `signInWithPopup` and the email
    // flows never fall back to `auth/permission-denied-on-the-service`.
    const firebaseProjectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'togetlink-7beaf';
    const firebaseAuthOrigin = `https://${firebaseProjectId}.firebaseapp.com`;

    return {
      beforeFiles: [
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
