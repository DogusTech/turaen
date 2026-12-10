import { verificationEmail } from "@/lib/email/verification-email";

/**
 * Password-reset transactional email.
 *
 * Delegates to the shared `lib/email` verification template so every Turaen
 * code email (password reset now, email verification later) renders from one
 * Epic-Games-style layout with adaptive light/dark theming and the branded
 * `noreply@turaen.com` footer.
 */
export function resetCodeEmail(code: string): { subject: string; html: string; text: string } {
  return verificationEmail({
    code,
    title: "Password Reset Verification",
    preheader: "Use this 6-digit code to verify your email address and reset your password.",
  });
}
