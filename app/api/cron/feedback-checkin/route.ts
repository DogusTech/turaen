import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin"
import { authorizedCron } from "@/lib/server/azure/pulse"
import { runCheckin } from "@/lib/server/feedback/checkin"
import { settings } from "@/lib/server/feedback/message"
import { zohoMailer } from "@/lib/email/zoho.cjs"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60
const headers = { "Cache-Control": "no-store" }
export async function GET(request: Request) {
  if (!authorizedCron(request)) return Response.json({ error: "Unauthorized." }, { status: 401, headers })
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { ...headers, Allow: "GET" } })
  try {
    const params = new URL(request.url).searchParams
    const dry = params.has("dryRun") || process.env.VERCEL_ENV !== "production"
    const result = await runCheckin(getAdminAuth(), getAdminDb(), settings(), dry, () => {
      const { transport } = zohoMailer()
      return mail => transport.sendMail(mail)
    })
    return Response.json(result, { status: result.held ? 503 : 200, headers })
  } catch {
    return Response.json({ error: "Check-in unavailable. Check campaign import, database access and server configuration." }, { status: 503, headers })
  }
}
