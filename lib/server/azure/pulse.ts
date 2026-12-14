import "server-only"
import { createHash, timingSafeEqual } from "node:crypto"
import { isIP } from "node:net"
import { gzipSync } from "node:zlib"
import { azureFetch, boundedFetch, CloudError, readJson, setting } from "./transport"
import { createItem, findItem, privateBlob, pulseRows } from "./store"
import { embeddingProbe, ollamaConnection } from "./ollama"

export function authorizedCron(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || secret.length < 16) return false
  const hash = (s: string) => createHash("sha256").update(s).digest()
  return timingSafeEqual(hash(`Bearer ${secret}`), hash(request.headers.get("authorization") || ""))
}

async function armHealth() {
  const sub = setting("AZURE_SUBSCRIPTION_ID", /^[\da-f-]{36}$/i)
  const group = setting("AZURE_RESOURCE_GROUP", /^[\w().-]{1,90}$/)
  const vm = setting("AZURE_VM_NAME", /^[\w.-]{1,64}$/)
  const ip = process.env.AZURE_VM_PUBLIC_IP || ""
  if (!isIP(ip)) throw new Error()
  const base = `https://management.azure.com/subscriptions/${sub}/resourceGroups/${encodeURIComponent(group)}/providers`
  const [machine, ips] = await Promise.all([
    azureFetch("arm", `${base}/Microsoft.Compute/virtualMachines/${vm}/instanceView?api-version=2024-07-01`),
    azureFetch("arm", `${base}/Microsoft.Network/publicIPAddresses?api-version=2024-05-01`),
  ])
  if (!machine.ok || !ips.ok) throw new CloudError(503, `ARM instance view HTTP ${machine.status}; public IPs HTTP ${ips.status}.`)
  const state = (await readJson(machine, 131072)).statuses?.find((s: {code?: string}) => s.code?.startsWith("PowerState/"))?.code
  const addresses = await readJson(ips, 262144)
  if (!Array.isArray(addresses.value)) throw new Error()
  const ipPresent = addresses.value.some((a: { properties?: { ipAddress?: string } }) => a.properties?.ipAddress === ip)
  if (!ipPresent && addresses.nextLink) throw new Error()
  return { status: state === "PowerState/running" && ipPresent ? "ok" : "degraded", running: state === "PowerState/running", configuredIpInGroup: ipPresent }
}

async function metrics() {
  const workspace = setting("AZURE_LOGS_WORKSPACE_ID", /^[\da-f-]{36}$/i)
  const vm = setting("AZURE_VM_NAME", /^[\w.-]{1,64}$/)
  const sub = setting("AZURE_SUBSCRIPTION_ID", /^[\da-f-]{36}$/i)
  const group = setting("AZURE_RESOURCE_GROUP", /^[\w().-]{1,90}$/)
  const rid = `/subscriptions/${sub}/resourceGroups/${group}/providers/Microsoft.Compute/virtualMachines/${vm}`
  const response = await azureFetch("logs", `https://api.loganalytics.azure.com/v1/workspaces/${workspace}/query`, {
    method: "POST", headers: { "content-type": "application/json", Prefer: "wait=3" },
    body: JSON.stringify({ timespan: "PT30M", query: `Perf | where _ResourceId =~ '${rid}' and ObjectName in~ ('Processor','Processor Information') and CounterName == '% Processor Time' and InstanceName =~ '_Total' | summarize samples=count(), cpuPct=avg(CounterValue)` }),
  })
  if (!response.ok) throw new CloudError(503, `Workspace query HTTP ${response.status}.`)
  const data = await readJson(response, 32768)
  if (data.error) throw new Error()
  const row = data.tables?.[0]?.rows?.[0]
  if (!Array.isArray(row) || !Number.isSafeInteger(row[0]) || row[0] < 0 || (row[0] && !Number.isFinite(row[1]))) throw new Error()
  return { status: row[0] ? "ok" : "no-data", samples: row[0], meanCpuPct: row[0] ? row[1] : null }
}

async function ollamaHealth() {
  const { origin, headers } = await ollamaConnection()
  const res = await boundedFetch(`${origin}/api/version`, { headers })
  if (!res.ok) throw new CloudError(503, `Ollama version HTTP ${res.status}.`)
  if (typeof (await readJson(res, 4096)).version !== "string") throw new Error()
  return { status: "ok" }
}

async function ingest(at: string, slot: string, health: { arm: string; logs: string; ollama: string; embedding: string; cpu: number | null; latency: number | null; margin: number | null }) {
  const endpoint = setting("AZURE_LOGS_INGESTION_ENDPOINT", /^https:\/\/[a-z0-9.-]+\.ingest\.monitor\.azure\.com\/?$/i).replace(/\/$/, "")
  const dcr = setting("AZURE_LOGS_DCR_ID", /^dcr-[a-f0-9]{32}$/i)
  const stream = setting("AZURE_LOGS_STREAM", /^Custom-[A-Za-z][A-Za-z0-9_]{0,79}$/)
  const result = await azureFetch("ingestion", `${endpoint}/dataCollectionRules/${dcr}/streams/${stream}?api-version=2023-01-01`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify([{ TimeGenerated: at, PulseId: slot, ArmStatus: health.arm, LogsStatus: health.logs, OllamaStatus: health.ollama,
      EmbeddingStatus: health.embedding, CpuPct: health.cpu, EmbeddingMs: health.latency, RetrievalMargin: health.margin }]),
  })
  // HTTP acceptance is not evidence that a transformed record is already queryable.
  return result.status === 204 ? { status: "ok", accepted: true, httpStatus: 204 } : { status: "unavailable", accepted: false, httpStatus: result.status }
}

async function dailyAudit(today: string) {
  const day = new Date(Date.parse(`${today}T00:00:00Z`) - 86400000).toISOString().slice(0, 10)
  const pk = `pulse-${day}`
  if (await findItem(pk, "audit")) return "already-archived"
  const rows = await pulseRows(day)
  if (!rows.length) return "no-records"
  rows.sort((a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id))
  await privateBlob(`audit/${day}.json.gz`, gzipSync(JSON.stringify({ schema: 1, day, pulses: rows, expectedSlots: 48 })), true)
  await createItem({ id: "audit", pk, kind: "daily-audit", slots: rows.length, ttl: 35 * 86400 })
  return "archived"
}

export async function pulse(now = new Date()) {
  const day = now.toISOString().slice(0, 10)
  const id = `slot-${String(Math.floor((now.getUTCHours() * 60 + now.getUTCMinutes()) / 30)).padStart(2, "0")}`
  const pk = `pulse-${day}`
  const prior = await findItem(pk, id)
  let health = prior?.health
  if (!prior) {
    // A crashed/ambiguous invocation leaves an explicit claim rather than repeating paid work.
    if (!await createItem({ pk, id: `claim-${id}`, kind: "pulse-attempt", at: now.toISOString(), ttl: 35 * 86400 }))
      throw new Error("Pulse was claimed but completion is not confirmed.")
    const safe = <T>(fn: () => Promise<T>) => fn().catch((err: unknown) => ({
      status: "unavailable" as const, reason: err instanceof CloudError ? err.message : "Network, deadline or invalid upstream response.",
    }))
    const [arm, logs, ollama, embedding] = await Promise.all([safe(armHealth), safe(metrics), safe(ollamaHealth), safe(embeddingProbe)])
    const ingestion = await safe(() => ingest(now.toISOString(), `${day}/${id}`, {
      arm: arm.status, logs: logs.status, ollama: ollama.status, embedding: embedding.status,
      cpu: "meanCpuPct" in logs ? logs.meanCpuPct : null, latency: "elapsedMs" in embedding ? embedding.elapsedMs : null, margin: "retrievalMargin" in embedding ? embedding.retrievalMargin : null,
    }))
    health = { arm, logs, ollama, embedding, ingestion }
    if (!await createItem({ pk, id, at: now.toISOString(), kind: "pulse", health, ttl: 35 * 86400 }))
      health = (await findItem(pk, id))?.health
  }
  if (!health) throw new Error()
  const archive = await dailyAudit(day)
  const healthy = Object.values(health).every(v => (v as {status?: string})?.status === "ok")
  return { slot: `${day}/${id}`, healthy, health, archive }
}
