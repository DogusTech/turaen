import { cookies } from "next/headers"
import { getAdminAuth } from "@/lib/firebase-admin"
import { authBody, authError, cookieOptions, reply } from "@/lib/auth/auth-http"
import { AuthFailure, emailAddress } from "@/lib/auth/code-policy"
import { consume } from "@/lib/auth/code-store"
import { CHALLENGE_COOKIE, RESET_COOKIE } from "@/lib/auth/forgot-password"

export const runtime = "nodejs"

export async function POST(request: Request) {
  try {
    const { code } = await authBody(request)
    const raw = (await cookies()).get(CHALLENGE_COOKIE)?.value
    let challenge
    try { challenge = JSON.parse(raw ?? "null") } catch { challenge = null }
    if (!challenge || typeof challenge.id !== "string") throw new AuthFailure("This code has expired. Request a new one.")
    const email = emailAddress(challenge.email)
    await consume(email, challenge.id, code, "recovery")
    // Firebase owns the single-use reset grant; deleting a browser cookie alone is not revocation.
    const link = await getAdminAuth().generatePasswordResetLink(email)
    const grant = new URL(link).searchParams.get("oobCode")
    if (!grant) throw new Error("Missing Firebase reset grant")
    const response = reply({ success: true, verified: true })
    response.cookies.delete(CHALLENGE_COOKIE)
    response.cookies.set(RESET_COOKIE, grant, { ...cookieOptions, maxAge: 300 })
    return response
  } catch (error) {
    return authError(error, "verify-password-reset", "Password recovery could not be completed. Request another code.")
  }
}
