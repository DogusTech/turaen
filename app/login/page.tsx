import type { Metadata } from "next"
import { AccountAccess } from "@/components/auth/account-access"

export const metadata: Metadata = {
  title: "Log in — Turaen",
  description:
    "Sign in to your Turaen account to unlock Overnight Cloud, frontier cloud models and cross-device sync. Local Ollama mode stays account-free.",
  robots: { index: true, follow: true },
}

/**
 * Log in — hosted Turaen auth page (Reference Image 1 split card).
 *
 * Opened directly on the web, or externally by the Electron desktop app with
 * `?desktop_auth=1`, in which case a successful sign-in returns to the app via
 * the `turaen://auth-callback` deep link.
 */
export default function LoginPage() {
  return <AccountAccess signup={false} allowGuest />
}
