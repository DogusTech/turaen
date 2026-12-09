"use client"

import type { ReactNode } from "react"
import Link from "next/link"
import { isRunningInDesktopApp, openExternalBrowser, desktopAuthUrl } from "@/lib/external-browser"

/**
 * TuraenAuthLink — a Sign In / Get Started link that behaves correctly in both
 * contexts:
 *
 * - In a normal browser it is a plain Next.js `<Link>` navigation.
 * - Inside the Turaen Electron desktop app it opens the hosted auth page in the
 *   user's system default browser (`shell.openExternal` via the desktop bridge)
 *   with `?desktop_auth=1`, so the web session is established outside the app
 *   frame and handed back through the `turaen://auth-callback` deep link.
 *
 * Rendering as an `<a>` keeps middle-click / "open in new tab" / SEO working;
 * the click handler only intercepts the in-app desktop case.
 */
export function TuraenAuthLink({
  mode,
  href,
  className,
  children,
}: {
  mode: "login" | "signup"
  href: string
  className?: string
  children: ReactNode
}) {
  return (
    <Link
      href={href}
      className={className}
      onClick={(event) => {
        // Only the Electron shell needs the external-browser bridge; modifier
        // clicks (new tab/window) and the plain web keep default navigation.
        if (!isRunningInDesktopApp()) return
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        void openExternalBrowser(desktopAuthUrl(mode))
      }}
    >
      {children}
    </Link>
  )
}
