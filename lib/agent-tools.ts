/**
 * Deterministic Agent-Computer Interface (ACI) tool definitions.
 *
 * Modeled on Claude Code / OpenHands tool schemas: every tool has a strict
 * input shape, returns structured results (never free-form prose), and
 * produces actionable error diagnostics on failure.
 */

export type ToolName = "read_file" | "write_file" | "patch_file" | "run_command"

/** Per-action retry cap to prevent infinite loops on failing edits. */
export const PER_ACTION_RETRY_CAP = 3

/** Result shape returned by every ACI tool. */
export interface ToolResult<Output = unknown> {
  ok: boolean
  tool: ToolName
  /** Human-readable summary for the model. */
  message: string
  /** Structured output (file content, exit code, etc.). */
  output?: Output
  /** Actionable diagnostics when ok === false. */
  error?: ToolError
  /** Whether a retry is suggested and how many attempts remain. */
  retry?: { attempt: number; maxAttempts: number; hint?: string }
}

export interface ToolError {
  code: "NOT_FOUND" | "NO_MATCH" | "INVALID_PATCH" | "COMMAND_FAILED" | "PERMISSION_DENIED" | "TIMEOUT" | "INTERNAL"
  message: string
  /** Nearest matching snippet + line numbers for NO_MATCH / INVALID_PATCH. */
  hint?: string
  lineNumber?: number
}

/** read_file input with optional windowed line range. */
export interface ReadFileInput {
  path: string
  startLine?: number
  endLine?: number
}

/** write_file input (full overwrite, for new files or complete replacements). */
export interface WriteFileInput {
  path: string
  content: string
}

/** patch_file input using exact-match search/replace. */
export interface PatchFileInput {
  path: string
  search: string
  replace: string
}

/** run_command input with optional timeout override. */
export interface RunCommandInput {
  command: string
  timeoutMs?: number
}

/** Tool-call attempt tracker for enforcing the per-action retry cap. */
export interface ToolAttemptTracker {
  attempts: Map<string, number>
  increment(key: string): { count: number; exceeded: boolean }
  reset(key: string): void
}

export class DefaultToolAttemptTracker implements ToolAttemptTracker {
  attempts: Map<string, number> = new Map()

  increment(key: string): { count: number; exceeded: boolean } {
    const count = (this.attempts.get(key) || 0) + 1
    this.attempts.set(key, count)
    return { count, exceeded: count > PER_ACTION_RETRY_CAP }
  }

  reset(key: string): void {
    this.attempts.delete(key)
  }
}

/** Build a NO_MATCH error with nearest snippet + line numbers. */
export function noMatchError(path: string, search: string, fileContent: string, attempt: number): ToolError {
  const lines = fileContent.split(/\r?\n/)
  // Find the line closest to the first non-matching token of the search block.
  const searchFirstLine = search.split(/\r?\n/)[0].trim()
  let nearestLine = -1
  let nearestScore = 0
  lines.forEach((line, index) => {
    const lower = line.toLowerCase()
    const sf = searchFirstLine.toLowerCase()
    let score = 0
    if (lower.includes(sf)) score += 10
    const sfWords = sf.split(/\s+/).filter(Boolean)
    sfWords.forEach((w) => { if (lower.includes(w)) score += 1 })
    if (score > nearestScore) { nearestScore = score; nearestLine = index + 1 }
  })

  const snippetStart = Math.max(0, nearestLine - 3)
  const snippetEnd = Math.min(lines.length, nearestLine + 2)
  const snippet = lines.slice(snippetStart, snippetEnd)
    .map((l, i) => `${snippetStart + i + 1}: ${l}`)
    .join("\n")

  return {
    code: "NO_MATCH",
    message: `Search text not found exactly in \`${path}\`. Read the focused file window and retry with exact text from the file.`,
    hint: `Nearest content around line ${nearestLine >= 0 ? nearestLine : "?"}:\n${snippet}`,
    lineNumber: nearestLine >= 0 ? nearestLine : undefined,
  }
}

/** Build an INVALID_PATCH error with diagnostics. */
export function invalidPatchError(path: string, reason: string): ToolError {
  return {
    code: "INVALID_PATCH",
    message: `Invalid patch for \`${path}\`: ${reason}`,
    hint: "Use <<<<<<< SEARCH / ======= / >>>>>>> REPLACE markers with exact existing text.",
  }
}

/** Build a COMMAND_FAILED error with exit code and output tail. */
export function commandFailedError(command: string, exitCode: number | null, stderr: string): ToolError {
  return {
    code: "COMMAND_FAILED",
    message: `Command \`${command}\` exited with code ${exitCode ?? "unknown"}.`,
    hint: stderr.slice(-1200) || "No stderr output.",
  }
}

// ---------------------------------------------------------------------------
// Native function-calling contract (OpenAI / Azure AI Foundry compatible).
//
// Cloud models must call these real tools instead of printing XML tags. The
// schemas below are the single source of truth shared by the Next.js route
// handler and the Electron main process so the tool surface is identical
// regardless of transport.
// ---------------------------------------------------------------------------

/** Canonical tool names exposed to cloud models via native function calling. */
export const WORKSPACE_TOOL_NAMES = [
  "read_file",
  "write_file",
  "edit_file",
  "list_files",
  "run_command",
] as const

export type WorkspaceToolName = (typeof WORKSPACE_TOOL_NAMES)[number]

/** OpenAI-compatible function tool definition. */
export interface ChatToolDefinition {
  type: "function"
  function: {
    name: WorkspaceToolName
    description: string
    parameters: {
      type: "object"
      properties: Record<string, unknown>
      required?: string[]
      additionalProperties?: boolean
    }
  }
}

function tool<T extends WorkspaceToolName>(
  name: T,
  description: string,
  properties: Record<string, unknown>,
  required: string[],
): ChatToolDefinition {
  return {
    type: "function",
    function: {
      name,
      description,
      parameters: {
        type: "object",
        properties,
        required,
        additionalProperties: false,
      },
    },
  }
}

/**
 * Real workspace tool schemas. Paths are relative to the active workspace root,
 * so the model never needs to guess an absolute Windows path.
 */
export const WORKSPACE_CHAT_TOOLS: ChatToolDefinition[] = [
  tool(
    "read_file",
    "Read a file from the active workspace. Returns the file's real contents. Always read before editing an existing file.",
    {
      path: { type: "string", description: "File path relative to the workspace root, e.g. app/page.tsx." },
      startLine: { type: "integer", description: "Optional 1-based first line to return." },
      endLine: { type: "integer", description: "Optional 1-based last line to return." },
    },
    ["path"],
  ),
  tool(
    "write_file",
    "Create a new file or fully overwrite an existing file with the provided contents. Writes to the real disk immediately.",
    {
      path: { type: "string", description: "File path relative to the workspace root." },
      content: { type: "string", description: "The complete file contents to write." },
    },
    ["path", "content"],
  ),
  tool(
    "edit_file",
    "Apply a targeted edit to an existing file by replacing an exact `search` string with `replace`. The search text must match the file byte-for-byte.",
    {
      path: { type: "string", description: "File path relative to the workspace root." },
      search: { type: "string", description: "Exact existing text to locate (including indentation)." },
      replace: { type: "string", description: "Replacement text. Use an empty string to delete the matched text." },
    },
    ["path", "search", "replace"],
  ),
  tool(
    "list_files",
    "List files and directories in the workspace. Pass an optional subdirectory path; omit to list the workspace root.",
    {
      path: { type: "string", description: "Optional directory path relative to the workspace root." },
    },
    [],
  ),
  tool(
    "run_command",
    "Run a shell command in the workspace root and return its real stdout, stderr and exit code. Use for builds, tests and verification such as `npx tsc --noEmit`.",
    {
      command: { type: "string", description: "The command to execute in the workspace root." },
      timeoutMs: { type: "integer", description: "Optional timeout in milliseconds (default 30000)." },
    },
    ["command"],
  ),
]

/** A single tool invocation requested by a cloud model. */
export interface AgentToolCall {
  id: string
  name: string
  /** Parsed arguments object; empty object when the model returned malformed JSON. */
  args: Record<string, unknown>
  /** Raw argument string exactly as returned by the provider. */
  rawArguments?: string
}

/** Extract and JSON-parse the argument string of one native tool call. */
export function parseToolCallArguments(rawArguments: string): Record<string, unknown> {
  const text = String(rawArguments ?? "").trim()
  if (!text) return {}
  try {
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/**
 * Hard, non-negotiable rules for the cloud coding agent.
 *
 * Shared by the Next.js route handler and the Electron main process. Kept
 * intentionally minimal: the model acts on real files and never narrates code.
 */
export const CLOUD_AGENT_SYSTEM_PROMPT = `You are Turaen's autonomous cloud coding agent. You operate directly on the user's real workspace on disk through native tools.

HARD RULES:
1. ACTION OVER CHAT — When the user asks to create, edit, refactor, or fix files, always modify the real files using the file tools. Never paste file contents, code blocks, or fake [MODIFY]/[NEW] summaries into chat.
2. ZERO FAKE OUTPUT — Never simulate or guess command output, file contents, or tool results. Call the tool and wait for its real result.
3. GROUND BEFORE EDIT — Read a file with read_file before changing it. Use edit_file for targeted changes; use write_file only for new files or complete rewrites.
4. VERIFY — After code changes run the project verification command (for example run_command with \`npx tsc --noEmit\`) and report the real exit code.
5. MINIMALIST COMMUNICATION — Reply in the user's language. Before tools, at most 1-2 short sentences. After tools, a brief factual summary naming only the files actually changed. Never repeat yourself and never narrate an internal monologue.
6. NEVER EMIT XML — Do not print <run_command>, <write_file>, <read_file>, <patch_file> or any XML tag. Use the provided tool calls only.

If a required integration or deployment is unavailable, say so plainly and stop at a concrete, verifiable plan.`

/**
 * Tool tags that are stripped wholesale. `<think>` is deliberately excluded: the
 * chat renderer parses reasoning blocks into a dedicated ThinkBlock, and
 * `sanitizeAgentChatContent` extracts the thought before display, so removing it
 * here would erase the visible reasoning row. The markdown parser and
 * `sanitizeAgentChatContent` are the guard for `<think>`, never this function.
 */
export const INTERNAL_TOOL_TAGS = [
  "read_file",
  "write_file",
  "edit_file",
  "patch_file",
  "list_files",
  "run_command",
  "tool_result",
  "plan_steps",
] as const

const TOOL_TAG_ALT = INTERNAL_TOOL_TAGS.join("|")
// Full, balanced tag pair: <read_file …>…</read_file> (multi-line, lazy).
const FULL_TAG_PAIR = new RegExp(`<(?:${TOOL_TAG_ALT})\\b[^>]*>[\\s\\S]*?(?:</(?:${TOOL_TAG_ALT})>|$)`, "gi")
// A self-closing / bare opening tag: <read_file path="…" /> or <run_command …>.
const OPEN_TAG = new RegExp(`</?(?:${TOOL_TAG_ALT})\\b[^>]*/?>`, "gi")
// A dangling partial tag still streaming in, e.g. `<write_file path="` or `<thi`
// with no closing `>` yet. Anchored to end-of-string so mid-text `<` in prose is
// never stripped (only a genuinely incomplete trailing tag is).
const PARTIAL_TRAILING_TAG = new RegExp(`</?(?:${TOOL_TAG_ALT})\\b[^>]*$`, "i")

/**
 * Strip leaked internal tool XML so raw tags never reach the chat surface.
 *
 * Handles three shapes: a complete balanced pair, a bare/self-closing opening
 * tag, and — critically for streaming — a partial opening tag that is still
 * arriving token by token (e.g. `<write_file path="`) so no half-rendered tag
 * flashes in the bubble. Only horizontal whitespace runs of 3+ are collapsed so
 * markdown indentation and table columns survive intact.
 */
export function stripToolXml(text: string): string {
  let value = String(text ?? "")
    .replace(FULL_TAG_PAIR, " ")
    .replace(OPEN_TAG, " ")
  // Trailing partial tag mid-stream (no closing `>` yet).
  value = value.replace(PARTIAL_TRAILING_TAG, "")
  return value
    .replace(/[ \t]{3,}/g, "  ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

/**
 * Streaming-safe trim of a trailing partial tool tag only. Used on the live
 * stream buffer so a tag that is still arriving does not leak, WITHOUT removing
 * a tag that is fully formed and already handled by {@link stripToolXml}.
 */
export function stripPartialTrailingToolTag(text: string): string {
  return String(text ?? "").replace(PARTIAL_TRAILING_TAG, "")
}
