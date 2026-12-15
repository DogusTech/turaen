import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

export function proxy(request: NextRequest) {
  const url = request.nextUrl
  if (url.pathname === '/mcp') return NextResponse.next()

  // Firebase Auth reserved trees MUST pass through untouched, before ANY
  // host-based rewrite runs.
  //
  // When the app uses a custom `authDomain` (e.g. turaen.com) the browser loads
  // the OAuth / email / iframe handler from `/<origin>/__/auth/*` and the SDK
  // init scripts from `/<origin>/__/firebase/*`. Those trees are NOT part of the
  // turaen.com app routes — `next.config.mjs` proxies them straight to
  // `https://<project>.firebaseapp.com`. If the host-based rewrite below were
  // allowed to run first, `/__/auth/handler` would be rewritten to
  // `/ai-landing-page/__/auth/handler` and the OAuth popup would receive
  // Turaen's own 404 page. Bypassing here (with the full query string —
  // apiKey, mode, continueUrl, oobCode, …) is the root-cause fix for the OAuth
  // popup 404.
  if (url.pathname.startsWith('/__/auth') || url.pathname.startsWith('/__/firebase')) {
    return NextResponse.next()
  }

  const rawHost = request.headers.get('host') || ''
  const hostname = rawHost.split(':')[0].toLowerCase()
  const port = rawHost.includes(':') ? `:${rawHost.split(':')[1]}` : ''

  // Primary Turaen domains (Production + Local Dev)
  const isTuraenDomain =
    hostname === 'turaen.com' ||
    hostname === 'www.turaen.com' ||
    hostname === 'turaen.com.tr' ||
    hostname === 'www.turaen.com.tr' ||
    hostname === 'turaen.localhost'

  // Legacy AI subdomains to 301-redirect to turaen.com
  const isLegacyAiSubdomain =
    hostname === 'ideaai.togetlink.com' ||
    hostname === 'ideaaai.togetlink.com' ||
    hostname === 'ai.togetlink.com' ||
    hostname === 'ideaai.localhost' ||
    hostname === 'ai.localhost'

  const isMainDomain =
    hostname === 'www.togetlink.com' ||
    hostname === 'togetlink.com' ||
    (hostname === 'localhost' && !isTuraenDomain && !isLegacyAiSubdomain)

  const isAiPath = url.pathname === '/ai' || url.pathname.startsWith('/ai/')
  const isAiLandingPath = url.pathname === '/ai-landing-page' || url.pathname.startsWith('/ai-landing-page/')
  const aliases: Record<string, string> = {
    '/ai/login': '/signin', '/ai/register': '/signup',
    '/dashboard': '/mac-test', '/ai/dashboard': '/app',
  }
  if (Object.hasOwn(aliases, url.pathname)) {
    return NextResponse.redirect(new URL(aliases[url.pathname] + url.search, request.url))
  }

  // 0. Immediate 301 Permanent Redirect from ideaai.togetlink.com & ai.togetlink.com -> turaen.com
  if (isLegacyAiSubdomain) {
    const targetOrigin = hostname.endsWith('.localhost')
      ? `http://turaen.localhost${port}`
      : 'https://turaen.com'
    const destination = new URL(`${url.pathname}${url.search}`, targetOrigin)
    return NextResponse.redirect(destination, 301)
  }

  const acceptHeader = request.headers.get('accept') || ''

  // Markdown for Agents (Content Negotiation)
  if (acceptHeader.includes('text/markdown') && url.pathname === '/') {
    const response = NextResponse.rewrite(new URL('/llms.txt', request.url))
    response.headers.set('Content-Type', 'text/markdown')
    response.headers.set('x-markdown-tokens', '150')
    return response
  }

  // Exclude public files and API routes from checks/rewrites
  if (!url.pathname.includes('.') && !url.pathname.startsWith('/api')) {
    // 1. Redirect main domain /ai and /ai-landing-page to turaen.com (301 Permanent)
    if (isMainDomain && hostname !== 'localhost') {
      if (isAiPath) {
        const newPath = url.pathname.replace('/ai', '/app')
        return NextResponse.redirect(new URL(`${newPath}${url.search}`, 'https://turaen.com'), 301)
      }
      if (isAiLandingPath) {
        const stripped = url.pathname.replace('/ai-landing-page', '')
        const newPath = stripped === '' ? '/' : stripped
        return NextResponse.redirect(new URL(`${newPath}${url.search}`, 'https://turaen.com'), 301)
      }
    }

    // 3. Authentication Check for AI Route
    const isAppRoute = url.pathname === '/app' || (isTuraenDomain && url.pathname.startsWith('/app/')) || isAiPath
    if (isAppRoute) {
      const isPitchDeck = url.pathname === '/ai/pitch-deck' || url.pathname === '/app/pitch-deck'
      const session = request.cookies.get('session')?.value
      const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost')

      if (!session && !isPitchDeck && !isLocalhost) {
        if (isTuraenDomain) {
          return NextResponse.redirect(new URL('/login', request.url))
        } else {
          return NextResponse.redirect(new URL('/ai-landing-page/login', request.url))
        }
      }
      if (url.pathname === '/app' || url.pathname === '/ai')
        return NextResponse.redirect(new URL('/mac-test' + url.search, request.url))
    }

    // 4. Turaen Domain Rewrites (turaen.com)
    if (isTuraenDomain) {
      // Redirect /ai/* on turaen.com to /app/*
      if (url.pathname === '/ai' || url.pathname.startsWith('/ai/')) {
        const newPath = url.pathname.replace('/ai', '/app')
        return NextResponse.redirect(new URL(`${newPath}${url.search}`, request.url), 301)
      }

      // Allow /app to route to the app/app folder (AI Terminal/Dashboard)
      if (url.pathname === '/app' || url.pathname.startsWith('/app/')) {
        return NextResponse.rewrite(new URL(url.pathname, request.url))
      }

      // Allow /mac-test to route to the root mac-test folder
      if (url.pathname === '/mac-test' || url.pathname.startsWith('/mac-test/')) {
        return NextResponse.rewrite(new URL(url.pathname, request.url))
      }

      // Turaen landing page is the public root of turaen.com.
      // The marketing page lives at /turaen; serve it for both `/` and `/turaen`.
      if (url.pathname === '/') {
        return NextResponse.rewrite(new URL('/turaen', request.url))
      }
      if (url.pathname === '/turaen' || url.pathname.startsWith('/turaen/')) {
        return NextResponse.rewrite(new URL(url.pathname, request.url))
      }

      // Allow public Turaen product, documentation, and content routes
      if (
        url.pathname === '/matrix-demo' ||
        url.pathname.startsWith('/matrix-demo/') ||
        url.pathname === '/docs' ||
        url.pathname.startsWith('/docs/') ||
        url.pathname === '/security' ||
        url.pathname.startsWith('/security/') ||
        url.pathname.startsWith('/legal') ||
        url.pathname.startsWith('/privacy-policy') ||
        url.pathname.startsWith('/redeem') ||
        url.pathname.startsWith('/blog') ||
        url.pathname.startsWith('/use-cases') ||
        url.pathname.startsWith('/tools') ||
        url.pathname.startsWith('/pitch-deck') ||
        url.pathname.startsWith('/pro')
      ) {
        return NextResponse.rewrite(new URL(url.pathname, request.url))
      }

      // Hosted Turaen auth + onboarding + support pages render directly from the
      // root `app/` routes (app/login, app/register, app/get-started,
      // app/forgot-password, app/support). They must NOT fall through to the
      // legacy `/ai-landing-page/*` rewrite below, which has no
      // forgot-password/support mirror and would therefore 404.
      if (
        url.pathname === '/signin' || url.pathname === '/signup' ||
        url.pathname === '/login' ||
        url.pathname === '/logout' ||
        url.pathname.startsWith('/login/') ||
        url.pathname === '/register' ||
        url.pathname.startsWith('/register/') ||
        url.pathname === '/get-started' ||
        url.pathname.startsWith('/get-started/') ||
        url.pathname === '/forgot-password' ||
        url.pathname.startsWith('/forgot-password/') ||
        url.pathname === '/support' ||
        url.pathname.startsWith('/support/')
      ) {
        return NextResponse.next()
      }

      // Only this marketing page still lives under the legacy landing tree.
      // Let actual App Router pages (including /founder and /pricing) resolve normally.
      if (url.pathname === '/cursor-alternative') {
        return NextResponse.rewrite(new URL('/ai-landing-page/cursor-alternative' + url.search, request.url))
      }
    }
  }

  return NextResponse.next()
}

export const config = {
  // Exclude the Firebase reserved trees (`/__/auth*`, `/__/firebase*`) from the
  // proxy entirely so they are forwarded to `next.config.mjs`'s rewrites with
  // the original query string (apiKey, mode, continueUrl, …) intact. `api` and
  // the Next.js static routes are excluded as before.
  matcher: [
    '/((?!api|__/auth|__/firebase|_next/static|_next/image|favicon.ico).*)',
  ],
}