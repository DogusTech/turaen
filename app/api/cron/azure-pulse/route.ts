import { authorizedCron, pulse, pulseDiagnostic } from "@/lib/server/azure/pulse"
import { inOperation, operation } from "@/lib/server/azure/insights"
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60
const headers = { "cache-control": "no-store" }
export async function GET(request: Request) {
  if (!authorizedCron(request)) return Response.json({ error: "Unauthorized." }, { status: 401, headers })
  const ctx=operation("cron.pulse")
  return inOperation(ctx,async()=>{
    const started = new Date()
    try {
      const result = await pulse(started)
      const degraded = result.status === "completed" && !result.healthy
      const status = degraded ? 503 : 200
      ctx.finish(status)
      return Response.json(degraded ? { status: "completed", healthy: false, diagnostic: result.diagnostic } : result, { status, headers })
    } catch (err) {
      ctx.exception(); ctx.finish(503)
      return Response.json({ error: "Pulse completion not confirmed.", diagnostic: pulseDiagnostic(started, err) }, { status: 503, headers })
    }
  })
}
