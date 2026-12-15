import { cookies } from "next/headers"
import { authBody, authError, reply } from "@/lib/auth/auth-http"
import { AuthFailure } from "@/lib/auth/code-policy"
import { RESET_COOKIE } from "@/lib/auth/forgot-password"

export const runtime = "nodejs"

export async function POST(request: Request) {
  try {
    const { password, confirmPassword } = await authBody(request)
    if (typeof password !== "string" || password.length < 8 || password.length > 128)
      throw new AuthFailure("Choose a password between 8 and 128 characters.")
    if (confirmPassword !== undefined && confirmPassword !== password)
      throw new AuthFailure("The two passwords do not match.")
    const grant = (await cookies()).get(RESET_COOKIE)?.value
    if (!grant) throw new AuthFailure("Your reset session has expired. Request a new code.")
    const key = process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim()
    if (!key) throw new Error("Missing Firebase Web configuration")
    const result = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=${encodeURIComponent(key)}`, {
      method: "POST", headers: { "content-type": "application/json" }, cache: "no-store",
      body: JSON.stringify({ oobCode: grant, newPassword: password }), signal: AbortSignal.timeout(10000),
    })
    if (!result.ok) {
      const reason = (await result.json()).error?.message
      if (reason === "INVALID_OOB_CODE" || reason === "EXPIRED_OOB_CODE") throw new AuthFailure("Your reset session has expired. Request a new code.")
      if (/^(?:WEAK_PASSWORD|PASSWORD_DOES_NOT_MEET_REQUIREMENTS)/.test(reason)) throw new AuthFailure("Choose a stronger password and try again.")
      throw new Error("Firebase reset failed")
    }
    const response = reply({ success: true, message: "Your password has been updated." })
    response.cookies.delete(RESET_COOKIE)
    return response
  } catch (error) {
    return authError(error, "complete-password-reset", "We couldn't update your password. Please try again shortly.")
  }
}
