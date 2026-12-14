/**
 * Azure AI Foundry (`Turaen-EU`) client for the sole approved cloud model,
 * `DeepSeek-V4.1-Flash`.
 *
 * The Foundry `v1` surface is OpenAI-compatible: the request goes to the
 * endpoint exactly as configured (no `api-version` query parameter) and the
 * deployment is selected with the `model` field. Both `api-key` and
 * `Authorization: Bearer` headers are sent because different Foundry
 * gateways accept one or the other.
 *
 * This module is intentionally dependency-free so it can be imported from a
 * Next.js route handler, the Electron main process or a test harness.
 */

import {
  ALLOWED_CLOUD_MODEL,
  AZURE_FOUNDRY_DEFAULT_ENDPOINT,
  AZURE_FOUNDRY_MAX_OUTPUT_TOKENS,
  isAllowedCloudModel,
} from "./model-capabilities"
import { classifyFetchError, describeFetchFailure, fetchWithRetry, isAbortError } from "./network-resilience"
import type { ContentPart } from "./multimodal"
import {
  CLOUD_AGENT_SYSTEM_PROMPT,
  parseToolCallArguments,
  type AgentToolCall,
  type ChatToolDefinition,
} from "./agent-tools"

export { CLOUD_AGENT_SYSTEM_PROMPT }

/**
 * Cloud system prompt for the approved Azure AI Foundry model.
 *
 * Aligned with {@link CLOUD_AGENT_SYSTEM_PROMPT}: the model acts on real files
 * through native tool calls, never prints XML tags, and never trades file
 * edits for chat prose. Shared by the Next.js route handler and the Electron
 * main process so the agent's tool contract is identical across transports.
 */
export const FOUNDRY_SYSTEM_PROMPT = CLOUD_AGENT_SYSTEM_PROMPT

export interface FoundryMessage {
  role: string
  /** Text-only (original shape) or OpenAI-compatible content parts (multimodal). */
  content: string | ContentPart[]
}

export interface FoundryChatOptions {
  /** Approved model id. Defaults to `DeepSeek-V4.1-Flash`. */
  model?: string
  /** Conversation to send, in OpenAI chat-completions order. */
  messages: FoundryMessage[]
  /** Enable SSE streaming (`stream: true`). Defaults to false. */
  stream?: boolean
  /** Sampling temperature. Defaults to 0.2 for deterministic agent work. */
  temperature?: number
  /** Nucleus sampling cutoff. */
  topP?: number
  /** Hard cap on generated tokens; clamped to the model's 128k output limit. */
  maxTokens?: number
  /** Upstream cancellation. Aborting must release the HTTP connection. */
  signal?: AbortSignal
  /** Environment override, useful for tests. */
  env?: Record<string, string | undefined>
  /** Streaming callback. Only used when `stream` is true. */
  onToken?: (token: string) => void
  /** Native workspace tool schemas passed through as `tools`. */
  tools?: ChatToolDefinition[]
  /** OpenAI tool-choice value: "auto", "none", "required", or a forced function. */
  toolChoice?: "auto" | "none" | "required" | { type: "function"; function: { name: string } }
}

export interface FoundryChatResult {
  ok: boolean
  model: string
  content: string
  /** Native tool calls the model requested, resolved from streamed deltas. */
  toolCalls?: AgentToolCall[]
  /** HTTP status; 0 when the request never reached the service. */
  status: number
  /** Actionable, user-facing failure message when ok === false. */
  error?: string
  /** Stable machine-readable error code for the UI/agent loop. */
  errorCode?: "MISSING_API_KEY" | "INVALID_MODEL" | "NETWORK_ERROR" | "ABORTED" | "HTTP_ERROR" | "EMPTY_RESPONSE"
}

/** Resolved Foundry endpoint + key, read from the environment at call time. */
export function resolveFoundryConfig(env: Record<string, string | undefined> = process.env): {
  endpoint: string
  apiKey: string
} {
  const endpoint = String(env.AZURE_FOUNDRY_ENDPOINT ?? "").trim().replace(/\/+$/, "")
  const apiKey = String(env.AZURE_FOUNDRY_API_KEY ?? "").trim()
  return { endpoint: endpoint || AZURE_FOUNDRY_DEFAULT_ENDPOINT, apiKey }
}

/** True when an Azure AI Foundry API key is configured. */
export function isFoundryConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return resolveFoundryConfig(env).apiKey.length > 0
}

/** Retries after the initial attempt for transient DNS/TLS/socket faults. */
const FOUNDRY_FETCH_RETRIES = 2
/** Base backoff for the first retry; doubles per attempt with jitter. */
const FOUNDRY_FETCH_BASE_DELAY_MS = 400

/** Clamps a requested output token budget to the model's documented limit. */
export function clampFoundryMaxTokens(requested?: number): number {
  const value = Math.floor(Number(requested) || 0)
  if (value <= 0) return 16_384
  return Math.min(value, AZURE_FOUNDRY_MAX_OUTPUT_TOKENS)
}

function buildHeaders(apiKey: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    // The Azure AI Foundry v1 surface accepts either header form; sending both
    // keeps a single code path working across gateway configurations.
    "api-key": apiKey,
    Authorization: `Bearer ${apiKey}`,
  }
}

function actionableHttpError(status: number, body: string): { error: string; errorCode: FoundryChatResult["errorCode"] } {
  const detail = body.slice(0, 500)
  if (status === 401 || status === 403) {
    return {
      error: `Azure AI Foundry rejected the credentials (HTTP ${status}). Verify AZURE_FOUNDRY_API_KEY belongs to the Turaen-EU resource. Detail: ${detail}`,
      errorCode: "HTTP_ERROR",
    }
  }
  if (status === 404) {
    return {
      error: `Azure AI Foundry could not find the '${ALLOWED_CLOUD_MODEL}' deployment (HTTP 404). Confirm the deployment name and AZURE_FOUNDRY_ENDPOINT. Detail: ${detail}`,
      errorCode: "HTTP_ERROR",
    }
  }
  if (status === 429) {
    return {
      error: `Azure AI Foundry quota/rate limit reached (HTTP 429). Retry shortly or reduce concurrency. Detail: ${detail}`,
      errorCode: "HTTP_ERROR",
    }
  }
  return {
    error: `Azure AI Foundry request failed (HTTP ${status}). Detail: ${detail}`,
    errorCode: "HTTP_ERROR",
  }
}
/**
 * Sends a chat completion to the approved Foundry deployment.
 *
 * Never throws for expected failures (missing key, non-200, network error):
 * the caller receives a structured result with an actionable message so the
 * UI can render it directly. `AbortError` is reported as errorCode "ABORTED".
 */
export async function requestFoundryChat(options: FoundryChatOptions): Promise<FoundryChatResult> {
  const env = options.env ?? process.env
  const { endpoint, apiKey } = resolveFoundryConfig(env)
  const model = String(options.model ?? ALLOWED_CLOUD_MODEL).trim() || ALLOWED_CLOUD_MODEL

  if (!isAllowedCloudModel(model)) {
    return {
      ok: false,
      model,
      content: "",
      status: 0,
      errorCode: "INVALID_MODEL",
      error: `'${model}' is not an approved cloud model. Only '${ALLOWED_CLOUD_MODEL}' may be routed to Azure AI Foundry.`,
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
        "AZURE_FOUNDRY_API_KEY is not set. Add it to .env.local (server) or the Electron process environment to use DeepSeek-V4.1-Flash.",
    }
  }

  const payload: Record<string, unknown> = {
    model,
    messages: options.messages,
    temperature: typeof options.temperature === "number" ? options.temperature : 0.2,
    top_p: typeof options.topP === "number" ? options.topP : 0.9,
    max_tokens: clampFoundryMaxTokens(options.maxTokens),
  }
  if (options.stream) payload.stream = true
  // Native function calling: expose the real workspace tools so the model acts
  // on disk instead of printing XML tags.
  if (options.tools?.length) {
    payload.tools = options.tools
    payload.tool_choice = options.toolChoice ?? "auto"
  }

  let response: Response
  try {
    response = await fetchWithRetry(endpoint, {
      method: "POST",
      headers: buildHeaders(apiKey),
      body: JSON.stringify(payload),
      signal: options.signal,
      retries: FOUNDRY_FETCH_RETRIES,
      baseDelayMs: FOUNDRY_FETCH_BASE_DELAY_MS,
      onRetry: ({ attempt, delayMs, code, reason }) => {
        console.warn(
          `[azure-foundry] transient network failure on attempt ${attempt} (${code || "unknown"}${reason ? `: ${reason}` : ""}); retrying in ${delayMs}ms`,
        )
      },
    })
  } catch (error) {
    if (options.signal?.aborted || isAbortError(error)) {
      return { ok: false, model, content: "", status: 0, errorCode: "ABORTED", error: "Azure AI Foundry request aborted." }
    }
    const { transient, code } = classifyFetchError(error, options.signal)
    const detail = describeFetchFailure({ error, signal: options.signal })
    return {
      ok: false,
      model,
      content: "",
      status: 0,
      errorCode: "NETWORK_ERROR",
      error: `Azure AI Foundry is unreachable at ${endpoint}${transient ? ` after ${FOUNDRY_FETCH_RETRIES + 1} attempts` : ""}. Detail: ${detail}${code ? ` (${code})` : ""}`,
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
    return readFoundryStream(response, model, options.onToken)
  }

  try {
    const data = (await response.json()) as {
      choices?: Array<{
        message?: { content?: string | null; tool_calls?: RawToolCall[] }
        text?: string
      }>
    }
    const message = data.choices?.[0]?.message
    const content = message?.content ?? data.choices?.[0]?.text ?? ""
    const toolCalls = normalizeRawToolCalls(message?.tool_calls)
    // A tool-call turn legitimately has no text content.
    if (!content && toolCalls.length === 0) {
      return {
        ok: false,
        model,
        content: "",
        status: response.status,
        errorCode: "EMPTY_RESPONSE",
        error: `Azure AI Foundry returned an empty completion for '${ALLOWED_CLOUD_MODEL}'.`,
      }
    }
    return { ok: true, model, content, toolCalls, status: response.status }
  } catch (error) {
    const detail = describeFetchFailure({ error, status: response.status })
    return {
      ok: false,
      model,
      content: "",
      status: response.status,
      errorCode: "HTTP_ERROR",
      error: `Azure AI Foundry returned an unreadable response body (HTTP ${response.status}). Detail: ${detail}`,
    }
  }
}

/** Raw tool call as returned by the OpenAI-compatible wire format. */
interface RawToolCall {
  id?: string
  index?: number
  type?: string
  function?: { name?: string; arguments?: string }
}

/** Converts raw wire tool calls into structured {@link AgentToolCall}s. */
function normalizeRawToolCalls(raw?: RawToolCall[]): AgentToolCall[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((call) => call && call.function && typeof call.function.name === "string" && call.function.name)
    .map((call, index) => ({
      id: call.id || `call_${index}`,
      name: String(call.function!.name),
      args: parseToolCallArguments(String(call.function!.arguments ?? "")),
      rawArguments: String(call.function!.arguments ?? ""),
    }))
}

/** Accumulates streamed tool_call deltas keyed by their array index. */
function accumulateStreamToolCalls(accumulator: Map<number, RawToolCall>, raw?: RawToolCall[]) {
  if (!Array.isArray(raw)) return
  for (let i = 0; i < raw.length; i += 1) {
    const delta = raw[i]
    if (!delta) continue
    const index = typeof delta.index === "number" ? delta.index : i
    const existing = accumulator.get(index) || { id: "", function: { name: "", arguments: "" } }
    if (delta.id) existing.id = delta.id
    if (delta.function?.name) existing.function!.name = (existing.function!.name || "") + delta.function.name
    if (delta.function?.arguments) {
      existing.function!.arguments = (existing.function!.arguments || "") + delta.function.arguments
    }
    accumulator.set(index, existing)
  }
}

/** Consumes an SSE chat-completions stream, emitting deltas as they arrive. */
async function readFoundryStream(
  response: Response,
  model: string,
  onToken?: (token: string) => void,
): Promise<FoundryChatResult> {
  const reader = response.body?.getReader()
  if (!reader) {
    return {
      ok: false,
      model,
      content: "",
      status: response.status,
      errorCode: "EMPTY_RESPONSE",
      error: "Azure AI Foundry did not return a readable stream.",
    }
  }

  const decoder = new TextDecoder()
  let buffer = ""
  let content = ""
  const toolCallAccumulator = new Map<number, RawToolCall>()

  try {
    while (true) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done })
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ""
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed || !trimmed.startsWith("data:")) continue
        const data = trimmed.slice(5).trim()
        if (!data || data === "[DONE]") continue
        let chunk: {
          error?: { message?: string }
          choices?: Array<{
            delta?: { content?: string; tool_calls?: RawToolCall[] }
            message?: { content?: string; tool_calls?: RawToolCall[] }
            text?: string
          }>
        }
        try {
          chunk = JSON.parse(data)
        } catch {
          // A partial or non-JSON keep-alive frame; skip it.
          continue
        }
        if (chunk.error?.message) throw new Error(chunk.error.message)
        const choice = chunk.choices?.[0]
        // Tool-call deltas arrive on their own frames; text only appears for prose.
        accumulateStreamToolCalls(toolCallAccumulator, choice?.delta?.tool_calls ?? choice?.message?.tool_calls)
        const delta = choice?.delta?.content ?? choice?.message?.content ?? choice?.text ?? ""
        if (delta) {
          content += delta
          onToken?.(delta)
        }
      }
      if (done) break
    }
  } catch (error) {
    if (isAbortError(error)) {
      return { ok: false, model, content, status: response.status, errorCode: "ABORTED", error: "Azure AI Foundry stream aborted." }
    }
    const detail = describeFetchFailure({ error, status: response.status })
    const { transient, code } = classifyFetchError(error)
    return {
      ok: false,
      model,
      content,
      status: response.status,
      errorCode: transient ? "NETWORK_ERROR" : "HTTP_ERROR",
      error: `Azure AI Foundry stream failed${code ? ` (${code})` : ""}. Detail: ${detail}`,
    }
  } finally {
    try {
      reader.releaseLock()
    } catch {
      /* stream already released */
    }
  }

  const toolCalls = normalizeRawToolCalls(
    Array.from(toolCallAccumulator.entries()).sort((a, b) => a[0] - b[0]).map(([, call]) => call),
  )
  if (!content && toolCalls.length === 0) {
    return {
      ok: false,
      model,
      content: "",
      status: response.status,
      errorCode: "EMPTY_RESPONSE",
      error: `Azure AI Foundry streamed no tokens for '${ALLOWED_CLOUD_MODEL}'.`,
    }
  }
  return { ok: true, model, content, toolCalls, status: response.status }
}