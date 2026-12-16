export class CloudError extends Error {
  constructor(readonly status: number, message: string, readonly upgrade = false, readonly retryAfter?: number) { super(message) }
}

export async function readJson(input: Request | Response, limit: number, status = 502) {
  const reader = input.body?.getReader()
  if (!reader) throw new CloudError(status, "Missing body.")
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if ((bytes += value.length) > limit) {
        void reader.cancel().catch(() => {})
        throw new CloudError(status === 400 ? 413 : status, "Payload exceeds the size limit.")
      }
      chunks.push(value)
    }
    try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) }
    catch { throw new CloudError(status, "Invalid JSON.") }
  } finally { reader.releaseLock() }
}
