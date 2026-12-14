import "server-only"
import { isIP } from "node:net"
import { providerSecret } from "./secrets"
import { boundedFetch, CloudError, readJson } from "./transport"

export async function ollamaConnection() {
  let url: URL
  try { url = new URL(process.env.AZURE_OLLAMA_URL || "") } catch { throw new CloudError(503, "Hosted Ollama endpoint is not configured.") }
  // Never send prompts or gateway credentials to plaintext Ollama on a public VM.
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/")
    throw new CloudError(503, "Hosted Ollama requires an HTTPS gateway origin.")
  if (isIP(url.hostname) && url.hostname !== process.env.AZURE_VM_PUBLIC_IP) throw new CloudError(503, "Unexpected Ollama VM address.")
  const key = await providerSecret("AZURE_OLLAMA_TOKEN")
  if (!key) throw new CloudError(503, "Ollama gateway authentication is not configured.")
  return { origin: url.origin, headers: { authorization: `Bearer ${key}`, "content-type": "application/json" } }
}

export async function generate(connection: Awaited<ReturnType<typeof ollamaConnection>>, model: string, prompt: string, signal: AbortSignal) {
  const result = await boundedFetch(`${connection.origin}/api/chat`, {
    method: "POST", headers: connection.headers, signal,
    body: JSON.stringify({ model, stream: false, think: false, keep_alive: 0,
      messages: [{ role: "user", content: prompt }], options: { num_ctx: 4096, num_predict: 384 } }),
  }, 35000)
  if (!result.ok) throw new CloudError(502, "Hosted Ollama rejected the request.")
  const data = await readJson(result, 32768)
  if (data.done !== true || typeof data.message?.content !== "string" || !data.message.content.trim() || data.message.content.length > 12000)
    throw new CloudError(502, "Invalid hosted model response.")
  return data.message.content as string
}

export async function embeddingProbe() {
  const model = process.env.AZURE_OLLAMA_EMBED_MODEL
  if (!model || !/^[a-z0-9][a-z0-9._:/-]{0,79}$/i.test(model)) throw new CloudError(503, "Embedding model is not configured.")
  const { origin, headers } = await ollamaConnection()
  const start = performance.now()
  const result = await boundedFetch(`${origin}/api/embed`, {
    headers, method: "POST", body: JSON.stringify({ model, keep_alive: 0, truncate: false, input: [
      "Search a sample repository for the module that verifies identity before accepting a request.",
      "sample/src/auth.ts: verifies the signed user identity token and authorizes incoming requests.",
      "sample/styles/palette.css: defines neutral colors and typographic scale for the website.",
    ] }),
  }, 12000)
  if (!result.ok) throw new CloudError(503, `Embedding provider HTTP ${result.status}.`)
  const { embeddings } = await readJson(result, 512000)
  const dims = embeddings?.[0]?.length
  if (!Array.isArray(embeddings) || embeddings.length !== 3 || !Number.isInteger(dims) || dims < 1 || dims > 4096 ||
      !embeddings.every(v => Array.isArray(v) && v.length === dims && v.every(Number.isFinite))) throw new CloudError(503, "Malformed embedding response.")
  const [query, relevant, unrelated] = embeddings as number[][]
  const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0)
  const cosine = (a: number[], b: number[]) => dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b))
  const margin = cosine(query, relevant) - cosine(query, unrelated)
  if (!Number.isFinite(margin)) throw new CloudError(503, "Degenerate embedding response.")
  return { status: margin > 0 ? "ok" : "degraded", dimensions: dims, retrievalMargin: Number(margin.toFixed(4)), elapsedMs: Math.round(performance.now() - start) }
}
