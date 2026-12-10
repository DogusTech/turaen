import type { Metadata } from "next"
import { SplitCardShell } from "@/components/auth/turaen-auth-shell"
import { ForgotPasswordClient } from "@/components/auth/forgot-password-client"

export const metadata: Metadata = {
  title: "Reset your password — Turaen",
  description:
    "Reset your Turaen account password with a 6-digit email verification code. Enter your email, verify the code, and choose a new password.",
  robots: { index: false, follow: true },
}

/**
 * Forgot password — the shared Turaen auth shell wrapping a three-step,
 * 6-digit email verification flow: request a code, verify it, then set a new
 * password. The code is delivered via Resend and verified server-side.
 */
export default function ForgotPasswordPage() {
  return (
    <SplitCardShell
      title="Reset your password"
      switchText="Remembered it?"
      switchHref="/login"
      switchLabel="Back to log in"
    >
      <ForgotPasswordClient />
    </SplitCardShell>
  )
}
