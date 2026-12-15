import type { Metadata } from "next"
import { AccountAccess } from "@/components/auth/account-access"

export const metadata: Metadata = {
  title: "Create account — Turaen",
  description:
    "Create a free Turaen account to unlock Overnight Cloud, frontier cloud models and cross-device sync. No account is required for local Ollama mode.",
  robots: { index: true, follow: true },
}

/**
 * Create account — hosted Turaen auth page (Reference Image 1 split card).
 *
 * Opened directly on the web, or externally by the Electron desktop app with
 * `?desktop_auth=1`, in which case a successful sign-up returns to the app via
 * the `turaen://auth-callback` deep link.
 */
export default function RegisterPage() {
  return <AccountAccess signup allowGuest />
}
