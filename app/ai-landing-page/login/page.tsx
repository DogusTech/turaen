import type { Metadata } from "next"
import { TuraenAuthShell } from "@/components/auth/turaen-auth-shell"
import { TuraenAuthPanel } from "@/components/auth/turaen-auth-panel"

export const metadata: Metadata = {
  title: "Log in — Turaen",
  description:
    "Sign in to your Turaen account to unlock Overnight Cloud, frontier cloud models and cross-device sync. Local Ollama mode stays account-free.",
  robots: { index: true, follow: true },
}

/**
 * turaen.com/login — hosted Turaen auth page.
 *
 * On the Turaen domain, `/login` is rewritten here (see proxy.ts). The Electron
 * desktop app opens this page externally with `?desktop_auth=1`, and a
 * successful sign-in returns to the app via the `turaen://auth-callback` deep
 * link handled by TuraenAuthPanel.
 */
export default function TuraenLoginPage() {
  return (
    <TuraenAuthShell
      eyebrow="Welcome back"
      title="Log in to Turaen"
      subtitle="Pick up your workspace, cloud runs and overnight handoffs where you left off."
    >
      <TuraenAuthPanel initialMode="login" />
    </TuraenAuthShell>
  )
}
