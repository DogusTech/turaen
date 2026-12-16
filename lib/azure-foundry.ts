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
import { fetchWithRetry, isAbortError } from "./network-resilience"
import { azureProviderUrl, providerEvents, providerSignal, providerText } from "./autonomous/azure-provider-wire"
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
  return { endpoint: azureProviderUrl(endpoint || AZURE_FOUNDRY_DEFAULT_ENDPOINT)?.href || "", apiKey }
}

/** True when an Azure AI Foundry API key is configured. */
export function isFoundryConfigured(env: Record<string, string | undefined> = process.env): boolean {
  const { apiKey, endpoint } = resolveFoundryConfig(env)
  return !!(endpoint && apiKey)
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

function actionableHttpError(status: number): { error: string; errorCode: FoundryChatResult["errorCode"] } {
  if (status === 401 || status === 403) {
    return {
      error: `Azure AI Foundry rejected the managed credentials (HTTP ${status}). Contact the workspace administrator.`,
      errorCode: "HTTP_ERROR",
    }
  }
  if (status === 404) {
    return {
      error: `Azure AI Foundry could not find the '${ALLOWED_CLOUD_MODEL}' deployment (HTTP 404). Confirm the deployment name and endpoint.`,
      errorCode: "HTTP_ERROR",
    }
  }
  if (status === 429) {
    return {
      error: "Azure AI Foundry quota/rate limit reached (HTTP 429). Retry shortly or reduce concurrency.",
      errorCode: "HTTP_ERROR",
    }
  }
  return {
    error: `Azure AI Foundry request failed (HTTP ${status}).`,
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

  if (!endpoint) return { ok: false, model, content: "", status: 503, errorCode: "HTTP_ERROR", error: "Configure a trusted Azure AI Foundry endpoint." }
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

  const signal = providerSignal(options.signal)
  let response: Response
  try {
    response = await fetchWithRetry(endpoint, {
      method: "POST",
      headers: buildHeaders(apiKey),
      body: JSON.stringify(payload),
      signal, redirect: "error", cache: "no-store",
      retries: FOUNDRY_FETCH_RETRIES,
      baseDelayMs: FOUNDRY_FETCH_BASE_DELAY_MS,
    })
  } catch (error) {
    if (signal.aborted || isAbortError(error)) {
      return { ok: false, model, content: "", status: signal.reason?.name === "TimeoutError" ? 504 : 499, errorCode: "ABORTED", error: "Azure AI Foundry request interrupted." }
    }
    return {
      ok: false,
      model,
      content: "",
      status: 0,
      errorCode: "NETWORK_ERROR",
      error: "Azure AI Foundry is unreachable. Retry shortly.",
    }
  }

  if (!response.ok) {
    void response.body?.cancel().catch(() => {})
    return { ok: false, model, content: "", status: response.status, ...actionableHttpError(response.status) }
  }

  if (options.stream) {
    return readFoundryStream(response, model, signal, options.onToken)
  }

  try {
    const data = JSON.parse(await providerText(response, 4_194_304)) as {
      choices?: Array<{
        message?: { content?: string | null; tool_calls?: RawToolCall[] }
        text?: string
      }>
    }
    const message = data.choices?.[0]?.message
    const content = message?.content ?? data.choices?.[0]?.text ?? ""
    const toolCalls = normalizeRawToolCalls(message?.tool_calls)
    // A tool-call turn legitimately has no text content.
    if (typeof content !== "string" || (!content && toolCalls.length === 0)) {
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
  } catch {
    return {
      ok: false,
      model,
      content: "",
      status: signal.aborted ? (signal.reason?.name === "TimeoutError" ? 504 : 499) : 502,
      errorCode: "HTTP_ERROR",
      error: "Azure AI Foundry returned an unreadable response body.",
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
  signal: AbortSignal,
  onToken?: (token: string) => void,
): Promise<FoundryChatResult> {
  let content = ""
  let completed = false
  const toolCallAccumulator = new Map<number, RawToolCall>()

  try {
    for await (const data of providerEvents(response)) {
      if (data === "[DONE]") { completed = true; break }
      const chunk = JSON.parse(data)
      if (chunk.error) throw new Error()
      const choice = chunk.choices?.[0]
      accumulateStreamToolCalls(toolCallAccumulator, choice?.delta?.tool_calls ?? choice?.message?.tool_calls)
      const delta = choice?.delta?.content ?? choice?.message?.content ?? choice?.text
      if (typeof delta === "string" && delta) { content += delta; onToken?.(delta) }
      if (choice?.finish_reason) {
        if (!["stop", "tool_calls", "function_call"].includes(choice.finish_reason)) throw new Error()
        completed = true
        break
      }
    }
    if (!completed) throw new Error()
  } catch {
    return { ok: false, model, content: "", status: signal.aborted ? (signal.reason?.name === "TimeoutError" ? 504 : 499) : 502,
      errorCode: signal.aborted ? "ABORTED" : "HTTP_ERROR", error: "Azure AI Foundry stream did not complete." }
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