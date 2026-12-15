import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { getAdminAuth } from "@/lib/firebase-admin"
import { cookieOptions } from "@/lib/auth/auth-http"
import { CHALLENGE_COOKIE, RESET_COOKIE } from "@/lib/auth/forgot-password"

export async function POST(req: Request) {
  const origin = req.headers.get("origin")
  if (origin && origin !== new URL(req.url).origin) return new Response(null, { status: 403 })
  const session = (await cookies()).get("session")
  if (session) {
    try {
      const admin = getAdminAuth()
      const claims = await admin.verifySessionCookie(session.value)
      await admin.revokeRefreshTokens(claims.sub)
    } catch {
      // Even an expired session or an Admin outage must not leave local cookies behind.
      console.warn("Could not revoke the Firebase session during logout.")
    }
  }
  const response = NextResponse.json({ status: "success" }, { headers: { "Cache-Control": "no-store" } })
  for (const key of ["session", "turaen_plan", CHALLENGE_COOKIE, RESET_COOKIE]) {
    response.cookies.set(key, "", { ...cookieOptions, maxAge: 0 })
  }
  return response
}
