import type { Metadata } from "next"
import { SplitCardShell } from "@/components/auth/turaen-auth-shell"
import { TuraenAuthPanel } from "@/components/auth/turaen-auth-panel"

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
  return (
    <SplitCardShell
      title="Create an account"
      switchText="Already have an account?"
      switchHref="/login"
      switchLabel="Log in"
    >
      <TuraenAuthPanel mode="signup" />
    </SplitCardShell>
  )
}
