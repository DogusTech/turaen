import "server-only"
import { createHash } from "node:crypto"
import { azureFetch, AzureFailure, azureJson, CloudError, httpFailure, readJson, setting } from "./transport"

export const actorKey = (uid: string) => createHash("sha256").update(`turaen:azure:v1:${uid}`).digest("hex")
type Item = { id: string; pk: string; [key: string]: unknown }

function docs() {
  const account = setting("AZURE_COSMOS_DB", /^[a-z0-9-]{3,44}$/)
  const db = setting("AZURE_COSMOS_DATABASE", /^[\w-]{1,80}$/)
  const container = setting("AZURE_COSMOS_CONTAINER", /^[\w-]{1,80}$/)
  return `https://${account}.documents.azure.com/dbs/${db}/colls/${container}/docs`
}

function cosmos(pk: string, id: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set("x-ms-date", new Date().toUTCString())
  headers.set("x-ms-version", "2018-12-31")
  headers.set("x-ms-documentdb-partitionkey", JSON.stringify([pk]))
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json")
  return azureFetch("cosmos", docs() + (id ? `/${encodeURIComponent(id)}` : ""), { ...init, headers })
}

export async function createItem(item: Item) {
  const res = await cosmos(item.pk, "", { method: "POST", body: JSON.stringify(item) })
  if (res.status === 409) return false
  if (res.status !== 201) throw httpFailure(res.status)
  return true
}

export async function replaceItem(item: Item, etag: string) {
  if (!etag) throw new CloudError(503, "Missing state version.")
  const res = await cosmos(item.pk, item.id, {
    method: "PUT", headers: { "if-match": etag }, body: JSON.stringify(item),
  })
  if (res.status === 412) return false
  if (!res.ok) throw new CloudError(503, "Cosmos state update unavailable.")
  return true
}

export async function recentItems(pk: string, kind: "conversation" | "night-job") {
  const res = await cosmos(pk, "", {
    method: "POST", headers: { "content-type": "application/query+json", "x-ms-documentdb-isquery": "true" },
    body: JSON.stringify({
      query: "SELECT TOP 25 * FROM c WHERE c.kind = @kind ORDER BY c.updatedAt DESC",
      parameters: [{ name: "@kind", value: kind }],
    }),
  })
  if (!res.ok) throw new CloudError(503, "Cosmos list unavailable.")
  const data = await readJson(res, 2_000_000)
  if (!Array.isArray(data.Documents)) throw new CloudError(503, "Invalid Cosmos list response.")
  return data.Documents as Record<string, any>[]
}

export async function findItem(pk: string, id: string) {
  const res = await cosmos(pk, id)
  if (res.status === 404) return null
  if (!res.ok) throw httpFailure(res.status)
  return await azureJson(res, 131072)
}

export async function reserve(pk: string, id: string, cap: number, perMinute: number, cost = 1, upgrade = false) {
  // Conditional replacement makes concurrent reservations across Vercel instances linearizable.
  for (let i = 0; i < 3; i++) {
    const current = await findItem(pk, id)
    const minute = Math.floor(Date.now() / 60000)
    const used = current ? current.used : 0
    const recent = current?.minute === minute ? current.recent : 0
    if (![used, recent].every(n => Number.isFinite(n) && n >= 0) || (current && typeof current._etag !== "string"))
      throw new CloudError(503, "Invalid usage ledger.")
    if (recent >= perMinute) throw new CloudError(429, "Request rate exceeded. Try again next minute.", upgrade, 60 - Math.floor(Date.now() / 1000) % 60)
    if (used + cost > cap) throw new CloudError(429, `Cloud usage allowance reached. ${upgrade ? "Upgrade to Pro or wait for the quota to reset." : "Wait for the quota to reset or use your own provider key."}`, upgrade)
    const body = JSON.stringify({ pk, id, used: used + cost, minute, recent: recent + 1, ttl: 35 * 86400 })
    const res = await cosmos(pk, current ? id : "", {
      method: current ? "PUT" : "POST", body, headers: current ? { "if-match": current._etag } : {},
    })
    if (res.ok) return
    if (![409, 412].includes(res.status)) break
  }
  throw new CloudError(503, "Could not safely reserve cloud usage.")
}

export async function pulseRows(day: string) {
  let continuation: string | null = null
  const rows = []
  for (let page = 1; ; page++) {
    const headers = new Headers({ "content-type": "application/query+json", "x-ms-documentdb-isquery": "true", "x-ms-max-item-count": "48" })
    if (continuation) headers.set("x-ms-continuation", continuation)
    const res = await cosmos(`pulse-${day}`, "", {
      method: "POST", headers,
      body: JSON.stringify({ query: "SELECT c.id, c.at, c.health FROM c WHERE c.kind = 'pulse'" }),
    })
    if (!res.ok) throw httpFailure(res.status)
    const data = await azureJson(res, 131072)
    if (!Array.isArray(data?.Documents) || rows.length + data.Documents.length > 48) throw new AzureFailure("unavailable", res.status)
    rows.push(...data.Documents)
    continuation = res.headers.get("x-ms-continuation")
    if (!continuation) return rows
    if (page >= 6) throw new AzureFailure("unavailable", res.status)
  }
}

async function privateDestination(path: string) {
  const account = setting("AZURE_STORAGE_ACCOUNT", /^[a-z0-9]{3,24}$/)
  const container = setting("AZURE_BLOB_CONTAINER", /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/)
  const base = `https://${account}.blob.core.windows.net/${container}`
  const headers = { "x-ms-version": "2023-11-03", "x-ms-date": new Date().toUTCString() }
  const acl = await azureFetch("blob", `${base}?restype=container`, { method: "HEAD", headers })
  if (!acl.ok) throw httpFailure(acl.status)
  if (acl.headers.get("x-ms-blob-public-access")) throw new AzureFailure("container_not_private", acl.status)
  return { url: `${base}/${path.split("/").map(encodeURIComponent).join("/")}`, headers }
}

export async function readPrivateBlob(path: string) {
  const { url, headers } = await privateDestination(path)
  const res = await azureFetch("blob", url, { headers })
  if (res.status === 404) throw new CloudError(404, "Backup not found.")
  if (!res.ok) throw new CloudError(503, "Private backup read unavailable.")
  return readJson(res, 360000)
}

export async function privateBlob(path: string, data: Uint8Array, zipped = false) {
  const { url, headers } = await privateDestination(path)
  const res = await azureFetch("blob", url, {
    method: "PUT", headers: { ...headers, "x-ms-blob-type": "BlockBlob", "if-none-match": "*", "content-type": zipped ? "application/gzip" : "application/json" },
    body: Buffer.from(data),
  })
  const code = res.headers.get("x-ms-error-code")
  if ((res.status === 412 && code === "ConditionNotMet") || ([409, 412].includes(res.status) && code === "BlobAlreadyExists")) return false
  if (res.status !== 201) throw httpFailure(res.status)
  return true
}
