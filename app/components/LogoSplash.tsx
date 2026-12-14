"use client";

import { useCallback, useEffect, useState } from 'react';
import { TuraenLogo } from '@/components/brand/turaen-logo';

/**
 * Session flag set once the splash has been dismissed on the initial app boot.
 * Because it lives in `sessionStorage` (not `localStorage`) it survives internal
 * redirects, checkout returns (`?checkout=success`, `?checkout=canceled`,
 * `session_id=…`) and billing reloads within the same tab/session, but the
 * splash reappears on a genuinely fresh session (new tab or window).
 */
export const SPLASH_SHOWN_SESSION_KEY = 'turaen_splash_shown';

/** True when the splash has already played in this browser session. */
export function splashAlreadyShown(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(SPLASH_SHOWN_SESSION_KEY) === '1';
  } catch {
    // Storage can throw in private mode / partitioned contexts: treat as unshown
    // so the splash still runs rather than failing the boot.
    return false;
  }
}

/** Marks the splash as shown for the remainder of this browser session. */
export function markSplashShown(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SPLASH_SHOWN_SESSION_KEY, '1');
  } catch {
    /* Ignore storage failures; the overlay simply guards with its own state. */
  }
}

/**
 * First-paint splash overlay.
 *
 * Design goals:
 * - Never trap the user: it always auto-dismisses on a short timer AND exposes
 *   a manual "Continue to workspace" trigger if hydration/init ever stalls.
 * - Once dismissed it records a `sessionStorage` flag so internal redirects,
 *   checkout returns or billing reloads never show the overlay again in the
 *   same session.
 * - Theme-aware: follows the active app/system theme (Tailwind `dark:` keyed off
 *   the `.dark` class the no-flash bootstrap sets on <html>), so Light Mode gets
 *   a matte light-stone surface and Dark Mode gets a matte charcoal surface.
 * - Minimalist: prominent wordmark + arch mark, hairline framing, soft elevation,
 *   and a calm breathing animation that respects `prefers-reduced-motion`.
 */
export default function LogoSplash({ onDone }: { onDone: () => void }) {
  const [visible, setVisible] = useState(true);

  const dismiss = useCallback(() => {
    // Record the session flag so later internal navigations (checkout returns,
    // billing reloads, route changes) skip the splash entirely.
    markSplashShown();
    // Fade the surface out, then hand control back to the workspace. Guard the
    // unmount so a second call (timer + manual click) is harmless.
    setVisible((current) => {
      if (!current) return current;
      return false;
    });
    onDone();
  }, [onDone]);

  useEffect(() => {
    // Primary dismissal: a short, calm beat after first paint.
    const primary = window.setTimeout(dismiss, 1200);
    // Safety fallback: hard ceiling so the splash can never stay frozen.
    const fallback = window.setTimeout(dismiss, 2200);

    // Last-resort: if hydration throws and no timer fires (e.g. tab throttled),
    // ensure a final dismissal on window load.
    const onLoad = () => dismiss();
    if (document.readyState === 'complete') onLoad();
    else window.addEventListener('load', onLoad, { once: true });

    return () => {
      window.clearTimeout(primary);
      window.clearTimeout(fallback);
      window.removeEventListener('load', onLoad);
    };
  }, [dismiss]);

  return (
    <div
      role="status"
      aria-live="polite"
      className={[
        'fixed inset-0 z-[200] flex items-center justify-center',
        'bg-[#f1f3f5] dark:bg-[#121417]',
        'transition-opacity duration-300 ease-out',
        visible ? 'opacity-100' : 'pointer-events-none opacity-0',
      ].join(' ')}
    >
      {/* Soft matte surface elevation: a refined card centered in the frame. */}
      <div
        className={[
          'flex flex-col items-center',
          'rounded-2xl px-12 py-11',
          'border border-[#d5dae0] bg-[#f1f3f5]/90 dark:border-[#262930] dark:bg-[#181a1f]',
          'shadow-[0_1px_2px_rgba(20,22,25,0.04),0_12px_32px_rgba(20,22,25,0.08)]',
        ].join(' ')}
      >
        <div className="turaen-splash-breathe flex flex-col items-center gap-5">
          <TuraenLogo className="h-[88px] w-[88px] text-[#141619] dark:text-[#f4f5f7]" />
          <span className="text-[26px] font-semibold leading-none tracking-[-0.02em] text-[#141619] dark:text-[#f4f5f7]">
            Turaen
          </span>
          <span className="text-[13px] font-normal tracking-[0.02em] text-[#525a65] dark:text-[#9aa3b2]">
            Preparing your workspace
          </span>
        </div>

        {/* Manual escape hatch: shown a touch later so it never fights the fade,
            but always present if initialization stalls. */}
        <button
          type="button"
          onClick={dismiss}
          className={[
            'mt-8 rounded-full border px-4 py-2 text-xs font-medium',
            'border-[#d5dae0] text-[#525a65] hover:bg-[#e9ecef] hover:text-[#141619]',
            'dark:border-[#262930] dark:text-[#9aa3b2] dark:hover:bg-[#24262c] dark:hover:text-[#f4f5f7]',
            'opacity-0 transition-opacity duration-500 motion-reduce:opacity-100',
            visible ? 'delay-700 opacity-100' : '',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#525a65]/40 dark:focus-visible:ring-[#9aa3b2]/40',
          ].join(' ')}
        >
          Continue to workspace
        </button>
      </div>
    </div>
  );
}
