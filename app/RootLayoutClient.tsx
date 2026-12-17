"use client";
import { useState, useEffect, useCallback, useRef } from 'react';
import LogoSplash, { splashAlreadyShown } from './components/LogoSplash';
import { AuthProvider } from '@/lib/auth/context';
import { Analytics } from '@vercel/analytics/next';
import { track } from '@vercel/analytics';
import { usePathname } from 'next/navigation';
import { currentCampaign } from '@/lib/channel-attribution';

/**
 * Root client shell.
 *
 * The splash is rendered as an *overlay* on top of the workspace rather than a
 * gate in front of it: the workspace mounts and hydrates underneath immediately,
 * so even if the splash callback were ever to stall the app is never blocked.
 *
 * The splash only plays once per browser session: internal redirects, checkout
 * returns (`?checkout=success` / `?checkout=canceled` / `session_id=…`) and
 * billing reloads read the `turaen_splash_shown` sessionStorage flag on boot and
 * skip the overlay entirely. A belt-and-braces timeout here dismisses the
 * overlay independently of the splash's own internal timers.
 */
export default function RootLayoutClient({ children }: { children: React.ReactNode }) {
  // Start dismissed when the splash already played this session. We resolve the
  // flag lazily so the initial render already matches the post-checkout state and
  // never flashes the overlay on a redirect back from Stripe.
  const [splashDone, setSplashDone] = useState(true);
  const isMountedRef = useRef(false);
  const pathname = usePathname();
  useEffect(() => {
    currentCampaign();
    function storeClick(event: MouseEvent) {
      if (event.type === 'auxclick' && event.button !== 1) return;
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      if (link?.origin === 'https://apps.microsoft.com' && /\/9p9sfwqgbsk7\/?$/i.test(link.pathname)) {
        track('windows_store_click', Object.fromEntries(currentCampaign()));
      }
    }
    document.addEventListener('click', storeClick, true);
    document.addEventListener('auxclick', storeClick, true);
    return () => {
      document.removeEventListener('click', storeClick, true);
      document.removeEventListener('auxclick', storeClick, true);
    };
  }, [pathname]);

  useEffect(() => {
    isMountedRef.current = true;
    // On first boot (no session flag yet) show the splash.
    const productPage = ["/", "/turaen"].includes(window.location.pathname);
    if (!productPage && !splashAlreadyShown()) setSplashDone(false);
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleSplashDone = useCallback(() => {
    if (isMountedRef.current) {
      setSplashDone(true);
    }
  }, []);

  // Independent safety net: dismiss the splash no matter what the child does.
  useEffect(() => {
    if (splashDone) return;
    const guard = window.setTimeout(() => setSplashDone(true), 3000);
    return () => window.clearTimeout(guard);
  }, [splashDone]);

  // Stylesheet guard: during local dev rebuilds a Next.js chunk recompile can
  // momentarily 404 the core CSS, leaving the page as raw unstyled black text.
  // Detect a missing token/stylesheet after paint and trigger ONE safe,
  // cache-bypassing reload, guarded by sessionStorage so it can never loop.
  useEffect(() => {
    if (process.env.NODE_ENV !== "development" || typeof window === "undefined") return;
    const RELOAD_FLAG = "turaen_css_guard_reloaded";
    const checkStyles = () => {
      if (window.sessionStorage.getItem(RELOAD_FLAG) === "1") return;
      // Query a core Tailwind utility (rounded-full) and a themed token class
      // (turaen-interface). If neither resolves, the stylesheets are missing.
      const probe = document.createElement("div");
      probe.className = "rounded-full turaen-interface";
      probe.style.cssText = "position:absolute;left:-9999px;top:-9999px;";
      document.body.appendChild(probe);
      const computed = window.getComputedStyle(probe);
      const radiusApplied = computed.borderTopLeftRadius && computed.borderTopLeftRadius !== "0px";
      const fontApplied = typeof computed.fontFamily === "string" && computed.fontFamily.length > 0;
      const rootTokens = window.getComputedStyle(document.documentElement).getPropertyValue("--turaen-ink").trim();
      probe.remove();
      const stylesHealthy = (radiusApplied || fontApplied) && rootTokens.length > 0;
      if (!stylesHealthy) {
        try { window.sessionStorage.setItem(RELOAD_FLAG, "1"); } catch { /* storage unavailable */ }
        window.location.reload();
      } else {
        // Styles resolved fine — clear the guard so a later genuine failure
        // (in this same session) can still recover once.
        try { window.sessionStorage.removeItem(RELOAD_FLAG); } catch { /* storage unavailable */ }
      }
    };
    // Run once after first paint; a small delay lets the dev server settle.
    const timer = window.setTimeout(checkStyles, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <>
      <AuthProvider>
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </AuthProvider>
      {!splashDone && <LogoSplash onDone={handleSplashDone} />}
    </>
  );
}
