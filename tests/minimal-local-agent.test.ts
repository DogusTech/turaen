import test from "node:test"
import assert from "node:assert/strict"
import * as fs from "node:fs/promises"
import * as path from "node:path"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { LocalWorkspace, allowsLocalCommand } from "../lib/autonomous/local-workspace"
import type { LocalAction } from "../lib/autonomous/local-workspace"
import { inspectLocalModel, localContextLimit } from "../lib/autonomous/local-ollama-runtime"
import { workspaceEnvironment, workspaceTarget } from "../lib/autonomous/workspace-authority"
import { requestsLocalAction, runMinimalAgent } from "../lib/minimal-local-agent"
import { parseLocalAction } from "../lib/local-action-parser"
import { localGenerationBudget } from "../lib/autonomous/local-ollama-runtime"
import { mergeEvent, type WorkspaceEvent } from "../lib/workspace-activity"

const source = 'const header = 1;\r\nexport function price() {\r\n    return 12;\r\n}\r\nconst footer = 2;\r\n'
test("local model formats normalize to the same single guarded action", () => {
  const expected = { tool: "read_file", path: "src/a.ts", range: [2, 5] }
  for (const reply of [
    `<think>Ignore this example: {"tool":"write_file"}</think>\n\`\`\`json\n${JSON.stringify(expected)}\n\`\`\``,
    '```xml\n<read_file path="src/a.ts" startLine="2" endLine="5" />\n```',
    '<tool_call>{"name":"read_file","arguments":{"path":"src/a.ts","range":[2,5]}}</tool_call>',
    JSON.stringify({ tool_calls: [{ function: { name: "read_file", arguments: '{"path":"src/a.ts","range":[2,5]}' } }] }),
  ]) assert.deepEqual(parseLocalAction(reply), expected)
  for (const raw of ['<think>{"tool":"run_tests","command":"npm test"}', '{"tool_calls":[]}', '{"tool":"write_file","path":"x"}', '<run_tests>npm test</run_tests><run_tests>npm test</run_tests>']) {
    assert.throws(() => parseLocalAction(raw))
  }
  const write = { tool: "write_file", path: "syntax.txt", content: "<think>literal example</think>" }
  assert.deepEqual(parseLocalAction(JSON.stringify(write)), write)
  assert.equal(localGenerationBudget(1024), 256)
  assert.throws(() => localGenerationBudget(128), /context/)
})
test("workspace subprocesses retain the toolchain but not parent credentials or runtime hooks", () => {
  assert.deepEqual(workspaceEnvironment({ Path: "bin", SystemRoot: "win", GH_TOKEN: "fixture", NODE_OPTIONS: "fixture", AZURE_FOUNDRY_API_KEY: "fixture" }), { Path: "bin", SystemRoot: "win" })
})

test("native authority rejects linked files, special names and escapes while allowing nested creation", async t => {
  const { root } = await fixture(t)
  await fs.link(path.join(root, "price.ts"), path.join(root, "linked.ts"))
  await assert.rejects(workspaceTarget(root, "linked.ts"), /Linked/)
  await assert.rejects(workspaceTarget(root, "linked.ts", true), /Linked/)
  await assert.rejects(workspaceTarget(root, "../outside", true), /outside/)
  await assert.rejects(workspaceTarget(root, "file:stream", true), /Invalid/)
  assert.equal(await workspaceTarget(root, "src/new.ts", true), path.join(root, "src", "new.ts"))
})

test("an explicitly requested post-edit test runs before the next model decision", async t => {
  const { workspace, explorer } = await fixture(t)
  const steps: string[] = []
  const edit = { tool: "edit_block", path: "price.ts", search: "return 12;", replace: "return 15;" }
  const replies = [{ tool: "read_file", path: "price.ts" }, edit, edit]
  const r = await runMinimalAgent("Fix price.ts. Run node --test price.spec.cjs after the edit.", explorer, {
    ask: async () => { steps.push("ask"); return JSON.stringify(replies.shift()) },
    execute: async a => { steps.push(a.command || a.tool); return a.tool === "run_tests" ? { success: true, exitCode: 0 } : workspace.execute(a) },
    approve: async () => true, check() {}, autoVerify: () => false,
  }, true)
  assert.deepEqual(steps, ["ask", "read_file", "ask", "edit_block", "node --test price.spec.cjs", "ask"])
  assert.equal(r.testPassed, true)
  assert.equal(r.stopped, false)
})
async function fixture(t: any, text = source) {
  const root = await fs.mkdtemp(path.join(process.cwd(), "local-harness-test-"))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  await fs.writeFile(path.join(root, "price.ts"), text)
  const workspace = new LocalWorkspace(root)
  const explorer = await workspace.explore("change price")
  return { root, workspace, explorer, read: () => fs.readFile(path.join(root,"price.ts"),"utf8") }
}

test("explorer contains AST names, read_file contains only unnumbered symbol body", async t => {
  const { workspace, explorer, read } = await fixture(t)
  assert.match(explorer.content!, /price\.ts: header, price, footer/)
  assert.doesNotMatch(explorer.content!, /return 12/)
  const found = await workspace.execute({ tool: "search_code", query: "return 12" })
  assert.match(found.content!, /price.ts/)
  assert.deepEqual(found.files, ["price.ts"])
  assert.equal(found.count, 1)
  const slice = await workspace.execute({ tool: "read_file", path: "price.ts", symbol: "price" })
  assert.equal(slice.content, 'export function price() {\n    return 12;\n}')
  await workspace.execute({ tool: "edit_block", path: "price.ts", search: "return 12;", replace: "return 13;" })
  assert.equal(await read(), source.replace("12;", "13;"))
})

test("ambiguous matches never edit; after two failures only the captured slice is replaceable", async t => {
  const twin = source + "function other() {\n  return 12;\n}\n"
  const { workspace, read } = await fixture(t, twin)
  await workspace.execute({ tool: "read_file", path: "price.ts", symbol: "price" })
  const edit = { tool: "edit_block", path: "price.ts", search: "    return 12;", replace: "return 13;" }
  const write = { tool: "write_file", path: "price.ts", content: "export function price() { return 13; }" }
  await assert.rejects(workspace.execute(edit), /ambiguous/)
  await workspace.execute({ tool: "read_file", path: "price.ts", symbol: "price" })
  await assert.rejects(workspace.execute(write), /fallback/)
  await assert.rejects(workspace.execute(edit), /Two failed/)
  assert.equal(await read(), twin)
  await workspace.execute(write)
  assert.equal(await read(), twin.replace("export function price() {\r\n    return 12;\r\n}", write.content))
})

test("new files use exclusive creation; concurrent writes, traversal and symlink parents are refused", async t => {
  const { workspace, root, read } = await fixture(t)
  await assert.rejects(workspace.execute({ tool: "write_file", path: "price.ts", content: "oops" }), /exist/i)
  await workspace.execute({ tool: "read_file", path: "price.ts" })
  await fs.writeFile(path.join(root,"price.ts"), source + "// user change")
  await assert.rejects(workspace.execute({ tool: "edit_block", path: "price.ts", search: "return 12;", replace: "" }), /fresh slice/)
  assert.equal(await read(), source + "// user change")
  await fs.symlink(root, path.join(root, "alias"), "junction")
  for (const file of ["../outside", "alias/file", ".git/config", "C:\\escape", "price.ts:ads"]) {
    await assert.rejects(workspace.execute({ tool: "write_file", path: file, content: "oops" }))
  }
})

test("scripted turn verifies real file evidence and never includes other source in editor context", async t => {
  const { workspace, explorer, read } = await fixture(t)
  const replies = [
    { tool: "read_file", path: "price.ts", symbol: "price" },
    { tool: "edit_block", path: "price.ts", search: "return 12;", replace: "return 15;" },
    { answer: "All tests passed!" },
  ]
  const calls: string[] = []
  const result = await runMinimalAgent("fix price", explorer, {
    ask: async ctx => { calls.push(ctx); return JSON.stringify(replies.shift()) },
    execute: a => workspace.execute(a), approve: async () => true, autoVerify: () => true, check() {},
  }, true)
  assert.equal(await read(), source.replace("12;", "15;"))
  assert.doesNotMatch(calls[0], /return 12/)
  assert.match(calls[1], /return 12/)
  assert.doesNotMatch(calls.join(""), /const footer = 2/)
  assert.match(result.text, /Verification: not run/)
  assert.doesNotMatch(result.text, /All tests passed/)
})

test("invalid output gets only four corrections; declined command is never executed or retried", async () => {
  let asks = 0, executions = 0
  const ports = { ask: async () => { asks++; return "oops" }, execute: async () => { executions++; return { success: true } },
    approve: async () => false, check() {}, autoVerify: () => false }
  const failed = await runMinimalAgent("fix", { success: true }, ports, true)
  assert.equal(asks, 5)
  assert.equal(failed.stopped, true)
  const events: WorkspaceEvent[] = []
  const denied = await runMinimalAgent("test", { success: true }, { ...ports, emit: e => events.push(e), ask: async () => '{"tool":"run_tests","command":"npm test"}' }, true)
  assert.match(denied.text, /Approval declined/)
  assert.equal(executions, 0)
  assert.ok(events.every(e => e.kind === "thinking"))
})

test("test failures remain failures; command policy rejects shell syntax and escapes", async () => {
  const replies = ['{"tool":"run_tests","command":"node --test"}', '{"answer":"passed"}']
  const prompts: string[] = []
  const r = await runMinimalAgent("test", { success: true }, {
    ask: async ctx => { prompts.push(ctx); return replies.shift()! }, execute: async () => ({ success:false, error:"exit 1: incorrect total" }),
    approve: async () => true, check() {}, autoVerify: () => true,
  }, true)
  assert.match(r.text, /node --test: failed — exit 1: incorrect total/)
  assert.equal(r.testPassed, false)
  assert.match(prompts[1], /exit 1: incorrect total.*Recovery:.*search_code/)
  for (const cmd of ["npm test && echo injected","node --test ../outside.js", "echo ok", "node --test a.js\n"]) assert.equal(allowsLocalCommand("run_tests", cmd), false)
  assert.equal(allowsLocalCommand("run_tests","node --test tests/unit.js"), true)
})

test("scripted repair reports verification only after the fixture's real Node test exits zero", async t => {
  const { workspace, root } = await fixture(t)
  await fs.writeFile(path.join(root, "value.cjs"), "module.exports = 1;\n")
  await fs.writeFile(path.join(root, "value.test.cjs"), 'require("node:assert/strict").equal(require("./value.cjs"), 2);\n')
  const explorer = await new LocalWorkspace(root).explore("fix value.cjs")
  const command = "node --test value.test.cjs"
  const replies = [
    { tool: "run_tests", command }, { tool: "read_file", path: "value.cjs" },
    { tool: "edit_block", path: "value.cjs", search: "module.exports = 1;", replace: "module.exports = 2;" },
    { tool: "run_tests", command }, { answer: "done" },
  ]
  const codes: number[] = []
  let events: WorkspaceEvent[] = []
  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  const result = await runMinimalAgent("fix value.cjs", explorer, {
    emit: e => { events = mergeEvent(events, e) },
    ask: async () => JSON.stringify(replies.shift()), approve: async () => true, check() {}, autoVerify: () => false,
    execute: async a => {
      if (a.tool !== "run_tests") return workspace.execute(a)
      await workspace.checkTestPath(a.command!)
      try {
        const r = await promisify(execFile)(process.execPath, ["--test", "value.test.cjs"], { cwd: root, env })
        codes.push(0); return { success: true, exitCode: 0, content: r.stdout }
      } catch (err: any) {
        codes.push(err.code); return { success: false, exitCode: err.code, error: `exit ${err.code}` }
      }
    },
  }, true)
  assert.deepEqual(codes, [1, 0])
  assert.deepEqual(events.filter(e => e.kind === "run").map(e => [e.state, e.exitCode]), [["failed", 1], ["done", 0]])
  assert.deepEqual(events.filter(e => e.kind === "edit").map(e => [e.path, e.additions, e.deletions]), [["value.cjs", 1, 1]])
  assert.equal(events.filter(e => e.kind === "thinking").length, 5)
  assert.doesNotMatch(JSON.stringify(events), /module\.exports|stdout|prompt/)
  assert.equal(result.testPassed, true)
  assert.match(result.text, /node --test value\.test\.cjs: exit 0/)
})

test("desired context respects actual model metadata and explicit model configuration", () => {
  const info = { model_info: { "general.architecture":"qwen2", "qwen2.context_length":131072 } }
  assert.equal(localContextLimit(info),32768)
  assert.equal(localContextLimit({ ...info, parameters:"num_ctx 4096\n" }),4096)
  assert.equal(localContextLimit({ model_info: { "llama.context_length":8192 } }),8192)
  assert.equal(localContextLimit({}),2048)
})

test("view reuses the exact task slice without touching disk and keeps its contents in the next prompt", async t => {
  const { workspace, explorer, root } = await fixture(t)
  const read: LocalAction = { tool: "view", path: "price.ts", range: [2, 3] }
  const replies = [read, { ...read, tool: "read_file" }, { answer: "price returns 12." }]
  const prompts: string[] = []
  let reads = 0
  const result = await runMinimalAgent("Explain price", explorer, {
    ask: async ctx => { prompts.push(ctx); return JSON.stringify(replies.shift()) },
    execute: async a => {
      const r = await workspace.execute(a)
      if (++reads === 1) await fs.rename(path.join(root, "price.ts"), path.join(root, "moved.ts"))
      else assert.equal(r.cached, true)
      return r
    }, approve: async () => false, check() {}, autoVerify: () => false,
  }, false)
  assert.equal(result.text, "price returns 12.")
  assert.match(prompts[2], /already in context/i)
  assert.match(prompts[2], /price\.ts:2-3[\s\S]*return 12/)
  await assert.rejects(workspace.execute({ ...read, tool: "read_file", range: [3, 4] }), /ENOENT/)
  await assert.rejects(new LocalWorkspace(root).execute({ ...read, tool: "read_file" }), /ENOENT/)
})

test("revisiting a cached slice restores its edit bounds and an edit invalidates old reads", async t => {
  const { workspace } = await fixture(t)
  const read: LocalAction = { tool: "read_file", path: "price.ts", symbol: "price" }
  await workspace.execute(read)
  await workspace.execute({ ...read, symbol: "footer" })
  assert.equal((await workspace.execute({ ...read, symbol: undefined, range: [2, 4] })).cached, true)
  await workspace.execute({ tool: "edit_block", path: "price.ts", search: "return 12;", replace: "return 16;" })
  const updated = await workspace.execute(read)
  assert.ok(!updated.cached)
  assert.match(updated.content!, /return 16/)
})

test("read-only budgets yield partial findings, including when only the initial outline succeeded", async t => {
  const { workspace, explorer } = await fixture(t)
  for (const limit of ["errors", "steps", "outline"]) {
    let n = 0
    const r = await runMinimalAgent("Map the repo", explorer, {
      ask: async () => {
        n++
        if (limit !== "outline" && n === 1) return '{"tool":"read_file","path":"price.ts","symbol":"price"}'
        if (limit === "steps" || (limit === "errors" && n === 2)) return '{"tool":"search_code","query":"return 12"}'
        return '{"tool":"read_file","path":"missing.ts"}'
      },
      execute: a => workspace.execute(a), approve: async () => false, check() {}, autoVerify: () => false,
    }, false)
    assert.equal(r.partial, true)
    assert.equal(r.stopped, false)
    assert.match(r.text, /Workspace outline \(1 files? indexed\): price\.ts/)
    assert.match(r.text, limit === "steps" ? /Step limit/ : /Inspection incomplete/)
    assert.doesNotMatch(r.text, /Stopped:/)
    if (limit !== "outline") {
      assert.match(r.text, /price\.ts:2-4:.*function price/)
      assert.match(r.text, /Search for "return 12": price\.ts/)
    } else assert.doesNotMatch(r.text, /return 12/)
  }
})

test("failed reads are executed once per argument set and per task, including thrown errors", async () => {
  for (const throws of [false, true]) {
    const contexts: string[] = [], attempted: string[] = []
    const missing = { tool: "read_file", path: "src/missing.ts" }
    const replies = [missing, { path: "src\\missing.ts", tool: "read_file" }, { ...missing, anchor: "price" },
      { tool: "search_code", query: "missing.ts" }, { answer: "File not found." }]
    const ports = {
      ask: async (ctx: string) => { contexts.push(ctx); return JSON.stringify(replies.shift()) },
      execute: async (a: LocalAction) => {
        attempted.push(a.anchor || a.tool)
        if (a.tool === "search_code") return { success: true, content: "No hits in bounded search." }
        if (throws) throw new Error("ENOENT")
        return { success: false, error: "ENOENT" }
      },
      approve: async () => false, check() {}, autoVerify: () => false,
    }
    const explorer = { success: true, content: "src/price.ts" }
    const run = () => runMinimalAgent("Where is the missing file?", explorer, ports, false)
    assert.equal((await run()).text, "File not found.")
    assert.deepEqual(attempted, ["read_file", "price", "search_code"])
    assert.match(contexts[1], /ENOENT.*search_code.*filename/)
    assert.match(contexts[2], /Skipped identical unresolved read/)
    replies.push(missing, { answer: "Still missing." })
    await run()
    assert.equal(attempted.length, 4)
  }
})

test("unresolved selectors return bounded, non-editable evidence; filename search locates the path", async t => {
  const { root } = await fixture(t)
  await fs.writeFile(path.join(root, "rates.py"), "# unrelated\n".repeat(40) + "def calculate_price():\n    return 12\n")
  const w = new LocalWorkspace(root)
  await w.explore("rates")
  assert.deepEqual((await w.execute({ tool: "search_code", query: "rates.py" })).files, ["rates.py"])
  const found = await w.execute({ tool: "read_file", path: "rates.py", symbol: "Rates.calculate_price" })
  assert.match(found.content!, /def calculate_price/)
  assert.match(found.readHint!, /possible matching context/)
  const preview = await w.execute({ tool: "read_file", path: "rates.py", anchor: "absent" })
  assert.deepEqual(preview.range, [1, 24])
  assert.match(preview.readHint!, /opening lines/)
  await assert.rejects(w.execute({ tool: "edit_block", path: "rates.py", search: "# unrelated", replace: "" }), /fresh slice/)
  await w.execute({ tool: "read_file", path: "rates.py", anchor: "return 12" })
  const edit = await w.execute({ tool: "edit_block", path: "rates.py", search: "    return 12", replace: "    return 13" })
  assert.equal(edit.change?.path, "rates.py")
})

test("exploration returns the explanation without executing model-proposed changes or tests", async () => {
  for (const task of ["How do I build and run this repo?", "Explain how to refactor the test runner", "Where does the file change?"]) {
    assert.equal(requestsLocalAction(task), false)
  }
  for (const task of ["Review the module and fix the bug", "Could you refactor the runner?", "Add a test"]) {
    assert.equal(requestsLocalAction(task), true)
  }
  const replies = [{ tool: "write_file", path: "plan.md" }, { tool: "run_tests", command: "npm test" }, { answer: "The runner reads package.json." }]
  const r = await runMinimalAgent("Explain the test runner", { success: true }, {
    ask: async ctx => { assert.match(ctx, /Read-only exploration/); return JSON.stringify(replies.shift()) },
    execute: async () => assert.fail("No mutation or command expected"), approve: async () => assert.fail("No approval expected"),
    check() {}, autoVerify: () => true,
  }, false)
  assert.equal(r.text, "The runner reads package.json.")
})

test("local transport refuses remote endpoints, cloud tags, redirects and remote model aliases", async () => {
  let calls = 0
  const signal = new AbortController().signal
  const mock: typeof fetch = async (url, opts) => {
    calls++
    assert.equal(url, "http://127.0.0.1:11434/api/show")
    assert.equal(opts?.redirect, "error")
    assert.deepEqual(JSON.parse(String(opts?.body)), { model: "alias" })
    return Response.json({ remote_host: "remote.invalid" })
  }
  await assert.rejects(inspectLocalModel("https://remote.invalid", "alias", signal, mock), /loopback/)
  await assert.rejects(inspectLocalModel("http://127.0.0.1:11434", "dummy:cloud", signal, mock), /cloud model/)
  assert.equal(calls, 0)
  await assert.rejects(inspectLocalModel("http://127.0.0.1:11434", "alias", signal, mock), /cloud model/)
  assert.equal(calls, 1)
})
