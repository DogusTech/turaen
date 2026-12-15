import { NextResponse } from "next/server"
import { AuthFailure } from "./code-policy"
import { matchesRequestOrigin } from "./same-origin"

export async function authBody(req: Request) {
  const origin = req.headers.get("origin")
  if (origin && !matchesRequestOrigin(req)) throw new AuthFailure("Invalid request origin.", 403)
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
    throw new AuthFailure("Expected JSON.", 415)
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new AuthFailure("Invalid request.")
  return body as Record<string, unknown>
}
export const cookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" }
export const reply = (data: unknown) => NextResponse.json(data, { headers: { "Cache-Control": "no-store" } })
export function authError(error: unknown, operation = "sign-in", message = "We couldn't complete sign-in. Try again or choose another sign-in method.") {
  const known = error instanceof AuthFailure
  if (!known) {
    const code = String((error as {code?: unknown} | null)?.code ?? "unknown")
    const cause = error as {name?:string; activityId?:string} | null
    console.error("Authentication operation failed", { operation, code: /^[\w/-]{1,64}$/.test(code) ? code : "unknown", name: cause?.name, activityId: cause?.activityId })
  }
  return NextResponse.json({ error: known ? error.message : message }, {
    status: known ? error.status : 503, headers: { "Cache-Control": "no-store", ...(known && error.retry ? { "Retry-After": String(error.retry) } : {}) },
  })
}
