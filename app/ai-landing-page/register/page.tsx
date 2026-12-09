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
 * turaen.com/register — hosted Turaen auth page.
 *
 * On the Turaen domain, `/register` is rewritten here (see proxy.ts). The
 * Electron desktop app opens this page externally with `?desktop_auth=1`, and a
 * successful sign-up returns to the app via the `turaen://auth-callback` deep
 * link handled by TuraenAuthPanel.
 */
export default function TuraenRegisterPage() {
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
