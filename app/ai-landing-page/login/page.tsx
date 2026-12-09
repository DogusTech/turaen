import type { Metadata } from "next"
import { SplitCardShell } from "@/components/auth/turaen-auth-shell"
import { TuraenAuthPanel } from "@/components/auth/turaen-auth-panel"

export const metadata: Metadata = {
  title: "Log in — Turaen",
  description:
    "Sign in to your Turaen account to unlock Overnight Cloud, frontier cloud models and cross-device sync. Local Ollama mode stays account-free.",
  robots: { index: true, follow: true },
}

/**
 * turaen.com/login — hosted Turaen auth page (rewritten here by proxy.ts).
 * Mirror of app/login/page.tsx.
 */
export default function TuraenLoginPage() {
  return (
    <SplitCardShell
      title="Log in to Turaen"
      switchText="Don’t have an account?"
      switchHref="/register"
      switchLabel="Create an account"
    >
      <TuraenAuthPanel mode="login" />
    </SplitCardShell>
  )
}
