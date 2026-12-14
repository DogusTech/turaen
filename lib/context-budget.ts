/**
 * Model-tier-aware context window budgeting.
 *
 * Compact 8B models get tight budgets with aggressive truncation and
 * summarization. Capable models get wider budgets and can retain more
 * conversation history. Outputs are truncated cleanly with visible markers.
 */

import { estimateLocalTokens, truncateLocalText } from "./local-context"
import { type ModelCapabilityProfile } from "./model-capabilities"

export interface ContextBudget {
  /** Max tokens for the entire request (system + history + tool results). */
  maxTokens: number
  /** Max tokens reserved for the model's own completion. */
  reserveTokens: number
  /** Max share of the window the system prompt may consume. */
  systemBudgetRatio: number
  /** Max conversational turns to retain. */
  maxMessages: number
  /** Max characters per tool result before truncation. */
  maxToolResultChars: number
  /** Total characters for all tool results combined. */
  maxToolResultsTotalChars: number
  /** Whether to summarize older tool turns instead of dropping them. */
  summarizeOlderTurns: boolean
}

const COMPACT_BUDGET: ContextBudget = {
  maxTokens: 8192,
  reserveTokens: 1024,
  systemBudgetRatio: 0.5,
  maxMessages: 12,
  maxToolResultChars: 1500,
  maxToolResultsTotalChars: 4000,
  summarizeOlderTurns: true,
}

const CAPABLE_BUDGET: ContextBudget = {
  maxTokens: 32768,
  reserveTokens: 2048,
  systemBudgetRatio: 0.35,
  maxMessages: 40,
  maxToolResultChars: 6000,
  maxToolResultsTotalChars: 16000,
  summarizeOlderTurns: false,
}

/** Returns the context budget for a given model capability profile. */
export function getContextBudget(capability: ModelCapabilityProfile): ContextBudget {
  return capability.tier === "compact-8b" ? COMPACT_BUDGET : CAPABLE_BUDGET
}

/** Truncates a tool result cleanly, keeping head + tail for debugging. */
export function truncateToolResult(content: string, maxChars: number): string {
  const text = String(content ?? "")
  if (text.length <= maxChars) return text
  const half = Math.floor(maxChars / 2) - 40
  const head = text.slice(0, half)
  const tail = text.slice(-half)
  return `${head}\n… [${text.length - maxChars} chars truncated] …\n${tail}`
}

/** Summarizes an older tool turn into a compact one-liner. */
export function summarizeToolTurn(path: string, tool: string, ok: boolean, detail?: string): string {
  const status = ok ? "ok" : "failed"
  const d = detail ? ` — ${detail.slice(0, 80)}` : ""
  return `[${status}] ${tool} \`${path}\`${d}`
}

/**
 * Multimodal-aware conversation message. `content` may be a plain string or an
 * OpenAI-compatible parts array (text + `image_url`), so attached images survive
 * tier packing instead of being flattened to text.
 */
export type PackableMessage = { role: string; content: string | unknown[] }

/** Token estimate for any message content (parts are measured as their text). */
function contentTokens(content: string | unknown[]): number {
  if (typeof content === "string") return estimateLocalTokens(content)
  // Images are billed by the model, not by characters: charge a flat overhead
  // per image and count only the text parts against the character budget.
  let tokens = 0
  for (const part of Array.isArray(content) ? content : []) {
    if (!part || typeof part !== "object") continue
    const record = part as { type?: string; text?: string }
    if (record.type === "text") tokens += estimateLocalTokens(record.text ?? "")
    else if (record.type === "image_url") tokens += 768
  }
  return tokens
}

/** True when a content value is a multimodal parts array. */
function isPartsArray(content: string | unknown[]): content is unknown[] {
  return Array.isArray(content)
}

/** Packs a conversation into a tier-aware budget. */
export function packConversationByTier(
  messages: PackableMessage[],
  capability: ModelCapabilityProfile,
): PackableMessage[] {
  const budget = getContextBudget(capability)
  const reserveTokens = Math.max(512, budget.reserveTokens)
  const budgetTokens = Math.max(1024, budget.maxTokens - reserveTokens)
  const systemBudget = Math.max(256, Math.floor(budgetTokens * budget.systemBudgetRatio))

  const systemMessages = messages.filter((m) => m.role === "system")
  const conversational = messages.filter((m) => m.role !== "system")

  const systemContent = truncateLocalText(
    systemMessages.map((m) => (typeof m.content === "string" ? m.content : "")).join("\n\n"),
    systemBudget,
  )
  const systemTokens = estimateLocalTokens(systemContent)

  let remaining = Math.max(256, budgetTokens - systemTokens)
  const selected: PackableMessage[] = []
  const messageCap = Math.max(2, budget.maxMessages - (systemContent ? 1 : 0))

  for (const message of [...conversational].reverse()) {
    if (selected.length >= messageCap) break
    if (remaining <= 64) break
    const tokens = contentTokens(message.content)
    if (tokens <= remaining) {
      selected.push(message)
      remaining -= tokens
      continue
    }
    // Multimodal turns are kept whole so their images are never split apart;
    // only plain-string turns are truncated in place.
    if (isPartsArray(message.content)) {
      selected.push(message)
      break
    }
    const truncated = truncateLocalText(message.content, Math.max(64, remaining - 8))
    if (truncated) selected.push({ ...message, content: truncated })
    break
  }
  selected.reverse()

  const result: PackableMessage[] = []
  if (systemContent) result.push({ role: "system", content: systemContent })
  result.push(...selected)
  return result
}
