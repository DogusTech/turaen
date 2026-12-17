import "server-only"
import { createHash, timingSafeEqual } from "node:crypto"
import { isIP } from "node:net"
import { gzipSync } from "node:zlib"
import { azureFetch, AzureFailure, azureJson, boundedFetch, httpFailure, scopedFailure, setting, type PulseService, type PulseStage } from "./transport"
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
  if (!isIP(ip)) throw new AzureFailure("missing_env")
  const base = `https://management.azure.com/subscriptions/${sub}/resourceGroups/${encodeURIComponent(group)}/providers`
  const [machine, ips] = await Promise.all([
    azureFetch("arm", `${base}/Microsoft.Compute/virtualMachines/${vm}/instanceView?api-version=2024-07-01`),
    azureFetch("arm", `${base}/Microsoft.Network/publicIPAddresses?api-version=2024-05-01`),
  ])
  if (!machine.ok || !ips.ok) throw httpFailure(!machine.ok ? machine.status : ips.status)
  const state = (await azureJson(machine, 131072))?.statuses?.find((s: {code?: string}) => s.code?.startsWith("PowerState/"))?.code
  const addresses = await azureJson(ips, 262144)
  if (!Array.isArray(addresses?.value)) throw new AzureFailure("unavailable", ips.status)
  const ipPresent = addresses.value.some((a: { properties?: { ipAddress?: string } }) => a.properties?.ipAddress === ip)
  if (!ipPresent && addresses.nextLink) throw new AzureFailure("unavailable", ips.status)
  return { status: state === "PowerState/running" && ipPresent ? "ok" : "degraded", httpStatus: machine.status, running: state === "PowerState/running", configuredIpInGroup: ipPresent }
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
  if (!response.ok) throw httpFailure(response.status)
  const data = await azureJson(response, 32768)
  const row = data?.tables?.[0]?.rows?.[0]
  if (data?.error || !Array.isArray(row) || !Number.isSafeInteger(row[0]) || row[0] < 0 || (row[0] && !Number.isFinite(row[1]))) throw new AzureFailure("unavailable", response.status)
  return { status: row[0] ? "ok" : "no-data", httpStatus: response.status, samples: row[0], meanCpuPct: row[0] ? row[1] : null }
}

async function ollamaHealth() {
  const { origin, headers } = await ollamaConnection()
  const res = await boundedFetch(`${origin}/api/version`, { headers })
  if (!res.ok) throw httpFailure(res.status)
  if (typeof (await azureJson(res, 4096))?.version !== "string") throw new AzureFailure("unavailable", res.status)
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
  return result.status === 204 ? { status: "ok", accepted: true, httpStatus: 204 } : { status: "unavailable", accepted: false, httpStatus: result.status, reason: httpFailure(result.status).reason }
}

async function step<T>(stage: PulseStage, service: PulseService, work: () => Promise<T>) {
  try { return await work() } catch (err) { throw scopedFailure(err, service, stage) }
}

export function pulseSlot(now: Date) {
  return `${now.toISOString().slice(0, 10)}/slot-${String(Math.floor((now.getUTCHours() * 60 + now.getUTCMinutes()) / 30)).padStart(2, "0")}`
}

export function pulseDiagnostic(now: Date, err: unknown) {
  const failure = scopedFailure(err, "cosmos", "receipt")
  return { slot: pulseSlot(now), stage: failure.stage, service: failure.service, httpStatus: failure.httpStatus ?? null, reason: failure.reason }
}

async function dailyAudit(today: string) {
  const day = new Date(Date.parse(`${today}T00:00:00Z`) - 86400000).toISOString().slice(0, 10)
  const pk = `pulse-${day}`
  if (await step("archive_read", "cosmos", () => findItem(pk, "audit"))) return "already-archived"
  const rows = await step("archive_read", "cosmos", () => pulseRows(day))
  if (!rows.length) return "no-records"
  rows.sort((a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id))
  await step("archive_blob", "blob", () => privateBlob(`audit/${day}.json.gz`, gzipSync(JSON.stringify({ schema: 1, day, pulses: rows, expectedSlots: 48 })), true))
  await step("archive_marker", "cosmos", () => createItem({ id: "audit", pk, kind: "daily-audit", slots: rows.length, ttl: 35 * 86400 }))
  return "archived"
}

export async function pulse(now = new Date()) {
  const slot = pulseSlot(now)
  const [day, id] = slot.split("/")
  const pk = `pulse-${day}`
  const prior = await step("cosmos_read", "cosmos", () => findItem(pk, id))
  let health = prior?.health
  if (!prior) {
    // A crashed/ambiguous invocation leaves an explicit claim rather than repeating paid work.
    if (!await step("cosmos_claim", "cosmos", () => createItem({ pk, id: `claim-${id}`, kind: "pulse-attempt", at: now.toISOString(), ttl: 35 * 86400 })))
      return { slot, status: "already_claimed" as const, stage: "cosmos_claim", service: "cosmos", httpStatus: 409, reason: "claim_conflict" }
    const safe = <T>(service: PulseService, fn: () => Promise<T>) => step("probe", service, fn).catch(err => ({
      status: "unavailable" as const, ...pulseDiagnostic(now, err),
    }))
    const [arm, logs, ollama, embedding] = await Promise.all([safe("arm", armHealth), safe("logs", metrics), safe("ollama", ollamaHealth), safe("ollama", embeddingProbe)])
    const ingestion = await safe("ingestion", () => ingest(now.toISOString(), slot, {
      arm: arm.status, logs: logs.status, ollama: ollama.status, embedding: embedding.status,
      cpu: "meanCpuPct" in logs ? logs.meanCpuPct : null, latency: "elapsedMs" in embedding ? embedding.elapsedMs : null, margin: "retrievalMargin" in embedding ? embedding.retrievalMargin : null,
    }))
    health = { arm, logs, ollama, embedding, ingestion }
    if (!await step("receipt", "cosmos", () => createItem({ pk, id, at: now.toISOString(), kind: "pulse", health, ttl: 35 * 86400 })))
      health = (await step("receipt", "cosmos", () => findItem(pk, id)))?.health
  }
  if (!health) throw new AzureFailure("unavailable", undefined, "cosmos", "receipt")
  const archive = await dailyAudit(day)
  // Old receipts contain free-text probe reasons. Never copy those into diagnostics.
  const probes = ["arm", "logs", "ollama", "embedding", "ingestion"] as const
  const failed = probes.find(k => health[k]?.status === "unavailable") ?? probes.find(k => health[k]?.status !== "ok")
  const item = failed && health[failed]
  const diagnostic = failed ? {
    slot, stage: item?.stage === "identity" ? "identity" : "probe",
    service: item?.service === "entra" || item?.service === "vault" ? item.service : failed === "embedding" ? "ollama" : failed,
    httpStatus: Number.isInteger(item?.httpStatus) && item.httpStatus >= 100 && item.httpStatus <= 599 ? item.httpStatus : null,
    reason: ["auth_error", "missing_env", "timeout", "upstream_http", "unavailable"].includes(item?.reason) ? item.reason :
      item?.status === "no-data" ? "no_data" : item?.status === "degraded" ? "degraded" : "unavailable",
  } : undefined
  return { slot, status: "completed" as const, healthy: !failed, health, archive, diagnostic }
}
