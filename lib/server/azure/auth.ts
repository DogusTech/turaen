import "server-only"
import { getAdminAuth } from "@/lib/firebase-admin"
import { CloudError, within } from "./transport"
import { isLocalhostHostname } from "@/lib/plan-entitlements"
import { cloudIdentity } from "@/lib/auth/cloud-identity"

const verified = new WeakMap<Request, string>()

export async function verifiedUid(request: Request) {
  const cached = verified.get(request)
  if (cached) return cached
  const bearer = request.headers.get("authorization")
  const origin = request.headers.get("origin")
  const target = new URL(request.url)
  let sameOrigin = origin === target.origin
  if (!sameOrigin && origin && isLocalhostHostname(target.hostname)) {
    try {
      const browser = new URL(origin)
      sameOrigin = browser.origin === origin && browser.protocol === target.protocol && browser.port === target.port &&
        isLocalhostHostname(browser.hostname) && browser.host === request.headers.get("host")
    } catch { /* Malformed origins never match. */ }
  }
  const sameOriginRead = !origin && request.method === "GET" && request.headers.get("sec-fetch-site") === "same-origin"
  if ((origin || !bearer) && !sameOrigin && !sameOriginRead) throw new CloudError(403, "Same-origin request required.")
  const cookies = request.headers.get("cookie") || ""
  const session = /(?:^|;\s*)session=([^;]+)/.exec(cookies)?.[1]
  const id = /(?:^|;\s*)__session=([^;]+)/.exec(cookies)?.[1]
  try {
    const auth = bearer?.startsWith("Bearer ") ? await within(getAdminAuth().verifyIdToken(bearer.slice(7), true))
      : !bearer && session ? await within(getAdminAuth().verifySessionCookie(session, true))
      : !bearer && id ? await within(getAdminAuth().verifyIdToken(id, true)) : null
    if (auth?.uid && cloudIdentity(auth.firebase?.sign_in_provider,auth.email_verified)) {
      verified.set(request, auth.uid)
      return auth.uid
    }
  } catch (err) {
    if (err instanceof CloudError) throw err
    if (!/^auth\/(?:argument-error|invalid-argument|invalid-id-token|invalid-session-cookie|id-token-expired|id-token-revoked|session-cookie-expired|session-cookie-revoked|user-disabled|user-not-found)$/.test(String((err as {code?: string})?.code)))
      throw new CloudError(503, "Identity verification unavailable.")
  }
  throw new CloudError(401, "Sign in to use Azure workloads.")
}
