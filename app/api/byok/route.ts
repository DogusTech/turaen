import { isByokProvider } from "@/lib/byok"
import { matchesRequestOrigin } from "@/lib/auth/same-origin"
import { CloudError, readJson } from "@/lib/server/bounded-json"
import { requestWindow } from "@/lib/server/request-window"

export const runtime = "nodejs"
export const maxDuration = 60
const reply = (data: object, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } })
const admit = requestWindow(120)

// Only explicit provider/resource identifiers are accepted, never a caller-supplied URL.
export async function POST(request: Request) {
  if (request.headers.has("origin") && !matchesRequestOrigin(request)) return reply({ error: "Use BYOK chat from the same origin." }, 403)
  const retry = admit(request)
  if (retry) return Response.json({ error: "Too many BYOK requests. Wait before trying again." },
    {status:429, headers:{"retry-after":String(retry), "cache-control":"no-store"}})
  const key = request.headers.get("x-api-key")?.trim()
  if (!key || key.length > 4096) return reply({ error: "Enter your provider API key in Settings. No Turaen account is needed." }, 401)
  let body
  try { body = await readJson(request, 2_000_000, 400) } catch (err) {
    return reply({ error: err instanceof CloudError ? err.message : "Invalid JSON." }, err instanceof CloudError ? err.status : 400)
  }
  const { provider, model, resource, messages } = body ?? {}
  if (!isByokProvider(provider) || typeof model !== "string" || !/^[\w./:-]{1,180}$/.test(model) ||
    !Array.isArray(messages) || !messages.length || messages.length > 200) return reply({ error: "Choose a provider and enter a valid model ID." }, 400)
  if (provider === "Azure OpenAI" && (typeof resource !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9-]{1,61}[a-zA-Z0-9]$/.test(resource) || !/^[\w.-]+$/.test(model))) return reply({error:"Enter the Azure resource name and deployment name."},400)
  if (messages.some(m => !m || !["user","assistant","system"].includes(m.role) || typeof m.content !== "string") || JSON.stringify(messages).length > 400_000)
    return reply({ error: "BYOK chat accepts text messages up to 400,000 characters per request." }, 400)
  const anthropic = provider === "Anthropic Claude"
  const azure = provider === "Azure OpenAI"
  const url = anthropic ? "https://api.anthropic.com/v1/messages" : azure ? `https://${resource}.openai.azure.com/openai/deployments/${encodeURIComponent(model)}/chat/completions?api-version=2024-10-21`
    : provider === "OpenRouter" ? "https://openrouter.ai/api/v1/chat/completions" : "https://api.openai.com/v1/chat/completions"
  const headers = new Headers({ "Content-Type": "application/json" })
  if (anthropic) { headers.set("x-api-key", key); headers.set("anthropic-version", "2023-06-01") }
  else if (azure) headers.set("api-key", key)
  else headers.set("Authorization", `Bearer ${key}`)
  const turns = messages.map(({ role, content }: {role:string;content:string}) => ({ role, content }))
  const payload = anthropic ? {model, max_tokens: 4096, system: turns.filter(m=>m.role==="system").map(m=>m.content).join("\n"), messages: turns.filter(m=>m.role!=="system")}
    : { ...(azure ? {} : { model }), messages: turns }
  try {
    const res = await fetch(url, {method:"POST", headers, body:JSON.stringify(payload), cache:"no-store", redirect:"error", signal:AbortSignal.any([request.signal, AbortSignal.timeout(55_000)])})
    if (!res.ok) {
      await res.body?.cancel()
      return reply({error:`Your provider returned HTTP ${res.status}. Check your key, model access, and provider balance.`},res.status >= 400 ? res.status : 502)
    }
    const result = await readJson(res, 4_194_304)
    const text = anthropic && Array.isArray(result.content) ? result.content.filter((p: {type:string})=>p.type==="text").map((p:{text:string})=>p.text).join("") : result.choices?.[0]?.message?.content
    return typeof text === "string" && text ? reply({response:text}) : reply({error:"The provider returned no text response."},502)
  } catch (err) {
    return reply({error:"The provider request was interrupted or unavailable."},request.signal.aborted ? 499 : err instanceof Error && err.name === "TimeoutError" ? 504 : 502)
  }
}
