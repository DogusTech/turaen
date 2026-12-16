/** Only send managed credentials to Azure AI resource endpoints. */
export function azureProviderUrl(raw: string): URL | null {
  try {
    const url = new URL(raw)
    if (url.protocol !== "https:" || url.port || url.username || url.password || url.hash ||
      !/^[a-z\d-]+\.(?:openai\.azure\.com|services\.ai\.azure\.com|cognitiveservices\.azure\.com)$/i.test(url.hostname) ||
      [...url.searchParams.keys()].some(k => k !== "api-version")) return null
    return url
  } catch { return null }
}

export function providerSignal(signal?: AbortSignal) {
  const deadline = AbortSignal.timeout(270_000)
  return signal ? AbortSignal.any([signal, deadline]) : deadline
}

export async function providerText(response: Response, limit: number) {
  if (!response.body) throw new Error("Missing provider response.")
  const reader = response.body.getReader(), decoder = new TextDecoder()
  let text = "", bytes = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return text + decoder.decode()
      if ((bytes += value.length) > limit) throw new Error("Provider response exceeds limit.")
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

/** Bounded SSE records; releasing the iterator cancels even a still-open upstream. */
export async function* providerEvents(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) throw new Error("Missing provider stream.")
  const decoder = new TextDecoder()
  let buffer = "", data: string[] = [], size = 0, bytes = 0, skipLF = false
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if ((bytes += value?.length || 0) > 8_388_608) throw new Error("Provider stream exceeds limit.")
      let chunk = decoder.decode(value, { stream: !done })
      if (skipLF && chunk.startsWith("\n")) chunk = chunk.slice(1)
      skipLF = chunk.endsWith("\r")
      const lines = (buffer + chunk).split(/\r\n|\r|\n/)
      buffer = lines.pop() || ""
      if (buffer.length > 1_048_576) throw new Error("Provider frame exceeds limit.")
      if (done) lines.push(buffer, "")
      for (const line of lines) {
        if (!line) {
          if (data.length) yield data.join("\n")
          data = []; size = 0
        } else if (line.startsWith("data:")) {
          if ((size += line.length) > 1_048_576) throw new Error("Provider frame exceeds limit.")
          data.push(line.slice(5).replace(/^ /, ""))
        }
      }
      if (done) return
    }
  } finally {
    void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
