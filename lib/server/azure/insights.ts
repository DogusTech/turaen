import "server-only"
import { AsyncLocalStorage } from "node:async_hooks"
import { randomBytes } from "node:crypto"
import { after } from "next/server"

type Route = "chat.managed" | "night.jobs.create" | "night.jobs.read" | "night.worker" | "conversation.read" | "ollama.hosted" | "cron.pulse"
type Dependency = "foundry" | "responses" | "hosted-model" | "cosmos" | "bus" | "vault" | "arm" | "logs" | "blob" | "ingestion"
type Context = ReturnType<typeof operation>
const active = new AsyncLocalStorage<Context>()
const span = () => randomBytes(8).toString("hex")
const duration = (ms: number) => new Date(Math.min(86_399_999, Math.max(0, ms))).toISOString().slice(11, 23)

function destination() {
  const fields = Object.fromEntries((process.env.AZURE_APPLICATIONINSIGHTS_CONNECTION_STRING || process.env.APPLICATIONINSIGHTS_CONNECTION_STRING || "").split(";")
    .map(pair => pair.split("=", 2)).filter(pair => pair.length === 2).map(([k, v]) => [k.toLowerCase().trim(), v.trim()]))
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(fields.instrumentationkey || "")) return null
  const origin = (fields.ingestionendpoint || "https://dc.services.visualstudio.com").replace(/\/$/, "")
  if (!/^https:\/\/(?:dc\.services\.visualstudio\.com|[\w.-]+\.in\.applicationinsights\.azure\.com)$/i.test(origin)) return null
  return { key: fields.instrumentationkey, url: `${origin}/v2/track` }
}

export function operation(route: Route) {
  const target = destination()
  const started = Date.now(), trace = randomBytes(16).toString("hex"), id = span()
  const batch: object[] = []
  let closed = false
  function event(type: "Request" | "RemoteDependency" | "Exception", data: object, at: number) {
    if (!target || closed) return
    batch.push({
      name: `Microsoft.ApplicationInsights.${target.key.replaceAll("-", "")}.${type}`,
      time: new Date(at).toISOString(), iKey: target.key,
      tags: { "ai.operation.id": trace, "ai.operation.name": route, ...(type !== "Request" && { "ai.operation.parentId": id }) },
      data: { baseType: `${type}Data`, baseData: { ver: 2, ...data } },
    })
  }
  return {
    dep(name: Dependency, start: number, code: number) {
      if (batch.length < 48) event("RemoteDependency", {
        id: span(), name, type: "HTTP", target: name, resultCode: String(code), success: code < 400,
        duration: duration(Date.now() - start),
      }, start)
    },
    exception() {
      if (batch.length < 50) event("Exception", { exceptions: [{ typeName: "CloudOperationFailure", message: "Cloud operation failed." }] }, Date.now())
    },
    finish(code: number) {
      if (closed) return
      event("Request", { id, name: route, duration: duration(Date.now() - started), responseCode: String(code), success: code < 400 }, started)
      closed = true
      if (!target || !batch.length) return
      const exportBatch = async () => {
        try {
          const response = await fetch(target.url, { method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify(batch), signal: AbortSignal.timeout(3000), redirect: "error", cache: "no-store" })
          if (!response.ok || response.status === 206) console.warn("Application Insights did not confirm the batch.")
        } catch { console.warn("Application Insights ingestion unavailable.") }
      }
      try { after(exportBatch) } catch { console.warn("Application Insights export could not be scheduled.") }
    },
  }
}

export const inOperation = <T>(context: Context, fn: () => T) => active.run(context, fn)
export async function dependency<T>(name: Dependency, work: () => Promise<T>, status: (result: T) => number) {
  const context = active.getStore()
  const start = Date.now()
  try { const result = await work(); context?.dep(name, start, status(result)); return result }
  catch (error) { context?.dep(name, start, 503); throw error }
}
