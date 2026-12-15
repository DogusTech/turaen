import { authorizedCron, pulse } from "@/lib/server/azure/pulse"
import { inOperation, operation } from "@/lib/server/azure/insights"
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60
const headers = { "cache-control": "no-store" }
export async function GET(request: Request) {
  if (!authorizedCron(request)) return Response.json({ error: "Unauthorized." }, { status: 401, headers })
  const ctx=operation("cron.pulse")
  return inOperation(ctx,async()=>{
  try {
    const result = await pulse()
    ctx.finish(result.healthy?200:503)
    return Response.json(result, { status: result.healthy ? 200 : 503, headers })
  } catch {
    ctx.exception();ctx.finish(503)
    return Response.json({ error: "Pulse persistence or archive unavailable; completion not confirmed." }, { status: 503, headers })
  }
  })
}
