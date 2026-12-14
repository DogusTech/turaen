/**
 * Safe `localStorage` persistence for chat state.
 *
 * Agent runs embed large payloads inside assistant chat messages (file reads,
 * command stdout/stderr, verification output). Naively `JSON.stringify`-ing the
 * whole conversation and writing it to `localStorage` throws `QuotaExceededError`
 * once a few multi-megabyte tool dumps accumulate — and an uncaught throw inside
 * a React `setState` updater/effect freezes state updates and locks the composer.
 *
 * This module provides two guarantees:
 *
 *  1. `setItemSafe` never throws: it swallows quota/security errors and reports
 *     success so callers can degrade gracefully.
 *  2. `sanitizeChatMessagesForStorage` caps any individual message and the total
 *     serialized payload, replacing oversized tool bodies with a short marker so
 *     session history survives without corrupting the live in-memory state.
 */

/** Max characters kept for a single persisted message before it is truncated. */
export const MAX_PERSISTED_MESSAGE_CHARS = 60_000
/** Max total characters persisted across the whole conversation. */
export const MAX_PERSISTED_TOTAL_CHARS = 1_500_000

const TRUNCATION_MARKER = "\n\n… [truncated for storage]"

/** Minimal structural view of a persisted chat message. */
interface PersistableMessage {
  id?: string
  role?: string
  content?: string
  [key: string]: unknown
}

/** Truncate a single string to `limit` characters with a visible marker. */
export function truncateForStorage(value: string, limit = MAX_PERSISTED_MESSAGE_CHARS): string {
  const text = String(value ?? "")
  if (text.length <= limit) return text
  // Prefer to cut on a line boundary close to the limit so the tail stays legible.
  const slice = text.slice(0, Math.max(0, limit - TRUNCATION_MARKER.length))
  const lastNewline = slice.lastIndexOf("\n")
  const head = lastNewline > limit * 0.6 ? slice.slice(0, lastNewline) : slice
  return `${head}${TRUNCATION_MARKER}`
}

/**
 * Returns a clone of `messages` where every message body is capped and the
 * running total stays within `MAX_PERSISTED_TOTAL_CHARS`. Older turns keep their
 * heads; the newest turns are the ones most likely to be useful on reload, so we
 * always process from the newest backwards when enforcing the total budget.
 */
export function sanitizeChatMessagesForStorage<T extends PersistableMessage>(messages: T[]): T[] {
  if (!Array.isArray(messages) || messages.length === 0) return []

  // First pass: cap each message to the per-message limit.
  const capped = messages.map((message) => {
    if (typeof message?.content !== "string") return message
    if (message.content.length <= MAX_PERSISTED_MESSAGE_CHARS) return message
    return { ...message, content: truncateForStorage(message.content) }
  })

  // Second pass: enforce the total budget from the newest message backwards.
  let budget = MAX_PERSISTED_TOTAL_CHARS
  const result: T[] = new Array(capped.length)
  for (let index = capped.length - 1; index >= 0; index -= 1) {
    const message = capped[index]
    const content = typeof message?.content === "string" ? message.content : ""
    if (content.length <= budget) {
      result[index] = message
      budget -= content.length
      continue
    }
    if (budget <= TRUNCATION_MARKER.length) {
      // No budget left at all: keep the role but drop the body.
      result[index] = { ...message, content: "" } as T
      continue
    }
    result[index] = { ...message, content: truncateForStorage(content, budget) } as T
    budget = 0
  }
  return result
}

/** Serialize a value for storage, applying the chat sanitizer to message arrays. */
export function serializeForStorage(value: unknown): string {
  const prepared = Array.isArray(value) && looksLikeMessages(value)
    ? sanitizeChatMessagesForStorage(value as PersistableMessage[])
    : value
  try {
    return JSON.stringify(prepared)
  } catch {
    // Circular or otherwise unserializable content: never crash the caller.
    return "[]"
  }
}

function looksLikeMessages(value: unknown[]): boolean {
  return value.length === 0 || value.every((item) => item && typeof item === "object" && "role" in (item as Record<string, unknown>))
}

/**
 * Write to `localStorage` without ever throwing. Returns false when the value
 * could not be stored (quota exceeded, storage disabled, SSR).
 */
export function setItemSafe(key: string, value: string): boolean {
  if (typeof window === "undefined") return false
  try {
    window.localStorage.setItem(key, value)
    return true
  } catch {
    // QuotaExceededError / SecurityError: attempt one retry with a hard-trimmed
    // payload so a large conversation still persists a usable prefix.
    try {
      const trimmed = truncateForStorage(value, Math.floor(MAX_PERSISTED_TOTAL_CHARS / 2))
      window.localStorage.setItem(key, trimmed)
      return true
    } catch {
      return false
    }
  }
}

/** Persist an array of chat messages safely (sanitized + quota-guarded). */
export function persistJsonSafe(key: string, value: unknown): boolean {
  return setItemSafe(key, serializeForStorage(value))
}
