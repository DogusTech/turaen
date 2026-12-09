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
 * turaen.com/get-started — the three-path entry into Turaen.
 *
 * Sign Up (free account for Overnight Cloud & sync) · Log In · Continue as
 * Guest (Local Mode, zero account). This is also the URL the desktop app opens
 * in the user's system browser when they start auth from inside the app.
 */
export default function TuraenGetStartedPage() {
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
