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
import { isAbortError, fetchWithRetry } from "./network-resilience"
import { azureProviderUrl, providerEvents, providerSignal, providerText } from "./autonomous/azure-provider-wire"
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
  const url = azureProviderUrl(rawEndpoint)
  if (url && !/\/responses\/?$/i.test(url.pathname)) url.pathname = url.pathname.replace(/\/$/, "") + "/responses"
  const endpoint = url?.href || ""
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

function actionableHttpError(status: number): { error: string; errorCode: ResponsesChatResult["errorCode"] } {
  if (status === 401 || status === 403) {
    return {
      error: `GPT-6.2 Astra rejected the managed credentials (HTTP ${status}). Contact the workspace administrator.`,
      errorCode: "HTTP_ERROR",
    }
  }
  if (status === 404) {
    return {
      error: "The 'gpt-6.2-astra' deployment was not found (HTTP 404). Confirm the deployment name and endpoint.",
      errorCode: "HTTP_ERROR",
    }
  }
  if (status === 429) {
    return {
      error: "GPT-6.2 Astra quota/rate limit reached (HTTP 429). Retry shortly or reduce concurrency.",
      errorCode: "HTTP_ERROR",
    }
  }
  return {
    error: `GPT-6.2 Astra request failed (HTTP ${status}).`,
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
    store: false,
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

  const signal = providerSignal(options.signal)
  const send = async (withReasoning: boolean): Promise<Response> => {
    const payload = buildResponsesPayload(withReasoning ? options : { ...options, reasoningEffort: undefined })
    return fetchWithRetry(endpoint, {
      method: "POST",
      headers: buildHeaders(apiKey),
      body: JSON.stringify(payload),
      signal, redirect: "error", cache: "no-store", retries: 2,
    })
  }

  const wantsReasoning = normalizeResponsesEffort(options.reasoningEffort) !== undefined

  let response: Response
  try {
    response = await send(wantsReasoning)
    // Graceful fallback: some deployments reject the optional `reasoning` field.
    if (!response.ok && wantsReasoning && (response.status === 400 || response.status === 422)) {
      const detail = await providerText(response, 16_384).then(text => JSON.parse(text)?.error).catch(() => null)
      if (detail && (/^reasoning(?:\.effort)?$/.test(String(detail.param)) ||
        /(?:unsupported|not supported|unknown|unrecognized|not permitted).{0,80}reasoning|reasoning.{0,80}(?:unsupported|not supported|not permitted)/i.test(String(detail.message))))
        response = await send(false)
    }
  } catch (error) {
    if (signal.aborted || isAbortError(error)) {
      return { ok: false, model, content: "", status: signal.reason?.name === "TimeoutError" ? 504 : 499, errorCode: "ABORTED", error: "GPT-6.2 Astra request interrupted." }
    }
    return {
      ok: false,
      model,
      content: "",
      status: 0,
      errorCode: "NETWORK_ERROR",
      error: "GPT-6.2 Astra is unreachable. Retry shortly.",
    }
  }

  if (!response.ok) {
    void response.body?.cancel().catch(() => {})
    return { ok: false, model, content: "", status: response.status, ...actionableHttpError(response.status) }
  }

  if (options.stream) {
    return readResponsesStream(response, model, signal, options.onToken)
  }

  return readResponsesJson(response, model, signal)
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
async function readResponsesJson(response: Response, model: string, signal: AbortSignal): Promise<ResponsesChatResult> {
  try {
    const data = JSON.parse(await providerText(response, 4_194_304)) as {
      error?: { message?: string }
      status?: string
      incomplete_details?: { reason?: string }
    }
    if (data.error || (data.status && data.status !== "completed")) {
      return { ok: false, model, content: "", status: 502, errorCode: "HTTP_ERROR", error: "GPT-6.2 Astra did not complete the response." }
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
  } catch {
    return {
      ok: false,
      model,
      content: "",
      status: signal.aborted ? (signal.reason?.name === "TimeoutError" ? 504 : 499) : 502,
      errorCode: "HTTP_ERROR",
      error: "GPT-6.2 Astra returned an unreadable response body.",
    }
  }
}

/** Consumes a Responses API SSE stream, emitting text deltas as they arrive. */
async function readResponsesStream(
  response: Response,
  model: string,
  signal: AbortSignal,
  onToken?: (token: string) => void,
): Promise<ResponsesChatResult> {
  let content = ""
  let completed = false

  try {
    for await (const raw of providerEvents(response)) {
      if (raw === "[DONE]") break
      const chunk = JSON.parse(raw)
      if (["error", "response.failed", "response.incomplete", "response.cancelled"].includes(chunk.type)) throw new Error()
      if (chunk.type === "response.output_text.delta" && typeof chunk.delta === "string" && chunk.delta) {
        content += chunk.delta
        onToken?.(chunk.delta)
      } else if (chunk.type === "response.completed") {
        // Some gateways only deliver the final text on `response.completed`.
        const finalText = extractResponsesOutputText(chunk.response)
        if (!content && finalText) {
          content = finalText
          onToken?.(finalText)
        }
        completed = true
        break
      }
    }
    if (!completed) throw new Error()
  } catch {
    return { ok: false, model, content: "", status: signal.aborted ? (signal.reason?.name === "TimeoutError" ? 504 : 499) : 502,
      errorCode: signal.aborted ? "ABORTED" : "HTTP_ERROR", error: "GPT-6.2 Astra stream did not complete." }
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
