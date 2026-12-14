/**
 * Tool-call ordering guard for OpenAI-compatible chat transports.
 *
 * OpenAI, Azure AI Foundry and most OpenAI-compatible servers reject a
 * conversation unless every `role: "tool"` message is an immediate response to
 * an `assistant` message whose `tool_calls` array contains a matching `id`.
 * The classic failure looks like:
 *
 *   messages with role 'tool' must be a response to a preceding message with 'tool_calls'
 *
 * A turn that aborts, fails, or is trimmed (context packing) can leave an
 * orphaned `tool` message whose `tool_call_id` no longer has a parent
 * `assistant.tool_calls` — that single orphan poisons the whole request.
 *
 * `sanitizeToolMessageOrder` walks the conversation and enforces the contract:
 *
 *  - A `tool` message is kept only when the immediately preceding emitted
 *    message is an `assistant` turn whose `tool_calls` include its
 *    `tool_call_id`; otherwise it is dropped.
 *  - An `assistant` turn that declares `tool_calls` but is followed by fewer
 *    `tool` replies than it announced has its unanswered `tool_calls` removed,
 *    so no dangling tool call references a missing result.
 *
 * The function is dependency-free and structural so it can run in the server
 * route and in the browser without pulling in Node or DOM APIs.
 */

/** Minimal structural view of a chat message we need to reason about. */
interface ToolMessageLike {
  role?: string
  content?: unknown
  tool_calls?: Array<{ id?: string } & Record<string, unknown>>
  tool_call_id?: string
  [key: string]: unknown
}

/**
 * Returns the `tool_call_id`s an assistant turn announced, ignoring entries
 * without a usable id.
 */
function announcedToolCallIds(message: ToolMessageLike): string[] {
  if (!Array.isArray(message.tool_calls)) return []
  return message.tool_calls
    .map((call) => (call && typeof call.id === "string" ? call.id : ""))
    .filter((id): id is string => id.length > 0)
}

/**
 * Enforces the tool-call ordering contract, returning a new array. The input is
 * never mutated.
 */
export function sanitizeToolMessageOrder<T extends Record<string, unknown>>(
  messages: T[] | undefined | null,
): T[] {
  if (!Array.isArray(messages) || messages.length === 0) return []

  const result: T[] = []

  for (const raw of messages) {
    const message = raw as unknown as ToolMessageLike
    const role = typeof message.role === "string" ? message.role : ""

    if (role === "tool") {
      // A tool result is only valid directly after the assistant turn that
      // requested it. Verify against the last emitted message.
      const parent = result[result.length - 1] as unknown as ToolMessageLike | undefined
      const parentIsAssistant = !!parent && parent.role === "assistant"
      const parentCallIds = parentIsAssistant ? announcedToolCallIds(parent) : []
      const toolCallId = typeof message.tool_call_id === "string" ? message.tool_call_id : ""
      const matches = toolCallId.length > 0 && parentCallIds.includes(toolCallId)
      if (!matches) {
        // Orphaned tool message (aborted/failed turn or mismatched id): drop it.
        continue
      }
      result.push(raw)
      continue
    }

    if (role === "assistant") {
      const announced = announcedToolCallIds(message)
      if (announced.length > 0) {
        // Count the contiguous tool replies that immediately follow this
        // assistant turn in the source array so we can trim unanswered calls.
        const sourceIndex = messages.indexOf(raw)
        const answered = new Set<string>()
        for (let i = sourceIndex + 1; i < messages.length; i += 1) {
          const next = messages[i] as unknown as ToolMessageLike
          if (next.role !== "tool") break
          if (typeof next.tool_call_id === "string") answered.add(next.tool_call_id)
        }
        const answeredCalls = Array.isArray(message.tool_calls)
          ? message.tool_calls.filter((call) => call && typeof call.id === "string" && answered.has(call.id))
          : []
        if (answeredCalls.length < announced.length) {
          if (answeredCalls.length === 0) {
            // No tool results survived: strip the dangling tool_calls entirely so
            // this becomes a plain assistant text turn.
            const { tool_calls: _omitted, ...rest } = message
            result.push(rest as unknown as T)
          } else {
            result.push({ ...raw, tool_calls: answeredCalls } as unknown as T)
          }
          continue
        }
      }
    }

    result.push(raw)
  }

  return result
}
