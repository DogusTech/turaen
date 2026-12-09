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
 * turaen.com/register — hosted Turaen auth page (rewritten here by proxy.ts).
 * Mirror of app/register/page.tsx.
 */
export default function TuraenRegisterPage() {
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
