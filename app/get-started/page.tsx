import type { Metadata } from "next"
import { TuraenAuthShell } from "@/components/auth/turaen-auth-shell"
import { TuraenAuthPanel } from "@/components/auth/turaen-auth-panel"

export const metadata: Metadata = {
  title: "Get started — Turaen",
  description:
    "Create a free Turaen account for Overnight Cloud and sync, log in to an existing account, or continue as a guest in Local Mode with zero login required.",
  robots: { index: true, follow: true },
}

/**
 * Get Started — the three-path entry into Turaen.
 *
 * Sign Up (free account for Overnight Cloud & sync) · Log In · Continue as
 * Guest (Local Mode, zero account). Served on turaen.com via the rewrite in
 * proxy.ts, and used as the auth entry the desktop app opens externally.
 */
export default function GetStartedPage() {
  return (
    <TuraenAuthShell
      showMark
      eyebrow="Three ways to start"
      title="Start with Turaen"
      subtitle="Run fully local with no account, or sign in to unlock the overnight cloud and cross-device sync."
    >
      <TuraenAuthPanel initialMode="choose" />
    </TuraenAuthShell>
  )
}
