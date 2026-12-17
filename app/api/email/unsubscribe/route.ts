import { getAdminDb } from "@/lib/firebase-admin"
import { suppress } from "@/lib/server/feedback/checkin"
import { verifyToken } from "@/lib/server/feedback/message"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex",
  "Content-Security-Policy": "default-src 'none'; form-action 'self'; frame-ancestors 'none'" }

async function handle(req: Request) {
  try {
    const token = new URL(req.url).searchParams.get("token") ?? ""
    const key = verifyToken(token)
    if (!key) return new Response("Invalid unsubscribe link.", { status: 400, headers })
    if (req.method !== "POST") return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Turaen product notes</title><h1>Stop Turaen product notes?</h1><p>Your account will not change.</p><form method="post"><button name="List-Unsubscribe" value="One-Click">Unsubscribe</button></form></html>`,
      { headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } })
    // Both a mail provider's RFC 8058 POST and the confirmation form carry the signed URL.
    // Do not require cookies or read a potentially large multipart body.
    await suppress(getAdminDb(), key.emailId, key.uidId)
    return new Response("You are unsubscribed from Turaen product notes.", { headers })
  } catch { return new Response("Unsubscribe unavailable. Please reply to the email instead.", { status: 503, headers }) }
}
export { handle as GET, handle as POST }
