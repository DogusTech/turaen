import { AgentBridge } from "../app/utils/agent-bridge"
import { AZURE_RESPONSES_MODEL } from "./model-capabilities"
import { contentToText, type MultimodalMessage } from "./multimodal"

import { observe, type EmitActivity } from "./workspace-activity"

type Turn = MultimodalMessage
type Action = { tool?: string; path?: string; command?: string; search?: string; replace?: string; summary?: string }
const commandPattern = /^(?:node --test(?: [\w./-]+\.(?:c|m)?js)?|(?:npm|pnpm) test|go test \.\/\.\.\.|cargo test|python -m pytest|dotnet test)$/i

async function nextAction(messages: Turn[], signal: AbortSignal, progress: () => void, sessionId?: string): Promise<Action> {
  const response = await fetch("/api/chat", {
    method: "POST", headers: { "Content-Type": "application/json" }, signal,
    body: JSON.stringify({ model: AZURE_RESPONSES_MODEL, workspaceActions: true, messages, stream: true, sessionId }),
  })
  if (!response.ok) throw new Error((await response.json()).error || `Astra returned HTTP ${response.status}`)
  if (!response.body) throw new Error("Astra returned no stream.")
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = "", text = ""
  try {
    for (;;) {
      const frame = await reader.read()
      if (frame.done) throw new Error("Astra disconnected before completing its action.")
      progress()
      buffer += frame.value
      const lines = buffer.split("\n")
      buffer = lines.pop() || ""
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue
        const data = JSON.parse(line.slice(6))
        if (data.error) throw new Error(data.error)
        text += data.token || ""
        if (data.done) {
          const json = text.trim().replace(/^Status: [^\n]*\n/, "").trim().replace(/^```(?:json)?\s*|\s*```$/g, "")
          const action = JSON.parse(json)
          if (!action || typeof action.tool !== "string") throw new Error("Astra did not return a workspace action.")
          return action
        }
      }
    }
  } finally { reader.releaseLock() }
}

export async function runAstraWorkspace(root: string, turns: Turn[], signal: AbortSignal,
  emit: EmitActivity, approve: (kind: "file" | "command", detail: string) => Promise<boolean>, autoVerify = () => true, progress = () => {}, sessionId?: string) {
  const tree = await observe(emit, { kind: "search", target: "Workspace files" }, () => AgentBridge.inspectWorkspace(root),
    r => ({ success: r.success, count: r.content?.filter(f => !f.isDirectory).length }))
  if (!tree.success || !tree.content) throw new Error(tree.error || "Could not inspect workspace.")
  const paths = tree.content.filter(f => !f.isDirectory && !/(^|[\\/])\.|(?:secret|credential|private[-_]key)|\.(?:pem|key|pfx)$/i.test(f.path))
    .map(f => f.path.replace(/\\/g, "/")).slice(0, 500)
  const history: Turn[] = [...turns, { role: "user", content: `Workspace files:\n${paths.join("\n")}` }]
  const seen = new Map<string, string>()
  const editedPaths = new Set<string>()
  const repair = /\b(fix|repair|debug)\b/i.test(contentToText(turns.at(-1)?.content || ""))
  let failure = "", changed = false, verified = false
  for (let index = 0; index < 18; index++) {
    signal.throwIfAborted()
    const action = await observe(emit, { kind: "thinking" }, () => nextAction(history, signal, progress, sessionId))
    signal.throwIfAborted()
    let result = ""
    const file = action.path || ""
    if (action.tool === "read" && paths.includes(file)) {
      const read = await observe(emit, { kind: "view", path: file }, () => AgentBridge.readFileInWorkspace(root, file), r => ({ success: r.success }))
      if (!read.success || typeof read.content !== "string") throw new Error(read.error || `Cannot read ${file}`)
      result = read.content.slice(0, 16000)
      seen.set(file, result)
    } else if (action.tool === "test" && commandPattern.test(action.command || "")) {
      const command = action.command!
      const target = /^node --test (.+)$/i.exec(command)?.[1]
      if (target && !paths.includes(target.replace(/^\.\//, ""))) throw new Error("Test target is not a file in the selected workspace.")
      if (!await approve("command", command)) throw new Error("Terminal command declined.")
      signal.throwIfAborted()
      let output = ""
      const run = await observe(emit, { kind: "run", target: command }, () => AgentBridge.runCommandInWorkspace(root, command, chunk => {
        progress()
        output = (output + chunk).slice(-8000)
      }), r => ({ success: r.success && typeof r.exitCode === "number", exitCode: r.exitCode }))
      if (typeof run.exitCode !== "number") throw new Error(run.error || "No process exit code.")
      result = `Exit ${run.exitCode}\n${(output || `${run.stdout || ""}\n${run.stderr || ""}`).slice(-8000)}`
      if (!changed && run.exitCode !== 0) failure = command
      verified = changed && run.exitCode === 0 && (!failure || failure === command)
      if (verified && repair) return `Patched ${[...editedPaths].join(", ")}. Verified with \`${command}\` (exit 0).`
    } else if (action.tool === "patch" && seen.has(file) && typeof action.search === "string" && action.search && typeof action.replace === "string") {
      if (repair && /(^|\/)(__tests__|tests?|specs?)\/|[._](test|spec)\./i.test(file)) result = "Repair the implementation, not the regression test."
      else if (repair && !failure) result = "Run the failing test before making a repair."
      else if (!seen.get(file)!.includes(action.search) || action.search === action.replace) result = "Read the file and provide an exact, non-empty change."
      else {
        if (!await approve("file", `${file}\n- ${action.search}\n+ ${action.replace}`)) throw new Error("File edit declined.")
        signal.throwIfAborted()
        const patched = await observe(emit, { kind: "edit", path: file }, () => AgentBridge.editFileInWorkspace(root, file, action.search!, action.replace!),
          r => ({ success: r.success, additions: r.additions, deletions: r.deletions }))
        if (!patched.success) result = patched.error || "Patch failed. Read the file again."
        else {
          changed = true; verified = false; seen.delete(file); editedPaths.add(file)
          if (!autoVerify()) return `Patched ${file}. Automatic verification is off; no post-patch test was run.`
          result = `Applied. Verify with ${failure || "the relevant tests"}.`
        }
      }
    } else if (action.tool === "finish") {
      if (changed && !verified) throw new Error("File changed, but a passing verification run was not observed.")
      if (repair && !changed) throw new Error("No repair was applied. " + String(action.summary || ""))
      return String(action.summary || "Inspection complete.")
    } else result = "Unsupported tool, path, or test command. Use the available workspace files and test commands."
    history.push({ role: "assistant", content: JSON.stringify(action) }, { role: "user", content: `Tool result:\n${result}` })
  }
  throw new Error("Astra reached the action limit without completing the task.")
}
