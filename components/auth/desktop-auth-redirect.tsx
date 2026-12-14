"use client"

import { useEffect, useState } from "react"
import type { User } from "firebase/auth"
import { buildDesktopAuthCallbackUrl, isDesktopAuthFlow } from "@/lib/desktop-auth"

/**
 * Builds the `turaen://auth-callback` deep link for a signed-in Firebase user.
 * Returns null when the current page is not a desktop auth hand-off.
 */
export async function desktopAuthCallbackForUser(user: User): Promise<string | null> {
  if (typeof window === "undefined") return null
  if (!isDesktopAuthFlow(window.location.search)) return null
  const idToken = await user.getIdToken().catch(() => "")
  return buildDesktopAuthCallbackUrl({
    idToken,
    email: user.email ?? null,
    displayName: user.displayName ?? null,
    uid: user.uid,
  })
}

/**
 * Resolves the post-sign-in destination. In a desktop auth hand-off it triggers
 * the `turaen://auth-callback` deep link (returning the URL so the caller can
 * render a manual "Open Turaen" fallback); otherwise it returns the normal web
 * `redirect`/default path for the router.
 */
export async function resolvePostAuthDestination(
  user: User,
  defaultRedirect: string,
): Promise<{ mode: "desktop"; url: string } | { mode: "web"; path: string }> {
  const url = await desktopAuthCallbackForUser(user)
  if (url) return { mode: "desktop", url }
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams()
  return { mode: "web", path: params.get("redirect") || defaultRedirect }
}

/**
 * Rendered after a successful sign-in when the page was opened as a desktop auth
 * hand-off. It fires the `turaen://auth-callback` deep link (completing sign-in
 * in the Turaen desktop app) and shows a visible manual fallback button in case
 * the browser prompts for confirmation before opening the custom protocol.
 */
export function DesktopAuthRedirect({ callbackUrl }: { callbackUrl: string }) {
  const [opened, setOpened] = useState(false)

  useEffect(() => {
    if (!callbackUrl) return
    // Attempt the automatic hand-off. Browsers may ask the user to confirm the
    // `turaen://` protocol launch, so the manual button below is always visible.
    window.location.href = callbackUrl
    setOpened(true)
  }, [callbackUrl])

  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-6 text-center">
      <h2 className="text-[15px] font-semibold text-zinc-900">Returning to Turaen</h2>
      <p className="mt-1 text-[13px] text-zinc-500">
        Opening the Turaen desktop app to finish signing you in…
      </p>
      <a
        href={callbackUrl}
        className="mt-4 inline-flex h-10 items-center justify-center rounded-lg bg-zinc-900 px-5 text-[13px] font-medium text-white transition-colors hover:bg-zinc-800"
      >
        Open Turaen
      </a>
      {opened && (
        <p className="mt-3 text-[11px] text-zinc-400">
          If nothing happened, click “Open Turaen” above and confirm the prompt.
        </p>
      )}
    </div>
  )
}
