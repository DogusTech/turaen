import "server-only"
import { azureFetch, AzureFailure, azureJson, httpFailure, scopedFailure } from "./transport"

const names = { AZURE_FOUNDRY_API_KEY: "azure-foundry-api-key", ELEVENLABS_API_KEY: "elevenlabs-api-key", AZURE_OLLAMA_TOKEN: "azure-ollama-token" } as const
type Name = keyof typeof names
const cache = new Map<Name, { value: string | undefined; until: number; failure?: AzureFailure }>()
const pending = new Map<Name, Promise<string | undefined>>()

export async function providerSecret(name: Name): Promise<string | undefined> {
  const raw = process.env.AZURE_VAULT_URL
  if (!raw) return process.env[name]
  const hit = cache.get(name)
  if (hit && hit.until > Date.now()) {
    if (hit.failure) throw hit.failure
    return hit.value
  }
  const existing = pending.get(name)
  if (existing) return existing
  const flight = (async () => {
    try {
      const url = new URL(raw)
      if (!/^https:\/\/[a-z0-9-]+\.vault\.azure\.net\/$/i.test(url.href)) throw new Error()
      const res = await azureFetch("vault", `${url.origin}/secrets/${names[name]}?api-version=7.4`)
      if (!res.ok) throw httpFailure(res.status)
      const value = (await azureJson(res, 65536))?.value
      if (typeof value !== "string" || !value.trim()) throw new AzureFailure("unavailable", res.status)
      cache.set(name, { value, until: Date.now() + 300000 })
      return value
    } catch (err) {
      const fallback = process.env.AZURE_ALLOW_ENV_SECRET_FALLBACK
      const allowEnv = fallback === "true" || (fallback == null && process.env.NODE_ENV === "development" && !process.env.VERCEL)
      const value = allowEnv ? process.env[name] : undefined
      const failure = !value && name === "AZURE_OLLAMA_TOKEN" ? scopedFailure(err, "vault") : undefined
      cache.set(name, { value, until: Date.now() + 15000, failure })
      if (failure) throw failure
      return value
    }
  })().finally(() => pending.delete(name))
  pending.set(name, flight)
  return flight
}

export async function chatProviderEnv() {
  return {
    AZURE_FOUNDRY_ENDPOINT: process.env.AZURE_FOUNDRY_ENDPOINT,
    AZURE_OPENAI_RESPONSES_ENDPOINT: process.env.AZURE_OPENAI_RESPONSES_ENDPOINT,
    AZURE_FOUNDRY_API_KEY: await providerSecret("AZURE_FOUNDRY_API_KEY"),
  }
}
