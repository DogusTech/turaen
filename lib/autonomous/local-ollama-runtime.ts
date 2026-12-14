export function loopbackOrigin(base: string) {
  const url = new URL(base)
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Local Ollama requires a loopback server.")
  }
  return url.origin
}

export function localContextLimit(info: { model_info?: Record<string, unknown>; parameters?: string }) {
  const meta = info.model_info || {}
  const native = Number(meta[`${meta["general.architecture"]}.context_length`] ??
    Object.entries(meta).find(([k]) => k.endsWith(".context_length"))?.[1])
  const configured = Number(info.parameters?.match(/^\s*num_ctx\s+(\d+)/m)?.[1])
  const limits = [native, configured].filter(n => Number.isSafeInteger(n) && n > 0)
  return Math.min(32768, ...(limits.length ? limits : [2048]))
}

export async function inspectLocalModel(base: string, model: string, signal: AbortSignal, request = fetch) {
  const origin = loopbackOrigin(base)
  if (/(?:^|[:-])cloud(?:$|[-:])/i.test(model)) throw new Error("Select a locally installed model, not an Ollama cloud model.")
  const show = await request(`${origin}/api/show`, {
    method: "POST", redirect: "error", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model }), signal,
  })
  if (!show.ok) throw new Error(`Could not inspect installed Ollama model ${model} (HTTP ${show.status}).`)
  const info = await show.json()
  if (info.remote_model || info.remote_host) throw new Error("Select a locally installed model, not an Ollama cloud model.")
  return localContextLimit(info)
}
