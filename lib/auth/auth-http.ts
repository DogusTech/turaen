import { NextResponse } from "next/server"
import { AuthFailure } from "./code-policy"

export async function authBody(req: Request) {
  const origin = req.headers.get("origin")
  if (origin && origin !== new URL(req.url).origin) throw new AuthFailure("Invalid request origin.", 403)
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
    throw new AuthFailure("Expected JSON.", 415)
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new AuthFailure("Invalid request.")
  return body as Record<string, unknown>
}
export const cookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" }
export const reply = (data: unknown) => NextResponse.json(data, { headers: { "Cache-Control": "no-store" } })
export function authError(error: unknown) {
  const known = error instanceof AuthFailure
  return NextResponse.json({ error: known ? error.message : "Authentication is temporarily unavailable. Please try again." }, {
    status: known ? error.status : 503, headers: { "Cache-Control": "no-store", ...(known && error.retry ? { "Retry-After": String(error.retry) } : {}) },
  })
}
