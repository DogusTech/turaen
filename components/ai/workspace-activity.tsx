"use client"

import { useEffect, useRef, useState } from "react"
import { AgentBridge } from "@/app/utils/agent-bridge"
import type { WorkspaceEvent } from "@/lib/workspace-activity"

const logos: Record<string, string> = {
  ts: "typescript", mts: "typescript", cts: "typescript", js: "javascript", mjs: "javascript", cjs: "javascript",
  tsx: "react", jsx: "react", py: "python", html: "html5", css: "css3", go: "go", rs: "rust", md: "markdown",
  json: "json", yaml: "yaml", yml: "yaml", java: "java", scss: "sass", sass: "sass", dockerfile: "docker",
  cs: "csharp", c: "c", cpp: "cplusplus",
}
export function LanguageFileIcon({ filename }: { filename: string }) {
  const extension = filename.toLowerCase().split(/[.\\/]/).pop() || ""
  if (extension === "json") return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M6 2H4v4q0 2-2 2 2 0 2 2v4h2m4-12h2v4q0 2 2 2-2 0-2 2v4h-2"/></svg>
  if (extension === "sql") return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="#36a6dc" strokeWidth="1.5"><ellipse cx="8" cy="4" rx="5.5" ry="2.4"/><path d="M2.5 4v8c0 3 11 3 11 0V4M2.5 8c0 3 11 3 11 0"/></svg>
  if (extension === "sh" || extension === "ps1") return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16"><path fill={extension === "ps1" ? "#2674cc" : "#367953"} d={extension === "ps1" ? "M3 2h13l-3 12H0z" : "M1 2h14v12H1z"}/><path d="m4 5 3 3-3 3m4 0h3" fill="none" stroke="white" strokeWidth="1.4"/></svg>
  const logo = Object.hasOwn(logos, extension) && logos[extension]
  return logo ? <img alt="" width={14} height={14} className="shrink-0" src={`/assets/file-types/${logo}.svg`} />
    : <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"><path d="M4 1.5h5l3 3v10H4zM9 2v3h3"/></svg>
}
const names = { view: "View", search: "Searched", edit: "Edited", run: "Ran", thinking: "Thinking" }
const verbs = { view: "Reading", search: "Searching", edit: "Editing", run: "Running", thinking: "Thinking" }
const shapes = { view: "M1 8q7-10 14 0Q8 18 1 8zm9 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0", search: "M2 6a4 4 0 1 0 8 0 4 4 0 1 0-8 0m7 3 4 4", edit: "m3 10 8-8 3 3-8 8-4 1zM9 4l3 3", run: "M1 2.5h14v11H1zM4 6l2 2-2 2m4 0h4", thinking: "M3 8a5 5 0 1 0 10 0A5 5 0 1 0 3 8z" }

function FilePreview({ root, path, close }: { root: string; path: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [body, setBody] = useState("Loading…")
  useEffect(() => {
    const el = dialog.current
    el?.showModal()
    let current = true
    void AgentBridge.readFileInWorkspace(root, path, { preview: true }).then(r => {
      if (current) setBody(r.success ? String(r.content || "(empty file)") : "File unavailable.")
    }, () => { if (current) setBody("File unavailable.") })
    return () => { current = false; el?.close() }
  }, [root, path])
  return <dialog ref={dialog} aria-label={`Preview ${path}`} onCancel={close} className="fixed inset-0 m-auto w-[min(42rem,90vw)] rounded-xl border border-[var(--turaen-hairline)] bg-[var(--turaen-surface)] p-4 text-[var(--turaen-ink)] backdrop:bg-black/30">
    <header className="flex items-center gap-2"><LanguageFileIcon filename={path}/><strong className="min-w-0 flex-1 break-all">{path}</strong><button onClick={close} type="button" autoFocus>Close</button></header>
    <pre className="mt-3 max-h-[60vh] overflow-auto text-xs">{body}</pre>
  </dialog>
}

export type ActivityTurn = { root: string; started: number; ended?: number; events: WorkspaceEvent[] }
export function WorkspaceActivity({ turn, root, seconds }: { turn: ActivityTurn; root: string; seconds: number }) {
  const [preview, setPreview] = useState("")
  const events = turn.events
  const live = turn.ended === undefined
  const edits = events.filter(e => e.state === "done" && e.kind === "edit" && e.path)
  const files = new Set(edits.map(e => e.path))
  const totalsKnown = edits.every(e => e.additions !== undefined && e.deletions !== undefined)
  const active = events.findLast(e => e.state === "active")
  const runs = events.filter(e => e.kind === "run" && typeof e.exitCode === "number").length
  const elapsed = live ? seconds : Math.floor((turn.ended! - turn.started) / 1000)
  const fileButton = (path: string) => <button key={path} disabled={!root || root !== turn.root} onClick={() => setPreview(path)} type="button" title={path} aria-label={`Preview ${path}`} className="inline-flex min-w-0 items-center gap-1.5 rounded-sm text-[var(--turaen-ink)] hover:underline focus-visible:outline disabled:no-underline"><LanguageFileIcon filename={path}/><span className="truncate">{path.split(/[\\/]/).pop()}</span></button>
  return <section aria-label="Workspace activity" className="mt-3 w-full self-start text-xs text-[var(--turaen-ink-muted)]">
    <ol className="space-y-1">
      {events.map((e, i) => <li key={e.id}><div className="flex min-w-0 items-center gap-2 leading-5">
        <span aria-hidden="true" className="w-5 shrink-0 text-right font-mono text-[10px] opacity-55">{i + 1}</span>
        <svg aria-hidden="true" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.4" className="shrink-0"><path d={shapes[e.kind]}/></svg>
        <span className="shrink-0">{e.state === "active" ? verbs[e.kind] : e.state === "done" ? names[e.kind] : e.kind === "thinking" ? "Thinking" : e.kind}</span>
        {e.path && fileButton(e.path)}
        {e.target && <code className="truncate text-[11px]" title={e.target}>{e.target}</code>}
        <span className="ml-auto flex shrink-0 gap-1.5 font-mono text-[10px] tabular-nums">
          {e.additions !== undefined && <span className="text-emerald-700 dark:text-emerald-400">+{e.additions}</span>}
          {e.deletions !== undefined && <span className="text-rose-700 dark:text-rose-400">−{e.deletions}</span>}
          {e.count !== undefined && <span>{e.count} results</span>}
          {e.range && <span>L{e.range[0]}–{e.range[1]}</span>}
          {typeof e.exitCode === "number" ? <span className={`rounded-full border px-1.5 ${e.exitCode === 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>exit {e.exitCode}</span> : e.state === "failed" ? "Failed" : e.state === "interrupted" ? "Interrupted" : e.state === "active" ? "…" : e.kind === "thinking" ? `${Math.max(0, Math.round(((e.ended ?? e.started) - e.started) / 1000))}s` : null}
        </span>
      </div>{!!e.files?.length && <div className="ml-12 flex flex-wrap gap-x-3 gap-y-0.5">{e.files.map(fileButton)}</div>}</li>)}
    </ol>
    {files.size > 0 && <div className="mt-2 flex gap-2 tabular-nums">{files.size} {files.size === 1 ? "file edited" : "files edited"}{totalsKnown && <><span className="text-emerald-600 dark:text-emerald-400">+{edits.reduce((s,e)=>s+e.additions!,0)}</span><span className="text-rose-600 dark:text-rose-400">−{edits.reduce((s,e)=>s+e.deletions!,0)}</span></>}</div>}
    <footer className="mt-2 flex items-center gap-2 border-t border-[var(--turaen-hairline-subtle)] pt-1.5 text-[11px]">
      <span role="status" className={`min-w-0 truncate ${live ? "workspace-activity-shimmer" : ""}`}>{live ? `Thinking · ${active && active.kind !== "thinking" ? [verbs[active.kind], active.path || active.target].filter(Boolean).join(" ") : "Choosing the next action"}` : "Activity"}</span>
      {runs > 0 && <span className="shrink-0">· {runs} {runs === 1 ? "run" : "runs"}</span>}<span className="ml-auto tabular-nums">{Math.floor(elapsed / 60)}m {String(elapsed % 60).padStart(2, "0")}s</span>
    </footer>
    {preview && root === turn.root && <FilePreview key={preview} path={preview} root={root} close={() => setPreview("")}/>}
  </section>
}
