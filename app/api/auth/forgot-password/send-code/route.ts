import { getAdminAuth } from "@/lib/firebase-admin"
import { getResendClient, resolveFromEmail } from "@/lib/email/mailer"
import { resetCodeEmail } from "@/lib/auth/forgot-password-email"
import { authBody, authError, cookieOptions, reply } from "@/lib/auth/auth-http"
import { AuthFailure, cooldown, emailAddress, ttl } from "@/lib/auth/code-policy"
import { reserve } from "@/lib/auth/code-store"
import { CHALLENGE_COOKIE, RESET_COOKIE } from "@/lib/auth/forgot-password"

export const runtime = "nodejs"

export async function POST(request: Request) {
  try {
    const email = emailAddress((await authBody(request)).email)
    const mail = getResendClient()
    if (!mail) throw new AuthFailure("Password reset emails are unavailable right now.", 503)
    const { id, code } = await reserve(email, "recovery", request)
    const user = await getAdminAuth().getUserByEmail(email).catch((error: { code?: string }) => {
      if (error.code !== "auth/user-not-found") throw error
      return null
    })
    if (user && !user.disabled) {
      const result = await mail.emails.send({ from: resolveFromEmail(), to: email, ...resetCodeEmail(code) })
      if (result.error || !result.data?.id) throw new AuthFailure("The reset email could not be sent. Try again in a minute.", 503, cooldown)
    }
    const response = reply({ success: true, expiresInSeconds: ttl / 1000, message: "If an account exists for this email, a 6-digit code is on its way." })
    response.cookies.set(CHALLENGE_COOKIE, JSON.stringify({ email, id }), { ...cookieOptions, maxAge: ttl / 1000 })
    response.cookies.delete(RESET_COOKIE)
    return response
  } catch (error) {
    return authError(error, "send-password-reset", "We couldn't start password recovery. Please try again shortly.")
  }
}
