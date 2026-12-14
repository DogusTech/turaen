/**
 * Self-test for the Prompt Submission -> Model Routing -> Tool Execution ->
 * File Patching -> UI State Cleanup pipeline helpers.
 *
 * Run with:  npx tsx scripts/pipeline-self-test.ts
 */

import assert from "node:assert"
import { replaceAcrossLineEndings, includesAcrossLineEndings } from "../lib/line-endings"
import { truncateForStorage, sanitizeChatMessagesForStorage, serializeForStorage, setItemSafe } from "../lib/chat-persistence"
import { LEGACY_KEY_MAP, migrateLegacyStorage } from "../lib/storage-keys"
import { sanitizeToolMessageOrder } from "../lib/tool-message-sanitizer"

let passed = 0
let failed = 0
function test(name: string, fn: () => void) {
  try {
    fn()
    passed += 1
    console.log(`  ok  - ${name}`)
  } catch (error) {
    failed += 1
    console.error(`FAIL  - ${name}\n        ${(error as Error).message}`)
  }
}

// ---------------------------------------------------------------------------
// 1. CRLF/LF-tolerant patch matching
// ---------------------------------------------------------------------------
console.log("\n[1] CRLF/LF-tolerant editing")

test("LF patch applies to a CRLF file and preserves CRLF", () => {
  const crlfFile = "line one\r\nline two\r\nline three\r\n"
  const result = replaceAcrossLineEndings(crlfFile, "line two", "line 2 changed")
  assert.ok(result, "expected a match")
  assert.ok(result!.includes("line 2 changed"), "replacement applied")
  assert.ok(result!.includes("\r\n"), "CRLF line endings preserved")
  assert.ok(!/(?<!\r)\n/.test(result!), "no bare LF left behind")
})

test("byte-exact LF file still matches directly", () => {
  const result = replaceAcrossLineEndings("a\nb\nc\n", "b", "B")
  assert.strictEqual(result, "a\nB\nc\n")
})

test("multi-line search with mismatched endings matches", () => {
  const crlfFile = "start\r\nif (x) {\r\n  return 1;\r\n}\r\nend\r\n"
  const result = replaceAcrossLineEndings(crlfFile, "if (x) {\n  return 1;\n}", "if (x) {\n  return 2;\n}")
  assert.ok(result, "expected multi-line match")
  assert.ok(result!.includes("return 2;"))
})

test("no match returns null (does not throw)", () => {
  assert.strictEqual(replaceAcrossLineEndings("abc", "zzz", "y"), null)
})

test("includesAcrossLineEndings is CRLF tolerant", () => {
  assert.strictEqual(includesAcrossLineEndings("x\r\ny", "x\ny"), true)
  assert.strictEqual(includesAcrossLineEndings("x\ny", "x\r\ny"), true)
  assert.strictEqual(includesAcrossLineEndings("x\ny", "q"), false)
})

// ---------------------------------------------------------------------------
// 2. Tool-call parsing: the exact regexes the agent loop uses
// ---------------------------------------------------------------------------
console.log("\n[2] Tool-call parsing collisions")

const readsRe = /<read_file\s+path=["']([^"']+)["'](?:\s+startLine=["'](\d+)["'])?(?:\s+endLine=["'](\d+)["'])?\s*\/?>/gi
const writesRe = /<write_file\s+path=["']([^"']+)["']>([\s\S]*?)<\/write_file>/gi
const commandsRe = /<run_command(?:\s+timeoutMs=["'](\d+)["'])?>([\s\S]*?)<\/run_command>/gi
const fencedWritesRe = /\[(?:NEW|MODIFY)\]\s+([^\r\n]+?)(?:\s+\(\+\d+\s+-\d+\))?\s*\r?\n+```[^\r\n]*\r?\n([\s\S]*?)```/gi
const patchesRe = /<patch_file\s+path=["']([^"']+)["']>([\s\S]*?)<\/patch_file>/gi

test("XML write_file is parsed with content", () => {
  const text = `<write_file path="app/page.tsx">export default function Page() {\n  return null\n}</write_file>`
  const m = [...text.matchAll(writesRe)]
  assert.strictEqual(m.length, 1)
  assert.strictEqual(m[0][1], "app/page.tsx")
  assert.ok(m[0][2].includes("export default"))
})

test("plain markdown code block is NOT executed as a fenced write", () => {
  const explanation = "Here's an example:\n\n```ts\nconst x = 1\n```\n\nThat should help."
  const fenced = [...explanation.matchAll(fencedWritesRe)]
  assert.strictEqual(fenced.length, 0, "ordinary markdown must not become a file write")
})

test("[NEW] fenced write IS parsed", () => {
  const text = "[NEW] app/new-file.ts (+3 -0)\n```ts\nexport const x = 1\n```"
  const fenced = [...text.matchAll(fencedWritesRe)]
  assert.strictEqual(fenced.length, 1)
  assert.strictEqual(fenced[0][1].trim(), "app/new-file.ts")
  assert.ok(fenced[0][2].includes("export const x = 1"))
})

test("empty <write_file> body is detected as non-real", () => {
  const m = [...`<write_file path="a.ts"></write_file>`.matchAll(writesRe)]
  assert.strictEqual(m.length, 1)
  assert.strictEqual(/\S/.test(m[0][2]), false, "empty body should be rejected by the loop guard")
})

test("read_file with only path parses (no bounds)", () => {
  const m = [...`<read_file path="lib/x.ts" />`.matchAll(readsRe)]
  assert.strictEqual(m.length, 1)
  assert.strictEqual(m[0][1], "lib/x.ts")
})

test("read_file with startLine and endLine parses bounds", () => {
  const m = [...`<read_file path="lib/x.ts" startLine="10" endLine="40"></read_file>`.matchAll(readsRe)]
  assert.strictEqual(m.length, 1)
  assert.strictEqual(m[0][2], "10")
  assert.strictEqual(m[0][3], "40")
})

test("run_command with timeoutMs parses command", () => {
  const m = [...`<run_command timeoutMs="5000">npx tsc --noEmit</run_command>`.matchAll(commandsRe)]
  assert.strictEqual(m.length, 1)
  assert.strictEqual(m[0][1], "5000")
  assert.strictEqual(m[0][2].trim(), "npx tsc --noEmit")
})

test("patch_file parses SEARCH/REPLACE body", () => {
  const body = "<<<<<<< SEARCH\nold\n=======\nnew\n>>>>>>> REPLACE"
  const m = [...`<patch_file path="a.ts">${body}</patch_file>`.matchAll(patchesRe)]
  assert.strictEqual(m.length, 1)
  const inner = m[0][2].match(/<<<<<<< SEARCH\s*\n([\s\S]*?)\n=======\s*\n([\s\S]*?)\n>>>>>>> REPLACE/)
  assert.ok(inner, "SEARCH/REPLACE markers parsed")
  assert.strictEqual(inner![1], "old")
  assert.strictEqual(inner![2], "new")
})


// ---------------------------------------------------------------------------
// 3. localStorage sanitization + quota
// ---------------------------------------------------------------------------
console.log("\n[3] localStorage sanitization + quota")

test("truncateForStorage caps oversized strings", () => {
  const huge = "x".repeat(200_000)
  const out = truncateForStorage(huge, 1000)
  assert.ok(out.length <= 1000, `expected <= 1000, got ${out.length}`)
  assert.ok(out.includes("truncated"), "marker present")
})

test("sanitizeChatMessagesForStorage preserves roles and caps bodies", () => {
  const messages = [
    { role: "user", content: "hello" },
    { role: "assistant", content: "y".repeat(500_000) },
    { role: "user", content: "again" },
  ]
  const out = sanitizeChatMessagesForStorage(messages as any)
  assert.strictEqual(out.length, 3)
  assert.strictEqual(out[0].content, "hello")
  assert.ok((out[1].content as string).length < 100_000, "large body capped")
  assert.strictEqual(out[2].content, "again")
})

test("serializeForStorage never throws on message arrays", () => {
  const messages = [{ role: "assistant", content: "z".repeat(5_000_000) }]
  const json = serializeForStorage(messages)
  assert.ok(json.length > 0)
  assert.ok(json.length < 5_000_000, "serialized payload bounded")
  assert.doesNotThrow(() => JSON.parse(json))
})

test("setItemSafe returns false without throwing when storage is absent", () => {
  // Node has no window; setItemSafe must stay silent and return false.
  assert.strictEqual(setItemSafe("k", "v"), false)
})

test("sanitizeChatMessagesForStorage handles empty input", () => {
  assert.deepStrictEqual(sanitizeChatMessagesForStorage([]), [])
})

// ---------------------------------------------------------------------------
// 4. Legacy key migration
// ---------------------------------------------------------------------------
console.log("\n[4] Legacy ideaai_* -> turaen_* migration")

test("LEGACY_KEY_MAP pairs every concept with a turaen_/ideaai_ key", () => {
  for (const [canonical, legacy] of Object.entries(LEGACY_KEY_MAP)) {
    assert.ok(canonical.startsWith("turaen_"), `${canonical} should be canonical`)
    assert.ok(legacy.startsWith("ideaai_"), `${legacy} should be legacy`)
  }
})

test("migrateLegacyStorage is a safe no-op without window", () => {
  assert.doesNotThrow(() => migrateLegacyStorage())
})

test("migrateLegacyStorage copies legacy values forward and removes them", () => {
  const store = new Map<string, string>()
  store.set("ideaai_current_chat", "[{\"role\":\"user\"}]")
  store.set("ideaai_projects", "[]")
  const fakeWindow = {
    localStorage: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => { store.set(k, v) },
      removeItem: (k: string) => { store.delete(k) },
    },
  }
  const original = (globalThis as any).window
  ;(globalThis as any).window = fakeWindow
  try {
    migrateLegacyStorage()
    assert.strictEqual(store.get("turaen_current_chat"), "[{\"role\":\"user\"}]")
    assert.strictEqual(store.has("ideaai_current_chat"), false, "legacy key removed")
    assert.strictEqual(store.get("turaen_projects"), "[]")
    assert.strictEqual(store.has("ideaai_projects"), false)
  } finally {
    ;(globalThis as any).window = original
  }
})

// ---------------------------------------------------------------------------
// 5. Tool-call ordering sanitizer (transport safety)
// ---------------------------------------------------------------------------
console.log("\n[5] Tool-call ordering sanitizer")

test("orphaned tool message is dropped", () => {
  const messages = [
    { role: "user", content: "hi" },
    { role: "tool", tool_call_id: "missing", content: "orphan" },
  ]
  const out = sanitizeToolMessageOrder(messages as any)
  assert.strictEqual(out.length, 1)
  assert.strictEqual(out[0].role, "user")
})

test("valid assistant.tool_calls + matching tool reply is kept", () => {
  const messages = [
    { role: "assistant", content: "", tool_calls: [{ id: "call_1" }] },
    { role: "tool", tool_call_id: "call_1", content: "result" },
  ]
  const out = sanitizeToolMessageOrder(messages as any)
  assert.strictEqual(out.length, 2)
})

test("dangling tool_calls with no reply are stripped", () => {
  const messages = [
    { role: "assistant", content: "thinking", tool_calls: [{ id: "call_x" }] },
    { role: "user", content: "next" },
  ]
  const out = sanitizeToolMessageOrder(messages as any)
  assert.strictEqual((out[0] as any).tool_calls, undefined, "unanswered tool_calls removed")
})

// ---------------------------------------------------------------------------
console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)