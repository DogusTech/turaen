import type { Metadata } from "next"
import { TuraenAuthShell } from "@/components/auth/turaen-auth-shell"
import { TuraenAuthPanel } from "@/components/auth/turaen-auth-panel"

export const metadata: Metadata = {
  title: "Create account — Turaen",
  description:
    "Create a free Turaen account to unlock Overnight Cloud, frontier cloud models and cross-device sync. No account is required for local Ollama mode.",
  robots: { index: true, follow: true },
}

/**
 * Create account — hosted Turaen auth page.
 *
 * Opened directly on the web, or externally by the Electron desktop app with
 * `?desktop_auth=1`, in which case a successful sign-up returns to the app via
 * the `turaen://auth-callback` deep link.
 */
export default function RegisterPage() {
  return (
    <TuraenAuthShell
      eyebrow="Free account"
      title="Create your Turaen account"
      subtitle="Free to start. Sign up to unlock Overnight Cloud, cloud models and cross-device sync — local mode never needs an account."
    >
      <TuraenAuthPanel initialMode="signup" />
    </TuraenAuthShell>
  )
}
