import assert from "node:assert/strict"
import test from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { AgentBridge } from "../app/utils/agent-bridge"
import { WorkspaceActivity } from "../components/ai/workspace-activity"
import { runAstraWorkspace } from "../lib/astra-workspace"
import { lineCounts } from "../lib/autonomous/line-counts"
import { sanitizeAgentChatContent, toAgentModelReply } from "../lib/agent-reply"
import { mergeEvent, observe, type WorkspaceEvent } from "../lib/workspace-activity"

test("diff evidence respects duplicates, reordering, empty files and EOF newlines", () => {
  assert.deepEqual(lineCounts("x\r\nx\r\ny\r\n", "x\ny\nx\n"), { additions: 1, deletions: 1 })
  assert.deepEqual(lineCounts(null, ""), { additions: 0, deletions: 0 })
  assert.deepEqual(lineCounts(null, "\n"), { additions: 1, deletions: 0 })
  assert.deepEqual(lineCounts("a", "a\n"), { additions: 1, deletions: 1 })
})

test("pending/failed tools reuse a row, without exposing output or manufacturing an exit status", async () => {
  let events: WorkspaceEvent[] = []
  await assert.rejects(observe(e => { events = mergeEvent(events, e) }, { kind: "run", target: "npm test" }, async () => {
    assert.equal(events[0].state, "active")
    throw Error("private diagnostic")
  }))
  assert.equal(events.length, 1)
  assert.equal(events[0].state, "failed")
  assert.equal(events[0].exitCode, undefined)
  assert.doesNotMatch(JSON.stringify(events), /private diagnostic/)
})

test("private thinking and partial structured output do not appear in assistant text", () => {
  for (const raw of ['<think>hidden', '<think>hidden</think>Answer', '{"thought":"hidden","message":"Answer"}', '{"thought":"hidden']) {
    assert.doesNotMatch(sanitizeAgentChatContent(raw).content, /hidden/)
  }
  assert.equal(sanitizeAgentChatContent('<think>hidden</think>Answer').content, "Answer")
  for (const raw of ['<think><run_command>example</run_command></think>Answer',
    JSON.stringify({ thought: "<run_command>example</run_command>", message: "Answer" })]) {
    assert.equal(toAgentModelReply(raw).loopText, "Answer")
  }
})

test("Astra emits bridge evidence only, and a completed timeline renders clickable files and real outcomes", async t => {
  const file = "src/item.tsx", command = "node --test"
  const actions = [
    { tool: "read", path: file }, { tool: "test", command }, { tool: "patch", path: file, search: "before", replace: "after" }, { tool: "test", command },
  ]
  t.mock.method(globalThis, "fetch", async () => new Response(`data: ${JSON.stringify({ token: `Status: private model text\n${JSON.stringify(actions.shift())}`, done: true })}\n`))
  t.mock.method(AgentBridge, "inspectWorkspace", async () => ({ success: true, content: [{ path: file, isDirectory: false }] }))
  t.mock.method(AgentBridge, "readFileInWorkspace", async () => ({ success: true, content: "before" }))
  t.mock.method(AgentBridge, "editFileInWorkspace", async () => ({ success: true, additions: 1, deletions: 1 }))
  const codes = [17, 0]
  t.mock.method(AgentBridge, "runCommandInWorkspace", async () => {
    const exitCode = codes.shift()
    return { exitCode, stdout: "private stdout", success: exitCode === 0 }
  })
  let events: WorkspaceEvent[] = []
  await runAstraWorkspace("root", [{ role: "user", content: "repair item" }], new AbortController().signal,
    e => { events = mergeEvent(events, e) }, async () => true)
  assert.deepEqual(events.filter(e => e.kind !== "thinking").map(e => e.kind), ["search", "view", "run", "edit", "run"])
  assert.doesNotMatch(JSON.stringify(events), /private|before|after/)
  const html = renderToStaticMarkup(createElement(WorkspaceActivity, { turn: { root: "root", events, started: 0, ended: 12000 }, root: "root", seconds: 100 }))
  for (const text of ["Preview src/item.tsx", "/file-types/react.svg", "exit 17", "exit 0", "+1", "−1", "12s"]) assert.ok(html.includes(text), text)
  assert.doesNotMatch(html, /workspace-activity-shimmer/)
})
