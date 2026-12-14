/**
 * Azure OpenAI **Responses** client for `GPT-6.2 Astra` (`gpt-6.2-astra`).
 *
 * The Responses surface is a *stateful, item-oriented* API (distinct from the
 * legacy chat-completions `v1` surface): the system prompt goes in
 * `instructions`, the conversation is flattened into the `input` array, and
 * reasoning is tuned with `reasoning: { effort }`. Streaming emits typed SSE
 * events (`response.output_text.delta`, `response.completed`).
 *
 * The endpoint URL is read *strictly* from `AZURE_OPENAI_RESPONSES_ENDPOINT`
 * and the API key from `AZURE_FOUNDRY_API_KEY`. Neither value is ever
 * hardcoded, logged, or echoed back to the client.
 *
 * This module is dependency-free so it can be imported from a Next.js route
 * handler, the Electron main process or a test harness.
 */

import {
  AZURE_RESPONSES_MAX_OUTPUT_TOKENS,
  AZURE_RESPONSES_MODEL,
  isAstraModel,
} from "./model-capabilities"
import { classifyFetchError, describeFetchFailure, isAbortError } from "./network-resilience"
import type { ContentPart } from "./multimodal"

/** Reasoning effort levels the composer exposes for GPT-6.2 Astra. */
export type ResponsesReasoningEffort = "low" | "medium" | "high"

/**
 * A single Responses `input` entry. Text turns use `input_text`; attached
 * images use `input_image`, which both the Responses API and Azure accept.
 */
export interface ResponsesInputMessage {
  role: "user" | "assistant"
  content:
    | string
    | Array<
        | { type: "input_text"; text: string }
        | { type: "input_image"; image_url: string }
      >
}

export interface ResponsesChatOptions {
  /** Approved model id. Defaults to `gpt-6.2-astra`. */
  model?: string
  /** Conversation turns flattened into the Responses `input` array. */
  input: ResponsesInputMessage[]
  /** Top-level system prompt (Responses `instructions`). */
  instructions?: string
  /** Reasoning effort for this request; maps to `reasoning.effort`. */
  reasoningEffort?: ResponsesReasoningEffort
  /** Hard cap on generated tokens; clamped to the model's output limit. */
  maxOutputTokens?: number
  /** Enable SSE streaming. Defaults to false. */
  stream?: boolean
  /** Sampling temperature. Omitted when reasoning effort is set. */
  temperature?: number
  /** Upstream cancellation. Aborting releases the HTTP connection. */
  signal?: AbortSignal
  /** Environment override, useful for tests. */
  env?: Record<string, string | undefined>
  /** Streaming callback. Only used when `stream` is true. */
  onToken?: (token: string) => void
}

export interface ResponsesChatResult {
  ok: boolean
  model: string
  content: string
  status: number
  /** Actionable, user-facing failure message when ok === false. */
  error?: string
  /** Stable machine-readable error code for the UI/agent loop. */
  errorCode?:
    | "MISSING_ENDPOINT"
    | "MISSING_API_KEY"
    | "INVALID_MODEL"
    | "NETWORK_ERROR"
    | "ABORTED"
    | "HTTP_ERROR"
    | "EMPTY_RESPONSE"
}


/** Resolved Responses endpoint + key, read from the environment at call time. */
export function resolveResponsesConfig(env: Record<string, string | undefined> = process.env): {
  endpoint: string
  apiKey: string
} {
  // Endpoint may be configured as the full Responses URL or as a bare base URL.
  const rawEndpoint = String(env.AZURE_OPENAI_RESPONSES_ENDPOINT ?? "").trim().replace(/\/+$/, "")
  const endpoint = /\/responses$/i.test(rawEndpoint)
    ? rawEndpoint
    : rawEndpoint
    ? `${rawEndpoint}/responses`
    : ""
  // Reuse the existing Azure AI Foundry key; never read or log its value.
  const apiKey = String(env.AZURE_FOUNDRY_API_KEY ?? "").trim()
  return { endpoint, apiKey }
}

/** True when the Responses endpoint and an Azure API key are both configured. */
export function isResponsesConfigured(env: Record<string, string | undefined> = process.env): boolean {
  const { endpoint, apiKey } = resolveResponsesConfig(env)
  return endpoint.length > 0 && apiKey.length > 0
}

/** Clamps a requested output token budget to the model's documented limit. */
export function clampResponsesMaxTokens(requested?: number): number {
  const value = Math.floor(Number(requested) || 0)
  if (value <= 0) return 8_192
  return Math.min(value, AZURE_RESPONSES_MAX_OUTPUT_TOKENS)
}

/** Normalizes an arbitrary effort value to a known level, or `undefined`. */
export function normalizeResponsesEffort(effort?: string): ResponsesReasoningEffort | undefined {
  const value = String(effort || "").toLowerCase()
  return value === "low" || value === "medium" || value === "high" ? value : undefined
}

/**
 * Converts an OpenAI-style multimodal content array into Responses input
 * content blocks. Plain strings pass through unchanged.
 */
export function toResponsesContent(content: string | ContentPart[]): ResponsesInputMessage["content"] {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return ""
  const blocks: Array<
    | { type: "input_text"; text: string }
    | { type: "input_image"; image_url: string }
  > = []
  for (const part of content) {
    if (!part || typeof part !== "object") continue
    if (part.type === "text" && typeof part.text === "string") {
      blocks.push({ type: "input_text", text: part.text })
    } else if (part.type === "image_url") {
      const url = String(part.image_url?.url || "")
      if (url) blocks.push({ type: "input_image", image_url: url })
    }
  }
  return blocks.length ? blocks : ""
}

function buildHeaders(apiKey: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    // Azure OpenAI accepts either header form; sending both keeps a single code
    // path working across gateway configurations.
    "api-key": apiKey,
    Authorization: `Bearer ${apiKey}`,
  }
}

function actionableHttpError(status: number, body: string): { error: string; errorCode: ResponsesChatResult["errorCode"] } {
  const detail = body.slice(0, 500)
  if (status === 401 || status === 403) {
    return {
      error: `GPT-6.2 Astra rejected the credentials (HTTP ${status}). Verify AZURE_FOUNDRY_API_KEY belongs to the Turaen-EU resource. Detail: ${detail}`,
      errorCode: "HTTP_ERROR",
    }
  }
  if (status === 404) {
    return {
      error: `The 'gpt-6.2-astra' deployment was not found (HTTP 404). Confirm the deployment name and the AZURE_OPENAI_RESPONSES_ENDPOINT value. Detail: ${detail}`,
      errorCode: "HTTP_ERROR",
    }
  }
  if (status === 429) {
    return {
      error: `GPT-6.2 Astra quota/rate limit reached (HTTP 429). Retry shortly or reduce concurrency. Detail: ${detail}`,
      errorCode: "HTTP_ERROR",
    }
  }
  return {
    error: `GPT-6.2 Astra request failed (HTTP ${status}). Detail: ${detail}`,
    errorCode: "HTTP_ERROR",
  }
}


/**
 * Builds the Responses API request payload.
 *
 * `reasoning.effort` is optional: when a deployment rejects it the caller
 * retries without it (see {@link requestResponsesChat}). The Responses surface
 * forbids a custom temperature alongside reasoning, so it is dropped then.
 */
export function buildResponsesPayload(options: ResponsesChatOptions): Record<string, unknown> {
  const model = String(options.model ?? AZURE_RESPONSES_MODEL).trim() || AZURE_RESPONSES_MODEL
  const payload: Record<string, unknown> = {
    model,
    input: options.input.map((message) => ({ role: message.role, content: message.content })),
    max_output_tokens: clampResponsesMaxTokens(options.maxOutputTokens),
  }
  if (options.instructions) payload.instructions = options.instructions
  if (options.stream) payload.stream = true
  if (typeof options.temperature === "number") payload.temperature = options.temperature

  const effort = normalizeResponsesEffort(options.reasoningEffort)
  if (effort) {
    payload.reasoning = { effort }
    // Reasoning models reject a custom temperature (must be 1 or unset).
    delete payload.temperature
  }
  return payload
}

/**
 * Sends a non-streaming or streaming request to the Azure OpenAI Responses
 * surface for `gpt-6.2-astra`.
 *
 * Never throws for expected failures (missing config, non-200, network error):
 * the caller receives a structured result with an actionable message. When the
 * deployment rejects the optional `reasoning` field (HTTP 400/422), the request
 * is retried once without it so reasoning effort degrades gracefully.
 */
export async function requestResponsesChat(options: ResponsesChatOptions): Promise<ResponsesChatResult> {
  const env = options.env ?? process.env
  const { endpoint, apiKey } = resolveResponsesConfig(env)
  const model = String(options.model ?? AZURE_RESPONSES_MODEL).trim() || AZURE_RESPONSES_MODEL

  if (!isAstraModel(model)) {
    return {
      ok: false,
      model,
      content: "",
      status: 0,
      errorCode: "INVALID_MODEL",
      error: `'${model}' is not an approved Responses model. Only '${AZURE_RESPONSES_MODEL}' may be routed to the Azure OpenAI Responses surface.`,
    }
  }

  if (!endpoint) {
    return {
      ok: false,
      model,
      content: "",
      status: 0,
      errorCode: "MISSING_ENDPOINT",
      error:
        "AZURE_OPENAI_RESPONSES_ENDPOINT is not set. Add the Azure OpenAI Responses URL to .env.local (server) or the Electron process environment to use GPT-6.2 Astra.",
    }
  }

  if (!apiKey) {
    return {
      ok: false,
      model,
      content: "",
      status: 0,
      errorCode: "MISSING_API_KEY",
      error:
        "AZURE_FOUNDRY_API_KEY is not set. Add it to .env.local (server) or the Electron process environment to use GPT-6.2 Astra.",
    }
  }

  const send = async (withReasoning: boolean): Promise<Response> => {
    const payload = buildResponsesPayload(withReasoning ? options : { ...options, reasoningEffort: undefined })
    return fetch(endpoint, {
      method: "POST",
      headers: buildHeaders(apiKey),
      body: JSON.stringify(payload),
      signal: options.signal,
    })
  }

  const wantsReasoning = normalizeResponsesEffort(options.reasoningEffort) !== undefined

  let response: Response
  try {
    response = await send(wantsReasoning)
    // Graceful fallback: some deployments reject the optional `reasoning` field.
    if (!response.ok && wantsReasoning && (response.status === 400 || response.status === 422)) {
      response = await send(false)
    }
  } catch (error) {
    if (options.signal?.aborted || isAbortError(error)) {
      return { ok: false, model, content: "", status: 0, errorCode: "ABORTED", error: "GPT-6.2 Astra request aborted." }
    }
    const { transient, code } = classifyFetchError(error, options.signal)
    const detail = describeFetchFailure({ error, signal: options.signal })
    return {
      ok: false,
      model,
      content: "",
      status: 0,
      errorCode: "NETWORK_ERROR",
      error: `GPT-6.2 Astra is unreachable${transient ? " (transient network fault)" : ""}. Detail: ${detail}${code ? ` (${code})` : ""}`,
    }
  }

  if (!response.ok) {
    let body = ""
    try {
      body = await response.text()
    } catch {
      /* body already consumed or unreadable */
    }
    return { ok: false, model, content: "", status: response.status, ...actionableHttpError(response.status, body) }
  }

  if (options.stream) {
    return readResponsesStream(response, model, options.onToken)
  }

  return readResponsesJson(response, model)
}


/**
 * Extracts assistant text from a (non-streaming) Responses JSON body.
 *
 * Handles the convenience `output_text` field first, then walks the `output`
 * message items collecting `output_text` content parts. Reasoning items and
 * other content types are ignored.
 */
export function extractResponsesOutputText(data: unknown): string {
  const body = data as {
    output_text?: string
    output?: Array<{
      type?: string
      content?: Array<{ type?: string; text?: string }>
    }>
  }
  if (typeof body?.output_text === "string" && body.output_text.trim()) return body.output_text
  if (!Array.isArray(body?.output)) return ""
  const chunks: string[] = []
  for (const item of body.output) {
    if (!item || item.type !== "message" || !Array.isArray(item.content)) continue
    for (const part of item.content) {
      if (part?.type === "output_text" && typeof part.text === "string") chunks.push(part.text)
    }
  }
  return chunks.join("")
}

/** Parses a non-streaming Responses API response. */
async function readResponsesJson(response: Response, model: string): Promise<ResponsesChatResult> {
  try {
    const data = (await response.json()) as {
      error?: { message?: string }
      status?: string
      incomplete_details?: { reason?: string }
    }
    if (data.error?.message) {
      return { ok: false, model, content: "", status: response.status, errorCode: "HTTP_ERROR", error: data.error.message }
    }
    const content = extractResponsesOutputText(data)
    if (!content) {
      return {
        ok: false,
        model,
        content: "",
        status: response.status,
        errorCode: "EMPTY_RESPONSE",
        error: `GPT-6.2 Astra returned an empty completion for '${AZURE_RESPONSES_MODEL}'.`,
      }
    }
    return { ok: true, model, content, status: response.status }
  } catch (error) {
    const detail = describeFetchFailure({ error, status: response.status })
    return {
      ok: false,
      model,
      content: "",
      status: response.status,
      errorCode: "HTTP_ERROR",
      error: `GPT-6.2 Astra returned an unreadable response body (HTTP ${response.status}). Detail: ${detail}`,
    }
  }
}

/** Consumes a Responses API SSE stream, emitting text deltas as they arrive. */
async function readResponsesStream(
  response: Response,
  model: string,
  onToken?: (token: string) => void,
): Promise<ResponsesChatResult> {
  const reader = response.body?.getReader()
  if (!reader) {
    return {
      ok: false,
      model,
      content: "",
      status: response.status,
      errorCode: "EMPTY_RESPONSE",
      error: "GPT-6.2 Astra did not return a readable stream.",
    }
  }

  // Decode strictly as UTF-8 so multi-byte characters split across TCP chunks
  // are reassembled correctly (never re-encode through Latin-1/Windows-1252,
  // which is what produces `Â¡ÃƒfÆ’`-style mojibake).
  const decoder = new TextDecoder("utf-8")
  let buffer = ""
  let content = ""
  let streamError: string | null = null

  try {
    while (true) {
      const { done, value } = await reader.read()
      // `stream: true` keeps a trailing partial multi-byte sequence buffered
      // until the next chunk completes it; the final read flushes it.
      buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done })
      // SSE frames are separated by a blank line; be tolerant of CRLF, LF and
      // lone-CR line endings by normalising them before splitting.
      buffer = buffer.replace(/\r\n?/g, "\n")
      const lines = buffer.split("\n")
      buffer = lines.pop() ?? ""
      for (const line of lines) {
        const trimmed = line.trim()
        // Responses SSE frames are `event: <type>` + `data: {...}` pairs; only
        // the `data:` payload carries the fields we need.
        if (!trimmed || !trimmed.startsWith("data:")) continue
        const raw = trimmed.slice(5).trim()
        if (!raw || raw === "[DONE]") continue
        let chunk: {
          type?: string
          error?: { message?: string }
          delta?: string
          response?: { output_text?: string; output?: unknown }
        }
        try {
          chunk = JSON.parse(raw)
        } catch {
          continue
        }
        if (chunk.type === "error" && chunk.error?.message) {
          streamError = chunk.error.message
          continue
        }
        if (chunk.type === "response.output_text.delta" && typeof chunk.delta === "string" && chunk.delta) {
          content += chunk.delta
          onToken?.(chunk.delta)
        } else if (chunk.type === "response.completed" && !content) {
          // Some gateways only deliver the final text on `response.completed`.
          const finalText = extractResponsesOutputText(chunk.response)
          if (finalText) {
            content = finalText
            onToken?.(finalText)
          }
        }
      }
      if (done) break
    }
    // Flush any bytes still held by the decoder (e.g. a final partial sequence).
    buffer += decoder.decode()
  } catch (error) {
    if (isAbortError(error)) {
      return { ok: false, model, content, status: response.status, errorCode: "ABORTED", error: "GPT-6.2 Astra stream aborted." }
    }
    const detail = describeFetchFailure({ error, status: response.status })
    const { transient, code } = classifyFetchError(error)
    return {
      ok: false,
      model,
      content,
      status: response.status,
      errorCode: transient ? "NETWORK_ERROR" : "HTTP_ERROR",
      error: `GPT-6.2 Astra stream failed${code ? ` (${code})` : ""}. Detail: ${detail}`,
    }
  } finally {
    try {
      reader.releaseLock()
    } catch {
      /* stream already released */
    }
  }

  if (streamError) {
    return { ok: false, model, content, status: response.status, errorCode: "HTTP_ERROR", error: streamError }
  }
  if (!content) {
    return {
      ok: false,
      model,
      content: "",
      status: response.status,
      errorCode: "EMPTY_RESPONSE",
      error: `GPT-6.2 Astra streamed no tokens for '${AZURE_RESPONSES_MODEL}'.`,
    }
  }
  return { ok: true, model, content, status: response.status }
}
