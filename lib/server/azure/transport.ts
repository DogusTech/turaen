import "server-only"
import { readFile } from "node:fs/promises"
import { dependency } from "./insights"
import { CloudError, readJson } from "../bounded-json"
export { CloudError, readJson }

export async function within<T>(work: Promise<T>, ms = 6000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new CloudError(503, "Cloud service deadline exceeded.")), ms)
    })])
  } finally { clearTimeout(timer) }
}

export const audiences = {
  vault: "https://vault.azure.net", arm: "https://management.azure.com",
  logs: "https://api.loganalytics.io", cosmos: "https://cosmos.azure.com", blob: "https://storage.azure.com",
  ingestion: "https://monitor.azure.com", bus: "https://servicebus.azure.net",
} as const
type Service = keyof typeof audiences
export type PulseService = Service | "entra" | "ollama"
export type PulseStage = "identity" | "cosmos_read" | "cosmos_claim" | "receipt" | "archive_read" | "archive_blob" | "archive_marker" | "probe"
export type PulseReason = "missing_env" | "auth_error" | "container_not_private" | "timeout" | "upstream_http" | "unavailable" | "no_data" | "degraded"

export class AzureFailure extends CloudError {
  constructor(readonly reason: PulseReason, readonly httpStatus?: number, readonly service?: PulseService, readonly stage?: PulseStage) {
    super(503, `Azure operation failed: ${reason}.`)
  }
}

export function httpFailure(status: number) {
  return new AzureFailure(status === 401 || status === 403 ? "auth_error" : "upstream_http", status)
}

export async function azureJson(response: Response, limit: number) {
  try { return await readJson(response, limit) } catch (err) {
    throw new AzureFailure(err instanceof Error && err.name === "TimeoutError" ? "timeout" : "unavailable", response.status)
  }
}

export function scopedFailure(err: unknown, service: PulseService, stage?: PulseStage) {
  const known = err instanceof AzureFailure ? err : undefined
  return new AzureFailure(known?.reason ?? (err instanceof Error && err.name === "TimeoutError" ? "timeout" : "unavailable"),
    known?.httpStatus, known?.service ?? service, known?.stage ?? stage)
}
const cached = new Map<Service, { value: string; expires: number }>()
const pending = new Map<Service, Promise<string>>()

export function setting(name: string, pattern: RegExp) {
  const value = process.env[name]?.trim() || ""
  if (!value || !pattern.test(value)) throw new AzureFailure("missing_env")
  return value
}

async function issueToken(service: Service) {
  const tenant = setting("AZURE_TENANT_ID", /^[a-f\d-]{36}$/i)
  const client = setting("AZURE_CLIENT_ID", /^[a-f\d-]{36}$/i)
  const form = new URLSearchParams({ grant_type: "client_credentials", client_id: client, scope: `${audiences[service]}/.default` })
  // Vercel supplies the runtime assertion through its request context, not a client-selected Request header.
  const context = (globalThis as Record<symbol, { get?: () => { headers?: Record<string, string> } } | undefined>)[Symbol.for("@vercel/request-context")]
  const hostedAssertion = process.env.VERCEL === "1" ? context?.get?.()?.headers?.["x-vercel-oidc-token"] : undefined
  const assertion = process.env.AZURE_IDENTITY_MODE === "client-secret" ? undefined : process.env.AZURE_FEDERATED_TOKEN_FILE
    ? (await readFile(process.env.AZURE_FEDERATED_TOKEN_FILE, "utf8")).trim() : hostedAssertion || process.env.VERCEL_OIDC_TOKEN
  if (assertion) {
    form.set("client_assertion_type", "urn:ietf:params:oauth:client-assertion-type:jwt-bearer")
    form.set("client_assertion", assertion)
  } else if (process.env.AZURE_CLIENT_SECRET) form.set("client_secret", process.env.AZURE_CLIENT_SECRET)
  else throw new AzureFailure("missing_env")
  const response = await boundedFetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, { method: "POST", body: form })
  if (!response.ok) throw httpFailure(response.status)
  const data = await azureJson(response, 32768)
  if (typeof data?.access_token !== "string" || !Number.isFinite(Number(data.expires_in))) throw new AzureFailure("unavailable", response.status)
  cached.set(service, { value: data.access_token, expires: Date.now() + (Number(data.expires_in) - 90) * 1000 })
  return data.access_token as string
}

export async function token(service: Service) {
  const hit = cached.get(service)
  if (hit && hit.expires > Date.now()) return hit.value
  const flight = pending.get(service)
  if (flight) return flight
  const next = issueToken(service).catch(err => { throw scopedFailure(err, "entra", "identity") }).finally(() => pending.delete(service))
  pending.set(service, next)
  return next
}

export function boundedFetch(url: string, init: RequestInit = {}, ms = 5000) {
  const timeout = AbortSignal.timeout(ms)
  return fetch(url, { ...init, redirect: "error", cache: "no-store", signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout })
}

export async function azureFetch(service: Service, url: string, init: RequestInit = {}) {
  return dependency(service, async () => {
    const headers = new Headers(init.headers)
    const value = await token(service)
    headers.set("Authorization", service === "cosmos" ? encodeURIComponent(`type=aad&ver=1.0&sig=${value}`) : `Bearer ${value}`)
    return boundedFetch(url, { ...init, headers })
  }, res => res.status)
}
