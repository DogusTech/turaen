/**
 * Thinking depth control for the Turaen composer.
 *
 * Thinking depth tunes how much reasoning budget a request is allowed to spend
 * before answering. It is a *soft* control that is passed alongside every chat
 * request (local Ollama, Azure Foundry, the self-hosted Cloud GPU and the
 * `/api/chat` fallback) so each transport can honour it:
 *
 *   None   — answer directly, minimal reasoning (default).
 *   Low    — brief planning, short chain of thought.
 *   Medium — deliberate planning with a moderate reasoning budget.
 *   High   — deepest reasoning: extended chain of thought before acting.
 *
 * This module is dependency-free so it can be imported from a client component
 * or a route handler.
 */

export type ThinkingDepth = "none" | "low" | "medium" | "high" | "extraHigh"

/** The default depth used when the user has not made a selection. */
export const DEFAULT_THINKING_DEPTH: ThinkingDepth = "none"

/** Ordered options for the selector UI, `None` first (the default). */
export const THINKING_DEPTH_OPTIONS: ReadonlyArray<{
  value: ThinkingDepth
  label: string
  /** Compact label rendered inline beside the model name. */
  inlineLabel: string
  /** Short helper line shown in the dropdown. */
  detail: string
  /** Relative reasoning budget (0 = none, 4 = deepest). */
  level: number
  /** Max output tokens requested from the model for this depth. */
  maxTokens: number
}> = [
  { value: "none", label: "None", inlineLabel: "None", detail: "Answer directly — minimal reasoning", level: 0, maxTokens: 1024 },
  { value: "low", label: "Low", inlineLabel: "Low", detail: "Brief planning, short reasoning", level: 1, maxTokens: 2048 },
  { value: "medium", label: "Medium", inlineLabel: "Medium", detail: "Deliberate planning before acting", level: 2, maxTokens: 4096 },
  { value: "high", label: "High", inlineLabel: "High", detail: "Deepest reasoning — longer chain of thought", level: 3, maxTokens: 8192 },
  { value: "extraHigh", label: "Extra High", inlineLabel: "Extra High", detail: "Maximum reasoning budget — exhaustive deliberation", level: 4, maxTokens: 16384 },
]

/** Client-facing label for a depth value (falls back to "None"). */
export function thinkingDepthLabel(depth: ThinkingDepth): string {
  return THINKING_DEPTH_OPTIONS.find((option) => option.value === depth)?.label ?? "None"
}

/** Compact inline label for a depth value (falls back to "None"). */
export function thinkingDepthInlineLabel(depth: ThinkingDepth): string {
  return THINKING_DEPTH_OPTIONS.find((option) => option.value === depth)?.inlineLabel ?? "None"
}

/** Normalizes an arbitrary value (e.g. from localStorage) to a valid depth. */
export function normalizeThinkingDepth(value: unknown): ThinkingDepth {
  return THINKING_DEPTH_OPTIONS.some((option) => option.value === value)
    ? (value as ThinkingDepth)
    : DEFAULT_THINKING_DEPTH
}

/** The max output tokens requested for a depth (None → 1024). */
export function thinkingDepthMaxTokens(depth: ThinkingDepth): number {
  return THINKING_DEPTH_OPTIONS.find((option) => option.value === depth)?.maxTokens ?? 1024
}

/**
 * A system-prompt suffix that nudges the model toward the requested reasoning
 * budget. Returns an empty string for `None` so the default prompt is untouched.
 */
export function thinkingDepthInstruction(depth: ThinkingDepth): string {
  switch (depth) {
    case "low":
      return "Reasoning budget: LOW. Think briefly, then answer concisely. Do not over-plan."
    case "medium":
      return "Reasoning budget: MEDIUM. Plan deliberately before acting, but stay efficient."
    case "high":
      return "Reasoning budget: HIGH. Reason exhaustively before acting. Explore edge cases, verify assumptions, and only then produce the final answer."
    case "extraHigh":
      return "Reasoning budget: EXTRA HIGH. Apply the maximum reasoning effort. Exhaustively explore edge cases, enumerate alternatives, verify every assumption against the workspace, and only then produce the final answer."
    default:
      return ""
  }
}

/**
 * Applies the depth instruction to a system message list without mutating the
 * input. `None` is a no-op, so existing payloads remain byte-for-byte identical
 * for callers that never opt into a deeper budget.
 */
export function applyThinkingDepthToMessages<T extends { role?: string; content?: unknown }>(
  messages: T[],
  depth: ThinkingDepth,
): T[] {
  const instruction = thinkingDepthInstruction(depth)
  if (!instruction) return messages
  const index = messages.findIndex((message) => message.role === "system")
  if (index === -1) {
    return [{ role: "system", content: instruction } as unknown as T, ...messages]
  }
  return messages.map((message, messageIndex) =>
    messageIndex === index
      ? ({ ...message, content: `${String(message.content ?? "")}\n\n${instruction}` } as T)
      : message,
  )
}