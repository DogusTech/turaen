import { cookies } from "next/headers"
import { getAdminAuth } from "@/lib/firebase-admin"
import { reply } from "@/lib/auth/auth-http"

// The desktop handoff creates an HttpOnly session, not a Firebase renderer user.
export async function GET() {
  const session = (await cookies()).get("session")?.value
  if (session) {
    try {
      const claims = await getAdminAuth().verifySessionCookie(session, true)
      return reply({ member: { email: claims.email ?? null, displayName: typeof claims.name === "string" ? claims.name : null } })
    } catch { /* Invalid or revoked sessions must not hydrate a member profile. */ }
  }
  return reply({ member: null })
}
