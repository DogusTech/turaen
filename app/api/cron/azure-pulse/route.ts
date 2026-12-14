import { authorizedCron, pulse } from "@/lib/server/azure/pulse"
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60
const headers = { "cache-control": "no-store" }
export async function GET(request: Request) {
  if (!authorizedCron(request)) return Response.json({ error: "Unauthorized." }, { status: 401, headers })
  try {
    const result = await pulse()
    return Response.json(result, { status: result.healthy ? 200 : 503, headers })
  } catch {
    return Response.json({ error: "Pulse persistence or archive unavailable; completion not confirmed." }, { status: 503, headers })
  }
}
