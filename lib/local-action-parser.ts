import { z } from "zod"

const path = z.string().min(1).max(1024)
const read = z.object({
  tool: z.enum(["read_file", "view"]), path, symbol: z.string().optional(), anchor: z.string().optional(),
  range: z.tuple([z.number().int().positive(), z.number().int().positive()]).optional(),
}).strict()
const action = z.union([
  read,
  z.object({ answer: z.string().trim().min(1) }).strict(),
  z.object({ tool: z.literal("search_code"), query: z.string().min(1) }).strict(),
  z.object({ tool: z.literal("edit_block"), path, search: z.string().min(1), replace: z.string() }).strict(),
  z.object({ tool: z.literal("write_file"), path, content: z.string() }).strict(),
  z.object({ tool: z.enum(["run_command", "run_tests"]), command: z.string().min(1) }).strict(),
])

function xmlAction(text: string): unknown {
  const wrapped = /^<tool_call>\s*([\s\S]+?)\s*<\/tool_call>$/.exec(text)
  if (wrapped) return JSON.parse(wrapped[1])
  const tag = /^<(\w+)((?:\s+\w+=(?:"[^"]*"|'[^']*'))*)\s*(?:\/>|>([\s\S]*?)<\/\1>)$/.exec(text)
  if (!tag || /<\/?(?:read_file|write_file|edit_block|run_command|run_tests|search_code|tool_call)\b/.test(tag[3] || "")) throw Error("Expected one tool tag.")
  const attrs = Object.fromEntries(Array.from(tag[2].matchAll(/(\w+)=(?:"([^"]*)"|'([^']*)')/g), m => [m[1], m[2] ?? m[3]]))
  const [, tool, , body] = tag
  if (tool === "answer") return { answer: body }
  if (body && ["patch_file", "edit_file", "edit_block"].includes(tool)) {
    const patch = /^\s*<<<<<<< SEARCH\r?\n([\s\S]+?)\r?\n=======\r?\n([\s\S]*?)\r?\n>>>>>>> REPLACE\s*$/.exec(body)
    if (!patch) throw Error("Expected a SEARCH/REPLACE block.")
    return { ...attrs, tool: "edit_block", search: patch[1], replace: patch[2] }
  }
  if (tool === "read_file" && ("startLine" in attrs || "endLine" in attrs)) {
    const { startLine, endLine, ...rest } = attrs
    return { ...rest, tool, range: [Number(startLine || 1), Number(endLine || Number(startLine) + 23)] }
  }
  const field = tool === "write_file" ? "content" : tool === "search_code" ? "query" : ["run_command", "run_tests"].includes(tool) ? "command" : undefined
  return { ...attrs, tool, ...(field && body !== undefined ? { [field]: body } : {}) }
}

export function parseLocalAction(raw: string) {
  try {
    // Strip only reasoning prefixes, never tokens inside quoted source code.
    let text = raw.trim()
    while (/^<think>/i.test(text)) {
      const close = text.toLowerCase().indexOf("</think>")
      if (close < 0) throw Error("Incomplete reasoning prefix.")
      text = text.slice(close + 8).trim()
    }
    const fence = /^```(?:json|xml)?\s*\n?([\s\S]*?)\s*```$/i.exec(text)
    text = fence ? fence[1].trim() : text
    let value = text.startsWith("<") ? xmlAction(text) : JSON.parse(text)
    if (value?.tool_calls) {
      if (!Array.isArray(value.tool_calls) || value.tool_calls.length !== 1) throw Error("Expected one native call.")
      value = value.tool_calls[0].function
    }
    if (typeof value?.name === "string") {
      const args = typeof value.arguments === "string" ? JSON.parse(value.arguments) : value.arguments
      if (!args || typeof args !== "object" || Array.isArray(args)) throw Error("Invalid arguments.")
      value = { ...args, tool: value.name }
    }
    return action.parse(value)
  } catch { throw Error("Return one complete tool call with the listed arguments, or an answer as JSON.") }
}
